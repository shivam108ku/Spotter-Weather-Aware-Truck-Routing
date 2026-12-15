import { Award, Clock, Route as RouteIcon } from "lucide-react";
import type { RouteOption } from "../../types/routing";
import { RISK_LEVEL_ORDER, RISK_PALETTE } from "../../utils/colors";
import {
  formatDurationMinutes,
  formatLocalAndUtcEta,
  formatMiles,
} from "../../utils/format";

interface RouteCardProps {
  route: RouteOption;
  isSelected: boolean;
  onSelect: (routeId: string) => void;
}

export function RouteCard({ route, isSelected, onSelect }: RouteCardProps) {
  const { summary } = route;
  const maxSpec = RISK_PALETTE[summary.max_risk_level];
  const etaFormatted = formatLocalAndUtcEta(route.eta);

  const mileBreakdown: Record<(typeof RISK_LEVEL_ORDER)[number], number> = {
    LOW: summary.low_miles,
    MODERATE: summary.moderate_miles,
    HIGH: summary.high_miles,
    SEVERE: summary.severe_miles,
    NO_TRAVEL: summary.no_travel_miles,
  };

  const totalBarMiles = Math.max(
    route.distance_miles,
    summary.low_miles +
      summary.moderate_miles +
      summary.high_miles +
      summary.severe_miles +
      summary.no_travel_miles,
    0.1
  );

  const nonZeroLevels = RISK_LEVEL_ORDER.filter(
    (level) => mileBreakdown[level] > 0
  );

  return (
    <button
      type="button"
      onClick={() => onSelect(route.id)}
      className={`w-full text-left rounded-xl p-3.5 border transition-all ${
        isSelected
          ? "bg-slate-900 border-sky-400/90 ring-1 ring-sky-400/40 shadow-lg shadow-sky-500/10"
          : "bg-slate-900/50 border-slate-800/90 hover:border-slate-700 hover:bg-slate-900/80"
      }`}
    >
      {/* Header Row */}
      <div className="flex items-start justify-between gap-2 mb-2.5">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            {route.is_recommended && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-teal-500/20 text-teal-300 border border-teal-400/40">
                <Award className="w-3 h-3" />
                Recommended
              </span>
            )}
            <span className="text-[11px] font-mono text-slate-500 tabular-nums">
              #{route.rank}
            </span>
          </div>
          <h3 className="text-sm font-semibold text-slate-100 mt-1 truncate">
            {route.name}
          </h3>
        </div>

        <span
          className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-semibold uppercase tracking-wide border ${maxSpec.badgeBg} ${maxSpec.badgeText} ${maxSpec.badgeBorder}`}
        >
          {maxSpec.label}
        </span>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-3 gap-2 text-xs mb-2.5 bg-slate-950/60 rounded-lg px-2.5 py-2 border border-slate-800/70 tabular-nums">
        <div>
          <div className="text-[10px] text-slate-500 uppercase flex items-center gap-1">
            <Clock className="w-3 h-3" /> Drive
          </div>
          <div className="font-semibold text-slate-100">
            {formatDurationMinutes(route.duration_minutes)}
          </div>
        </div>
        <div>
          <div className="text-[10px] text-slate-500 uppercase flex items-center gap-1">
            <RouteIcon className="w-3 h-3" /> Dist
          </div>
          <div className="font-semibold text-slate-100">
            {formatMiles(route.distance_miles)}
          </div>
        </div>
        <div>
          <div className="text-[10px] text-slate-500 uppercase">Avg Risk</div>
          <div className="font-semibold text-slate-100 font-mono">
            {summary.avg_risk_score.toFixed(2)}
            <span className="text-slate-500 text-[10px]">/5</span>
          </div>
        </div>
      </div>

      {/* Proportional Severity Bar */}
      <div className="mb-2">
        <div className="h-2 w-full rounded-full overflow-hidden flex bg-slate-800">
          {nonZeroLevels.map((level) => {
            const miles = mileBreakdown[level];
            const pct = (miles / totalBarMiles) * 100;
            return (
              <div
                key={level}
                style={{ width: `${pct}%` }}
                className={`${RISK_PALETTE[level].barClass} h-full`}
                title={`${RISK_PALETTE[level].label}: ${miles.toFixed(1)} mi`}
              />
            );
          })}
        </div>

        <div className="flex flex-wrap gap-x-2.5 gap-y-1 mt-1.5 text-[11px] tabular-nums">
          {nonZeroLevels.map((level) => (
            <span
              key={level}
              className="inline-flex items-center gap-1 text-slate-300"
            >
              <span
                className="w-2 h-2 rounded-full inline-block"
                style={{ backgroundColor: RISK_PALETTE[level].hex }}
              />
              <span className="text-slate-400">
                {RISK_PALETTE[level].label}:
              </span>
              <span className="font-mono font-medium">
                {mileBreakdown[level].toFixed(0)} mi
              </span>
            </span>
          ))}
        </div>
      </div>

      {/* Final ETA Footer */}
      <div className="text-[11px] text-slate-400 flex items-center justify-between pt-1.5 border-t border-slate-800/70 tabular-nums">
        <span>ETA {etaFormatted.local}</span>
        <span className="text-slate-500">
          {summary.checkpoint_count} checkpoints
        </span>
      </div>
    </button>
  );
}
