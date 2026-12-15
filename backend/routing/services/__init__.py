"""External service adapters and shared helpers for Spotter routing."""

from django.conf import settings


def has_ors_api_key() -> bool:
    """Return True when a non-placeholder OpenRouteService API key is configured."""
    key = getattr(settings, "ORS_API_KEY", "") or ""
    stripped = key.strip()
    return bool(stripped) and "your_openrouteservice_api_key" not in stripped
