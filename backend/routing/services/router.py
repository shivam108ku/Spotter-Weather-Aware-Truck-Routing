"""Route fetching adapter with 3-route guarantee and parallel detour fallback."""

import math
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from typing import Any, Callable, Protocol, Sequence

import httpx
from django.conf import settings
from django.core.cache import cache

from routing.engine.geometry import haversine_miles, polyline_length_miles
from routing.services import has_ors_api_key
from routing.services.exceptions import (
    NoRouteFoundError,
    UpstreamServiceError,
    UpstreamTimeoutError,
)

METERS_PER_MILE = 1609.344
ROUTE_CACHE_TTL_SECONDS = 1200  # 20 minutes
ORS_DIRECTIONS_BASE = "https://api.openrouteservice.org/v2/directions"
OSRM_DIRECTIONS_BASE = "https://router.project-osrm.org/route/v1/driving"


@dataclass
class RawRouteCandidate:
    """Normalized route geometry and timing returned by a routing adapter."""

    id: str
    name: str
    distance_miles: float
    duration_minutes: float
    coordinates: list[list[float]]  # GeoJSON [lng, lat]
    segment_durations_minutes: list[float] | None = None


class RouterAdapter(Protocol):
    """Protocol for fetching candidate truck/car routes."""

    def fetch_routes(
        self,
        origin: dict[str, Any],
        destination: dict[str, Any],
    ) -> list[RawRouteCandidate]: ...


