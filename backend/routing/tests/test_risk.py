"""Unit tests for pure risk classification and load escalation rules."""

import pytest

from routing.engine.risk import (
    RISK_SCORES,
    classify_checkpoint,
    classify_rain,
    classify_snow,
    classify_wind,
)


class TestRiskScores:
    def test_risk_score_constants(self) -> None:
        assert RISK_SCORES == {
            "LOW": 1,
            "MODERATE": 2,
            "HIGH": 3,
            "SEVERE": 4,
            "NO_TRAVEL": 5,
        }


class TestWindThresholds:
    @pytest.mark.parametrize(
        ("wind_mph", "expected"),
        [
            (0.0, "LOW"),
            (24.99, "LOW"),
            (25.0, "MODERATE"),
            (34.99, "MODERATE"),
            (35.0, "HIGH"),
            (44.99, "HIGH"),
            (45.0, "SEVERE"),
            (54.99, "SEVERE"),
            (55.0, "NO_TRAVEL"),
            (72.5, "NO_TRAVEL"),
        ],
    )
    def test_wind_continuous_boundaries(self, wind_mph: float, expected: str) -> None:
        assert classify_wind(wind_mph) == expected


class TestRainThresholds:
    @pytest.mark.parametrize(
        ("rain_in_hr", "expected"),
        [
            (0.0, "LOW"),
            (0.09, "LOW"),
            (0.10, "MODERATE"),
            (0.25, "MODERATE"),
            (0.26, "HIGH"),
            (0.50, "HIGH"),
            (0.51, "SEVERE"),
            (1.00, "SEVERE"),
            (1.01, "NO_TRAVEL"),
        ],
    )
    def test_rain_continuous_boundaries(
        self, rain_in_hr: float, expected: str
    ) -> None:
        assert classify_rain(rain_in_hr) == expected


class TestSnowThresholds:
    @pytest.mark.parametrize(
        ("snow_in_hr", "expected"),
        [
            (0.0, "LOW"),
            (0.49, "LOW"),
            (0.50, "MODERATE"),
            (1.00, "MODERATE"),
            (1.01, "HIGH"),
            (2.00, "HIGH"),
            (2.01, "SEVERE"),
            (3.00, "SEVERE"),
            (3.01, "NO_TRAVEL"),
        ],
    )
    def test_snow_continuous_boundaries(
        self, snow_in_hr: float, expected: str
    ) -> None:
        assert classify_snow(snow_in_hr) == expected


class TestLoadEscalationAndAggregation:
    def test_45_mph_load_30000_vs_30001(self) -> None:
        at_limit = classify_checkpoint(
            wind_mph=45.0, rain_in_hr=0.0, snow_in_hr=0.0, load_weight_lbs=30000
        )
        assert at_limit.risk_level == "SEVERE"
        assert at_limit.risk_score == 4

        over_limit = classify_checkpoint(
            wind_mph=45.0, rain_in_hr=0.0, snow_in_hr=0.0, load_weight_lbs=30001
        )
        assert over_limit.risk_level == "NO_TRAVEL"
        assert over_limit.risk_score == 5
        assert any("Load 30,001 lb" in r and "NO_TRAVEL" in r for r in over_limit.triggered_rules)

    def test_35_mph_load_40000_vs_40001(self) -> None:
        at_limit = classify_checkpoint(
            wind_mph=35.0, rain_in_hr=0.0, snow_in_hr=0.0, load_weight_lbs=40000
        )
        assert at_limit.risk_level == "HIGH"
        assert at_limit.risk_score == 3

        over_limit = classify_checkpoint(
            wind_mph=35.0, rain_in_hr=0.0, snow_in_hr=0.0, load_weight_lbs=40001
        )
        assert over_limit.risk_level == "SEVERE"
        assert over_limit.risk_score == 4
        assert any("Load 40,001 lb" in r and "SEVERE" in r for r in over_limit.triggered_rules)

    def test_55_mph_at_zero_load_is_no_travel(self) -> None:
        result = classify_checkpoint(
            wind_mph=55.0, rain_in_hr=0.0, snow_in_hr=0.0, load_weight_lbs=0
        )
        assert result.risk_level == "NO_TRAVEL"
        assert result.risk_score == 5
        assert len(result.triggered_rules) >= 1

    def test_multi_hazard_precedence_calm_wind_heavy_snow(self) -> None:
        result = classify_checkpoint(
            wind_mph=10.0, rain_in_hr=0.20, snow_in_hr=2.5, load_weight_lbs=45000
        )
        assert result.risk_level == "SEVERE"
        assert result.risk_score == 4
        assert len(result.triggered_rules) == 2
        assert any("Rain" in r and "MODERATE" in r for r in result.triggered_rules)
        assert any("Snow" in r and "SEVERE" in r for r in result.triggered_rules)

    def test_all_low_returns_empty_triggered_rules(self) -> None:
        result = classify_checkpoint(
            wind_mph=12.0, rain_in_hr=0.05, snow_in_hr=0.1, load_weight_lbs=45000
        )
        assert result.risk_level == "LOW"
        assert result.risk_score == 1
        assert result.triggered_rules == []
