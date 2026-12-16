import { useRef, useState } from "react";
import {
  AlertTriangle,
  Info,
  PanelLeftClose,
  PanelLeftOpen,
} from "lucide-react";
import { ApiError, analyzeRoutes } from "./api/client";
import { ForecastSlider } from "./components/Heatmap/ForecastSlider";
import { MapLegend } from "./components/Map/MapLegend";
import { RouteMap } from "./components/Map/RouteMap";
import { RouteList } from "./components/Sidebar/RouteList";
import {
  TripForm,
  type TripFormValues,
} from "./components/Sidebar/TripForm";
import type { HeatmapMetric, RouteAnalyzeResponse } from "./types/routing";
import {
  getDefaultDepartureLocalInput,
  localInputToUtcIso,
} from "./utils/format";

function SpotterLogo() {
  return (
    <div className="flex items-center gap-2.5">
      <div className="w-8 h-8 rounded-lg bg-white/10 border border-white/15 flex items-center justify-center">
        <svg
          width="20"
          height="14"
          viewBox="0 0 24 16"
          fill="none"
          aria-hidden="true"
        >
          <circle cx="5" cy="6" r="3" fill="#ef4444" />
          <circle cx="12" cy="10" r="2.5" fill="#99f6e4" />
          <circle cx="19" cy="10" r="2.5" fill="#e2e8f0" />
        </svg>
      </div>
      <div>
        <div className="flex items-baseline gap-1.5">
          <h1 className="text-base font-bold tracking-tight text-white leading-none">
            spotter
          </h1>
          <span className="text-[10px] font-semibold uppercase tracking-widest text-teal-300">
            Routing
          </span>
        </div>
        <p className="text-[11px] text-teal-100/75 mt-0.5">
          Weather-Aware Truck Dispatch
        </p>
      </div>
    </div>
  );
}

