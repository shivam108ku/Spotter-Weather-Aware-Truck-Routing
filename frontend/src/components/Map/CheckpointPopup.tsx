import { AlertTriangle, CloudRain, CloudSnow, Wind } from "lucide-react";
import type { Checkpoint } from "../../types/routing";
import { RISK_PALETTE } from "../../utils/colors";
import { formatLocalAndUtcEta } from "../../utils/format";

interface CheckpointPopupProps {
  checkpoint: Checkpoint;
  routeName: string;
}

export function CheckpointPopup({
  checkpoint,
  routeName,
}: CheckpointPopupProps) {
  const spec = RISK_PALETTE[checkpoint.risk_level];
  const eta = formatLocalAndUtcEta(checkpoint.eta);

  return (
    <div className="bg-white text-slate-900 rounded-xl p-3.5 min-w-[245px] max-w-[295px] border border-slate-200 shadow-2xl text-xs space-y-2.5">
      <div className="flex items-start justify-between gap-2 pr-4">
        <div>
          <div className="text-[10px] font-medium uppercase tracking-wider text-slate-400 truncate max-w-[165px]">
            {routeName}
          </div>
          <div className="text-sm font-bold text-slate-900">
            Mile {checkpoint.mile_marker.toFixed(1)}
          </div>
        </div>
        <span
          className={`px-2 py-0.5 rounded-md text-[10px] font-bold uppercase border ${spec.badgeBg} ${spec.badgeText} ${spec.badgeBorder}`}
        >
          {spec.label}
        </span>
      </div>

      <div className="text-[11px] bg-slate-50 rounded-lg px-2.5 py-1.5 border border-slate-200/80 space-y-0.5">
        <div className="text-slate-800 font-semibold">Local: {eta.local}</div>
        <div className="text-slate-500 font-mono text-[10px]">
          UTC: {eta.utc}
        </div>
      </div>

      <div className="grid grid-cols-3 gap-1.5 text-center">
        <div className="bg-slate-50 rounded-lg py-1.5 px-1 border border-slate-200/80">
          <Wind className="w-3.5 h-3.5 text-[#1a73e8] mx-auto mb-0.5" />
          <div className="font-mono font-bold text-slate-900">
            {checkpoint.wind_mph.toFixed(1)}
          </div>
          <div className="text-[10px] text-slate-500">mph</div>
        </div>
        <div className="bg-slate-50 rounded-lg py-1.5 px-1 border border-slate-200/80">
          <CloudRain className="w-3.5 h-3.5 text-blue-500 mx-auto mb-0.5" />
          <div className="font-mono font-bold text-slate-900">
            {checkpoint.rain_in_hr.toFixed(2)}
          </div>
          <div className="text-[10px] text-slate-500">rain in/h</div>
        </div>
        <div className="bg-slate-50 rounded-lg py-1.5 px-1 border border-slate-200/80">
          <CloudSnow className="w-3.5 h-3.5 text-indigo-500 mx-auto mb-0.5" />
          <div className="font-mono font-bold text-slate-900">
            {checkpoint.snow_in_hr.toFixed(2)}
          </div>
          <div className="text-[10px] text-slate-500">snow in/h</div>
        </div>
      </div>

      {checkpoint.triggered_rules.length > 0 ? (
        <div className="pt-1.5 border-t border-slate-100 space-y-1">
          <div className="text-[10px] font-bold uppercase tracking-wider text-amber-700 flex items-center gap-1">
            <AlertTriangle className="w-3 h-3 text-amber-500" />
            Triggered Rules
          </div>
          <ul className="space-y-0.5 text-[11px] text-slate-700">
            {checkpoint.triggered_rules.map((rule, i) => (
              <li key={i} className="leading-snug">
                • {rule}
              </li>
            ))}
          </ul>
        </div>
      ) : (
        <div className="text-[11px] text-emerald-700 font-medium pt-1.5 border-t border-slate-100">
          Clear conditions — no weather or load restrictions.
        </div>
      )}
    </div>
  );
}
