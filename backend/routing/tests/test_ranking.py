"""Unit tests for segment summary aggregation and route ranking."""

from dataclasses import dataclass

from routing.engine.ranking import rank_routes, summarize_route_risk


@dataclass
class _DummyCheckpoint:
    segment_miles: float
    risk_level: str
    risk_score: int


@dataclass
class _DummyRoute:
    id: str
    name: str
    distance_miles: float
    duration_minutes: float
    summary: object


def _make_summary(
    *,
    no_travel: float = 0.0,
    severe: float = 0.0,
    high: float = 0.0,
    moderate: float = 0.0,
    low: float = 100.0,
    avg_risk: float = 1.0,
    max_level: str = "LOW",
    checkpoint_count: int = 5,
):
    from routing.engine.ranking import RouteRiskSummary

    return RouteRiskSummary(
        no_travel_miles=no_travel,
        severe_miles=severe,
        high_miles=high,
        moderate_miles=moderate,
        low_miles=low,
        avg_risk_score=avg_risk,
        max_risk_level=max_level,
        checkpoint_count=checkpoint_count,
    )


class TestSummarizeRouteRisk:
    def test_distance_weighted_aggregation(self) -> None:
        checkpoints = [
            _DummyCheckpoint(segment_miles=50.0, risk_level="LOW", risk_score=1),
            _DummyCheckpoint(segment_miles=25.0, risk_level="MODERATE", risk_score=2),
            _DummyCheckpoint(segment_miles=25.0, risk_level="HIGH", risk_score=3),
        ]
        summary = summarize_route_risk(checkpoints, total_distance_miles=100.0)
        assert summary.low_miles == 50.0
        assert summary.moderate_miles == 25.0
        assert summary.high_miles == 25.0
        assert summary.severe_miles == 0.0
        assert summary.no_travel_miles == 0.0
        # (50*1 + 25*2 + 25*3) / 100 = 175 / 100 = 1.75
        assert summary.avg_risk_score == 1.75
        assert summary.max_risk_level == "HIGH"
        assert summary.checkpoint_count == 3


class TestRouteRankingTieBreakers:
    def test_tier_0_no_travel_miles_wins_over_everything(self) -> None:
        r1 = _DummyRoute(
            id="r1",
            name="Route 1",
            distance_miles=100,
            duration_minutes=90,
            summary=_make_summary(no_travel=10.0, low=90.0, avg_risk=1.4, max_level="NO_TRAVEL"),
        )
        r2 = _DummyRoute(
            id="r2",
            name="Route 2",
            distance_miles=140,
            duration_minutes=150,
            summary=_make_summary(no_travel=0.0, severe=40.0, low=100.0, avg_risk=1.86, max_level="SEVERE"),
        )
        result = rank_routes([r1, r2])
        assert result.recommended_route_id == "r2"
        assert result.all_routes_no_travel is False
        assert [r.id for r in result.routes] == ["r2", "r1"]
        assert result.routes[0].rank == 1
        assert result.routes[0].is_recommended is True
        assert result.routes[1].rank == 2
        assert result.routes[1].is_recommended is False

    def test_tier_1_severe_miles_breaks_tie(self) -> None:
        r1 = _DummyRoute(
            id="r1",
            name="Route 1",
            distance_miles=200,
            duration_minutes=180,
            summary=_make_summary(severe=50.0, low=150.0, avg_risk=1.75, max_level="SEVERE"),
        )
        r2 = _DummyRoute(
            id="r2",
            name="Route 2",
            distance_miles=220,
            duration_minutes=210,
            summary=_make_summary(severe=0.0, high=80.0, low=140.0, avg_risk=1.73, max_level="HIGH"),
        )
        result = rank_routes([r1, r2])
        assert result.recommended_route_id == "r2"
        assert "Severe" in result.recommendation_reason

    def test_tier_2_high_miles_breaks_tie(self) -> None:
        r1 = _DummyRoute(
            id="r1",
            name="Route 1",
            distance_miles=200,
            duration_minutes=180,
            summary=_make_summary(severe=0.0, high=50.0, low=150.0, avg_risk=1.50, max_level="HIGH"),
        )
        r2 = _DummyRoute(
            id="r2",
            name="Route 2",
            distance_miles=200,
            duration_minutes=200,
            summary=_make_summary(severe=0.0, high=25.0, moderate=100.0, low=75.0, avg_risk=1.75, max_level="HIGH"),
        )
        result = rank_routes([r1, r2])
        assert result.recommended_route_id == "r2"
        assert "High" in result.recommendation_reason

    def test_tier_3_avg_risk_score_breaks_tie(self) -> None:
        r1 = _DummyRoute(
            id="r1",
            name="Route 1",
            distance_miles=200,
            duration_minutes=180,
            summary=_make_summary(moderate=80.0, low=120.0, avg_risk=1.40, max_level="MODERATE"),
        )
        r2 = _DummyRoute(
            id="r2",
            name="Route 2",
            distance_miles=200,
            duration_minutes=210,
            summary=_make_summary(moderate=40.0, low=160.0, avg_risk=1.20, max_level="MODERATE"),
        )
        result = rank_routes([r1, r2])
        assert result.recommended_route_id == "r2"
        assert "average risk" in result.recommendation_reason.lower()

    def test_tier_4_duration_minutes_breaks_tie(self) -> None:
        r1 = _DummyRoute(
            id="r1",
            name="Route 1",
            distance_miles=200,
            duration_minutes=210.0,
            summary=_make_summary(moderate=40.0, low=160.0, avg_risk=1.20, max_level="MODERATE"),
        )
        r2 = _DummyRoute(
            id="r2",
            name="Route 2",
            distance_miles=190,
            duration_minutes=175.0,
            summary=_make_summary(moderate=40.0, low=160.0, avg_risk=1.20, max_level="MODERATE"),
        )
        result = rank_routes([r1, r2])
        assert result.recommended_route_id == "r2"
        assert "travel time" in result.recommendation_reason.lower()

    def test_all_routes_no_travel_flag(self) -> None:
        r1 = _DummyRoute(
            id="r1",
            name="Route 1",
            distance_miles=100,
            duration_minutes=100,
            summary=_make_summary(no_travel=30.0, low=70.0, avg_risk=2.2, max_level="NO_TRAVEL"),
        )
        r2 = _DummyRoute(
            id="r2",
            name="Route 2",
            distance_miles=110,
            duration_minutes=120,
            summary=_make_summary(no_travel=10.0, low=100.0, avg_risk=1.36, max_level="NO_TRAVEL"),
        )
        result = rank_routes([r1, r2])
        assert result.all_routes_no_travel is True
        assert result.recommended_route_id == "r2"
