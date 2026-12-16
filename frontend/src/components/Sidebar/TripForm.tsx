import {
  ArrowUpDown,
  Clock,
  CloudLightning,
  Loader2,
  Navigation,
  Scale,
} from "lucide-react";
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
  simulateStorm: boolean;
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

  function applyDemoPreset(preset: DemoPreset, simulateStorm = false) {
    const next: TripFormValues = {
      ...values,
      originText: preset.origin.label,
      originPoint: preset.origin,
      destinationText: preset.destination.label,
      destinationPoint: preset.destination,
      simulateStorm,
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
      {/* Quick Demo Corridors + High-Risk Storm Demo */}
      <div className="space-y-1.5">
        <div className="flex items-center gap-1.5 flex-wrap">
          <span className="text-[10px] font-semibold uppercase tracking-wider text-slate-400 mr-0.5">
            Live Presets:
          </span>
          {DEMO_PRESETS.map((preset) => (
            <button
              key={preset.label}
              type="button"
              disabled={isLoading}
              onClick={() => applyDemoPreset(preset, false)}
              className="px-2.5 py-1 rounded-full text-[11px] font-medium bg-slate-100 hover:bg-blue-50 text-slate-700 hover:text-[#1a73e8] border border-slate-200 hover:border-blue-200 transition disabled:opacity-50"
            >
              {preset.label}
            </button>
          ))}
        </div>

        <button
          type="button"
          disabled={isLoading}
          onClick={() => applyDemoPreset(DEMO_PRESETS[0], true)}
          className={`w-full px-3 py-1.5 rounded-lg text-xs font-semibold border flex items-center justify-center gap-1.5 transition disabled:opacity-50 ${
            values.simulateStorm
              ? "bg-amber-50 border-amber-400 text-amber-900 ring-1 ring-amber-300"
              : "bg-orange-50/70 hover:bg-orange-100/80 border-orange-200 text-orange-800"
          }`}
        >
          <CloudLightning className="w-3.5 h-3.5 text-orange-600" />
          Try High-Risk Storm Demo (Wind + Snow + Load Rules)
        </button>
      </div>

      {/* Connected Google-Maps Style Origin & Destination Box */}
      <div className="bg-slate-50/90 border border-slate-200 rounded-xl p-2.5 flex items-center gap-2">
        <div className="flex flex-col items-center justify-between py-2.5 pl-1 shrink-0 h-[78px]">
          <span className="w-3 h-3 rounded-full bg-white border-[3px] border-emerald-600 shadow-xs" />
          <span className="w-px flex-1 border-l-2 border-dotted border-slate-300 my-1" />
          <span className="w-3 h-3 rounded-full bg-[#ea4335] ring-2 ring-red-100" />
        </div>

        <div className="flex-1 min-w-0 space-y-2">
          <LocationInput
            id="origin-input"
            label="Origin"
            placeholder="Choose starting point..."
            value={values.originText}
            selectedPoint={values.originPoint}
            compact
            onChangeText={(text) =>
              onChange({
                ...values,
                originText: text,
                originPoint: null,
                simulateStorm: false,
              })
            }
            onSelectPoint={(pt) =>
              onChange({
                ...values,
                originText: pt.label,
                originPoint: pt,
                simulateStorm: false,
              })
            }
          />
          <LocationInput
            id="destination-input"
            label="Destination"
            placeholder="Choose destination..."
            value={values.destinationText}
            selectedPoint={values.destinationPoint}
            compact
            onChangeText={(text) =>
              onChange({
                ...values,
                destinationText: text,
                destinationPoint: null,
                simulateStorm: false,
              })
            }
            onSelectPoint={(pt) =>
              onChange({
                ...values,
                destinationText: pt.label,
                destinationPoint: pt,
                simulateStorm: false,
              })
            }
          />
        </div>

        <button
          type="button"
          onClick={handleSwap}
          title="Reverse starting point and destination"
          className="p-2 rounded-full text-slate-500 hover:text-[#1a73e8] hover:bg-white border border-transparent hover:border-slate-200 transition shrink-0"
        >
          <ArrowUpDown className="w-4 h-4" />
        </button>
      </div>

      {/* Departure Time */}
      <div>
        <label
          htmlFor="departure-input"
          className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-slate-500 mb-1"
        >
          <Clock className="w-3.5 h-3.5 text-slate-400" />
          Depart At (Local)
        </label>
        <input
          id="departure-input"
          type="datetime-local"
          value={values.departureLocal}
          onChange={(e) =>
            onChange({ ...values, departureLocal: e.target.value })
          }
          className="w-full bg-white border border-slate-200 rounded-lg px-3 py-2 text-sm text-slate-900 focus:outline-none focus:ring-2 focus:ring-[#1a73e8]/25 focus:border-[#1a73e8]"
        />
      </div>

      {/* Load Weight & Sampling Interval */}
      <div className="bg-slate-50/90 border border-slate-200 rounded-xl p-3 space-y-2.5">
        <div>
          <div className="flex items-center justify-between mb-1.5">
            <label
              htmlFor="load-weight-input"
              className="text-[11px] font-semibold uppercase tracking-wider text-slate-500 flex items-center gap-1.5"
            >
              <Scale className="w-3.5 h-3.5 text-slate-400" />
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
                    className={`px-2 py-0.5 rounded-full text-[11px] font-medium border transition ${
                      active
                        ? "bg-blue-50 border-[#1a73e8]/50 text-[#1a73e8]"
                        : "bg-white border-slate-200 text-slate-600 hover:bg-slate-100"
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
            className="w-full bg-white border border-slate-200 rounded-lg px-3 py-1.5 text-sm text-slate-900 font-mono tabular-nums focus:outline-none focus:ring-2 focus:ring-[#1a73e8]/25 focus:border-[#1a73e8]"
          />
          <p className="text-[11px] text-slate-500 mt-1">{loadRuleHint}</p>
        </div>

        <div className="pt-2 border-t border-slate-200 flex items-center justify-between gap-2">
          <span className="text-[11px] font-semibold uppercase tracking-wider text-slate-500">
            Sample Step
          </span>
          <div className="grid grid-cols-3 gap-1 bg-slate-200/70 p-0.5 rounded-lg w-44">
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
                      ? "bg-white text-[#1a73e8] font-semibold shadow-sm"
                      : "text-slate-600 hover:text-slate-900"
                  }`}
                >
                  {interval} mi
                </button>
              );
            })}
          </div>
        </div>
      </div>

      {/* Primary Action Button */}
      <button
        type="submit"
        disabled={!canSubmit}
        className="w-full py-2.5 px-4 rounded-xl bg-[#1a73e8] hover:bg-[#1557b0] active:bg-[#174ea6] text-white font-semibold text-sm flex items-center justify-center gap-2 transition disabled:opacity-50 disabled:cursor-not-allowed shadow-md shadow-blue-600/20"
      >
        {isLoading ? (
          <>
            <Loader2 className="w-4 h-4 animate-spin" />
            Analyzing Routes &amp; Weather...
          </>
        ) : (
          <>
            <Navigation className="w-4 h-4" />
            {values.simulateStorm ? "Re-run Storm Demo" : "Get Safest Routes"}
          </>
        )}
      </button>
    </form>
  );
}
