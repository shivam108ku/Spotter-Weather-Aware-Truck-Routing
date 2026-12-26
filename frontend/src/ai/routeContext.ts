import type { RouteAnalyzeResponse, RouteOption } from "../types/routing";

const MAX_CHECKPOINTS_IN_CONTEXT = 8;

function formatRouteSummary(route: RouteOption, isSelected: boolean): string {
  const tags: string[] = [];
  if (route.is_recommended) tags.push("RECOMMENDED");
  if (isSelected) tags.push("CURRENTLY SELECTED");
  const suffix = tags.length > 0 ? ` [${tags.join(", ")}]` : "";

  const s = route.summary;
  const lines = [
    `Route #${route.rank}: ${route.name}${suffix}`,
    `  - Distance: ${route.distance_miles.toFixed(1)} mi | Duration: ${Math.round(
      route.duration_minutes
    )} min | ETA: ${route.eta}`,
    `  - Max Risk: ${s.max_risk_level} | Avg Risk Score: ${s.avg_risk_score.toFixed(2)}/5`,
    `  - Risk Breakdown (mi): NO_TRAVEL=${s.no_travel_miles.toFixed(
      1
    )}, SEVERE=${s.severe_miles.toFixed(1)}, HIGH=${s.high_miles.toFixed(
      1
    )}, MODERATE=${s.moderate_miles.toFixed(1)}, LOW=${s.low_miles.toFixed(1)}`,
  ];

  if (isSelected && route.checkpoints.length > 0) {
    const riskiest = [...route.checkpoints]
      .sort((a, b) => b.risk_score - a.risk_score || b.wind_mph - a.wind_mph)
      .slice(0, MAX_CHECKPOINTS_IN_CONTEXT);

    lines.push("  - Highest-risk checkpoints on selected route:");
    for (const cp of riskiest) {
      const rules =
        cp.triggered_rules.length > 0
          ? ` | Rules: ${cp.triggered_rules.join("; ")}`
          : "";
      lines.push(
        `    * Mile ${cp.mile_marker.toFixed(0)} (ETA ${cp.eta}): ${
          cp.risk_level
        } (${cp.risk_score}/5) | Wind ${cp.wind_mph.toFixed(
          1
        )} mph | Rain ${cp.rain_in_hr.toFixed(2)} in/hr | Snow ${cp.snow_in_hr.toFixed(
          2
        )} in/hr${rules}`
      );
    }
  }

  return lines.join("\n");
}

export function buildRouteSystemPrompt(
  analysis: RouteAnalyzeResponse | null,
  selectedRouteId: string | null
): string {
  const baseInstructions = [
    "You are Spotter AI Route Copilot, a concise and safety-first truck dispatch assistant embedded in the Spotter Weather-Aware Truck Routing app.",
    "Use the live trip context below to answer questions about route safety, wind/rain/snow hazards, load-weight escalations, ETAs, and departure planning.",
    "Risk escalation rules in Spotter:",
    "- Wind >= 55 mph (any load) -> NO_TRAVEL",
    "- Wind 45-55 mph AND load > 30,000 lbs -> NO_TRAVEL",
    "- Wind 35-45 mph AND load > 40,000 lbs -> SEVERE",
    "Keep answers clear, practical, and easy for a dispatcher or driver to scan.",
  ];

  if (!analysis || analysis.routes.length === 0) {
    return [
      ...baseInstructions,
      "",
      "Live Trip Context: No routes have been analyzed yet. Remind the user to click Analyze Routes in the left sidebar for live route-specific analysis, while still answering general truck routing or weather safety questions.",
    ].join("\n");
  }

  const activeRouteId = selectedRouteId ?? analysis.recommended_route_id;
  const meta = analysis.meta;

  const contextLines = [
    "Live Trip Context:",
    `- Origin: ${meta.origin.label}`,
    `- Destination: ${meta.destination.label}`,
    `- Departure (UTC): ${meta.departure_time}`,
    `- Load Weight: ${meta.load_weight_lbs.toLocaleString()} lbs`,
    `- Checkpoint Interval: every ${meta.sample_interval_miles} mi`,
    `- All Routes NO_TRAVEL: ${analysis.all_routes_no_travel ? "YES" : "NO"}`,
    `- Recommendation Reason: ${analysis.recommendation_reason}`,
  ];

  if (meta.warnings.length > 0) {
    contextLines.push(`- Warnings: ${meta.warnings.join(" | ")}`);
  }

  contextLines.push("", "Analyzed Routes:");
  for (const route of analysis.routes) {
    contextLines.push(formatRouteSummary(route, route.id === activeRouteId));
  }

  return [...baseInstructions, "", ...contextLines].join("\n");
}

export function getSuggestedQuestions(
  analysis: RouteAnalyzeResponse | null
): string[] {
  if (!analysis || analysis.routes.length === 0) {
    return [
      "How do load-weight wind rules affect route safety?",
      "What should a dispatcher check before a winter haul?",
    ];
  }

  if (analysis.all_routes_no_travel) {
    return [
      "Why are all routes marked NO_TRAVEL right now?",
      "What safety steps should we take before delaying?",
    ];
  }

  return [
    "Which route is safest and why?",
    "Where is the highest weather risk on this route?",
    "Give me a quick dispatch briefing for the driver.",
  ];
}
