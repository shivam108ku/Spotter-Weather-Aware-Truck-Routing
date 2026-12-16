"""Pure Haversine math, checkpoint sampling, ETA interpolation, and corridor grid."""

import math
from dataclasses import dataclass
from datetime import datetime, timedelta
from typing import Sequence

EARTH_RADIUS_MILES = 3958.7613
MILES_PER_LAT_DEG = 69.0


@dataclass(frozen=True)
class SampledCheckpointPoint:
    """A geographic checkpoint sampled along a route polyline."""

    index: int
    lat: float
    lng: float
    mile_marker: float
    segment_miles: float
    eta: datetime


def haversine_miles(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    """Compute great-circle distance in statute miles between two (lat, lng) points."""
    if lat1 == lat2 and lng1 == lng2:
        return 0.0

    phi1 = math.radians(lat1)
    phi2 = math.radians(lat2)
    d_phi = math.radians(lat2 - lat1)
    d_lambda = math.radians(lng2 - lng1)

    sin_half_phi = math.sin(d_phi / 2.0)
    sin_half_lambda = math.sin(d_lambda / 2.0)
    a = (
        sin_half_phi * sin_half_phi
        + math.cos(phi1) * math.cos(phi2) * sin_half_lambda * sin_half_lambda
    )
    c = 2.0 * math.atan2(math.sqrt(a), math.sqrt(max(0.0, 1.0 - a)))
    return EARTH_RADIUS_MILES * c


def polyline_length_miles(coords_lng_lat: Sequence[Sequence[float]]) -> float:
    """Compute total Haversine length in miles of a GeoJSON [lng, lat] polyline."""
    if len(coords_lng_lat) < 2:
        return 0.0

    total = 0.0
    for i in range(len(coords_lng_lat) - 1):
        lng1, lat1 = coords_lng_lat[i][0], coords_lng_lat[i][1]
        lng2, lat2 = coords_lng_lat[i + 1][0], coords_lng_lat[i + 1][1]
        total += haversine_miles(lat1, lng1, lat2, lng2)
    return total


def _compute_segment_miles(
    markers: Sequence[float], total_distance_miles: float
) -> list[float]:
    """Assign midpoint-to-midpoint corridor span to each checkpoint."""
    n = len(markers)
    if n == 0:
        return []
    if n == 1:
        return [total_distance_miles]

    spans: list[float] = []
    for i in range(n):
        left = 0.0 if i == 0 else (markers[i - 1] + markers[i]) / 2.0
        right = (
            total_distance_miles
            if i == n - 1
            else (markers[i] + markers[i + 1]) / 2.0
        )
        spans.append(max(0.0, right - left))
    return spans


def sample_route_checkpoints(
    coords_lng_lat: Sequence[Sequence[float]],
    sample_interval_miles: int,
    total_duration_minutes: float,
    departure_time: datetime,
    segment_durations_minutes: Sequence[float] | None = None,
) -> list[SampledCheckpointPoint]:
    """Sample checkpoints every `sample_interval_miles` plus origin and destination."""
    if not coords_lng_lat:
        return []

    if len(coords_lng_lat) == 1:
        lng0, lat0 = float(coords_lng_lat[0][0]), float(coords_lng_lat[0][1])
        return [
            SampledCheckpointPoint(
                index=0,
                lat=lat0,
                lng=lng0,
                mile_marker=0.0,
                segment_miles=0.0,
                eta=departure_time,
            )
        ]

    # Precompute cumulative distances (and cumulative durations if provided)
    num_segments = len(coords_lng_lat) - 1
    use_segment_durations = (
        segment_durations_minutes is not None
        and len(segment_durations_minutes) == num_segments
    )

    cum_miles: list[float] = [0.0]
    cum_minutes: list[float] = [0.0]
    for i in range(num_segments):
        lng1, lat1 = float(coords_lng_lat[i][0]), float(coords_lng_lat[i][1])
        lng2, lat2 = float(coords_lng_lat[i + 1][0]), float(coords_lng_lat[i + 1][1])
        seg_dist = haversine_miles(lat1, lng1, lat2, lng2)
        cum_miles.append(cum_miles[-1] + seg_dist)
        if use_segment_durations:
            cum_minutes.append(cum_minutes[-1] + float(segment_durations_minutes[i]))

    total_miles = cum_miles[-1]
    if total_miles <= 1e-6:
        lng0, lat0 = float(coords_lng_lat[0][0]), float(coords_lng_lat[0][1])
        return [
            SampledCheckpointPoint(
                index=0,
                lat=lat0,
                lng=lng0,
                mile_marker=0.0,
                segment_miles=0.0,
                eta=departure_time,
            )
        ]

    # Build target mile markers: 0, step, 2*step, ..., total_miles
    step = float(sample_interval_miles)
    markers: list[float] = [0.0]
    current = step
    while current < total_miles - 1e-6:
        markers.append(current)
        current += step
    markers.append(total_miles)

    # Walk segments once to interpolate coordinates and elapsed time
    sampled_coords: list[tuple[float, float]] = []
    sampled_etas: list[datetime] = []
    seg_idx = 0

    for target in markers:
        while seg_idx < num_segments - 1 and cum_miles[seg_idx + 1] < target - 1e-9:
            seg_idx += 1

        start_mile = cum_miles[seg_idx]
        end_mile = cum_miles[seg_idx + 1]
        seg_len = end_mile - start_mile
        frac = 0.0 if seg_len <= 1e-12 else max(0.0, min(1.0, (target - start_mile) / seg_len))

        lng1, lat1 = float(coords_lng_lat[seg_idx][0]), float(coords_lng_lat[seg_idx][1])
        lng2, lat2 = float(coords_lng_lat[seg_idx + 1][0]), float(coords_lng_lat[seg_idx + 1][1])

        lat = lat1 + frac * (lat2 - lat1)
        lng = lng1 + frac * (lng2 - lng1)
        sampled_coords.append((lat, lng))

        if use_segment_durations:
            elapsed_min = cum_minutes[seg_idx] + frac * (
                cum_minutes[seg_idx + 1] - cum_minutes[seg_idx]
            )
        else:
            elapsed_min = total_duration_minutes * (target / total_miles)

        sampled_etas.append(departure_time + timedelta(minutes=elapsed_min))

    segment_spans = _compute_segment_miles(markers, total_miles)

    return [
        SampledCheckpointPoint(
            index=i,
            lat=round(sampled_coords[i][0], 6),
            lng=round(sampled_coords[i][1], 6),
            mile_marker=round(markers[i], 4),
            segment_miles=round(segment_spans[i], 4),
            eta=sampled_etas[i],
        )
        for i in range(len(markers))
    ]


def point_to_segment_distance_miles(
    lat: float,
    lng: float,
    lat1: float,
    lng1: float,
    lat2: float,
    lng2: float,
) -> float:
    """Compute shortest distance in miles from (lat, lng) to segment [(lat1,lng1), (lat2,lng2)]."""
    cos_lat = max(0.1, math.cos(math.radians(lat)))
    miles_per_lng = MILES_PER_LAT_DEG * cos_lat

    x1 = (lng1 - lng) * miles_per_lng
    y1 = (lat1 - lat) * MILES_PER_LAT_DEG
    x2 = (lng2 - lng) * miles_per_lng
    y2 = (lat2 - lat) * MILES_PER_LAT_DEG

    dx = x2 - x1
    dy = y2 - y1
    len_sq = dx * dx + dy * dy
    if len_sq <= 1e-12:
        return haversine_miles(lat, lng, lat1, lng1)

    t = max(0.0, min(1.0, -(x1 * dx + y1 * dy) / len_sq))
    proj_lat = lat1 + t * (lat2 - lat1)
    proj_lng = lng1 + t * (lng2 - lng1)
    return haversine_miles(lat, lng, proj_lat, proj_lng)


def min_distance_to_routes_miles(
    lat: float,
    lng: float,
    routes_coords_lng_lat: Sequence[Sequence[Sequence[float]]],
) -> float:
    """Return shortest distance in miles from (lat, lng) to any route polyline."""
    best = float("inf")
    for coords in routes_coords_lng_lat:
        if len(coords) == 1:
            d = haversine_miles(lat, lng, float(coords[0][1]), float(coords[0][0]))
            if d < best:
                best = d
            continue
        for i in range(len(coords) - 1):
            d = point_to_segment_distance_miles(
                lat,
                lng,
                float(coords[i][1]),
                float(coords[i][0]),
                float(coords[i + 1][1]),
                float(coords[i + 1][0]),
            )
            if d < best:
                best = d
    return best


def _downsample_route_for_corridor(
    coords: Sequence[Sequence[float]], min_step_miles: float = 5.0
) -> list[Sequence[float]]:
    """Keep route vertices spaced by at least `min_step_miles` for fast corridor filtering."""
    if len(coords) <= 2:
        return list(coords)
    reduced: list[Sequence[float]] = [coords[0]]
    last = coords[0]
    for pt in coords[1:-1]:
        if haversine_miles(float(last[1]), float(last[0]), float(pt[1]), float(pt[0])) >= min_step_miles:
            reduced.append(pt)
            last = pt
    reduced.append(coords[-1])
    return reduced


def build_corridor_grid(
    routes_coords_lng_lat: Sequence[Sequence[Sequence[float]]],
    padding_deg: float = 0.4,
    corridor_miles: float = 38.0,
    min_points: int = 105,
    max_points: int = 140,
) -> list[tuple[float, float]]:
    """Generate 80-140 (lat, lng) points within `corridor_miles` of the route union."""
    all_pts = [pt for route in routes_coords_lng_lat for pt in route]
    if not all_pts:
        return []

    simplified_routes = [
        _downsample_route_for_corridor(route) for route in routes_coords_lng_lat if route
    ]

    min_lat = min(float(pt[1]) for pt in all_pts) - padding_deg
    max_lat = max(float(pt[1]) for pt in all_pts) + padding_deg
    min_lng = min(float(pt[0]) for pt in all_pts) - padding_deg
    max_lng = max(float(pt[0]) for pt in all_pts) + padding_deg

    mid_lat = (min_lat + max_lat) / 2.0
    cos_mid = max(0.2, math.cos(math.radians(mid_lat)))

    def sample_at_step(lat_step: float) -> list[tuple[float, float]]:
        lng_step = lat_step / cos_mid
        pts: list[tuple[float, float]] = []
        lat = min_lat
        while lat <= max_lat + 1e-9:
            lng = min_lng
            while lng <= max_lng + 1e-9:
                if (
                    min_distance_to_routes_miles(lat, lng, simplified_routes)
                    <= corridor_miles
                ):
                    pts.append((round(lat, 4), round(lng, 4)))
                lng += lng_step
            lat += lat_step
        return pts

    target_mid = (min_points + max_points) / 2.0
    low_step = 0.03
    high_step = max(max_lat - min_lat, max_lng - min_lng, 1.0)
    best_points: list[tuple[float, float]] = []
    best_diff = float("inf")

    for _ in range(22):
        mid_step = (low_step + high_step) / 2.0
        pts = sample_at_step(mid_step)
        count = len(pts)

        if min_points <= count <= max_points:
            return pts

        diff = abs(count - target_mid)
        if diff < best_diff and count > 0:
            best_diff = diff
            best_points = pts

        # Smaller step -> more points; larger step -> fewer points
        if count > max_points:
            low_step = mid_step
        else:
            high_step = mid_step

    return best_points
