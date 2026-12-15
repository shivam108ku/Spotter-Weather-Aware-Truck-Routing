import { AlertCircle, CheckCircle2, Route } from "lucide-react";
import type { RouteAnalyzeResponse } from "../../types/routing";
import { RouteCard } from "./RouteCard";

interface RouteListProps {
  analysis: RouteAnalyzeResponse | null;
  selectedRouteId: string | null;
  isLoading: boolean;
  error: string | null;
  onSelectRoute: (routeId: string) => void;
}

export function RouteList({
  analysis,
  selectedRouteId,
  isLoading,
  error,
  onSelectRoute,
}: RouteListProps) {
  if (error) {
    return (
      <div className="rounded-xl bg-red-950/50 border border-red-500/40 p-3.5 flex items-start gap-2.5 text-xs text-red-200">
        <AlertCircle className="w-4 h-4 text-red-400 shrink-0 mt-0.5" />
        <div>
          <div className="font-semibold text-red-100 mb-0.5">
            Unable to analyze routes
          </div>
          <p className="text-red-200/90 leading-relaxed">{error}</p>
        </div>
      </div>
    );
  }

  if (isLoading) {
    return (
      <div className="space-y-3" aria-busy="true" aria-label="Loading routes">
        {[1, 2, 3].map((idx) => (
          <div
            key={idx}
            className="rounded-xl p-3.5 border border-slate-800 bg-slate-900/50 animate-pulse space-y-2.5"
          >
            <div className="flex justify-between">
              <div className="h-4 w-40 bg-slate-800 rounded" />
              <div className="h-4 w-16 bg-slate-800 rounded" />
            </div>
            <div className="grid grid-cols-3 gap-2">
              <div className="h-8 bg-slate-800/80 rounded" />
              <div className="h-8 bg-slate-800/80 rounded" />
              <div className="h-8 bg-slate-800/80 rounded" />
            </div>
            <div className="h-2.5 w-full bg-slate-800 rounded-full" />
          </div>
        ))}
      </div>
    );
  }

  if (!analysis) {
    return (
      <div className="rounded-xl border border-dashed border-slate-800 bg-slate-900/30 p-5 text-center space-y-2">
        <Route className="w-7 h-7 text-slate-500 mx-auto" />
        <p className="text-xs text-slate-300 font-medium">
          Enter an origin, destination, and load weight to compare 3 weather-scored truck routes.
        </p>
        <p className="text-[11px] text-slate-500">
          Or pick a quick demo corridor above to inspect live conditions immediately.
        </p>
      </div>
    );
  }

  return (
    <div className="space-y-3">
      {/* Recommendation Callout */}
      <div
        className={`rounded-xl p-3 border text-xs flex items-start gap-2 ${
          analysis.all_routes_no_travel
            ? "bg-purple-950/50 border-purple-500/40 text-purple-100"
            : "bg-sky-950/40 border-sky-500/30 text-sky-100"
        }`}
      >
        <CheckCircle2
          className={`w-4 h-4 shrink-0 mt-0.5 ${
            analysis.all_routes_no_travel ? "text-purple-300" : "text-sky-400"
          }`}
        />
        <p className="leading-relaxed">{analysis.recommendation_reason}</p>
      </div>

      {/* Route Cards */}
      <div className="space-y-2.5">
        {analysis.routes.map((route) => (
          <RouteCard
            key={route.id}
            route={route}
            isSelected={route.id === selectedRouteId}
            onSelect={onSelectRoute}
          />
        ))}
      </div>
    </div>
  );
}
