import { useEffect, useMemo } from "react";
import { Eye, EyeOff, Layers, Pause, Play } from "lucide-react";
import type { HeatmapMetric, HeatmapPoint } from "../../types/routing";
import { formatSliderTimestamp } from "../../utils/format";

interface ForecastSliderProps {
  timestamps: string[];
  points: HeatmapPoint[];
  frameIndex: number;
  isPlaying: boolean;
  visible: boolean;
  metric: HeatmapMetric;
  onChangeFrame: (index: number | ((prev: number) => number)) => void;
  onTogglePlay: () => void;
  onToggleVisible: () => void;
  onChangeMetric: (metric: HeatmapMetric) => void;
}

const METRICS: { id: HeatmapMetric; label: string }[] = [
  { id: "risk", label: "Composite Risk" },
  { id: "wind", label: "Wind (mph)" },
  { id: "precip", label: "Precip (in/hr)" },
];

export function ForecastSlider({
  timestamps,
  points,
  frameIndex,
  isPlaying,
  visible,
  metric,
  onChangeFrame,
  onTogglePlay,
  onToggleVisible,
  onChangeMetric,
}: ForecastSliderProps) {
  const maxIndex = Math.max(0, timestamps.length - 1);

  useEffect(() => {
    if (!isPlaying || maxIndex <= 0) return;
    const timer = window.setInterval(() => {
      onChangeFrame((prev) => (prev >= maxIndex ? 0 : prev + 1));
    }, 220);
    return () => window.clearInterval(timer);
  }, [isPlaying, maxIndex, onChangeFrame]);

  const peakLabel = useMemo(() => {
    if (points.length === 0) return "";
    const t = Math.max(0, Math.min(frameIndex, maxIndex));
    if (metric === "risk") {
      let maxScore = 1;
      for (const p of points) maxScore = Math.max(maxScore, p.hourly_risk[t] ?? 1);
      return `Peak Risk ${maxScore}/5`;
    }
    if (metric === "wind") {
      let maxWind = 0;
      for (const p of points) maxWind = Math.max(maxWind, p.hourly_wind[t] ?? 0);
      return `Peak ${maxWind.toFixed(1)} mph`;
    }
    let maxPrecip = 0;
    for (const p of points) maxPrecip = Math.max(maxPrecip, p.hourly_precip[t] ?? 0);
    return maxPrecip > 0
      ? `Peak ${maxPrecip.toFixed(2)} in/hr`
      : "Dry (0.00 in/hr)";
  }, [points, frameIndex, maxIndex, metric]);

  if (timestamps.length === 0) {
    return null;
  }

  const currentIso = timestamps[Math.min(frameIndex, maxIndex)] || "";
  const formattedTime = formatSliderTimestamp(currentIso, frameIndex);

  return (
    <div className="bg-white/95 backdrop-blur-md border border-slate-200 rounded-2xl px-4 py-3 shadow-2xl w-[min(92vw,700px)] space-y-2.5 text-slate-800">
      {/* Top Row: Visibility, Metric Switcher, Timestamp Readout */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleVisible}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition ${
              visible
                ? "bg-blue-50 border-[#1a73e8]/40 text-[#1a73e8]"
                : "bg-slate-100 border-slate-200 text-slate-500 hover:text-slate-800"
            }`}
          >
            {visible ? (
              <Eye className="w-3.5 h-3.5" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" />
            )}
            Heatmap {visible ? "On" : "Off"}
          </button>

          <div className="inline-flex items-center bg-slate-100 border border-slate-200 rounded-lg p-0.5">
            <Layers className="w-3.5 h-3.5 text-slate-400 mx-1.5 hidden sm:block" />
            {METRICS.map((item) => {
              const active = metric === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeMetric(item.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition ${
                    active
                      ? "bg-white text-slate-900 shadow-sm font-semibold"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          {peakLabel && (
            <span className="text-[11px] font-medium text-slate-600 bg-slate-100 px-2 py-1 rounded-md border border-slate-200 tabular-nums">
              {peakLabel}
            </span>
          )}
          <div className="text-xs font-mono font-semibold text-[#1a73e8] bg-blue-50 px-2.5 py-1 rounded-md border border-blue-200/80 tabular-nums">
            {formattedTime}
          </div>
        </div>
      </div>

      {/* Bottom Row: Play/Pause + 0..48h Scrubber */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={
            isPlaying ? "Pause forecast animation" : "Play forecast animation"
          }
          className="w-8 h-8 rounded-full bg-[#1a73e8] hover:bg-[#1557b0] text-white flex items-center justify-center shrink-0 transition shadow-md shadow-blue-600/20"
        >
          {isPlaying ? (
            <Pause className="w-4 h-4 fill-current" />
          ) : (
            <Play className="w-4 h-4 fill-current ml-0.5" />
          )}
        </button>

        <div className="flex-1 flex items-center gap-2.5">
          <span className="text-[10px] font-mono text-slate-500 w-5">0h</span>
          <input
            type="range"
            min={0}
            max={maxIndex}
            step={1}
            value={frameIndex}
            aria-label="Forecast hour offset"
            onChange={(e) => onChangeFrame(Number(e.target.value))}
            className="w-full accent-[#1a73e8] cursor-pointer h-1.5 bg-slate-200 rounded-lg"
          />
          <span className="text-[10px] font-mono text-slate-500 w-8 text-right">
            +{maxIndex}h
          </span>
        </div>
      </div>
    </div>
  );
}