export function App() {
  const [formValues, setFormValues] = useState<TripFormValues>(() => ({
    originText: "Chicago, IL",
    originPoint: { label: "Chicago, IL", lat: 41.8781, lng: -87.6298 },
    destinationText: "Denver, CO",
    destinationPoint: { label: "Denver, CO", lat: 39.7392, lng: -104.9903 },
    departureLocal: getDefaultDepartureLocalInput(),
    loadWeightLbs: 42000,
    sampleIntervalMiles: 25,
    simulateStorm: false,
  }));

  const [analysis, setAnalysis] = useState<RouteAnalyzeResponse | null>(null);
  const [selectedRouteId, setSelectedRouteId] = useState<string | null>(null);
  const [isLoading, setIsLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [mapTheme, setMapTheme] = useState<"map" | "dark">("map");

  const [heatmapFrameIndex, setHeatmapFrameIndex] = useState(0);
  const [heatmapPlaying, setHeatmapPlaying] = useState(false);
  const [heatmapVisible, setHeatmapVisible] = useState(true);
  const [heatmapMetric, setHeatmapMetric] = useState<HeatmapMetric>("risk");

  const abortRef = useRef<AbortController | null>(null);

  async function handleAnalyze(overrideValues?: TripFormValues) {
    const active = overrideValues ?? formValues;
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;

    setIsLoading(true);
    setError(null);
    setHeatmapPlaying(false);

    try {
      const result = await analyzeRoutes(
        {
          origin: active.originPoint ?? active.originText.trim(),
          destination: active.destinationPoint ?? active.destinationText.trim(),
          departure_time: localInputToUtcIso(active.departureLocal),
          load_weight_lbs: active.loadWeightLbs,
          sample_interval_miles: active.sampleIntervalMiles,
          simulate_storm: active.simulateStorm,
        },
        controller.signal
      );

      setAnalysis(result);
      setSelectedRouteId(
        result.recommended_route_id || result.routes[0]?.id || null
      );
      setHeatmapFrameIndex(0);
    } catch (err) {
      if ((err as Error).name === "AbortError") return;
      if (err instanceof ApiError) {
        setError(err.message);
      } else {
        setError("Failed to connect to the routing analysis service.");
      }
    } finally {
      if (abortRef.current === controller) {
        setIsLoading(false);
      }
    }
  }

  return (
    <div className="h-screen w-screen overflow-hidden flex bg-slate-100 text-slate-900">
      {/* Left Dispatch Sidebar */}
      <aside
        className={`${
          sidebarOpen ? "w-full sm:w-[390px] lg:w-[410px]" : "w-0"
        } shrink-0 h-full bg-white border-r border-slate-200 flex flex-col transition-all duration-200 overflow-hidden z-20 shadow-lg`}
      >
        {/* Spotter Deep-Teal Brand Header */}
        <header className="px-4 py-3 bg-[#042f3c] flex items-center justify-between shrink-0">
          <SpotterLogo />
          <button
            type="button"
            onClick={() => setSidebarOpen(false)}
            title="Collapse sidebar"
            className="p-1.5 rounded-lg text-teal-100 hover:text-white hover:bg-white/10 sm:hidden"
          >
            <PanelLeftClose className="w-4 h-4" />
          </button>
        </header>

        {/* Scrollable Trip Form & Route Cards */}
        <div className="flex-1 overflow-y-auto p-4 space-y-4">
          <TripForm
            values={formValues}
            isLoading={isLoading}
            onChange={setFormValues}
            onSubmit={handleAnalyze}
          />

          <div className="pt-3 border-t border-slate-200">
            <div className="flex items-center justify-between mb-2.5">
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-slate-500">
                Route Options
              </h2>
              {analysis && (
                <span className="text-[11px] text-slate-500 tabular-nums">
                  {analysis.routes.length} routes ·{" "}
                  {analysis.meta.sample_interval_miles} mi step
                </span>
              )}
            </div>

            <RouteList
              analysis={analysis}
              selectedRouteId={selectedRouteId}
              isLoading={isLoading}
              error={error}
              onSelectRoute={setSelectedRouteId}
            />
          </div>
        </div>
      </aside>

      {/* Right Google-Style Interactive Map Canvas */}
      <main
        className={`flex-1 relative h-full ${
          mapTheme === "dark" ? "dark bg-slate-900" : "bg-[#e5e7eb]"
        }`}
      >
        {!sidebarOpen && (
          <button
            type="button"
            onClick={() => setSidebarOpen(true)}
            className="absolute top-3 left-3 z-20 px-3 py-2 rounded-xl bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 text-slate-800 dark:text-slate-100 hover:text-[#1a73e8] flex items-center gap-1.5 text-xs font-semibold shadow-lg"
          >
            <PanelLeftOpen className="w-4 h-4 text-[#1a73e8] dark:text-sky-400" />
            Trip Planner
          </button>
        )}

        <RouteMap
          analysis={analysis}
          selectedRouteId={selectedRouteId}
          onSelectRoute={setSelectedRouteId}
          baseMode={mapTheme}
          onChangeBaseMode={setMapTheme}
          heatmapVisible={heatmapVisible}
          heatmapMetric={heatmapMetric}
          heatmapFrameIndex={heatmapFrameIndex}
        />

        {/* Top-Center No-Travel Banner & Notices */}
        <div className="absolute top-3 left-3 right-3 sm:right-[245px] z-10 flex flex-col items-center gap-2 pointer-events-none">
          {analysis?.all_routes_no_travel && (
            <div className="pointer-events-auto max-w-lg bg-purple-900/95 border border-purple-400 text-white px-4 py-2.5 rounded-xl shadow-2xl flex items-center gap-2.5 text-xs backdrop-blur-md">
              <AlertTriangle className="w-5 h-5 text-purple-200 shrink-0" />
              <div>
                <div className="font-bold uppercase tracking-wide">
                  No Travel / Delay Departure Recommended
                </div>
                <div className="text-purple-100">
                  Every candidate route encounters a No-Travel wind or precipitation hazard for this load.
                </div>
              </div>
            </div>
          )}

          {analysis && analysis.meta.warnings.length > 0 && (
            <div className="pointer-events-auto max-w-full bg-white/95 dark:bg-slate-900/95 border border-slate-200 dark:border-slate-700 text-slate-600 dark:text-slate-200 px-3 py-1 rounded-full text-[11px] flex items-center gap-1.5 backdrop-blur-md shadow-md">
              <Info className="w-3.5 h-3.5 text-[#1a73e8] dark:text-sky-400 shrink-0" />
              <span className="truncate">{analysis.meta.warnings[0]}</span>
            </div>
          )}
        </div>

        {/* Top-Right Risk Legend */}
        <div className="absolute top-3 right-3 z-10 hidden sm:block">
          <MapLegend />
        </div>

        {/* Bottom-Center 0-48h Forecast Slider Dock */}
        {analysis && analysis.heatmap.timestamps.length > 0 && (
          <div className="absolute bottom-3 left-11 right-12 z-10 flex justify-center pointer-events-none">
            <ForecastSlider
              timestamps={analysis.heatmap.timestamps}
              points={analysis.heatmap.points}
              frameIndex={heatmapFrameIndex}
              isPlaying={heatmapPlaying}
              visible={heatmapVisible}
              metric={heatmapMetric}
              onChangeFrame={setHeatmapFrameIndex}
              onTogglePlay={() => setHeatmapPlaying((p) => !p)}
              onToggleVisible={() => setHeatmapVisible((v) => !v)}
              onChangeMetric={setHeatmapMetric}
            />
          </div>
        )}
      </main>
    </div>
  );
}

export default App;
