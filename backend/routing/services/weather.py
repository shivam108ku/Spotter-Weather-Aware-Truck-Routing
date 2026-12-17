"""Batched Open-Meteo weather fetching with MET Norway fallback & ETA interpolation."""

from bisect import bisect_right
from concurrent.futures import ThreadPoolExecutor
from dataclasses import dataclass
from datetime import datetime, timedelta, timezone
import math
from typing import Any, Sequence

import httpx
from django.conf import settings
from django.core.cache import cache

from routing.services.exceptions import (
    ServiceError,
    UpstreamServiceError,
    UpstreamTimeoutError,
)

WEATHER_CACHE_TTL_SECONDS = 1200  # 20 minutes
OPEN_METEO_CHUNK_SIZE = 45
MAX_WORKERS = 4
MET_NO_URL = "https://api.met.no/weatherapi/locationforecast/2.0/compact"
MET_NO_USER_AGENT = "SpotterTruckRouting/1.0 (https://github.com/shivam108ku/Spotter-Weather-Aware-Truck-Routing)"


@dataclass(frozen=True)
class PointWeatherSeries:
    """Hourly weather forecast arrays (normalized to mph and in/hr) for one point."""

    timestamps: list[datetime]
    wind_mph: list[float]
    rain_in_hr: list[float]
    snow_in_hr: list[float]


def _parse_utc_hour(ts_str: str) -> datetime:
    cleaned = ts_str.strip()
    if cleaned.endswith("Z"):
        cleaned = cleaned[:-1] + "+00:00"
    dt = datetime.fromisoformat(cleaned)
    if dt.tzinfo is None:
        return dt.replace(tzinfo=timezone.utc)
    return dt.astimezone(timezone.utc)


def _wind_to_mph_factor(unit: str) -> float:
    u = unit.strip().lower()
    if u in ("mp/h", "mph", "mi/h"):
        return 1.0
    if u in ("km/h", "kmh"):
        return 0.621371
    if u in ("m/s", "ms"):
        return 2.23694
    if u in ("kn", "kts", "knots"):
        return 1.15078
    return 1.0


def _precip_to_inch_factor(unit: str) -> float:
    u = unit.strip().lower()
    if u in ("inch", "in", "in/h", "in/hr"):
        return 1.0
    if u in ("cm", "cm/h"):
        return 1.0 / 2.54
    if u in ("mm", "mm/h"):
        return 1.0 / 25.4
    return 1.0


def _parse_single_point_payload(payload: dict[str, Any]) -> PointWeatherSeries:
    units = payload.get("hourly_units", {})
    hourly = payload.get("hourly", {})

    wind_factor = _wind_to_mph_factor(str(units.get("wind_speed_10m", "mp/h")))
    rain_factor = _precip_to_inch_factor(str(units.get("rain", "inch")))
    snow_factor = _precip_to_inch_factor(str(units.get("snowfall", "inch")))

    raw_times = hourly.get("time", [])
    raw_wind = hourly.get("wind_speed_10m", [])
    raw_rain = hourly.get("rain", [])
    raw_snow = hourly.get("snowfall", [])

    return PointWeatherSeries(
        timestamps=[_parse_utc_hour(t) for t in raw_times],
        wind_mph=[round(max(0.0, float(v or 0.0)) * wind_factor, 2) for v in raw_wind],
        rain_in_hr=[
            round(max(0.0, float(v or 0.0)) * rain_factor, 4) for v in raw_rain
        ],
        snow_in_hr=[
            round(max(0.0, float(v or 0.0)) * snow_factor, 4) for v in raw_snow
        ],
    )


