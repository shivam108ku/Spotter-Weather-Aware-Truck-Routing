import { RISK_LEVEL_ORDER, RISK_PALETTE } from "../../utils/colors";

export function MapLegend() {
  return (
    <div className="bg-slate-950/90 backdrop-blur-md border border-slate-800 rounded-xl px-3.5 py-2.5 shadow-xl text-xs space-y-2 max-w-[230px]">
      <div className="text-[10px] font-semibold uppercase tracking-wider text-slate-400">
        Corridor Risk Levels
      </div>
      <div className="space-y-1">
        {RISK_LEVEL_ORDER.map((level) => {
          const spec = RISK_PALETTE[level];
          return (
            <div key={level} className="flex items-center justify-between gap-3">
              <span className="flex items-center gap-2 text-slate-200">
                <span
                  className="w-2.5 h-2.5 rounded-full ring-1 ring-white/20"
                  style={{ backgroundColor: spec.hex }}
                />
                <span>{spec.label}</span>
              </span>
              <span className="text-[10px] font-mono text-slate-500">
                {spec.score}/5
              </span>
            </div>
          );
        })}
      </div>
      <div className="pt-1.5 border-t border-slate-800/80 text-[10px] text-slate-400 leading-snug space-y-0.5">
        <div>&gt;30k lb + 45 mph wind → No Travel</div>
        <div>&gt;40k lb + 35 mph wind → Severe</div>
      </div>
    </div>
  );
}
