"""Pure, deterministic weather risk and truck load-weight classification."""

from dataclasses import dataclass

RISK_SCORES: dict[str, int] = {
    "LOW": 1,
    "MODERATE": 2,
    "HIGH": 3,
    "SEVERE": 4,
    "NO_TRAVEL": 5,
}

SCORE_TO_RISK_LEVEL: dict[int, str] = {v: k for k, v in RISK_SCORES.items()}


@dataclass(frozen=True)
class RiskClassification:
    """Result of evaluating all weather and load rules for a point."""

    risk_level: str
    risk_score: int
    triggered_rules: list[str]


def classify_wind(wind_mph: float) -> str:
    """Classify wind speed (mph) using continuous intervals."""
    w = max(0.0, float(wind_mph))
    if w >= 55.0:
        return "NO_TRAVEL"
    if w >= 45.0:
        return "SEVERE"
    if w >= 35.0:
        return "HIGH"
    if w >= 25.0:
        return "MODERATE"
    return "LOW"


def classify_rain(rain_in_hr: float) -> str:
    """Classify rainfall rate (in/hr) using continuous intervals."""
    r = max(0.0, float(rain_in_hr))
    if r > 1.00:
        return "NO_TRAVEL"
    if r > 0.50:
        return "SEVERE"
    if r > 0.25:
        return "HIGH"
    if r >= 0.10:
        return "MODERATE"
    return "LOW"


def classify_snow(snow_in_hr: float) -> str:
    """Classify snowfall rate (in/hr) using continuous intervals."""
    s = max(0.0, float(snow_in_hr))
    if s > 3.00:
        return "NO_TRAVEL"
    if s > 2.00:
        return "SEVERE"
    if s > 1.00:
        return "HIGH"
    if s >= 0.50:
        return "MODERATE"
    return "LOW"


def classify_checkpoint(
    wind_mph: float,
    rain_in_hr: float,
    snow_in_hr: float,
    load_weight_lbs: float,
) -> RiskClassification:
    """Aggregate wind, rain, snow, and load-escalation rules by maximum severity."""
    w = max(0.0, float(wind_mph))
    r = max(0.0, float(rain_in_hr))
    s = max(0.0, float(snow_in_hr))
    load = max(0.0, float(load_weight_lbs))

    wind_level = classify_wind(w)
    rain_level = classify_rain(r)
    snow_level = classify_snow(s)

    triggered_rules: list[str] = []
    candidate_levels = [wind_level, rain_level, snow_level]

    if wind_level != "LOW":
        triggered_rules.append(f"Wind {w:.1f} mph -> {wind_level}")
    if rain_level != "LOW":
        triggered_rules.append(f"Rain {r:.2f} in/hr -> {rain_level}")
    if snow_level != "LOW":
        triggered_rules.append(f"Snow {s:.2f} in/hr -> {snow_level}")

    # Load-weight wind escalation rules (SPEC Section 4.3)
    if 45.0 <= w < 55.0 and load > 30000.0:
        candidate_levels.append("NO_TRAVEL")
        triggered_rules.append(
            f"Wind {w:.1f} mph + Load {load:,.0f} lb -> NO_TRAVEL"
        )
    elif 35.0 <= w < 45.0 and load > 40000.0:
        candidate_levels.append("SEVERE")
        triggered_rules.append(
            f"Wind {w:.1f} mph + Load {load:,.0f} lb -> SEVERE"
        )

    max_score = max(RISK_SCORES[level] for level in candidate_levels)
    return RiskClassification(
        risk_level=SCORE_TO_RISK_LEVEL[max_score],
        risk_score=max_score,
        triggered_rules=triggered_rules,
    )
