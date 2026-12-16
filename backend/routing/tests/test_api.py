"""API endpoint and service integration tests (mocked upstream calls)."""

from datetime import datetime, timedelta, timezone
from unittest.mock import patch

import pytest
from django.core.cache import cache
from django.test import Client

from routing.services.exceptions import (
    LocationNotFoundError,
    UpstreamServiceError,
    UpstreamTimeoutError,
)
from routing.services.geocoder import ResilientOpenGeocoder
from routing.services.router import RawRouteCandidate, _collect_with_detours
from routing.services.weather import (
    PointWeatherSeries,
    _parse_met_no_payload,
    _parse_single_point_payload,
    fetch_weather_for_points,
)


@pytest.fixture(autouse=True)
def _clear_cache() -> None:
    cache.clear()


def _make_series(
    start: datetime,
    hours: int = 120,
    wind: float = 15.0,
    rain: float = 0.0,
    snow: float = 0.0,
) -> PointWeatherSeries:
    return PointWeatherSeries(
        timestamps=[start + timedelta(hours=h) for h in range(hours)],
        wind_mph=[wind] * hours,
        rain_in_hr=[rain] * hours,
        snow_in_hr=[snow] * hours,
    )


def test_health_endpoint_returns_ok() -> None:
    """GET /api/health/ returns 200 OK with status payload."""
    client = Client()
    response = client.get("/api/health/")
    assert response.status_code == 200
    assert response.json() == {"status": "ok"}


def test_geocode_requires_min_two_chars() -> None:
    client = Client()
    resp = client.get("/api/geocode/?q=a")
    assert resp.status_code == 400
    body = resp.json()
    assert "error" in body
    assert "details" in body


def test_geocode_caches_results() -> None:
    client = Client()
    mock_results = [{"label": "Chicago, IL, USA", "lat": 41.8781, "lng": -87.6298}]
    with patch("routing.services.geocoder.get_geocoder_adapter") as mock_get_adapter:
        mock_get_adapter.return_value.search.return_value = mock_results
        resp1 = client.get("/api/geocode/?q=Chicago")
        resp2 = client.get("/api/geocode/?q=chicago")
        assert resp1.status_code == 200
        assert resp2.status_code == 200
        assert resp1.json() == {"results": mock_results}
        assert mock_get_adapter.return_value.search.call_count == 1


def test_weather_unit_conversion_cm_snow_and_kmh_wind() -> None:
    payload = {
        "hourly_units": {
            "time": "iso8601",
            "wind_speed_10m": "km/h",
            "rain": "mm",
            "snowfall": "cm",
        },
        "hourly": {
            "time": ["2026-12-15T14:00"],
            "wind_speed_10m": [100.0],
            "rain": [25.4],
            "snowfall": [2.54],
        },
    }
    series = _parse_single_point_payload(payload)
    assert series.wind_mph[0] == pytest.approx(62.14, abs=0.05)
    assert series.rain_in_hr[0] == pytest.approx(1.0, abs=0.01)
    assert series.snow_in_hr[0] == pytest.approx(1.0, abs=0.01)


def test_weather_deduplicates_nearby_coordinates() -> None:
    dep = datetime(2026, 12, 15, 14, 0, tzinfo=timezone.utc)
    seen_counts: list[int] = []

    def fake_chunk(_client, chunk):
        seen_counts.append(len(chunk))
        return [_make_series(dep, wind=12.0) for _ in chunk]

    coords = [
        (41.8781, -87.6298),
        (41.8790, -87.6310),  # rounds to same 0.01 deg bucket
        (39.7392, -104.9903),
    ]
    with patch("routing.services.weather._fetch_open_meteo_chunk", side_effect=fake_chunk):
        out = fetch_weather_for_points(coords)

    assert len(out) == 3
    assert seen_counts == [2]


def test_detour_fallback_collects_three_distinct_routes() -> None:
    origin = {"label": "Chicago, IL", "lat": 41.8781, "lng": -87.6298}
    destination = {"label": "Denver, CO", "lat": 39.7392, "lng": -104.9903}
    primary = [
        RawRouteCandidate(
            id="p1",
            name="via I-80",
            distance_miles=920.0,
            duration_minutes=820.0,
            coordinates=[[-87.6298, 41.8781], [-96.0, 41.3], [-104.9903, 39.7392]],
        )
    ]

    def fake_detour(label: str, via_pt: tuple[float, float]) -> list[RawRouteCandidate]:
        return [
            RawRouteCandidate(
                id=label,
                name="via I-80",  # Intentionally identical highway to test disambiguation
                distance_miles=990.0 if via_pt[1] > 40.8 else 1020.0,
                duration_minutes=880.0,
                coordinates=[[-87.6298, 41.8781], [via_pt[0], via_pt[1]], [-104.9903, 39.7392]],
            )
        ]

    routes = _collect_with_detours(origin, destination, primary, fake_detour)
    assert len(routes) == 3
    assert len({r.name for r in routes}) == 3


