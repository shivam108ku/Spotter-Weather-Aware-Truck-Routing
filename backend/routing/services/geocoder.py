"""Geocoding adapter with ORS primary and Photon -> Nominatim -> Open-Meteo fallbacks."""

from typing import Any, Callable, Protocol

import httpx
from django.conf import settings
from django.core.cache import cache

from routing.services import has_ors_api_key
from routing.services.exceptions import (
    LocationNotFoundError,
    ServiceError,
    UpstreamServiceError,
    UpstreamTimeoutError,
)

GEOCODE_CACHE_TTL_SECONDS = 1800  # 30 minutes
ORS_GEOCODE_URL = "https://api.openrouteservice.org/geocode/autocomplete"
PHOTON_GEOCODE_URL = "https://photon.komoot.io/api/"
NOMINATIM_GEOCODE_URL = "https://nominatim.openstreetmap.org/search"
OPEN_METEO_GEOCODE_URL = "https://geocoding-api.open-meteo.com/v1/search"
USER_AGENT = "SpotterTruckRouting/1.0 (https://github.com/shivam108ku/Spotter-Weather-Aware-Truck-Routing)"


class GeocoderAdapter(Protocol):
    """Protocol for location autocomplete and coordinate resolution."""

    def search(self, query: str, limit: int = 5) -> list[dict[str, Any]]: ...


def _format_photon_label(props: dict[str, Any]) -> str:
    parts: list[str] = []
    for key in ("name", "city", "state", "country"):
        val = props.get(key)
        if isinstance(val, str) and val.strip() and val.strip() not in parts:
            parts.append(val.strip())
    return ", ".join(parts) if parts else "Unknown Location"


def _fetch_geojson_locations(
    url: str,
    params: dict[str, Any],
    limit: int,
    label_fn: Callable[[dict[str, Any]], str],
) -> list[dict[str, Any]]:
    """Execute a geocoder GET request and normalize GeoJSON feature points."""
    try:
        with httpx.Client(
            timeout=10.0,
            headers={"User-Agent": USER_AGENT},
        ) as client:
            resp = client.get(url, params=params)
    except httpx.TimeoutException as exc:
        raise UpstreamTimeoutError("Geocoding service timed out.") from exc
    except httpx.HTTPError as exc:
        raise UpstreamServiceError(f"Geocoding request failed: {exc}") from exc

    if resp.status_code >= 500:
        raise UpstreamServiceError(
            "Geocoding upstream returned a server error.",
            {"status_code": resp.status_code},
        )
    if resp.status_code >= 400:
        raise UpstreamServiceError(
            "Geocoding upstream rejected the request.",
            {"status_code": resp.status_code},
        )

    data = resp.json()
    results: list[dict[str, Any]] = []
    for feature in data.get("features", [])[:limit]:
        coords = feature.get("geometry", {}).get("coordinates", [])
        props = feature.get("properties", {})
        if len(coords) >= 2:
            results.append(
                {
                    "label": label_fn(props),
                    "lat": round(float(coords[1]), 6),
                    "lng": round(float(coords[0]), 6),
                }
            )
    return results


class ORSGeocoderAdapter:
    """OpenRouteService Pelias autocomplete geocoder."""

    def __init__(self, api_key: str) -> None:
        self.api_key = api_key

    def search(self, query: str, limit: int = 5) -> list[dict[str, Any]]:
        return _fetch_geojson_locations(
            ORS_GEOCODE_URL,
            params={"api_key": self.api_key, "text": query, "size": limit},
            limit=limit,
            label_fn=lambda props: str(
                props.get("label") or props.get("name") or query
            ),
        )


class PhotonGeocoderAdapter:
    """Zero-key OpenStreetMap Photon geocoder."""

    def search(self, query: str, limit: int = 5) -> list[dict[str, Any]]:
        return _fetch_geojson_locations(
            PHOTON_GEOCODE_URL,
            params={"q": query, "limit": limit, "lang": "en"},
            limit=limit,
            label_fn=_format_photon_label,
        )