def _fetch_open_meteo_chunk(
    client: httpx.Client,
    coords: Sequence[tuple[float, float]],
) -> list[PointWeatherSeries]:
    """Fetch a chunk of <=45 coordinates from Open-Meteo with 1 retry."""
    base_url = getattr(
        settings, "OPEN_METEO_BASE_URL", "https://api.open-meteo.com/v1/forecast"
    )
    params = {
        "latitude": ",".join(f"{lat:.4f}" for lat, _ in coords),
        "longitude": ",".join(f"{lng:.4f}" for _, lng in coords),
        "hourly": "wind_speed_10m,rain,snowfall",
        "wind_speed_unit": "mph",
        "precipitation_unit": "inch",
        "timezone": "UTC",
        "forecast_days": 5,
    }

    last_exc: Exception | None = None
    for attempt in range(2):
        try:
            resp = client.get(base_url, params=params)
        except httpx.TimeoutException as exc:
            last_exc = exc
            if attempt == 0:
                continue
            raise UpstreamTimeoutError("Weather service timed out.") from exc
        except httpx.HTTPError as exc:
            last_exc = exc
            if attempt == 0:
                continue
            raise UpstreamServiceError(f"Weather request failed: {exc}") from exc

        if resp.status_code == 429:
            # Shared cloud IPs (e.g. Render) hit Open-Meteo daily IP caps; fail fast to MET Norway.
            cache.set("open_meteo:rate_limited", True, timeout=600)
            raise UpstreamServiceError(
                "Open-Meteo rate limit reached.",
                {"status_code": 429, "body": resp.text[:300]},
            )
        if resp.status_code in (500, 502, 503, 504) and attempt == 0:
            continue
        if resp.status_code >= 500:
            raise UpstreamServiceError(
                "Weather upstream returned a server error.",
                {"status_code": resp.status_code},
            )
        if resp.status_code >= 400:
            raise UpstreamServiceError(
                "Weather upstream rejected the request.",
                {"status_code": resp.status_code, "body": resp.text[:300]},
            )

        data = resp.json()
        items = data if isinstance(data, list) else [data]
        return [_parse_single_point_payload(item) for item in items]

    raise UpstreamServiceError(f"Weather request failed: {last_exc}")


def _parse_met_no_payload(payload: dict[str, Any]) -> PointWeatherSeries:
    """Normalize MET Norway Locationforecast 2.0 compact JSON to mph and in/hr."""
    props = payload.get("properties", {})
    timeseries = props.get("timeseries", [])

    timestamps: list[datetime] = []
    wind_mph: list[float] = []
    rain_in_hr: list[float] = []
    snow_in_hr: list[float] = []

    for entry in timeseries:
        ts = _parse_utc_hour(entry["time"])
        data = entry.get("data", {})
        details = data.get("instant", {}).get("details", {})
        wind_ms = float(details.get("wind_speed") or 0.0)
        temp_c = float(details.get("air_temperature") or 10.0)

        next_1h = data.get("next_1_hours", {})
        next_6h = data.get("next_6_hours", {})
        if next_1h:
            precip_mm_hr = float(
                next_1h.get("details", {}).get("precipitation_amount") or 0.0
            )
            symbol = str(next_1h.get("summary", {}).get("symbol_code") or "").lower()
        elif next_6h:
            precip_mm_hr = (
                float(next_6h.get("details", {}).get("precipitation_amount") or 0.0) / 6.0
            )
            symbol = str(next_6h.get("summary", {}).get("symbol_code") or "").lower()
        else:
            precip_mm_hr = 0.0
            symbol = ""

        precip_in = max(0.0, precip_mm_hr) / 25.4
        is_snow = "snow" in symbol or ("sleet" in symbol and temp_c <= 1.0) or (
            precip_in > 0 and temp_c <= 0.0 and "rain" not in symbol
        )

        timestamps.append(ts)
        wind_mph.append(round(max(0.0, wind_ms) * 2.23694, 2))
        rain_in_hr.append(0.0 if is_snow else round(precip_in, 4))
        snow_in_hr.append(round(precip_in, 4) if is_snow else 0.0)

    return PointWeatherSeries(
        timestamps=timestamps,
        wind_mph=wind_mph,
        rain_in_hr=rain_in_hr,
        snow_in_hr=snow_in_hr,
    )


