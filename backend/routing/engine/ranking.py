"""Pure route summary aggregation and deterministic recommendation ranking."""

import copy
from dataclasses import dataclass
from typing import Any, Sequence

from routing.engine.risk import RISK_SCORES, SCORE_TO_RISK_LEVEL


@dataclass(frozen=True)
class RouteRiskSummary:
    """Distance-weighted risk summary for a single candidate route."""

    no_travel_miles: float
    severe_miles: float
    high_miles: float
    moderate_miles: float
    low_miles: float
    avg_risk_score: float
    max_risk_level: str
    checkpoint_count: int


@dataclass(frozen=True)
class RankingResult:
    """Sorted routes plus recommendation metadata."""

    routes: list[Any]
    recommended_route_id: str
    recommendation_reason: str
    all_routes_no_travel: bool


def summarize_route_risk(
    checkpoints: Sequence[Any],
    total_distance_miles: float,
) -> RouteRiskSummary:
    """Aggregate checkpoint segment distances and compute weighted average risk."""
    miles_by_level: dict[str, float] = {level: 0.0 for level in RISK_SCORES}
    weighted_score_sum = 0.0
    max_score = 1

    for cp in checkpoints:
        seg_miles = float(cp.segment_miles)
        level = str(cp.risk_level)
        score = int(cp.risk_score)
        miles_by_level[level] = miles_by_level.get(level, 0.0) + seg_miles
        weighted_score_sum += score * seg_miles
        if score > max_score:
            max_score = score

    if total_distance_miles > 0.0:
        avg_score = weighted_score_sum / total_distance_miles
    elif checkpoints:
        avg_score = sum(int(cp.risk_score) for cp in checkpoints) / len(checkpoints)
    else:
        avg_score = 1.0

    return RouteRiskSummary(
        no_travel_miles=round(miles_by_level["NO_TRAVEL"], 2),
        severe_miles=round(miles_by_level["SEVERE"], 2),
        high_miles=round(miles_by_level["HIGH"], 2),
        moderate_miles=round(miles_by_level["MODERATE"], 2),
        low_miles=round(miles_by_level["LOW"], 2),
        avg_risk_score=round(avg_score, 4),
        max_risk_level=SCORE_TO_RISK_LEVEL[max_score],
        checkpoint_count=len(checkpoints),
    )


def route_sort_key(route: Any) -> tuple[float, float, float, float, float]:
    """Exact 5-tier priority sort key from SPEC Section 4.6."""
    summary = route.summary
    return (
        round(float(summary.no_travel_miles), 2),
        round(float(summary.severe_miles), 2),
        round(float(summary.high_miles), 2),
        round(float(summary.avg_risk_score), 4),
        round(float(route.duration_minutes), 2),
    )


def _build_recommendation_reason(winner: Any, runner_up: Any | None) -> str:
    """Explain the decisive ranking criterion between the top two routes."""
    w = winner.summary
    if runner_up is None:
        return (
            f"Only available route (avg risk {w.avg_risk_score:.2f}, "
            f"{winner.duration_minutes:.0f} min)."
        )

    r = runner_up.summary
    if round(w.no_travel_miles, 2) < round(r.no_travel_miles, 2):
        return (
            f"Recommended: {w.no_travel_miles:.1f} No-Travel miles "
            f"(vs. {r.no_travel_miles:.1f} mi on {runner_up.name}) "
            f"and avg risk {w.avg_risk_score:.2f}."
        )
    if round(w.severe_miles, 2) < round(r.severe_miles, 2):
        return (
            f"Recommended: {w.severe_miles:.1f} Severe miles "
            f"(vs. {r.severe_miles:.1f} mi on {runner_up.name}) "
            f"and avg risk {w.avg_risk_score:.2f}."
        )
    if round(w.high_miles, 2) < round(r.high_miles, 2):
        return (
            f"Recommended: {w.high_miles:.1f} High-risk miles "
            f"(vs. {r.high_miles:.1f} mi on {runner_up.name}) "
            f"and avg risk {w.avg_risk_score:.2f}."
        )
    if round(w.avg_risk_score, 4) < round(r.avg_risk_score, 4):
        return (
            f"Recommended: lowest average risk ({w.avg_risk_score:.2f} "
            f"vs. {r.avg_risk_score:.2f} on {runner_up.name})."
        )
    if round(winner.duration_minutes, 2) < round(runner_up.duration_minutes, 2):
        return (
            f"Recommended: shortest travel time ({winner.duration_minutes:.0f} min "
            f"vs. {runner_up.duration_minutes:.0f} min on {runner_up.name}) "
            f"with equal risk ({w.avg_risk_score:.2f})."
        )
    return (
        f"Recommended: tied for safest weather risk (avg {w.avg_risk_score:.2f}) "
        f"and travel time ({winner.duration_minutes:.0f} min)."
    )


def rank_routes(routes: Sequence[Any]) -> RankingResult:
    """Sort routes ascending by weather risk priority tuple and annotate ranks."""
    if not routes:
        return RankingResult(
            routes=[],
            recommended_route_id="",
            recommendation_reason="No candidate routes available.",
            all_routes_no_travel=False,
        )

    ordered = sorted(routes, key=route_sort_key)
    annotated: list[Any] = []
    for idx, route in enumerate(ordered, start=1):
        cloned = copy.copy(route)
        setattr(cloned, "rank", idx)
        setattr(cloned, "is_recommended", idx == 1)
        annotated.append(cloned)

    winner = annotated[0]
    runner_up = annotated[1] if len(annotated) > 1 else None
    all_no_travel = all(r.summary.no_travel_miles > 0 for r in annotated)

    return RankingResult(
        routes=annotated,
        recommended_route_id=winner.id,
        recommendation_reason=_build_recommendation_reason(winner, runner_up),
        all_routes_no_travel=all_no_travel,
    )