class NominatimGeocoderAdapter:
    """Zero-key OpenStreetMap Nominatim geocoder (Render-friendly fallback)."""

    def search(self, query: str, limit: int = 5) -> list[dict[str, Any]]:
        try:
            with httpx.Client(
                timeout=10.0,
                headers={"User-Agent": USER_AGENT},
            ) as client:
                resp = client.get(
                    NOMINATIM_GEOCODE_URL,
                    params={"q": query, "format": "json", "limit": limit},
                )
        except httpx.TimeoutException as exc:
            raise UpstreamTimeoutError("Geocoding service timed out.") from exc
        except httpx.HTTPError as exc:
            raise UpstreamServiceError(f"Geocoding request failed: {exc}") from exc

        if resp.status_code >= 400:
            raise UpstreamServiceError(
                "Nominatim geocoding failed.",
                {"status_code": resp.status_code},
            )

        results: list[dict[str, Any]] = []
        for item in resp.json()[:limit]:
            results.append(
                {
                    "label": str(item.get("display_name") or query),
                    "lat": round(float(item["lat"]), 6),
                    "lng": round(float(item["lon"]), 6),
                }
            )
        return results


class OpenMeteoGeocoderAdapter:
    """Zero-key Open-Meteo city geocoder (last-resort fallback)."""

    def search(self, query: str, limit: int = 5) -> list[dict[str, Any]]:
        city_token = query.split(",")[0].strip()
        if len(city_token) < 2:
            return []
        try:
            with httpx.Client(
                timeout=10.0,
                headers={"User-Agent": USER_AGENT},
            ) as client:
                resp = client.get(
                    OPEN_METEO_GEOCODE_URL,
                    params={"name": city_token, "count": limit, "language": "en"},
                )
        except httpx.TimeoutException as exc:
            raise UpstreamTimeoutError("Geocoding service timed out.") from exc
        except httpx.HTTPError as exc:
            raise UpstreamServiceError(f"Geocoding request failed: {exc}") from exc

        if resp.status_code >= 400:
            raise UpstreamServiceError(
                "Open-Meteo geocoding failed.",
                {"status_code": resp.status_code},
            )

        results: list[dict[str, Any]] = []
        for item in resp.json().get("results", [])[:limit]:
            parts = [
                str(item[k]).strip()
                for k in ("name", "admin1", "country")
                if item.get(k)
            ]
            results.append(
                {
                    "label": ", ".join(parts) if parts else city_token,
                    "lat": round(float(item["latitude"]), 6),
                    "lng": round(float(item["longitude"]), 6),
                }
            )
        return results


class ResilientOpenGeocoder:
    """Tries Photon, then falls back cleanly to Nominatim and Open-Meteo Geocoding."""

    def __init__(self) -> None:
        self._adapters: list[GeocoderAdapter] = [
            PhotonGeocoderAdapter(),
            NominatimGeocoderAdapter(),
            OpenMeteoGeocoderAdapter(),
        ]

    def search(self, query: str, limit: int = 5) -> list[dict[str, Any]]:
        last_exc: ServiceError | None = None
        for adapter in self._adapters:
            try:
                results = adapter.search(query, limit=limit)
                if results:
                    return results
            except ServiceError as exc:
                last_exc = exc
                continue
        if last_exc is not None:
            raise last_exc
        return []


def get_geocoder_adapter() -> GeocoderAdapter:
    """Select configured geocoding provider."""
    if has_ors_api_key():
        return ORSGeocoderAdapter(settings.ORS_API_KEY)
    return ResilientOpenGeocoder()


def geocode_search(query: str, limit: int = 5) -> list[dict[str, Any]]:
    """Search locations with 30-minute LocMemCache caching."""
    normalized = " ".join(query.strip().lower().split())
    cache_key = f"geocode:v1:{normalized}:{limit}"
    cached = cache.get(cache_key)
    if cached is not None:
        return cached

    adapter = get_geocoder_adapter()
    results = adapter.search(query.strip(), limit=limit)
    cache.set(cache_key, results, timeout=GEOCODE_CACHE_TTL_SECONDS)
    return results


def resolve_location(location: str | dict[str, Any]) -> dict[str, Any]:
    """Resolve either a coordinate dict or plain-text place string."""
    if isinstance(location, dict):
        lat = float(location["lat"])
        lng = float(location["lng"])
        label = str(location.get("label") or f"{lat:.4f}, {lng:.4f}").strip()
        return {"label": label, "lat": lat, "lng": lng}

    query = str(location).strip()
    if len(query) < 2:
        raise LocationNotFoundError(f"Could not resolve location: {query!r}")

    matches = geocode_search(query, limit=1)
    if not matches:
        raise LocationNotFoundError(f"Could not resolve location: {query!r}")
    return matches[0]
