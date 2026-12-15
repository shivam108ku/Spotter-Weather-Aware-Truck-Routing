"""Unit tests for Haversine geometry, checkpoint sampling, and corridor grid."""

from datetime import datetime, timezone

import pytest

from routing.engine.geometry import (
    build_corridor_grid,
    haversine_miles,
    polyline_length_miles,
    sample_route_checkpoints,
)


class TestHaversineAndPolyline:
    def test_haversine_same_point_is_zero(self) -> None:
        assert haversine_miles(41.8781, -87.6298, 41.8781, -87.6298) == 0.0

    def test_haversine_chicago_to_denver_sanity(self) -> None:
        dist = haversine_miles(41.8781, -87.6298, 39.7392, -104.9903)
        assert 910.0 <= dist <= 930.0

    def test_polyline_length_sums_segments(self) -> None:
        coords = [
            [-87.6298, 41.8781],
            [-95.9980, 41.2565],  # Omaha
            [-104.9903, 39.7392],  # Denver
        ]
        d1 = haversine_miles(41.8781, -87.6298, 41.2565, -95.9980)
        d2 = haversine_miles(41.2565, -95.9980, 39.7392, -104.9903)
        assert polyline_length_miles(coords) == pytest.approx(d1 + d2, rel=1e-6)


class TestCheckpointSampling:
    @pytest.mark.parametrize("step_miles", [10, 25, 50])
    def test_segment_miles_sum_matches_total_distance(self, step_miles: int) -> None:
        coords = [
            [-87.6298, 41.8781],
            [-93.6250, 41.5868],  # Des Moines
            [-95.9980, 41.2565],  # Omaha
            [-104.9903, 39.7392],  # Denver
        ]
        total_miles = polyline_length_miles(coords)
        departure = datetime(2026, 12, 15, 14, 0, tzinfo=timezone.utc)
        checkpoints = sample_route_checkpoints(
            coords_lng_lat=coords,
            sample_interval_miles=step_miles,
            total_duration_minutes=900.0,
            departure_time=departure,
        )

        assert len(checkpoints) >= 2
        assert checkpoints[0].mile_marker == 0.0
        assert checkpoints[0].eta == departure
        assert checkpoints[-1].mile_marker == pytest.approx(total_miles, abs=1e-4)
        assert checkpoints[-1].eta == datetime(2026, 12, 16, 5, 0, tzinfo=timezone.utc)
        assert sum(cp.segment_miles for cp in checkpoints) == pytest.approx(
            total_miles, abs=1e-3
        )

    def test_first_checkpoint_segment_miles_is_half_step(self) -> None:
        coords = [
            [-87.6298, 41.8781],
            [-95.9980, 41.2565],
        ]
        departure = datetime(2026, 12, 15, 14, 0, tzinfo=timezone.utc)
        checkpoints = sample_route_checkpoints(
            coords_lng_lat=coords,
            sample_interval_miles=25,
            total_duration_minutes=400.0,
            departure_time=departure,
        )
        assert checkpoints[0].mile_marker == 0.0
        assert checkpoints[1].mile_marker == 25.0
        assert checkpoints[0].segment_miles == pytest.approx(12.5, abs=1e-4)

    def test_segment_durations_used_when_provided(self) -> None:
        # Two segments of equal distance, but second segment takes 3x as long
        coords = [
            [-90.0, 40.0],
            [-89.0, 40.0],
            [-88.0, 40.0],
        ]
        seg1_miles = haversine_miles(40.0, -90.0, 40.0, -89.0)
        seg2_miles = haversine_miles(40.0, -89.0, 40.0, -88.0)
        total_miles = seg1_miles + seg2_miles
        departure = datetime(2026, 12, 15, 10, 0, tzinfo=timezone.utc)

        checkpoints = sample_route_checkpoints(
            coords_lng_lat=coords,
            sample_interval_miles=50,
            total_duration_minutes=200.0,
            departure_time=departure,
            segment_durations_minutes=[50.0, 150.0],
        )
        assert checkpoints[0].eta == departure
        assert checkpoints[-1].mile_marker == pytest.approx(total_miles, abs=1e-4)
        assert checkpoints[-1].eta == datetime(2026, 12, 15, 13, 20, tzinfo=timezone.utc)
        # Midpoint checkpoint (near seg1_miles) should be closer to +50m than +100m
        mid = min(checkpoints, key=lambda c: abs(c.mile_marker - seg1_miles))
        elapsed = (mid.eta - departure).total_seconds() / 60.0
        expected_elapsed = 50.0 * (mid.mile_marker / seg1_miles) if mid.mile_marker <= seg1_miles else 50.0 + 150.0 * ((mid.mile_marker - seg1_miles) / seg2_miles)
        assert elapsed == pytest.approx(expected_elapsed, abs=0.5)


class TestCorridorGrid:
    def test_corridor_grid_point_count_within_80_to_140(self) -> None:
        route_a = [
            [-87.6298, 41.8781],  # Chicago
            [-93.6250, 41.5868],  # Des Moines
            [-95.9980, 41.2565],  # Omaha
            [-104.9903, 39.7392],  # Denver
        ]
        route_b = [
            [-87.6298, 41.8781],
            [-90.1994, 38.6270],  # St. Louis
            [-94.5786, 39.0997],  # Kansas City
            [-104.9903, 39.7392],
        ]
        points = build_corridor_grid([route_a, route_b])
        assert 80 <= len(points) <= 140
        for lat, lng in points:
            assert 37.5 <= lat <= 43.0
            assert -106.0 <= lng <= -86.5

    def test_corridor_grid_medium_route_also_within_80_to_140(self) -> None:
        short_route = [
            [-122.3321, 47.6062],  # Seattle
            [-120.5478, 46.6021],  # Yakima
            [-117.4260, 47.6588],  # Spokane
        ]
        points = build_corridor_grid([short_route])
        assert 80 <= len(points) <= 140