def _fetch_met_no_fallback(
    coords: Sequence[tuple[float, float]],
) -> list[PointWeatherSeries]:
    """Fetch weather from MET Norway using 0.6-deg regional buckets when Open-Meteo is rate-limited."""
    bucket_coords: list[tuple[float, float]] = []
    bucket_keys: list[str] = []
    coord_to_bucket: list[str] = []
    seen: set[str] = set()

    for lat, lng in coords:
        b_lat = round(round(lat / 0.6) * 0.6, 2)
        b_lng = round(round(lng / 0.6) * 0.6, 2)
        b_key = f"metno:v2:{b_lat:.2f},{b_lng:.2f}"
        coord_to_bucket.append(b_key)
        if b_key not in seen:
            seen.add(b_key)
            bucket_keys.append(b_key)
            bucket_coords.append((b_lat, b_lng))

    bucket_series: dict[str, PointWeatherSeries] = {}
    missing_buckets: list[tuple[str, tuple[float, float]]] = []
    for b_key, b_pt in zip(bucket_keys, bucket_coords):
        cached = cache.get(b_key)
        if cached is not None:
            bucket_series[b_key] = cached
        else:
            missing_buckets.append((b_key, b_pt))

    if missing_buckets:
        def fetch_one(
            client: httpx.Client, item: tuple[str, tuple[float, float]]
        ) -> tuple[str, PointWeatherSeries]:
            b_key, (b_lat, b_lng) = item
            try:
                resp = client.get(
                    MET_NO_URL,
                    params={"lat": f"{b_lat:.4f}", "lon": f"{b_lng:.4f}"},
                )
            except httpx.TimeoutException as exc:
                raise UpstreamTimeoutError("Fallback weather service timed out.") from exc
            except httpx.HTTPError as exc:
                raise UpstreamServiceError(f"Fallback weather failed: {exc}") from exc

            if resp.status_code >= 400:
                raise UpstreamServiceError(
                    "Fallback weather upstream rejected the request.",
                    {"status_code": resp.status_code},
                )
            return b_key, _parse_met_no_payload(resp.json())

        with httpx.Client(
            timeout=10.0,
            headers={"User-Agent": MET_NO_USER_AGENT},
            limits=httpx.Limits(max_connections=12, max_keepalive_connections=10),
        ) as client:
            with ThreadPoolExecutor(max_workers=min(10, len(missing_buckets))) as pool:
                for b_key, series in pool.map(
                    lambda item: fetch_one(client, item), missing_buckets
                ):
                    bucket_series[b_key] = series
                    cache.set(b_key, series, timeout=WEATHER_CACHE_TTL_SECONDS)

    return [bucket_series[b_key] for b_key in coord_to_bucket]


def fetch_weather_for_points(
    coords: Sequence[tuple[float, float]],
) -> list[PointWeatherSeries]:
    """Fetch and cache hourly weather series, falling back to MET Norway on 429/errors."""
    if not coords:
        return []

    series_by_key: dict[str, PointWeatherSeries | None] = {}
    point_keys: list[str] = []
    unique_missing_keys: list[str] = []
    unique_missing_coords: list[tuple[float, float]] = []

    for lat, lng in coords:
        key = f"wx:v1:{round(lat, 2):.2f},{round(lng, 2):.2f}"
        point_keys.append(key)
        if key in series_by_key:
            continue
        cached = cache.get(key)
        if cached is not None:
            series_by_key[key] = cached
        else:
            series_by_key[key] = None
            unique_missing_keys.append(key)
            unique_missing_coords.append((lat, lng))

    if unique_missing_coords:
        if cache.get("open_meteo:rate_limited"):
            fetched_series = _fetch_met_no_fallback(unique_missing_coords)
        else:
            chunks = [
                unique_missing_coords[i : i + OPEN_METEO_CHUNK_SIZE]
                for i in range(0, len(unique_missing_coords), OPEN_METEO_CHUNK_SIZE)
            ]
            fetched_series = []
            try:
                with httpx.Client(
                    timeout=15.0,
                    limits=httpx.Limits(max_connections=8, max_keepalive_connections=4),
                ) as client:
                    with ThreadPoolExecutor(
                        max_workers=min(MAX_WORKERS, len(chunks))
                    ) as pool:
                        for chunk_result in pool.map(
                            lambda c: _fetch_open_meteo_chunk(client, c), chunks
                        ):
                            fetched_series.extend(chunk_result)
            except ServiceError:
                fetched_series = _fetch_met_no_fallback(unique_missing_coords)

        for key, series in zip(unique_missing_keys, fetched_series):
            series_by_key[key] = series
            cache.set(key, series, timeout=WEATHER_CACHE_TTL_SECONDS)

    return [series_by_key[key] for key in point_keys]  # type: ignore[misc]


