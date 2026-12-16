import { useEffect, useMemo } from "react";
import { Eye, EyeOff, Pause, Play } from "lucide-react";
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
  { id: "risk", label: "Overall Risk" },
  { id: "wind", label: "Wind Speed" },
  { id: "precip", label: "Rain & Snow" },
];

const METRIC_SCALES: Record<
  HeatmapMetric,
  { gradient: string; stops: string[] }
> = {
  risk: {
    gradient:
      "linear-gradient(90deg, #22c55e 0%, #eab308 32%, #f97316 58%, #ef4444 82%, #a855f7 100%)",
    stops: ["Safe", "Moderate", "High", "Severe", "No Travel"],
  },
  wind: {
    gradient:
      "linear-gradient(90deg, #38bdf8 0%, #eab308 45%, #f97316 70%, #ef4444 88%, #a855f7 100%)",
    stops: ["Calm", "25 mph", "35 mph", "45 mph", "55+ mph"],
  },
  precip: {
    gradient:
      "linear-gradient(90deg, #e2e8f0 0%, #60a5fa 30%, #2563eb 60%, #7c3aed 85%, #a855f7 100%)",
    stops: ["Dry", "Light", "Moderate", "Heavy", "Extreme"],
  },
};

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

  const statusInfo = useMemo(() => {
    if (points.length === 0) {
      return { text: "No data", dotColor: "#94a3b8" };
    }
    const t = Math.max(0, Math.min(frameIndex, maxIndex));

    if (metric === "risk") {
      let maxScore = 1;
      for (const p of points) maxScore = Math.max(maxScore, p.hourly_risk[t] ?? 1);
      if (maxScore >= 5) return { text: "No-Travel Alert", dotColor: "#a855f7" };
      if (maxScore === 4) return { text: "Severe Weather", dotColor: "#ef4444" };
      if (maxScore === 3) return { text: "High Hazard", dotColor: "#f97316" };
      if (maxScore === 2) return { text: "Moderate Caution", dotColor: "#eab308" };
      return { text: "All Clear (Low)", dotColor: "#22c55e" };
    }

    if (metric === "wind") {
      let maxWind = 0;
      for (const p of points) maxWind = Math.max(maxWind, p.hourly_wind[t] ?? 0);
      const rounded = maxWind.toFixed(0);
      if (maxWind >= 55) return { text: `Extreme ${rounded} mph`, dotColor: "#a855f7" };
      if (maxWind >= 45) return { text: `Severe ${rounded} mph`, dotColor: "#ef4444" };
      if (maxWind >= 35) return { text: `Strong ${rounded} mph`, dotColor: "#f97316" };
      if (maxWind >= 25) return { text: `Breezy ${rounded} mph`, dotColor: "#eab308" };
      return { text: `Calm (${rounded} mph max)`, dotColor: "#38bdf8" };
    }

    let maxPrecip = 0;
    for (const p of points) maxPrecip = Math.max(maxPrecip, p.hourly_precip[t] ?? 0);
    if (maxPrecip <= 0.01) return { text: "Dry Corridor", dotColor: "#94a3b8" };
    if (maxPrecip >= 1.0) return { text: `Heavy (${maxPrecip.toFixed(2)} in/h)`, dotColor: "#7c3aed" };
    if (maxPrecip >= 0.25) return { text: `Moderate (${maxPrecip.toFixed(2)} in/h)`, dotColor: "#2563eb" };
    return { text: `Light (${maxPrecip.toFixed(2)} in/h)`, dotColor: "#60a5fa" };
  }, [points, frameIndex, maxIndex, metric]);

  if (timestamps.length === 0) {
    return null;
  }

  const currentIso = timestamps[Math.min(frameIndex, maxIndex)] || "";
  const formattedTime = formatSliderTimestamp(currentIso, frameIndex);
  const scale = METRIC_SCALES[metric];

  return (
    <div className="pointer-events-auto bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 rounded-2xl px-4 py-3 shadow-2xl w-full max-w-[700px] space-y-2.5 text-slate-800 dark:text-slate-100">
      {/* Header Row: Title + Controls + Live Status */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-wrap">
          <button
            type="button"
            onClick={onToggleVisible}
            title="Show or hide the weather cloud overlay"
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border transition ${
              visible
                ? "bg-blue-50 dark:bg-sky-500/20 border-[#1a73e8]/40 dark:border-sky-400/50 text-[#1a73e8] dark:text-sky-200"
                : "bg-slate-100 dark:bg-slate-800 border-slate-200 dark:border-slate-700 text-slate-500 dark:text-slate-400 hover:text-slate-800 dark:hover:text-slate-200"
            }`}
          >
            {visible ? (
              <Eye className="w-3.5 h-3.5" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" />
            )}
            {visible ? "Weather Layer On" : "Weather Layer Off"}
          </button>

          <div className="inline-flex items-center bg-slate-100 dark:bg-slate-800 border border-slate-200 dark:border-slate-700 rounded-lg p-0.5">
            {METRICS.map((item) => {
              const active = metric === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeMetric(item.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition ${
                    active
                      ? "bg-white dark:bg-slate-700 text-slate-900 dark:text-white shadow-sm font-semibold"
                      : "text-slate-600 dark:text-slate-300 hover:text-slate-900 dark:hover:text-white"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="flex items-center gap-1.5">
          <span className="inline-flex items-center gap-1.5 text-[11px] font-semibold text-slate-700 dark:text-slate-200 bg-slate-100 dark:bg-slate-800 px-2.5 py-1 rounded-md border border-slate-200 dark:border-slate-700 tabular-nums">
            <span
              className="w-2 h-2 rounded-full shrink-0"
              style={{ backgroundColor: statusInfo.dotColor }}
            />
            {statusInfo.text}
          </span>
          <div className="text-xs font-mono font-semibold text-[#1a73e8] dark:text-sky-300 bg-blue-50 dark:bg-sky-950/60 px-2.5 py-1 rounded-md border border-blue-200/80 dark:border-sky-500/40 tabular-nums">
            {formattedTime}
          </div>
        </div>
      </div>

      {/* Play/Pause + 0..48h Timeline Slider */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onTogglePlay}
          title={isPlaying ? "Pause 48-hour forecast" : "Play 48-hour forecast"}
          aria-label={
            isPlaying ? "Pause forecast animation" : "Play forecast animation"
          }
          className="w-8 h-8 rounded-full bg-[#1a73e8] dark:bg-sky-500 hover:bg-[#1557b0] dark:hover:bg-sky-400 text-white dark:text-slate-950 flex items-center justify-center shrink-0 transition shadow-md shadow-blue-600/20"
        >
          {isPlaying ? (
            <Pause className="w-4 h-4 fill-current" />
          ) : (
            <Play className="w-4 h-4 fill-current ml-0.5" />
          )}
        </button>

        <div className="flex-1 space-y-1">
          <div className="flex items-center gap-2.5">
            <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 w-7">
              Now
            </span>
            <input
              type="range"
              min={0}
              max={maxIndex}
              step={1}
              value={frameIndex}
              aria-label="Forecast hour offset"
              onChange={(e) => onChangeFrame(Number(e.target.value))}
              className="w-full accent-[#1a73e8] dark:accent-sky-400 cursor-pointer h-1.5 bg-slate-200 dark:bg-slate-700 rounded-lg"
            />
            <span className="text-[10px] font-semibold text-slate-500 dark:text-slate-400 w-8 text-right">
              +{maxIndex}h
            </span>
          </div>
        </div>
      </div>

      {/* Friendly Inline Color Scale + Helper Hint */}
      <div className="pt-1 border-t border-slate-100 dark:border-slate-800 flex flex-col sm:flex-row sm:items-center justify-between gap-2">
        <div className="flex items-center gap-2 flex-1 max-w-[340px]">
          <div className="w-full">
            <div
              className="h-1.5 w-full rounded-full"
              style={{ background: scale.gradient }}
            />
            <div className="flex justify-between text-[9.5px] text-slate-500 dark:text-slate-400 font-medium mt-0.5">
              {scale.stops.map((stop) => (
                <span key={stop}>{stop}</span>
              ))}
            </div>
          </div>
        </div>
        <div className="text-[10px] text-slate-400 dark:text-slate-400">
          48h forecast preview • Click any route dot for exact weather
        </div>
      </div>
    </div>
  );
}
