"""Trip analysis orchestration connecting routing, weather, and risk engines."""

from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
from typing import Any

from routing.engine.geometry import build_corridor_grid, sample_route_checkpoints
from routing.engine.ranking import RouteRiskSummary, rank_routes, summarize_route_risk
from routing.engine.risk import classify_checkpoint
from routing.services.geocoder import resolve_location
from routing.services.router import fetch_candidate_routes
from routing.services.weather import (
    build_heatmap_timestamps,
    fetch_weather_for_points,
    generate_simulated_storm_weather,
    interpolate_weather_at_eta,
)


def _iso_utc(dt: datetime) -> str:
    """Format a datetime as an ISO-8601 UTC string ending in 'Z'."""
    utc_dt = dt.astimezone(timezone.utc) if dt.tzinfo else dt.replace(tzinfo=timezone.utc)
    return utc_dt.replace(microsecond=0).isoformat().replace("+00:00", "Z")


@dataclass
class _EvaluatedCheckpoint:
    index: int
    lat: float
    lng: float
    mile_marker: float
    segment_miles: float
    eta: str
    wind_mph: float
    rain_in_hr: float
    snow_in_hr: float
    risk_level: str
    risk_score: int
    triggered_rules: list[str]


@dataclass
class _EvaluatedRoute:
    id: str
    name: str
    distance_miles: float
    duration_minutes: float
    eta: str
    geometry: dict[str, Any]
    summary: RouteRiskSummary
    checkpoints: list[_EvaluatedCheckpoint]
    rank: int = 1
    is_recommended: bool = False