def interpolate_weather_at_eta(
    series: PointWeatherSeries, eta: datetime
) -> tuple[float, float, float, bool]:
    """Linearly interpolate (wind_mph, rain_in_hr, snow_in_hr, was_clamped) at `eta`."""
    times = series.timestamps
    if not times:
        return 0.0, 0.0, 0.0, True

    eta_utc = (
        eta.astimezone(timezone.utc)
        if eta.tzinfo
        else eta.replace(tzinfo=timezone.utc)
    )

    if eta_utc <= times[0]:
        return (
            round(series.wind_mph[0], 1),
            round(series.rain_in_hr[0], 2),
            round(series.snow_in_hr[0], 2),
            eta_utc < times[0],
        )

    if eta_utc >= times[-1]:
        return (
            round(series.wind_mph[-1], 1),
            round(series.rain_in_hr[-1], 2),
            round(series.snow_in_hr[-1], 2),
            eta_utc > times[-1],
        )

    idx = bisect_right(times, eta_utc) - 1
    idx = max(0, min(idx, len(times) - 2))
    t0, t1 = times[idx], times[idx + 1]
    span = (t1 - t0).total_seconds()
    alpha = 0.0 if span <= 0 else (eta_utc - t0).total_seconds() / span

    wind = series.wind_mph[idx] + alpha * (
        series.wind_mph[idx + 1] - series.wind_mph[idx]
    )
    rain = series.rain_in_hr[idx] + alpha * (
        series.rain_in_hr[idx + 1] - series.rain_in_hr[idx]
    )
    snow = series.snow_in_hr[idx] + alpha * (
        series.snow_in_hr[idx + 1] - series.snow_in_hr[idx]
    )
    return round(wind, 1), round(rain, 2), round(snow, 2), False


def build_heatmap_timestamps(departure_time: datetime, hours: int = 49) -> list[datetime]:
    """Generate 49 hourly UTC timestamps starting from departure hour (0h..+48h)."""
    dep_utc = (
        departure_time.astimezone(timezone.utc)
        if departure_time.tzinfo
        else departure_time.replace(tzinfo=timezone.utc)
    )
    start_hour = dep_utc.replace(minute=0, second=0, microsecond=0)
    return [start_hour + timedelta(hours=h) for h in range(hours)]


def generate_simulated_storm_weather(
    coords: Sequence[tuple[float, float]],
    origin: dict[str, Any],
    destination: dict[str, Any],
    departure_time: datetime,
    hours: int = 72,
) -> list[PointWeatherSeries]:
    """Generate a deterministic moving winter storm across a corridor for demo testing."""
    dep_utc = (
        departure_time.astimezone(timezone.utc)
        if departure_time.tzinfo
        else departure_time.replace(tzinfo=timezone.utc)
    )
    start_hour = dep_utc.replace(minute=0, second=0, microsecond=0)
    timestamps = [start_hour + timedelta(hours=h) for h in range(hours)]

    lat1, lng1 = float(origin["lat"]), float(origin["lng"])
    lat2, lng2 = float(destination["lat"]), float(destination["lng"])
    mid_lat = (lat1 + lat2) / 2.0
    mid_lng = (lng1 + lng2) / 2.0
    lat_span = max(2.5, abs(lat2 - lat1))
    lng_span = max(4.0, abs(lng2 - lng1))

    series_list: list[PointWeatherSeries] = []
    for lat, lng in coords:
        wind_arr: list[float] = []
        rain_arr: list[float] = []
        snow_arr: list[float] = []

        for h in range(hours):
            progress = min(1.0, h / 48.0)
            storm_lng = mid_lng - 0.25 * lng_span + 0.55 * lng_span * progress
            storm_lat = mid_lat + 0.24 * lat_span - 0.14 * lat_span * progress

            dx = (lng - storm_lng) / (0.28 * lng_span)
            dy = (lat - storm_lat) / (0.42 * lat_span)
            dist = math.hypot(dx, dy)

            rx = (lng - (storm_lng + 0.14 * lng_span)) / (0.26 * lng_span)
            ry = (lat - (storm_lat - 0.30 * lat_span)) / (0.32 * lat_span)
            rain_dist = math.hypot(rx, ry)

            intensity = math.exp(-(dist * dist) * 1.45)
            rain_intensity = math.exp(-(rain_dist * rain_dist) * 1.6)

            wind_mph = round(12.0 + 37.5 * intensity, 1)
            snow_in = round(max(0.0, 2.35 * intensity - 0.25), 2)
            rain_in = round(max(0.0, 0.72 * rain_intensity - 0.08), 2)

            wind_arr.append(wind_mph)
            rain_arr.append(rain_in)
            snow_arr.append(snow_in)

        series_list.append(
            PointWeatherSeries(
                timestamps=timestamps,
                wind_mph=wind_arr,
                rain_in_hr=rain_arr,
                snow_in_hr=snow_arr,
            )
        )

    return series_list
