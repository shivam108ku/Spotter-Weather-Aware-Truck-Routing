import { useEffect } from "react";
import { Eye, EyeOff, Layers, Pause, Play } from "lucide-react";
import type { HeatmapMetric } from "../../types/routing";
import { formatSliderTimestamp } from "../../utils/format";

interface ForecastSliderProps {
  timestamps: string[];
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
    }, 220); // ~4.5 fps
    return () => window.clearInterval(timer);
  }, [isPlaying, maxIndex, onChangeFrame]);

  if (timestamps.length === 0) {
    return null;
  }

  const currentIso = timestamps[Math.min(frameIndex, maxIndex)] || "";
  const formattedTime = formatSliderTimestamp(currentIso, frameIndex);

  return (
    <div className="bg-slate-950/92 backdrop-blur-md border border-slate-800 rounded-2xl px-4 py-3 shadow-2xl w-[min(92vw,680px)] space-y-2.5">
      {/* Top Row: Visibility, Metric Switcher, Timestamp Readout */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={onToggleVisible}
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-medium border transition ${
              visible
                ? "bg-sky-500/20 border-sky-400/50 text-sky-200"
                : "bg-slate-900 border-slate-700 text-slate-400 hover:text-slate-200"
            }`}
          >
            {visible ? (
              <Eye className="w-3.5 h-3.5" />
            ) : (
              <EyeOff className="w-3.5 h-3.5" />
            )}
            Heatmap {visible ? "On" : "Off"}
          </button>

          <div className="inline-flex items-center bg-slate-900 border border-slate-800 rounded-lg p-0.5">
            <Layers className="w-3.5 h-3.5 text-slate-500 mx-1.5 hidden sm:block" />
            {METRICS.map((item) => {
              const active = metric === item.id;
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => onChangeMetric(item.id)}
                  className={`px-2.5 py-1 rounded-md text-[11px] font-medium transition ${
                    active
                      ? "bg-slate-700 text-white shadow-sm"
                      : "text-slate-400 hover:text-slate-200"
                  }`}
                >
                  {item.label}
                </button>
              );
            })}
          </div>
        </div>

        <div className="text-xs font-mono font-semibold text-sky-300 bg-slate-900/90 px-2.5 py-1 rounded-md border border-slate-800">
          {formattedTime}
        </div>
      </div>

      {/* Bottom Row: Play/Pause + 0..48h Scrubber */}
      <div className="flex items-center gap-3">
        <button
          type="button"
          onClick={onTogglePlay}
          aria-label={isPlaying ? "Pause forecast animation" : "Play forecast animation"}
          className="w-8 h-8 rounded-full bg-sky-500 hover:bg-sky-400 text-slate-950 flex items-center justify-center shrink-0 transition shadow-md shadow-sky-500/20"
        >
          {isPlaying ? (
            <Pause className="w-4 h-4 fill-current" />
          ) : (
            <Play className="w-4 h-4 fill-current ml-0.5" />
          )}
        </button>

        <div className="flex-1 flex items-center gap-2.5">
          <span className="text-[10px] font-mono text-slate-400 w-5">0h</span>
          <input
            type="range"
            min={0}
            max={maxIndex}
            step={1}
            value={frameIndex}
            aria-label="Forecast hour offset"
            onChange={(e) => onChangeFrame(Number(e.target.value))}
            className="w-full accent-sky-400 cursor-pointer h-1.5 bg-slate-800 rounded-lg"
          />
          <span className="text-[10px] font-mono text-slate-400 w-8 text-right">
            +{maxIndex}h
          </span>
        </div>
      </div>
    </div>
  );
}
