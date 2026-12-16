/**
 * TypeScript interfaces mirroring the Spotter Django REST API contract (SPEC Section 5).
 */

export type RiskLevel = "LOW" | "MODERATE" | "HIGH" | "SEVERE" | "NO_TRAVEL";

export type RiskScore = 1 | 2 | 3 | 4 | 5;

export type SampleIntervalMiles = 10 | 25 | 50;

export type HeatmapMetric = "risk" | "wind" | "precip";

export interface HealthResponse {
  status: "ok";
}

export interface LocationPoint {
  label: string;
  lat: number;
  lng: number;
}

export interface GeocodeResponse {
  results: LocationPoint[];
}

export interface RouteAnalyzeRequest {
  origin: LocationPoint | string;
  destination: LocationPoint | string;
  departure_time: string;
  load_weight_lbs: number;
  sample_interval_miles: SampleIntervalMiles;
  simulate_storm?: boolean;
}

export interface RouteAnalyzeMeta {
  origin: LocationPoint;
  destination: LocationPoint;
  departure_time: string;
  load_weight_lbs: number;
  sample_interval_miles: SampleIntervalMiles;
  warnings: string[];
}

export interface RouteGeometry {
  type: "LineString";
  coordinates: [number, number][];
}

export interface RouteSummary {
  no_travel_miles: number;
  severe_miles: number;
  high_miles: number;
  moderate_miles: number;
  low_miles: number;
  avg_risk_score: number;
  max_risk_level: RiskLevel;
  checkpoint_count: number;
}

export interface Checkpoint {
  index: number;
  lat: number;
  lng: number;
  mile_marker: number;
  segment_miles: number;
  eta: string;
  wind_mph: number;
  rain_in_hr: number;
  snow_in_hr: number;
  risk_level: RiskLevel;
  risk_score: RiskScore;
  triggered_rules: string[];
}

export interface RouteOption {
  id: string;
  rank: number;
  is_recommended: boolean;
  name: string;
  distance_miles: number;
  duration_minutes: number;
  eta: string;
  geometry: RouteGeometry;
  summary: RouteSummary;
  checkpoints: Checkpoint[];
}

export interface HeatmapPoint {
  lat: number;
  lng: number;
  hourly_risk: RiskScore[];
  hourly_wind: number[];
  hourly_precip: number[];
}

export interface HeatmapData {
  timestamps: string[];
  points: HeatmapPoint[];
}

export interface RouteAnalyzeResponse {
  meta: RouteAnalyzeMeta;
  recommended_route_id: string;
  recommendation_reason: string;
  all_routes_no_travel: boolean;
  routes: RouteOption[];
  heatmap: HeatmapData;
}

export interface ApiErrorResponse {
  error: string;
  details: Record<string, unknown>;
}
