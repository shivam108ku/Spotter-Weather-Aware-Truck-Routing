"""Geocoding adapter with OpenRouteService primary and Photon OSM fallback."""

from typing import Any, Callable, Protocol

import httpx
from django.conf import settings
from django.core.cache import cache

from routing.services import has_ors_api_key
from routing.services.exceptions import (
    LocationNotFoundError,
    UpstreamServiceError,
    UpstreamTimeoutError,
)

GEOCODE_CACHE_TTL_SECONDS = 1800  # 30 minutes
ORS_GEOCODE_URL = "https://api.openrouteservice.org/geocode/autocomplete"
PHOTON_GEOCODE_URL = "https://photon.komoot.io/api/"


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
            headers={"User-Agent": "SpotterTruckRouting/1.0"},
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
    """Zero-key OpenStreetMap Photon geocoder fallback."""

    def search(self, query: str, limit: int = 5) -> list[dict[str, Any]]:
        return _fetch_geojson_locations(
            PHOTON_GEOCODE_URL,
            params={"q": query, "limit": limit, "lang": "en"},
            limit=limit,
            label_fn=_format_photon_label,
        )


def get_geocoder_adapter() -> GeocoderAdapter:
    """Select configured geocoding provider."""
    if has_ors_api_key():
        return ORSGeocoderAdapter(settings.ORS_API_KEY)
    return PhotonGeocoderAdapter()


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
