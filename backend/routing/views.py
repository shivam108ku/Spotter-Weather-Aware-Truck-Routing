"""Thin DRF API views for Spotter weather-aware truck routing."""

from rest_framework import status
from rest_framework.request import Request
from rest_framework.response import Response
from rest_framework.views import APIView

from routing.serializers import RouteAnalyzeRequestSerializer
from routing.services.analyze import analyze_trip
from routing.services.exceptions import ServiceError
from routing.services.geocoder import geocode_search


class HealthView(APIView):
    """Lightweight health check endpoint."""

    def get(self, request: Request) -> Response:
        return Response({"status": "ok"}, status=status.HTTP_200_OK)


class GeocodeView(APIView):
    """Location autocomplete endpoint proxied through Django."""

    def get(self, request: Request) -> Response:
        query = str(request.query_params.get("q") or "").strip()
        if len(query) < 2:
            return Response(
                {
                    "error": "Query parameter 'q' must be at least 2 characters.",
                    "details": {"q": "Minimum length is 2 characters."},
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        try:
            results = geocode_search(query, limit=5)
        except ServiceError as exc:
            return Response(
                {"error": exc.message, "details": exc.details},
                status=exc.status_code,
            )

        return Response({"results": results}, status=status.HTTP_200_OK)


class AnalyzeRoutesView(APIView):
    """Analyze up to 3 routes for weather risk, load rules, and 0-48h heatmap."""

    def post(self, request: Request) -> Response:
        serializer = RouteAnalyzeRequestSerializer(data=request.data)
        if not serializer.is_valid():
            return Response(
                {
                    "error": "Invalid request parameters.",
                    "details": serializer.errors,
                },
                status=status.HTTP_400_BAD_REQUEST,
            )

        validated = serializer.validated_data
        try:
            payload = analyze_trip(
                origin_input=validated["origin"],
                destination_input=validated["destination"],
                departure_time=validated["departure_time"],
                load_weight_lbs=float(validated["load_weight_lbs"]),
                sample_interval_miles=int(validated["sample_interval_miles"]),
                simulate_storm=bool(validated.get("simulate_storm", False)),
            )
        except ServiceError as exc:
            return Response(
                {"error": exc.message, "details": exc.details},
                status=exc.status_code,
            )

        return Response(payload, status=status.HTTP_200_OK)