def test_analyze_routes_validation_errors() -> None:
    client = Client()
    resp = client.post(
        "/api/routes/analyze/",
        data={
            "origin": "Chicago, IL",
            "destination": "Denver, CO",
            "departure_time": "not-a-date",
            "load_weight_lbs": -100,
            "sample_interval_miles": 15,
        },
        content_type="application/json",
    )
    assert resp.status_code == 400
    data = resp.json()
    assert data["error"] == "Invalid request parameters."
    assert "departure_time" in data["details"]
    assert "load_weight_lbs" in data["details"]
    assert "sample_interval_miles" in data["details"]


def test_analyze_routes_handles_404_and_504_structured_errors() -> None:
    client = Client()
    payload = {
        "origin": "NowhereZZZ",
        "destination": "Denver, CO",
        "departure_time": "2026-12-15T14:00:00Z",
        "load_weight_lbs": 35000,
        "sample_interval_miles": 25,
    }
    with patch(
        "routing.services.analyze.resolve_location",
        side_effect=LocationNotFoundError("Could not resolve location."),
    ):
        resp_404 = client.post(
            "/api/routes/analyze/", data=payload, content_type="application/json"
        )
        assert resp_404.status_code == 404
        assert resp_404.json()["error"] == "Could not resolve location."

    with patch(
        "routing.services.analyze.resolve_location",
        side_effect=UpstreamTimeoutError("Upstream timed out."),
    ):
        resp_504 = client.post(
            "/api/routes/analyze/", data=payload, content_type="application/json"
        )
        assert resp_504.status_code == 504
        assert resp_504.json()["error"] == "Upstream timed out."


def test_analyze_routes_returns_3_ranked_routes_and_49_frame_heatmap() -> None:
    client = Client()
    dep = datetime(2026, 12, 15, 14, 0, tzinfo=timezone.utc)

    candidates = [
        RawRouteCandidate(
            id="route-1",
            name="Route 1 (via I-80 W)",
            distance_miles=920.0,
            duration_minutes=800.0,
            coordinates=[[-87.6298, 41.8781], [-95.9980, 41.2565], [-104.9903, 39.7392]],
        ),
        RawRouteCandidate(
            id="route-2",
            name="Route 2 (via I-70 W)",
            distance_miles=960.0,
            duration_minutes=860.0,
            coordinates=[[-87.6298, 41.8781], [-94.5786, 39.0997], [-104.9903, 39.7392]],
        ),
        RawRouteCandidate(
            id="route-3",
            name="Route 3 (via Southern Detour)",
            distance_miles=1010.0,
            duration_minutes=910.0,
            coordinates=[[-87.6298, 41.8781], [-97.3308, 37.6872], [-104.9903, 39.7392]],
        ),
    ]

    def fake_weather(coords):
        out = []
        for lat, lng in coords:
            if abs(lat - 41.2565) < 0.5 and abs(lng + 95.9980) < 1.0:
                out.append(_make_series(dep, wind=46.0))
            elif abs(lat - 39.0997) < 0.5 and abs(lng + 94.5786) < 1.0:
                out.append(_make_series(dep, wind=36.0))
            else:
                out.append(_make_series(dep, wind=15.0))
        return out

    with patch(
        "routing.services.analyze.fetch_candidate_routes",
        return_value=(candidates, []),
    ), patch(
        "routing.services.analyze.fetch_weather_for_points",
        side_effect=fake_weather,
    ):
        resp = client.post(
            "/api/routes/analyze/",
            data={
                "origin": {"label": "Chicago, IL", "lat": 41.8781, "lng": -87.6298},
                "destination": {"label": "Denver, CO", "lat": 39.7392, "lng": -104.9903},
                "departure_time": "2026-12-15T14:00:00Z",
                "load_weight_lbs": 42000,
                "sample_interval_miles": 25,
            },
            content_type="application/json",
        )

    assert resp.status_code == 200
    body = resp.json()

    assert body["recommended_route_id"] == "route-3"
    assert body["all_routes_no_travel"] is False
    assert len(body["routes"]) == 3
    assert [r["id"] for r in body["routes"]] == ["route-3", "route-2", "route-1"]
    assert body["routes"][0]["rank"] == 1
    assert body["routes"][0]["is_recommended"] is True
    assert body["routes"][2]["summary"]["no_travel_miles"] > 0

    heatmap = body["heatmap"]
    assert len(heatmap["timestamps"]) == 49
    assert 80 <= len(heatmap["points"]) <= 140
    pt0 = heatmap["points"][0]
    assert len(pt0["hourly_risk"]) == 49
    assert len(pt0["hourly_wind"]) == 49
    assert len(pt0["hourly_precip"]) == 49


