import { AlertTriangle, CloudRain, CloudSnow, Wind } from "lucide-react";
import type { Checkpoint, RiskLevel } from "../../types/routing";
import { RISK_PALETTE } from "../../utils/colors";
import { formatLocalAndUtcEta } from "../../utils/format";

interface CheckpointPopupProps {
  checkpoint: Checkpoint;
  routeName: string;
}

function getWindLevel(w: number): RiskLevel {
  if (w >= 55) return "NO_TRAVEL";
  if (w >= 45) return "SEVERE";
  if (w >= 35) return "HIGH";
  if (w >= 25) return "MODERATE";
  return "LOW";
}

function getRainLevel(r: number): RiskLevel {
  if (r > 1.0) return "NO_TRAVEL";
  if (r > 0.5) return "SEVERE";
  if (r > 0.25) return "HIGH";
  if (r >= 0.1) return "MODERATE";
  return "LOW";
}

function getSnowLevel(s: number): RiskLevel {
  if (s > 3.0) return "NO_TRAVEL";
  if (s > 2.0) return "SEVERE";
  if (s > 1.0) return "HIGH";
  if (s >= 0.5) return "MODERATE";
  return "LOW";
}

function metricCardClasses(level: RiskLevel): string {
  if (level === "LOW") {
    return "bg-slate-50 dark:bg-slate-800/80 border-slate-200/80 dark:border-slate-700 text-slate-900 dark:text-slate-100";
  }
  const spec = RISK_PALETTE[level];
  return `${spec.badgeBg} ${spec.badgeBorder} ${spec.badgeText}`;
}

export function CheckpointPopup({
  checkpoint,
  routeName,
}: CheckpointPopupProps) {
  const spec = RISK_PALETTE[checkpoint.risk_level];
  const eta = formatLocalAndUtcEta(checkpoint.eta);

  const windLevel = getWindLevel(checkpoint.wind_mph);
  const rainLevel = getRainLevel(checkpoint.rain_in_hr);
  const snowLevel = getSnowLevel(checkpoint.snow_in_hr);

  return (
    <div className="bg-white dark:bg-slate-900 text-slate-900 dark:text-slate-100 rounded-xl p-3.5 min-w-[260px] max-w-[305px] border border-slate-200 dark:border-slate-700 shadow-2xl text-xs space-y-2.5">
      <div className="flex items-start justify-between gap-2 pr-4">
        <div>
          <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400 truncate max-w-[175px]">
            {routeName}
          </div>
          <div className="text-sm font-bold text-slate-900 dark:text-white">
            Mile {checkpoint.mile_marker.toFixed(1)}
          </div>
        </div>
        <span
          className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${spec.badgeBg} ${spec.badgeText} ${spec.badgeBorder}`}
        >
          {spec.label}
        </span>
      </div>

      <div className="text-[11px] bg-slate-50 dark:bg-slate-800/80 rounded-lg px-2.5 py-1.5 border border-slate-200/80 dark:border-slate-700 space-y-0.5">
        <div className="text-slate-800 dark:text-slate-100 font-semibold">
          Arrival: {eta.local}
        </div>
        <div className="text-slate-500 dark:text-slate-400 font-mono text-[10px]">
          UTC: {eta.utc}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-1.5 text-center">
        <div
          className={`rounded-lg py-1.5 px-1 border ${metricCardClasses(windLevel)}`}
        >
          <Wind className="w-3.5 h-3.5 mx-auto mb-0.5 opacity-80" />
          <div className="font-mono font-bold">
            {checkpoint.wind_mph.toFixed(1)}
          </div>
          <div className="text-[9.5px] opacity-80">
            mph{windLevel !== "LOW" ? ` · ${RISK_PALETTE[windLevel].label}` : ""}
          </div>
        </div>

        <div
          className={`rounded-lg py-1.5 px-1 border ${metricCardClasses(rainLevel)}`}
        >
          <CloudRain className="w-3.5 h-3.5 mx-auto mb-0.5 opacity-80" />
          <div className="font-mono font-bold">
            {checkpoint.rain_in_hr.toFixed(2)}
          </div>
          <div className="text-[9.5px] opacity-80">
            rain{rainLevel !== "LOW" ? ` · ${RISK_PALETTE[rainLevel].label}` : " in/h"}
          </div>
        </div>

        <div
          className={`rounded-lg py-1.5 px-1 border ${metricCardClasses(snowLevel)}`}
        >
          <CloudSnow className="w-3.5 h-3.5 mx-auto mb-0.5 opacity-80" />
          <div className="font-mono font-bold">
            {checkpoint.snow_in_hr.toFixed(2)}
          </div>
          <div className="text-[9.5px] opacity-80">
            snow{snowLevel !== "LOW" ? ` · ${RISK_PALETTE[snowLevel].label}` : " in/h"}
          </div>
        </div>
      </div>

      {checkpoint.triggered_rules.length > 0 ? (
        <div className="pt-1.5 border-t border-slate-100 dark:border-slate-800 space-y-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700 dark:text-amber-400 flex items-center gap-1">
            <AlertTriangle className="w-3 h-3 text-amber-500" />
            Why This Risk Level
          </div>
          <ul className="space-y-0.5 text-[11px] text-slate-700 dark:text-slate-300">
            {checkpoint.triggered_rules.map((rule, i) => (
              <li key={i} className="leading-snug">
                • {rule}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="text-[11px] text-emerald-700 dark:text-emerald-400 font-medium pt-1.5 border-t border-slate-100 dark:border-slate-800">
          Clear conditions — no weather or load restrictions.
        </div>
      )}
    </div>
  );
}
