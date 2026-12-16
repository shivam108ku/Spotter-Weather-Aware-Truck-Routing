"""DRF serializers for request validation in Spotter routing API."""

from typing import Any

from rest_framework import serializers


class LocationField(serializers.Field):
    """Accepts either a {label?, lat, lng} dict or a non-empty place-name string."""

    def to_internal_value(self, data: Any) -> str | dict[str, Any]:
        if isinstance(data, str):
            text = data.strip()
            if len(text) < 2:
                raise serializers.ValidationError(
                    "Location string must be at least 2 characters."
                )
            return text

        if isinstance(data, dict):
            if "lat" not in data or "lng" not in data:
                raise serializers.ValidationError(
                    "Location object must include 'lat' and 'lng'."
                )
            try:
                lat = float(data["lat"])
                lng = float(data["lng"])
            except (TypeError, ValueError) as exc:
                raise serializers.ValidationError(
                    "'lat' and 'lng' must be valid numbers."
                ) from exc

            if not (-90.0 <= lat <= 90.0):
                raise serializers.ValidationError("'lat' must be between -90 and 90.")
            if not (-180.0 <= lng <= 180.0):
                raise serializers.ValidationError("'lng' must be between -180 and 180.")

            label = str(data.get("label") or f"{lat:.4f}, {lng:.4f}").strip()
            return {"label": label, "lat": lat, "lng": lng}

        raise serializers.ValidationError(
            "Location must be a place string or an object with 'lat' and 'lng'."
        )

    def to_representation(self, value: Any) -> Any:
        return value


class RouteAnalyzeRequestSerializer(serializers.Serializer):
    """Validates POST /api/routes/analyze/ payloads."""

    origin = LocationField()
    destination = LocationField()
    departure_time = serializers.DateTimeField()
    load_weight_lbs = serializers.FloatField(min_value=0.0, max_value=200000.0)
    sample_interval_miles = serializers.ChoiceField(choices=[10, 25, 50], default=25)
    simulate_storm = serializers.BooleanField(default=False, required=False)