def _route_midpoint(coords: Sequence[Sequence[float]]) -> tuple[float, float]:
    """Return (lat, lng) of the route's middle vertex."""
    mid = coords[len(coords) // 2]
    return float(mid[1]), float(mid[0])


def _is_duplicate_route(
    candidate: RawRouteCandidate,
    existing: Sequence[RawRouteCandidate],
    straight_line_miles: float,
) -> bool:
    """Treat routes with <1% distance diff and close midpoints as duplicates."""
    cand_mid_lat, cand_mid_lng = _route_midpoint(candidate.coordinates)
    midpoint_threshold = max(3.0, 0.015 * straight_line_miles)

    for other in existing:
        max_dist = max(candidate.distance_miles, other.distance_miles, 1.0)
        dist_diff_ratio = abs(candidate.distance_miles - other.distance_miles) / max_dist
        other_mid_lat, other_mid_lng = _route_midpoint(other.coordinates)
        mid_gap = haversine_miles(
            cand_mid_lat, cand_mid_lng, other_mid_lat, other_mid_lng
        )
        if dist_diff_ratio < 0.01 and mid_gap < midpoint_threshold:
            return True
    return False


def _compute_perpendicular_waypoints(
    origin: dict[str, Any],
    destination: dict[str, Any],
    offset_fraction: float = 0.12,
) -> list[tuple[str, tuple[float, float]]]:
    """Compute left and right perpendicular midpoint via-waypoints in (lng, lat)."""
    lat1, lng1 = float(origin["lat"]), float(origin["lng"])
    lat2, lng2 = float(destination["lat"]), float(destination["lng"])
    mid_lat = (lat1 + lat2) / 2.0
    mid_lng = (lng1 + lng2) / 2.0

    cos_lat = max(0.2, math.cos(math.radians(mid_lat)))
    dx = (lng2 - lng1) * cos_lat
    dy = lat2 - lat1
    length = math.hypot(dx, dy)
    if length <= 1e-6:
        return []

    px = -dy / length
    py = dx / length
    shift = length * offset_fraction

    left = (mid_lng + (px * shift) / cos_lat, mid_lat + py * shift)
    right = (mid_lng - (px * shift) / cos_lat, mid_lat - py * shift)
    return [("North Detour", left), ("South Detour", right)]


def _extract_ors_segment_durations(
    coords: Sequence[Sequence[float]],
    segments: Sequence[dict[str, Any]],
) -> list[float] | None:
    """Map ORS step durations (via way_points) onto polyline coordinate edges."""
    num_edges = len(coords) - 1
    if num_edges <= 0 or not segments:
        return None

    edge_durations = [0.0] * num_edges
    covered = False
    for seg in segments:
        for step in seg.get("steps", []):
            way_pts = step.get("way_points")
            step_dur_min = float(step.get("duration", 0.0)) / 60.0
            if not way_pts or len(way_pts) != 2:
                continue
            start_idx = max(0, int(way_pts[0]))
            end_idx = min(num_edges, int(way_pts[1]))
            if end_idx <= start_idx:
                continue
            covered = True
            edge_lengths = [
                haversine_miles(
                    float(coords[k][1]),
                    float(coords[k][0]),
                    float(coords[k + 1][1]),
                    float(coords[k + 1][0]),
                )
                for k in range(start_idx, end_idx)
            ]
            total_len = sum(edge_lengths)
            if total_len > 1e-9:
                for offset, edge_len in enumerate(edge_lengths):
                    edge_durations[start_idx + offset] = step_dur_min * (
                        edge_len / total_len
                    )
            else:
                per_edge = step_dur_min / (end_idx - start_idx)
                for k in range(start_idx, end_idx):
                    edge_durations[k] = per_edge

    return edge_durations if covered else None


def _extract_route_via_label(
    segments_or_legs: Sequence[dict[str, Any]], fallback: str
) -> str:
    """Pick a prominent highway/road name from route steps for the route title."""
    best_name = ""
    best_dist = -1.0
    for leg in segments_or_legs:
        for step in leg.get("steps", []):
            name = str(step.get("name") or "").strip()
            dist = float(step.get("distance", 0.0))
            if name and name != "-" and dist > best_dist:
                best_dist = dist
                best_name = name
    return f"via {best_name}" if best_name else fallback


def _collect_with_detours(
    origin: dict[str, Any],
    destination: dict[str, Any],
    initial: Sequence[RawRouteCandidate],
    fetch_detour_fn: Callable[[str, tuple[float, float]], list[RawRouteCandidate]],
) -> list[RawRouteCandidate]:
    """Ensure up to 3 distinct routes using parallel perpendicular midpoint detours."""
    straight_miles = haversine_miles(
        origin["lat"], origin["lng"], destination["lat"], destination["lng"]
    )
    collected: list[RawRouteCandidate] = []
    for cand in initial:
        if not _is_duplicate_route(cand, collected, straight_miles):
            collected.append(cand)

    for offset_frac in (0.12, 0.16, 0.08):
        if len(collected) >= 3:
            break
        waypoints = _compute_perpendicular_waypoints(
            origin, destination, offset_fraction=offset_frac
        )
        if not waypoints:
            break
        with ThreadPoolExecutor(max_workers=len(waypoints)) as pool:
            futures = [
                pool.submit(fetch_detour_fn, label, via_pt)
                for label, via_pt in waypoints
            ]
            for fut in futures:
                for cand in fut.result():
                    if len(collected) >= 3:
                        break
                    if not _is_duplicate_route(cand, collected, straight_miles):
                        collected.append(cand)
                        break

    if not collected:
        raise NoRouteFoundError(
            "No drivable route found between origin and destination."
        )

    return _finalize_route_names(collected[:3])


def _finalize_route_names(routes: list[RawRouteCandidate]) -> list[RawRouteCandidate]:
    """Assign deterministic route IDs and disambiguate duplicate highway names."""
    seen_labels: dict[str, int] = {}
    base_labels: list[str] = []
    for r in routes:
        suffix = r.name if r.name.startswith("via ") else f"via {r.name}"
        base_labels.append(suffix)
        seen_labels[suffix] = seen_labels.get(suffix, 0) + 1

    primary_mid = _route_midpoint(routes[0].coordinates) if routes else (0.0, 0.0)
    used_suffixes: set[str] = set()
    finalized: list[RawRouteCandidate] = []
    for idx, (r, suffix) in enumerate(zip(routes, base_labels), start=1):
        display_suffix = suffix
        if seen_labels[suffix] > 1 and idx > 1:
            mid_lat, mid_lng = _route_midpoint(r.coordinates)
            d_lat = mid_lat - primary_mid[0]
            d_lng = mid_lng - primary_mid[1]
            if abs(d_lat) >= abs(d_lng):
                dir_tag = "North" if d_lat >= 0 else "South"
            else:
                dir_tag = "East" if d_lng >= 0 else "West"
            display_suffix = f"{suffix} · {dir_tag} Alt"
            if display_suffix in used_suffixes:
                display_suffix = f"{display_suffix} {idx}"
        elif display_suffix in used_suffixes:
            display_suffix = f"{display_suffix} · Alt {idx}"
        used_suffixes.add(display_suffix)

        finalized.append(
            RawRouteCandidate(
                id=f"route-{idx}",
                name=f"Route {idx} ({display_suffix})",
                distance_miles=r.distance_miles,
                duration_minutes=r.duration_minutes,
                coordinates=r.coordinates,
                segment_durations_minutes=r.segment_durations_minutes,
            )
        )
    return finalized


class ORSRouterAdapter:
    """OpenRouteService driving-hgv router with driving-car & detour fallbacks."""

    def __init__(self, api_key: str) -> None:
        self.api_key = api_key

    def _post_directions(
        self,
        client: httpx.Client,
        profile: str,
        waypoints_lng_lat: list[list[float]],
        use_alternatives: bool,
    ) -> dict[str, Any] | None:
        payload: dict[str, Any] = {"coordinates": waypoints_lng_lat}
        if use_alternatives:
            payload["alternative_routes"] = {
                "target_count": 3,
                "share_factor": 0.7,
                "weight_factor": 1.6,
            }
        try:
            resp = client.post(
                f"{ORS_DIRECTIONS_BASE}/{profile}/geojson",
                headers={
                    "Authorization": self.api_key,
                    "Content-Type": "application/json",
                },
                json=payload,
            )
        except httpx.TimeoutException as exc:
            raise UpstreamTimeoutError("Routing service timed out.") from exc
        except httpx.HTTPError as exc:
            raise UpstreamServiceError(f"Routing request failed: {exc}") from exc

        if resp.status_code >= 500:
            raise UpstreamServiceError(
                "Routing upstream returned a server error.",
                {"status_code": resp.status_code},
            )
        if resp.status_code >= 400:
            return None
        return resp.json()

    def _parse_geojson_features(
        self, data: dict[str, Any], label_prefix: str
    ) -> list[RawRouteCandidate]:
        candidates: list[RawRouteCandidate] = []
        for idx, feature in enumerate(data.get("features", []), start=1):
            coords = feature.get("geometry", {}).get("coordinates", [])
            props = feature.get("properties", {})
            summary = props.get("summary", {})
            segments = props.get("segments", [])
            if len(coords) < 2:
                continue
            dist_miles = (
                float(summary["distance"]) / METERS_PER_MILE
                if "distance" in summary
                else polyline_length_miles(coords)
            )
            dur_minutes = float(summary.get("duration", 0.0)) / 60.0
            via_label = _extract_route_via_label(segments, label_prefix)
            seg_durs = _extract_ors_segment_durations(coords, segments)
            candidates.append(
                RawRouteCandidate(
                    id=f"candidate-{idx}",
                    name=via_label,
                    distance_miles=round(dist_miles, 2),
                    duration_minutes=round(dur_minutes, 2),
                    coordinates=[[float(c[0]), float(c[1])] for c in coords],
                    segment_durations_minutes=seg_durs,
                )
            )
        return candidates

    def fetch_routes(
        self, origin: dict[str, Any], destination: dict[str, Any]
    ) -> list[RawRouteCandidate]:
        orig_pt = [float(origin["lng"]), float(origin["lat"])]
        dest_pt = [float(destination["lng"]), float(destination["lat"])]

        with httpx.Client(timeout=15.0) as client:
            profile_used = "driving-hgv"
            data = self._post_directions(
                client, "driving-hgv", [orig_pt, dest_pt], use_alternatives=True
            )
            if data is None:
                data = self._post_directions(
                    client, "driving-hgv", [orig_pt, dest_pt], use_alternatives=False
                )
            if data is None:
                profile_used = "driving-car"
                data = self._post_directions(
                    client, "driving-car", [orig_pt, dest_pt], use_alternatives=True
                )
                if data is None:
                    data = self._post_directions(
                        client, "driving-car", [orig_pt, dest_pt], use_alternatives=False
                    )

            initial = (
                self._parse_geojson_features(data, "Primary Corridor")
                if data is not None
                else []
            )

            def fetch_detour(
                label: str, via_pt: tuple[float, float]
            ) -> list[RawRouteCandidate]:
                detour_data = self._post_directions(
                    client,
                    profile_used,
                    [orig_pt, [via_pt[0], via_pt[1]], dest_pt],
                    use_alternatives=False,
                )
                if detour_data is None and profile_used == "driving-hgv":
                    detour_data = self._post_directions(
                        client,
                        "driving-car",
                        [orig_pt, [via_pt[0], via_pt[1]], dest_pt],
                        use_alternatives=False,
                    )
                return (
                    self._parse_geojson_features(detour_data, label)
                    if detour_data
                    else []
                )

            return _collect_with_detours(origin, destination, initial, fetch_detour)


class OSRMRouterAdapter:
    """Zero-key OSRM fallback adapter with parallel 3-route detour fallback."""

    def _get_osrm(
        self,
        client: httpx.Client,
        waypoints_lng_lat: Sequence[Sequence[float]],
        alternatives: bool,
    ) -> dict[str, Any] | None:
        coord_str = ";".join(f"{pt[0]:.6f},{pt[1]:.6f}" for pt in waypoints_lng_lat)
        try:
            resp = client.get(
                f"{OSRM_DIRECTIONS_BASE}/{coord_str}",
                params={
                    "alternatives": "3" if alternatives else "false",
                    "overview": "full",
                    "geometries": "geojson",
                    "steps": "true",
                    "annotations": "duration",
                },
            )
        except httpx.TimeoutException as exc:
            raise UpstreamTimeoutError("Routing service timed out.") from exc
        except httpx.HTTPError as exc:
            raise UpstreamServiceError(f"Routing request failed: {exc}") from exc

        if resp.status_code >= 500:
            raise UpstreamServiceError(
                "Routing upstream returned a server error.",
                {"status_code": resp.status_code},
            )
        if resp.status_code >= 400:
            return None
        payload = resp.json()
        return payload if payload.get("code") == "Ok" else None

    def _parse_osrm_routes(
        self, data: dict[str, Any], label_prefix: str
    ) -> list[RawRouteCandidate]:
        candidates: list[RawRouteCandidate] = []
        for idx, route in enumerate(data.get("routes", []), start=1):
            coords = route.get("geometry", {}).get("coordinates", [])
            legs = route.get("legs", [])
            if len(coords) < 2:
                continue
            dist_miles = float(route.get("distance", 0.0)) / METERS_PER_MILE
            dur_minutes = float(route.get("duration", 0.0)) / 60.0
            via_label = _extract_route_via_label(legs, label_prefix)

            ann_durations: list[float] = []
            for leg in legs:
                ann_durations.extend(
                    float(sec) / 60.0
                    for sec in leg.get("annotation", {}).get("duration", [])
                )
            seg_durs = (
                ann_durations if len(ann_durations) == len(coords) - 1 else None
            )

            candidates.append(
                RawRouteCandidate(
                    id=f"candidate-{idx}",
                    name=via_label,
                    distance_miles=round(dist_miles, 2),
                    duration_minutes=round(dur_minutes, 2),
                    coordinates=[[float(c[0]), float(c[1])] for c in coords],
                    segment_durations_minutes=seg_durs,
                )
            )
        return candidates

    def fetch_routes(
        self, origin: dict[str, Any], destination: dict[str, Any]
    ) -> list[RawRouteCandidate]:
        orig_pt = [float(origin["lng"]), float(origin["lat"])]
        dest_pt = [float(destination["lng"]), float(destination["lat"])]

        with httpx.Client(
            timeout=15.0,
            headers={"User-Agent": "SpotterTruckRouting/1.0"},
            limits=httpx.Limits(max_connections=6, max_keepalive_connections=4),
        ) as client:
            primary = self._get_osrm(client, [orig_pt, dest_pt], alternatives=True)
            initial = (
                self._parse_osrm_routes(primary, "Primary Corridor")
                if primary
                else []
            )

            def fetch_detour(
                label: str, via_pt: tuple[float, float]
            ) -> list[RawRouteCandidate]:
                detour = self._get_osrm(
                    client,
                    [orig_pt, [via_pt[0], via_pt[1]], dest_pt],
                    alternatives=False,
                )
                return self._parse_osrm_routes(detour, label) if detour else []

            return _collect_with_detours(origin, destination, initial, fetch_detour)


def get_router_adapter() -> tuple[RouterAdapter, bool]:
    """Return active router adapter and whether ORS is configured."""
    if has_ors_api_key():
        return ORSRouterAdapter(settings.ORS_API_KEY), True
    return OSRMRouterAdapter(), False


def fetch_candidate_routes(
    origin: dict[str, Any], destination: dict[str, Any]
) -> tuple[list[RawRouteCandidate], list[str]]:
    """Fetch up to 3 distinct candidate routes with LocMemCache caching."""
    cache_key = (
        f"routes:v2:{has_ors_api_key()}:"
        f"{round(float(origin['lat']), 4)},{round(float(origin['lng']), 4)}:"
        f"{round(float(destination['lat']), 4)},{round(float(destination['lng']), 4)}"
    )
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    adapter, using_ors = get_router_adapter()
    warnings: list[str] = []
    if not using_ors:
        warnings.append(
            "Using OSRM/Photon open routing adapter (add ORS_API_KEY for driving-hgv)."
        )

    routes = adapter.fetch_routes(origin, destination)
    result = (routes, warnings)
    cache.set(cache_key, result, timeout=ROUTE_CACHE_TTL_SECONDS)
    return result
