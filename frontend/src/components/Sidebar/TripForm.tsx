import { ArrowUpDown, Clock, Loader2, Navigation, Scale } from "lucide-react";
import type { LocationPoint, SampleIntervalMiles } from "../../types/routing";
import { LocationInput } from "./LocationInput";

export interface TripFormValues {
  originText: string;
  originPoint: LocationPoint | null;
  destinationText: string;
  destinationPoint: LocationPoint | null;
  departureLocal: string;
  loadWeightLbs: number;
  sampleIntervalMiles: SampleIntervalMiles;
}

interface TripFormProps {
  values: TripFormValues;
  isLoading: boolean;
  onChange: (next: TripFormValues) => void;
  onSubmit: (overrideValues?: TripFormValues) => void;
}

interface DemoPreset {
  label: string;
  origin: LocationPoint;
  destination: LocationPoint;
}

export const DEMO_PRESETS: DemoPreset[] = [
  {
    label: "Chicago → Denver",
    origin: { label: "Chicago, IL", lat: 41.8781, lng: -87.6298 },
    destination: { label: "Denver, CO", lat: 39.7392, lng: -104.9903 },
  },
  {
    label: "Seattle → Salt Lake",
    origin: { label: "Seattle, WA", lat: 47.6062, lng: -122.3321 },
    destination: { label: "Salt Lake City, UT", lat: 40.7608, lng: -111.891 },
  },
  {
    label: "Dallas → Atlanta",
    origin: { label: "Dallas, TX", lat: 32.7767, lng: -96.797 },
    destination: { label: "Atlanta, GA", lat: 33.749, lng: -84.388 },
  },
];

const LOAD_PRESETS = [
  { value: 20000, label: "20k lb" },
  { value: 35000, label: "35k lb" },
  { value: 45000, label: "45k lb" },
] as const;

const SAMPLE_INTERVALS: SampleIntervalMiles[] = [10, 25, 50];

