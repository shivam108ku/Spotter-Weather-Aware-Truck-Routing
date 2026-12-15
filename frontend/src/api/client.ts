import type {
  ApiErrorResponse,
  GeocodeResponse,
  LocationPoint,
  RouteAnalyzeRequest,
  RouteAnalyzeResponse,
} from "../types/routing";

const API_BASE_URL = (
  import.meta.env.VITE_API_BASE_URL || "http://localhost:8000"
).replace(/\/+$/, "");

export class ApiError extends Error {
  status: number;
  details: Record<string, unknown>;

  constructor(
    message: string,
    status: number,
    details: Record<string, unknown> = {}
  ) {
    super(message);
    this.name = "ApiError";
    this.status = status;
    this.details = details;
  }
}

async function handleJsonResponse<T>(resp: Response): Promise<T> {
  const text = await resp.text();
  let parsed: unknown = null;
  try {
    parsed = text ? JSON.parse(text) : null;
  } catch {
    parsed = null;
  }

  if (!resp.ok) {
    const errPayload = parsed as Partial<ApiErrorResponse> | null;
    const message =
      errPayload?.error ||
      `Request failed with status ${resp.status} ${resp.statusText}`;
    throw new ApiError(message, resp.status, errPayload?.details || {});
  }

  return parsed as T;
}

export async function searchLocations(
  query: string,
  signal?: AbortSignal
): Promise<LocationPoint[]> {
  const trimmed = query.trim();
  if (trimmed.length < 2) {
    return [];
  }
  const url = `${API_BASE_URL}/api/geocode/?q=${encodeURIComponent(trimmed)}`;
  const resp = await fetch(url, { method: "GET", signal });
  const data = await handleJsonResponse<GeocodeResponse>(resp);
  return data.results;
}

export async function analyzeRoutes(
  payload: RouteAnalyzeRequest,
  signal?: AbortSignal
): Promise<RouteAnalyzeResponse> {
  const url = `${API_BASE_URL}/api/routes/analyze/`;
  const resp = await fetch(url, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(payload),
    signal,
  });
  return handleJsonResponse<RouteAnalyzeResponse>(resp);
}