def test_analyze_routes_simulate_storm_triggers_high_risk_and_load_rules() -> None:
    client = Client()
    candidates = [
        RawRouteCandidate(
            id="route-1",
            name="Route 1 (via Northern I-80)",
            distance_miles=920.0,
            duration_minutes=800.0,
            coordinates=[[-87.6298, 41.8781], [-95.9980, 41.4000], [-104.9903, 39.7392]],
        ),
        RawRouteCandidate(
            id="route-2",
            name="Route 2 (via Southern Detour)",
            distance_miles=1010.0,
            duration_minutes=910.0,
            coordinates=[[-87.6298, 41.8781], [-96.5000, 37.5000], [-104.9903, 39.7392]],
        ),
    ]

    with patch(
        "routing.services.analyze.fetch_candidate_routes",
        return_value=(candidates, []),
    ):
        resp = client.post(
            "/api/routes/analyze/",
            data={
                "origin": {"label": "Chicago, IL", "lat": 41.8781, "lng": -87.6298},
                "destination": {"label": "Denver, CO", "lat": 39.7392, "lng": -104.9903},
                "departure_time": "2026-12-16T12:00:00Z",
                "load_weight_lbs": 42000,
                "sample_interval_miles": 25,
                "simulate_storm": True,
            },
            content_type="application/json",
        )

    assert resp.status_code == 200
    body = resp.json()
    assert body["recommended_route_id"] == "route-2"
    assert any("Storm Demo" in w for w in body["meta"]["warnings"])
    northern = next(r for r in body["routes"] if r["id"] == "route-1")
    assert northern["summary"]["no_travel_miles"] > 0 or northern["summary"]["severe_miles"] > 0
    assert any(max(pt["hourly_risk"]) >= 4 for pt in body["heatmap"]["points"])


def test_resilient_geocoder_falls_back_when_photon_fails() -> None:
    geocoder = ResilientOpenGeocoder()
    fallback_hit = [{"label": "Chicago, Illinois, United States", "lat": 41.8756, "lng": -87.6244}]
    with patch.object(
        geocoder._adapters[0],
        "search",
        side_effect=UpstreamServiceError("Connection refused"),
    ), patch.object(
        geocoder._adapters[1],
        "search",
        return_value=fallback_hit,
    ):
        results = geocoder.search("Chicago, IL", limit=5)
    assert results == fallback_hit


def test_weather_falls_back_to_met_no_on_open_meteo_429() -> None:
    dep = datetime(2026, 12, 16, 12, 0, tzinfo=timezone.utc)
    met_sample = {
        "properties": {
            "timeseries": [
                {
                    "time": "2026-12-16T12:00:00Z",
                    "data": {
                        "instant": {"details": {"wind_speed": 10.0, "air_temperature": -2.0}},
                        "next_1_hours": {
                            "summary": {"symbol_code": "snow"},
                            "details": {"precipitation_amount": 25.4},
                        },
                    },
                }
            ]
        }
    }
    parsed = _parse_met_no_payload(met_sample)
    assert parsed.wind_mph[0] == pytest.approx(22.37, abs=0.05)
    assert parsed.snow_in_hr[0] == pytest.approx(1.0, abs=0.01)
    assert parsed.rain_in_hr[0] == 0.0

    with patch(
        "routing.services.weather._fetch_open_meteo_chunk",
        side_effect=UpstreamServiceError("429 daily limit exceeded"),
    ), patch(
        "routing.services.weather._fetch_met_no_fallback",
        return_value=[_make_series(dep, wind=18.0)],
    ) as mock_met:
        out = fetch_weather_for_points([(41.8781, -87.6298)])
    assert len(out) == 1
    assert out[0].wind_mph[0] == 18.0
    assert mock_met.call_count == 1