export function TripForm({
  values,
  isLoading,
  onChange,
  onSubmit,
}: TripFormProps) {
  function handleSwap() {
    onChange({
      ...values,
      originText: values.destinationText,
      originPoint: values.destinationPoint,
      destinationText: values.originText,
      destinationPoint: values.originPoint,
    });
  }

  function applyDemoPreset(preset: DemoPreset) {
    const next: TripFormValues = {
      ...values,
      originText: preset.origin.label,
      originPoint: preset.origin,
      destinationText: preset.destination.label,
      destinationPoint: preset.destination,
    };
    onChange(next);
    onSubmit(next);
  }

  const canSubmit =
    !isLoading &&
    values.originText.trim().length >= 2 &&
    values.destinationText.trim().length >= 2;

  const loadRuleHint =
    values.loadWeightLbs > 40000
      ? ">40k lb: 35+ mph wind → Severe · 45+ mph → No Travel"
      : values.loadWeightLbs > 30000
      ? ">30k lb: 45+ mph wind → No Travel"
      : "Standard wind thresholds active";

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        if (canSubmit) onSubmit();
      }}
      className="space-y-3"
    >
      {/* Quick Demo Corridors */}
      <div className="flex items-center gap-1.5 flex-wrap">
        <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-500 mr-0.5">
          Presets:
        </span>
        {DEMO_PRESETS.map((preset) => (
          <button
            key={preset.label}
            type="button"
            disabled={isLoading}
            onClick={() => applyDemoPreset(preset)}
            className="px-2 py-1 rounded-md text-[11px] font-medium bg-slate-900 hover:bg-slate-800 text-slate-300 hover:text-white border border-slate-800 transition disabled:opacity-50"
          >
            {preset.label}
          </button>
        ))}
      </div>

      {/* Connected Origin & Destination Card */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-2.5 flex items-center gap-2">
        {/* Visual route dots */}
        <div className="flex flex-col items-center justify-between py-2.5 pl-0.5 shrink-0 h-[76px]">
          <span className="w-2.5 h-2.5 rounded-full bg-emerald-400 ring-2 ring-emerald-400/25" />
          <span className="w-px flex-1 border-l border-dashed border-slate-600 my-1" />
          <span className="w-2.5 h-2.5 rounded-sm bg-rose-400 ring-2 ring-rose-400/25" />
        </div>

        <div className="flex-1 min-w-0 space-y-2">
          <LocationInput
            id="origin-input"
            label="Origin"
            placeholder="Origin city or hub..."
            value={values.originText}
            selectedPoint={values.originPoint}
            compact
            onChangeText={(text) =>
              onChange({ ...values, originText: text, originPoint: null })
            }
            onSelectPoint={(pt) =>
              onChange({ ...values, originText: pt.label, originPoint: pt })
            }
          />
          <LocationInput
            id="destination-input"
            label="Destination"
            placeholder="Destination city or hub..."
            value={values.destinationText}
            selectedPoint={values.destinationPoint}
            compact
            onChangeText={(text) =>
              onChange({
                ...values,
                destinationText: text,
                destinationPoint: null,
              })
            }
            onSelectPoint={(pt) =>
              onChange({
                ...values,
                destinationText: pt.label,
                destinationPoint: pt,
              })
            }
          />
        </div>

        <button
          type="button"
          onClick={handleSwap}
          title="Swap origin and destination"
          className="p-2 rounded-lg text-slate-400 hover:text-white hover:bg-slate-800 transition shrink-0"
        >
          <ArrowUpDown className="w-4 h-4" />
        </button>
      </div>

      {/* Departure Time */}
      <div>
        <label
          htmlFor="departure-input"
          className="flex items-center gap-1.5 text-[11px] font-medium uppercase tracking-wider text-slate-400 mb-1"
        >
          <Clock className="w-3.5 h-3.5 text-slate-500" />
          Departure (Local)
        </label>
        <input
          id="departure-input"
          type="datetime-local"
          value={values.departureLocal}
          onChange={(e) =>
            onChange({ ...values, departureLocal: e.target.value })
          }
          className="w-full bg-slate-900/90 border border-slate-800 rounded-lg px-3 py-2 text-sm text-slate-100 focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-400 [color-scheme:dark]"
        />
      </div>

      {/* Load Weight & Sampling Interval */}
      <div className="bg-slate-900/60 border border-slate-800 rounded-xl p-3 space-y-3">
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="load-weight-input"
              className="text-[11px] font-medium uppercase tracking-wider text-slate-400 flex items-center gap-1.5"
            >
              <Scale className="w-3.5 h-3.5 text-slate-500" />
              Load Weight (lbs)
            </label>
            <div className="flex items-center gap-1">
              {LOAD_PRESETS.map((preset) => {
                const active = values.loadWeightLbs === preset.value;
                return (
                  <button
                    key={preset.value}
                    type="button"
                    onClick={() =>
                      onChange({ ...values, loadWeightLbs: preset.value })
                    }
                    className={`px-2 py-0.5 rounded text-[11px] font-medium border transition ${
                      active
                        ? "bg-teal-500/20 border-teal-400/70 text-teal-200"
                        : "bg-slate-950/60 border-slate-800 text-slate-400 hover:text-slate-200"
                    }`}
                  >
                    {preset.label}
                  </button>
                );
              })}
            </div>
          </div>

          <input
            id="load-weight-input"
            type="number"
            min={0}
            max={200000}
            step={500}
            value={values.loadWeightLbs}
            onChange={(e) => {
              const parsed = Number(e.target.value);
              onChange({
                ...values,
                loadWeightLbs: Number.isFinite(parsed)
                  ? Math.max(0, Math.min(200000, parsed))
                  : 0,
              });
            }}
            className="w-full bg-slate-950/80 border border-slate-700/70 rounded-lg px-3 py-1.5 text-sm text-slate-100 font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-teal-500/40 focus:border-teal-400"
          />
          <p className="text-[11px] text-slate-400 mt-1">{loadRuleHint}</p>
        </div>

        <div className="pt-2 border-t border-slate-800/80 flex items-center justify-between gap-2">
          <span className="text-[11px] font-medium uppercase tracking-wider text-slate-400">
            Sample Step
          </span>
          <div className="grid grid-cols-3 gap-1 bg-slate-950/80 p-0.5 rounded-lg border border-slate-800 w-44">
            {SAMPLE_INTERVALS.map((interval) => {
              const active = values.sampleIntervalMiles === interval;
              return (
                <button
                  key={interval}
                  type="button"
                  onClick={() =>
                    onChange({ ...values, sampleIntervalMiles: interval })
                  }
                  className={`py-1 rounded-md text-xs font-medium transition ${
                    active
                      ? "bg-sky-500 text-slate-950 font-semibold shadow-sm"
                      : "text-slate-400 hover:text-white"
                  }`}
                >
                  {interval} mi
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Submit */}
      <button
        type="submit"
        disabled={!canSubmit}
        className="w-full py-2.5 px-4 rounded-xl bg-gradient-to-r from-teal-500 to-sky-500 hover:from-teal-400 hover:to-sky-400 active:opacity-90 text-slate-950 font-semibold text-sm flex items-center justify-center gap-2 transition disabled:opacity-50 disabled:cursor-not-allowed shadow-lg shadow-sky-500/15"
      >
        {isLoading ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            Analyzing Routes &amp; Weather...
          </>
        ) : (
          <>
            <Navigation className="w-4 h-4" />
            Analyze Safest Routes
          </>
        )}
      </button>
    </form>
  );
}
