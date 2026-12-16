import {
  Award,
  Clock,
  CloudRain,
  CloudSnow,
  Route as RouteIcon,
  Wind,
} from "lucide-react";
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
  const { summary, checkpoints } = route;
  const maxSpec = RISK_PALETTE[summary.max_risk_level];
  const etaFormatted = formatLocalAndUtcEta(route.eta);

  let peakWind = 0;
  let peakRain = 0;
  let peakSnow = 0;
  for (const cp of checkpoints) {
    if (cp.wind_mph > peakWind) peakWind = cp.wind_mph;
    if (cp.rain_in_hr > peakRain) peakRain = cp.rain_in_hr;
    if (cp.snow_in_hr > peakSnow) peakSnow = cp.snow_in_hr;
  }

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
      className={`w-full text-left rounded-xl p-3.5 border transition-all relative overflow-hidden ${
        isSelected
          ? "bg-blue-50/40 border-[#1a73e8] ring-2 ring-[#1a73e8]/15 shadow-md"
          : "bg-white border-slate-200 hover:border-slate-300 hover:bg-slate-50/60 shadow-xs"
      }`}
    >
      {isSelected && (
        <span className="absolute left-0 top-0 bottom-0 w-1 bg-[#1a73e8]" />
      )}

      {/* Header Row */}
      <div className="flex items-start justify-between gap-2 mb-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5 flex-wrap">
            {route.is_recommended && (
              <span className="inline-flex items-center gap-1 px-2 py-0.5 rounded-full text-[10px] font-semibold uppercase tracking-wide bg-teal-50 text-teal-800 border border-teal-200">
                <Award className="w-3 h-3 text-teal-600" />
                Recommended
              </span>
            )}
            <span className="text-[11px] font-mono text-slate-400 tabular-nums">
              #{route.rank}
            </span>
          </div>
          <h3 className="text-sm font-semibold text-slate-900 mt-1 truncate">
            {route.name}
          </h3>
        </div>

        <span
          className={`shrink-0 px-2 py-0.5 rounded-md text-[10px] font-bold uppercase tracking-wide border ${maxSpec.badgeBg} ${maxSpec.badgeText} ${maxSpec.badgeBorder}`}
        >
          {maxSpec.label}
        </span>
      </div>

      {/* Key Metrics */}
      <div className="grid grid-cols-3 gap-2 text-xs mb-2 bg-slate-50 rounded-lg px-2.5 py-2 border border-slate-200/80 tabular-nums">
        <div>
          <div className="text-[10px] text-slate-500 uppercase flex items-center gap-1">
            <Clock className="w-3 h-3 text-slate-400" /> Drive
          </div>
          <div className="font-bold text-slate-900">
            {formatDurationMinutes(route.duration_minutes)}
          </div>
        </div>
        <div>
          <div className="text-[10px] text-slate-500 uppercase flex items-center gap-1">
            <RouteIcon className="w-3 h-3 text-slate-400" /> Dist
          </div>
          <div className="font-bold text-slate-900">
            {formatMiles(route.distance_miles)}
          </div>
        </div>
        <div>
          <div className="text-[10px] text-slate-500 uppercase">Avg Risk</div>
          <div className="font-bold text-slate-900 font-mono">
            {summary.avg_risk_score.toFixed(2)}
            <span className="text-slate-400 text-[10px]">/5</span>
          </div>
        </div>
      </div>

      {/* Peak Wind / Rain / Snow Pills */}
      <div className="flex items-center gap-1.5 flex-wrap mb-2.5 text-[11px] tabular-nums">
        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border ${
            peakWind >= 35
              ? "bg-orange-50 border-orange-200 text-orange-800 font-semibold"
              : peakWind >= 25
              ? "bg-amber-50 border-amber-200 text-amber-800 font-medium"
              : "bg-slate-100 border-slate-200 text-slate-600"
          }`}
        >
          <Wind className="w-3 h-3" />
          Peak {peakWind.toFixed(0)} mph
        </span>

        <span
          className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border ${
            peakRain >= 0.25
              ? "bg-blue-50 border-blue-200 text-blue-800 font-semibold"
              : "bg-slate-100 border-slate-200 text-slate-600"
          }`}
        >
          <CloudRain className="w-3 h-3" />
          {peakRain > 0.01 ? `${peakRain.toFixed(2)} in/h` : "Dry"}
        </span>

        {peakSnow > 0.01 && (
          <span
            className={`inline-flex items-center gap-1 px-2 py-0.5 rounded-md border ${
              peakSnow >= 1.0
                ? "bg-indigo-50 border-indigo-200 text-indigo-800 font-semibold"
                : "bg-slate-100 border-slate-200 text-slate-700"
            }`}
          >
            <CloudSnow className="w-3 h-3" />
            Snow {peakSnow.toFixed(2)} in/h
          </span>
        )}
      </div>

      {/* Proportional Severity Bar */}
      <div className="mb-2">
        <div className="h-2 w-full rounded-full overflow-hidden flex bg-slate-200">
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
              className="inline-flex items-center gap-1 text-slate-700"
            >
              <span
                className="w-2 h-2 rounded-full inline-block"
                style={{ backgroundColor: RISK_PALETTE[level].hex }}
              />
              <span className="text-slate-500">
                {RISK_PALETTE[level].label}:
              </span>
              <span className="font-mono font-semibold text-slate-800">
                {mileBreakdown[level].toFixed(0)} mi
              </span>
            </span>
          ))}
        </div>
      </div>

      {/* Final ETA Footer */}
      <div className="text-[11px] text-slate-500 flex items-center justify-between pt-1.5 border-t border-slate-100 tabular-nums">
        <span>ETA {etaFormatted.local}</span>
        <span className="text-slate-400">
          {summary.checkpoint_count} checkpoints
        </span>
      </div>
    </button>
  );
}