def analyze_trip(
    *,
    origin_input: str | dict[str, Any],
    destination_input: str | dict[str, Any],
    departure_time: datetime,
    load_weight_lbs: float,
    sample_interval_miles: int,
    simulate_storm: bool = False,
) -> dict[str, Any]:
    """Resolve locations, fetch 3 routes + weather, score risks, and build heatmap."""
    dep_utc = (
        departure_time.astimezone(timezone.utc)
        if departure_time.tzinfo
        else departure_time.replace(tzinfo=timezone.utc)
    )

    if isinstance(origin_input, str) and isinstance(destination_input, str):
        with ThreadPoolExecutor(max_workers=2) as pool:
            orig_fut = pool.submit(resolve_location, origin_input)
            dest_fut = pool.submit(resolve_location, destination_input)
            origin = orig_fut.result()
            destination = dest_fut.result()
    else:
        origin = resolve_location(origin_input)
        destination = resolve_location(destination_input)

    candidates, warnings = fetch_candidate_routes(origin, destination)

    sampled_by_route = [
        sample_route_checkpoints(
            coords_lng_lat=cand.coordinates,
            sample_interval_miles=sample_interval_miles,
            total_duration_minutes=cand.duration_minutes,
            departure_time=dep_utc,
            segment_durations_minutes=cand.segment_durations_minutes,
        )
        for cand in candidates
    ]

    corridor_points = build_corridor_grid([cand.coordinates for cand in candidates])

    all_coords: list[tuple[float, float]] = []
    cp_slices: list[slice] = []
    for sampled in sampled_by_route:
        start = len(all_coords)
        all_coords.extend((cp.lat, cp.lng) for cp in sampled)
        cp_slices.append(slice(start, len(all_coords)))

    grid_start = len(all_coords)
    all_coords.extend(corridor_points)
    if simulate_storm:
        all_series = generate_simulated_storm_weather(
            all_coords,
            origin=origin,
            destination=destination,
            departure_time=dep_utc,
        )
        warnings = list(warnings) + [
            "Simulated Storm Demo active: using synthetic severe winter storm data to demonstrate high-risk, wind, snow, and load rules."
        ]
    else:
        all_series = fetch_weather_for_points(all_coords)

    forecast_clamped = False
    evaluated_routes: list[_EvaluatedRoute] = []

    for cand, sampled, cp_slice in zip(candidates, sampled_by_route, cp_slices):
        route_series = all_series[cp_slice]
        raw_seg_sum = sum(cp.segment_miles for cp in sampled)
        target_distance = cand.distance_miles if cand.distance_miles > 0 else raw_seg_sum
        scale = (
            target_distance / raw_seg_sum
            if raw_seg_sum > 1e-6 and target_distance > 0
            else 1.0
        )

        checkpoints: list[_EvaluatedCheckpoint] = []
        for cp, series in zip(sampled, route_series):
            wind_mph, rain_in_hr, snow_in_hr, clamped = interpolate_weather_at_eta(
                series, cp.eta
            )
            if clamped:
                forecast_clamped = True

            risk = classify_checkpoint(
                wind_mph=wind_mph,
                rain_in_hr=rain_in_hr,
                snow_in_hr=snow_in_hr,
                load_weight_lbs=load_weight_lbs,
            )
            checkpoints.append(
                _EvaluatedCheckpoint(
                    index=cp.index,
                    lat=cp.lat,
                    lng=cp.lng,
                    mile_marker=round(cp.mile_marker * scale, 1),
                    segment_miles=round(cp.segment_miles * scale, 4),
                    eta=_iso_utc(cp.eta),
                    wind_mph=wind_mph,
                    rain_in_hr=rain_in_hr,
                    snow_in_hr=snow_in_hr,
                    risk_level=risk.risk_level,
                    risk_score=risk.risk_score,
                    triggered_rules=risk.triggered_rules,
                )
            )

        summary = summarize_route_risk(checkpoints, target_distance)
        route_eta = dep_utc + timedelta(minutes=cand.duration_minutes)

        evaluated_routes.append(
            _EvaluatedRoute(
                id=cand.id,
                name=cand.name,
                distance_miles=round(target_distance, 1),
                duration_minutes=round(cand.duration_minutes, 1),
                eta=_iso_utc(route_eta),
                geometry={"type": "LineString", "coordinates": cand.coordinates},
                summary=summary,
                checkpoints=checkpoints,
            )
        )

    ranked = rank_routes(evaluated_routes)

    heatmap_dts = build_heatmap_timestamps(dep_utc, hours=49)
    grid_series = all_series[grid_start:]
    heatmap_points: list[dict[str, Any]] = []

    for (lat, lng), series in zip(corridor_points, grid_series):
        hourly_risk: list[int] = []
        hourly_wind: list[float] = []
        hourly_precip: list[float] = []
        for dt in heatmap_dts:
            w, r, s, clamped = interpolate_weather_at_eta(series, dt)
            if clamped:
                forecast_clamped = True
            cls = classify_checkpoint(
                wind_mph=w,
                rain_in_hr=r,
                snow_in_hr=s,
                load_weight_lbs=load_weight_lbs,
            )
            hourly_risk.append(cls.risk_score)
            hourly_wind.append(round(w, 1))
            hourly_precip.append(round(r + s, 2))

        heatmap_points.append(
            {
                "lat": lat,
                "lng": lng,
                "hourly_risk": hourly_risk,
                "hourly_wind": hourly_wind,
                "hourly_precip": hourly_precip,
            }
        )

    final_warnings = list(warnings)
    if forecast_clamped:
        final_warnings.append(
            "Some checkpoint or heatmap timestamps exceeded the 5-day Open-Meteo range and were clamped to the nearest forecast hour."
        )

    return {
        "meta": {
            "origin": origin,
            "destination": destination,
            "departure_time": _iso_utc(dep_utc),
            "load_weight_lbs": int(load_weight_lbs)
            if load_weight_lbs.is_integer()
            else load_weight_lbs,
            "sample_interval_miles": sample_interval_miles,
            "warnings": final_warnings,
        },
        "recommended_route_id": ranked.recommended_route_id,
        "recommendation_reason": ranked.recommendation_reason,
        "all_routes_no_travel": ranked.all_routes_no_travel,
        "routes": [
            {
                "id": r.id,
                "rank": r.rank,
                "is_recommended": r.is_recommended,
                "name": r.name,
                "distance_miles": r.distance_miles,
                "duration_minutes": r.duration_minutes,
                "eta": r.eta,
                "geometry": r.geometry,
                "summary": {
                    "no_travel_miles": r.summary.no_travel_miles,
                    "severe_miles": r.summary.severe_miles,
                    "high_miles": r.summary.high_miles,
                    "moderate_miles": r.summary.moderate_miles,
                    "low_miles": r.summary.low_miles,
                    "avg_risk_score": r.summary.avg_risk_score,
                    "max_risk_level": r.summary.max_risk_level,
                    "checkpoint_count": r.summary.checkpoint_count,
                },
                "checkpoints": [
                    {
                        "index": cp.index,
                        "lat": cp.lat,
                        "lng": cp.lng,
                        "mile_marker": cp.mile_marker,
                        "segment_miles": round(cp.segment_miles, 2),
                        "eta": cp.eta,
                        "wind_mph": cp.wind_mph,
                        "rain_in_hr": cp.rain_in_hr,
                        "snow_in_hr": cp.snow_in_hr,
                        "risk_level": cp.risk_level,
                        "risk_score": cp.risk_score,
                        "triggered_rules": cp.triggered_rules,
                    }
                    for cp in r.checkpoints
                ],
            }
            for r in ranked.routes
        ],
        "heatmap": {
            "timestamps": [_iso_utc(dt) for dt in heatmap_dts],
            "points": heatmap_points,
        },
    }
