# SPEC.md — Spotter: Weather-Aware Truck Routing

## 1. Objective & Scope
Build a full-stack **React + Django** web application that helps a truck driver choose the safest route based on **weather conditions, load weight, and travel time**.

### Evaluation Priorities
- **40%** Routing, weather sampling, risk calculation, and recommendation logic
- **40%** UI, interactive map, and 0–48h heatmap smoothness and performance
- **15%** Code quality, modularity, and test coverage
- **5%** Documentation and walkthrough clarity

### Strict Scope Guardrails
- **Do NOT add** user authentication, accounts, login screens, or unnecessary database models.
- Prioritize **deterministic risk math**, **clean architecture**, and **smooth WebGL map/heatmap performance** over extra features.
- Do not expose third-party API keys in the frontend bundle; proxy all external routing, geocoding, and weather requests through Django.

---

## 2. Tech Stack & External Services

| Layer | Technology | Notes |
| :--- | :--- | :--- |
| **Backend** | Python 3.11+, Django 5, Django REST Framework (DRF), `httpx`, `django-cors-headers`, `python-dotenv`, `gunicorn`, `pytest` | Stateless API with `LocMemCache` (15–30 min TTL) for geocoding/weather caching. |
| **Frontend** | React 18, Vite, TypeScript, Tailwind CSS, `maplibre-gl`, `lucide-react` | Strict TypeScript interfaces mirroring backend serializers. |
| **Map & Heatmap** | **MapLibre GL JS** | Use native WebGL `line`, `circle`, and `heatmap` layers—do not render checkpoints as DOM markers. Configure basemap style via `VITE_MAP_STYLE_URL` (default to a free vector style such as OpenFreeMap or Carto Dark Matter; verify URL availability during setup). |
| **Routing & Geocoding** | **OpenRouteService (ORS)** (default) with clean adapter interface | Supports truck profile (`driving-hgv`), `alternative_routes`, and Pelias geocoding. Verify current free-tier rate limits and endpoint paths in ORS docs. |
| **Weather** | **Open-Meteo Forecast API** | Free, no API key required, supports batched multi-coordinate requests. Verify response `hourly_units` dynamically before applying thresholds. |

---

## 3. Target Repository Structure

```text
spotter-truck-routing/
├── SPEC.md
├── README.md
├── backend/
│   ├── manage.py
│   ├── requirements.txt
│   ├── .env.example
│   ├── pytest.ini
│   ├── config/
│   │   ├── settings.py
│   │   ├── urls.py
│   │   └── wsgi.py
│   └── routing/
│       ├── urls.py
│       ├── views.py
│       ├── serializers.py
│       ├── engine/
│       │   ├── __init__.py
│       │   ├── risk.py          # Pure risk & load classification functions
│       │   ├── ranking.py       # Distance-weighted aggregation & route sorting
│       │   └── geometry.py      # Haversine math, checkpoint sampling, corridor grid
│       ├── services/
│       │   ├── __init__.py
│       │   ├── geocoder.py      # Location search & coordinate resolution
│       │   ├── router.py        # 3-route fetching + detour fallback
│       │   └── weather.py       # Batched Open-Meteo fetching + hourly interpolation
│       └── tests/
│           ├── test_risk.py
│           ├── test_ranking.py
│           ├── test_geometry.py
│           └── test_api.py
└── frontend/
    ├── package.json
    ├── tsconfig.json
    ├── vite.config.ts
    ├── tailwind.config.js
    ├── .env.example
    └── src/
        ├── main.tsx
        ├── App.tsx
        ├── types/
        │   └── routing.ts       # Exact mirrors of backend JSON schemas
        ├── api/
        │   └── client.ts        # Typed fetch helpers for /geocode and /routes/analyze
        ├── components/
        │   ├── Sidebar/
        │   │   ├── TripForm.tsx
        │   │   ├── LocationInput.tsx
        │   │   ├── RouteCard.tsx
        │   │   └── RouteList.tsx
        │   ├── Map/
        │   │   ├── RouteMap.tsx          # MapLibre GL instance & WebGL layers
        │   │   ├── CheckpointPopup.tsx   # Detailed hazard & load-rule breakdown
        │   │   └── MapLegend.tsx
        │   └── Heatmap/
        │       └── ForecastSlider.tsx    # 0–48h scrubber + Play/Pause + metric toggle
        └── utils/
            ├── colors.ts        # Centralized risk palette
            └── format.ts        # ETA, duration, distance, unit formatters
```

---

## 4. Domain Rules & Mathematical Specification

All logic in `backend/routing/engine/` must be **pure, stateless, deterministic Python** with no network calls.

### 4.1 Risk Levels & Numeric Scores
```python
RISK_SCORES = {
    "LOW": 1,
    "MODERATE": 2,
    "HIGH": 3,
    "SEVERE": 4,
    "NO_TRAVEL": 5,
}
```

### 4.2 Weather Thresholds (Continuous Intervals)
Weather APIs return floating-point decimals. Use continuous intervals so no decimal value falls between brackets:

| Condition | LOW (1) | MODERATE (2) | HIGH (3) | SEVERE (4) | NO_TRAVEL (5) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Wind (mph)** | `< 25.0` | `25.0 <= w < 35.0` | `35.0 <= w < 45.0` | `45.0 <= w < 55.0` | `>= 55.0` |
| **Rain (in/hr)** | `< 0.10` | `0.10 <= r <= 0.25` | `0.25 < r <= 0.50` | `0.50 < r <= 1.00` | `> 1.00` |
| **Snow (in/hr)** | `< 0.50` | `0.50 <= s <= 1.00` | `1.00 < s <= 2.00` | `2.00 < s <= 3.00` | `> 3.00` |

### 4.3 Load Weight Escalation Rules
Evaluate in addition to base weather rules (`load_weight_lbs` is in pounds):
1. `wind_mph >= 55.0` (any load) → **`NO_TRAVEL`**
2. `45.0 <= wind_mph < 55.0` **AND** `load_weight_lbs > 30000` → **`NO_TRAVEL`**
3. `35.0 <= wind_mph < 45.0` **AND** `load_weight_lbs > 40000` → **`SEVERE`**

### 4.4 Checkpoint Risk Aggregation
- Compute the severity for wind, rain, snow, and load escalations independently.
- The checkpoint's final `risk_level` is the **maximum** severity across all evaluated rules.
- Return `triggered_rules: list[str]` containing human-readable reasons for any rule above `LOW` (e.g., `"Wind 47.2 mph + Load 35,000 lb -> NO_TRAVEL"`, `"Snow 1.4 in/hr -> HIGH"`).

### 4.5 Segment Distance Weighting
When sampling checkpoints along a route at `step` miles (`10`, `25`, or `50`):
- Assign each checkpoint `i` a `segment_miles` representing the corridor span it governs (midpoint-to-midpoint between adjacent checkpoints, clamped at `0` and `total_distance_miles`) so that:
  $$\sum_{i} \text{segment\_miles}_i = \text{total\_distance\_miles}$$
- Sum `segment_miles` grouped by `risk_level` to compute `no_travel_miles`, `severe_miles`, `high_miles`, `moderate_miles`, and `low_miles`.
- Compute distance-weighted average risk:
  $$\text{avg\_risk\_score} = \frac{\sum_{i} (\text{risk\_score}_i \times \text{segment\_miles}_i)}{\text{total\_distance\_miles}}$$

### 4.6 Route Recommendation Ranking
Sort candidate routes ascending by this exact priority tuple:
```python
sort_key = (
    round(route.summary.no_travel_miles, 2),   # Priority 0: avoid impassable segments first
    round(route.summary.severe_miles, 2),      # Priority 1: fewest Severe miles
    round(route.summary.high_miles, 2),        # Priority 2: fewest High miles
    round(route.summary.avg_risk_score, 4),    # Priority 3: lowest average risk
    round(route.duration_minutes, 2),          # Priority 4: shortest travel time
)
```
- Generate a concise `recommendation_reason` string explaining the decisive criterion against the runner-up route (e.g., `"Recommended: 0 Severe miles (vs. 50.0 mi on Route 2) and lowest average risk (1.24)."`).
- Set `all_routes_no_travel: bool = all(r.summary.no_travel_miles > 0 for r in routes)` so the UI can display a prominent **No Travel / Delay Departure** warning banner when every route hits a `NO_TRAVEL` hazard.

---

## 5. Backend API Contract

### 5.1 `GET /api/health/`
Returns `200 OK`:
```json
{ "status": "ok" }
```

### 5.2 `GET /api/geocode/?q=<query>`
Proxies location autocomplete (minimum 2 characters, cached 30 min). Returns top 5 results:
```json
{
  "results": [
    { "label": "Chicago, IL, USA", "lat": 41.8781, "lng": -87.6298 }
  ]
}
```

### 5.3 `POST /api/routes/analyze/`

#### Request Body
```json
{
  "origin": { "label": "Chicago, IL", "lat": 41.8781, "lng": -87.6298 },
  "destination": { "label": "Denver, CO", "lat": 39.7392, "lng": -104.9903 },
  "departure_time": "2026-12-15T14:00:00Z",
  "load_weight_lbs": 42000,
  "sample_interval_miles": 25
}
```
- Also accept plain strings for `origin`/`destination` (auto-geocoded on the backend if `lat`/`lng` are omitted).
- Validate `load_weight_lbs >= 0` (cap at reasonable upper limit like `200000`), `sample_interval_miles in (10, 25, 50)`, and valid ISO-8601 `departure_time`.

#### Response Body (`200 OK`)
```json
{
  "meta": {
    "origin": { "label": "Chicago, IL", "lat": 41.8781, "lng": -87.6298 },
    "destination": { "label": "Denver, CO", "lat": 39.7392, "lng": -104.9903 },
    "departure_time": "2026-12-15T14:00:00Z",
    "load_weight_lbs": 42000,
    "sample_interval_miles": 25,
    "warnings": []
  },
  "recommended_route_id": "route-1",
  "recommendation_reason": "Fewest Severe miles (0.0 mi) and lowest average risk (1.18).",
  "all_routes_no_travel": false,
  "routes": [
    {
      "id": "route-1",
      "rank": 1,
      "is_recommended": true,
      "name": "Route 1 (via I-80 W)",
      "distance_miles": 1002.4,
      "duration_minutes": 918.5,
      "eta": "2026-12-16T05:18:30Z",
      "geometry": {
        "type": "LineString",
        "coordinates": [[-87.6298, 41.8781]]
      },
      "summary": {
        "no_travel_miles": 0.0,
        "severe_miles": 0.0,
        "high_miles": 25.0,
        "moderate_miles": 125.0,
        "low_miles": 852.4,
        "avg_risk_score": 1.18,
        "max_risk_level": "HIGH",
        "checkpoint_count": 41
      },
      "checkpoints": [
        {
          "index": 0,
          "lat": 41.8781,
          "lng": -87.6298,
          "mile_marker": 0.0,
          "segment_miles": 12.5,
          "eta": "2026-12-15T14:00:00Z",
          "wind_mph": 18.4,
          "rain_in_hr": 0.0,
          "snow_in_hr": 0.0,
          "risk_level": "LOW",
          "risk_score": 1,
          "triggered_rules": []
        }
      ]
    }
  ],
  "heatmap": {
    "timestamps": ["2026-12-15T14:00:00Z", "... 49 hourly UTC ISO timestamps (0h to +48h) ..."],
    "points": [
      {
        "lat": 41.5,
        "lng": -90.2,
        "hourly_risk": [1, 1, 2, "... length 49 ..."],
        "hourly_wind": [14.2, 16.0, 26.1, "... length 49 ..."],
        "hourly_precip": [0.0, 0.0, 0.12, "... length 49 ..."]
      }
    ]
  }
}
```
- Return clean structured errors (`400` validation errors, `404` unresolvable location/no route found, `502`/`504` upstream API failure) in `{ "error": "Human-readable message", "details": {} }`.

---

## 6. Core Service Implementation Details

### 6.1 Guaranteeing 3 Distinct Routes (`services/router.py`)
1. Request up to 3 routes via ORS (`driving-hgv`, with fallback to `driving-car` if HGV fails on specific road segments) using `alternative_routes: { target_count: 3, share_factor: 0.7, weight_factor: 1.6 }`.
2. **Fallback when `< 3` routes are returned:** Compute the midpoint between origin and destination and offset it perpendicularly to the left and right by ~10–15% of straight-line distance to create via-waypoint detour requests.
3. Deduplicate routes whose geometries are nearly identical (e.g., distance difference `< 1%` and overlapping midpoints) and return up to 3 distinct routes.

### 6.2 Checkpoint Sampling & ETA Calculation (`engine/geometry.py`)
- Walk the route polyline using Haversine distance to interpolate exact `(lat, lng)` coordinates at `0, step, 2*step, ..., total_distance_miles` (always include origin `0` and destination `total_distance_miles`).
- Calculate each checkpoint's `eta`:
  - Use step/segment durations from the routing API where available; otherwise distribute `duration_minutes` proportionally by cumulative distance.
  - `checkpoint_eta = departure_time + timedelta(minutes=elapsed_minutes)`.

### 6.3 Batched Weather & Unit Safety (`services/weather.py`)
- **Open-Meteo Request Parameters:**
  - `hourly=wind_speed_10m,rain,snowfall`
  - `wind_speed_unit=mph`
  - `precipitation_unit=inch`
  - `timezone=UTC`
  - `forecast_days=5` (covers departure offsets + multi-day trips; append a warning to `meta.warnings` if a checkpoint ETA exceeds available forecast range and clamp to the latest available forecast hour).
- **Critical Unit Check:** Always inspect `hourly_units` in the Open-Meteo JSON response:
  - Open-Meteo sometimes returns `snowfall` in `cm` even when `precipitation_unit=inch` is set. If `hourly_units["snowfall"] == "cm"`, divide by `2.54` to convert to `in/hr`.
  - Similarly verify `wind_speed_10m` (`mp/h` vs `km/h`) and `rain` (`inch` vs `mm`).
- **Batching:** Group coordinates into chunks of ~40–50 points per Open-Meteo HTTP call using `httpx` with bounded concurrency (e.g., `ThreadPoolExecutor(max_workers=4)`), timeout (`15s`), and 1 retry on transient `5xx`/`429`.
- **ETA Interpolation:** For each checkpoint's `eta`, linearly interpolate `wind_mph`, `rain_in_hr`, and `snow_in_hr` between `floor(eta_hour)` and `ceil(eta_hour)`.

### 6.4 0–48 Hour Corridor Heatmap Grid (`engine/geometry.py` + `services/weather.py`)
- Build a regular lat/lng bounding-box grid across the union of all 3 routes (padded by ~0.4° / ~25–30 miles).
- Filter grid points to keep only those within ~35–45 miles of at least one route polyline, dynamically tuning grid spacing so the corridor contains **80 to 140 points total** (fast to fetch, smooth when rendered).
- Fetch 49 hourly values (`0h` through `+48h` starting at `departure_time` rounded to the current hour) in 2–3 batched Open-Meteo requests.
- Pre-compute `hourly_risk` (1–5) on the backend using `classify_checkpoint(..., load_weight_lbs)` so load-weight escalations are reflected directly in the heatmap.
- Also compute `hourly_precip = round(rain_in_hr + snow_in_hr, 2)` for the Precipitation heatmap toggle.

---

## 7. Frontend UI/UX & Performance Specification

### 7.1 Layout
- Full-viewport dispatch layout (`h-screen w-screen overflow-hidden flex`):
  - **Left Sidebar (`380px–420px`, collapsible on mobile):** Trip inputs at top, Route Summary Cards below.
  - **Right Canvas (`flex-1 relative`):** Full-bleed MapLibre GL map, top-right Risk Legend, top-center No Travel Banner (when applicable), bottom-center floating 0–48h Forecast Slider dock.

### 7.2 Sidebar Inputs & Route Cards
- **Inputs:**
  - Origin & Destination inputs with debounced (`300ms`) autocomplete dropdown calling `GET /api/geocode/`.
  - **Quick Demo Presets** (1-click fill for fast testing): e.g., `Chicago, IL → Denver, CO`, `Seattle, WA → Salt Lake City, UT`, `Dallas, TX → Atlanta, GA`.
  - Departure Date/Time (`datetime-local` input, defaulted to current time rounded to next 15 min).
  - Load Weight (`lbs`) numeric input + quick preset chips: `20,000 lb`, `35,000 lb`, `45,000 lb` (specifically designed to demonstrate the `>30,000 lb` and `>40,000 lb` rules).
  - Sampling Interval segmented control: `10 mi` | `25 mi` | `50 mi` (default `25 mi`).
- **Route Comparison Cards (all 3 routes):**
  - Recommended route pinned first with a clear `Recommended` badge and the `recommendation_reason` callout.
  - Display: Route Name, Total Duration, Distance, Final ETA, Average Risk Score, Max Risk Badge.
  - **Proportional Severity Bar:** Horizontal stacked bar showing percentage of Low / Moderate / High / Severe / No Travel miles with exact mile counts underneath.
  - Clicking a card selects/focuses that route on the map and fits bounds smoothly.

### 7.3 MapLibre GL Layers & Color Palette
Use consistent high-contrast colors across cards, checkpoints, legend, and heatmap:
- `LOW (1)`: `#22c55e` (Green)
- `MODERATE (2)`: `#eab308` (Yellow)
- `HIGH (3)`: `#f97316` (Orange)
- `SEVERE (4)`: `#ef4444` (Red)
- `NO_TRAVEL (5)`: `#a855f7` (Purple) or `#991b1b` (Dark Crimson with white border)

**Layer Stack (bottom to top):**
1. **Heatmap Layer (`heatmap`):** Native MapLibre WebGL heatmap driven by an in-memory GeoJSON source. Weight mapped cleanly to active metric (`Risk`, `Wind`, or `Precip`), zoom-responsive `heatmap-radius`, and opacity (`0.65`) so roads remain readable underneath.
2. **Alternative Route Polylines (`line`):** Muted slate/gray dashed or semi-transparent lines (`line-width: 4`).
3. **Selected / Recommended Route Polyline (`line`):** Bold cyan/blue (`#38bdf8`, `line-width: 6`) with dark casing underneath for contrast.
4. **Checkpoint Layer (`circle`):** GPU circle layer for the active route (or all routes with dimmer opacity on non-selected routes), colored by `risk_level`, with `circle-stroke-width: 2` and larger radius on hover.
5. **Origin & Destination Pins:** Crisp start/end markers.
6. **Checkpoint Popup:** Clicking/hovering a checkpoint opens a MapLibre popup showing Mile Marker, Local + UTC ETA, Wind (`mph`), Rain (`in/hr`), Snow (`in/hr`), Risk Badge, and `triggered_rules`.

### 7.4 Zero-Lag 0–48h Forecast Slider (`ForecastSlider.tsx`)
- **Hard Requirement:** Dragging or playing the 0–48h slider MUST NOT trigger any network requests.
- Keep `heatmap.points` in React state/ref. On frame index `t` (`0..48`):
  - Update the existing MapLibre GeoJSON source via `(map.getSource('weather-heatmap') as GeoJSONSource).setData(frameGeoJson)` inside a `requestAnimationFrame` throttle.
  - Pre-allocate or memoize the coordinate structure so frame switches only swap numeric weights.
- Controls in the floating bottom dock:
  - Play / Pause button (animates at ~4–5 frames/sec, looping `0 → 48`).
  - Range slider `0h` to `+48h` with formatted timestamp readout (`+14h • Wed 4:00 AM`).
  - Visibility toggle (`Heatmap On/Off`).
  - Metric switcher (`Composite Risk` | `Wind (mph)` | `Precip (in/hr)`).

---

## 8. Phased Execution Plan & Verification Gates

Build strictly in this order. Do not start the next phase until the current phase's verification gate passes.

### Phase 1: Project Scaffolding & Contracts
- Initialize `backend/` (Django + DRF + CORS + `pytest` + `/api/health/`) and `frontend/` (Vite + React + TS + Tailwind + MapLibre GL).
- Create `frontend/src/types/routing.ts` matching Section 5.
- **Gate:** `GET /api/health/` returns `200 OK`; `cd frontend && npx tsc --noEmit` passes.

### Phase 2: Pure Risk, Load, Geometry & Ranking Engine (TDD)
- Implement `risk.py`, `ranking.py`, and `geometry.py`.
- Write comprehensive `pytest` tests in `test_risk.py`, `test_ranking.py`, and `test_geometry.py` covering:
  - Every wind/rain/snow threshold boundary (`24.99` vs `25.0`, `34.99` vs `35.0`, `44.99` vs `45.0`, `54.99` vs `55.0`, rain `0.09/0.10/0.25/0.26/0.50/0.51/1.00/1.01`, snow `0.49/0.50/1.00/1.01/2.00/2.01/3.00/3.01`).
  - Load rule boundaries (`30,000` vs `30,001 lb` at `45 mph`; `40,000` vs `40,001 lb` at `35 mph`; `55 mph` at `0 lb`).
  - Multi-hazard precedence (e.g., calm wind + heavy snow).
  - All tie-breaker tiers in `ranking.py` (`no_travel_miles` → `severe_miles` → `high_miles` → `avg_risk_score` → `duration_minutes`).
  - Checkpoint segment distance sum matching total distance.
- **Gate:** `cd backend && pytest -v` passes all tests.

### Phase 3: External Services & `/api/routes/analyze/` Endpoint
- Implement `geocoder.py`, `router.py` (with 3-route detour fallback), and `weather.py` (batched Open-Meteo + unit verification + corridor grid).
- Wire up `views.py` and `serializers.py` with `LocMemCache` caching and structured error handling.
- Add mocked API tests in `test_api.py`.
- **Gate:** `pytest -v` passes AND a live `curl` to `POST /api/routes/analyze/` for `Chicago, IL → Denver, CO` (`42000 lb`, `25 mi`) returns 3 distinct routes, valid checkpoint ETAs, risk breakdowns, and a 49-frame heatmap payload.

### Phase 4: Sidebar, Route Cards & MapLibre Route/Checkpoint Visualization
- Build `TripForm`, `LocationInput`, `RouteList`, `RouteCard`, `RouteMap`, `CheckpointPopup`, and `MapLegend`.
- Wire live API calls with clean loading skeleton states and error alerts.
- **Gate:** `npm run build` succeeds; switching routes, clicking checkpoints, and toggling `10 / 25 / 50 mi` or load weights updates the map and recommendations cleanly with zero console errors.

### Phase 5: 0–48h Corridor Heatmap & Animation Dock
- Build `ForecastSlider.tsx` and wire the native MapLibre `heatmap` layer with `requestAnimationFrame` updates and Play/Pause animation.
- **Gate:** Scrubbing the slider rapidly from `0h` to `48h` produces smooth rendering and **0 network requests** in Browser DevTools.

### Phase 6: Polish, Docs & Deployment Prep
- Add production config (`gunicorn`, `CORS_ALLOWED_ORIGINS` from env, `ALLOWED_HOSTS`, `VITE_API_BASE_URL`).
- Write a clear `README.md` covering setup instructions, architecture, risk/load rules, API overview, and deployment steps.
- **Gate:** Full `pytest` suite passes, `frontend` production build succeeds cleanly, and an end-to-end manual walkthrough confirms all requirements work without errors.

---

## 9. Environment Variables

### `backend/.env.example`
```env
DJANGO_SECRET_KEY=change-me-in-production
DEBUG=True
ALLOWED_HOSTS=localhost,127.0.0.1
CORS_ALLOWED_ORIGINS=http://localhost:5173
ORS_API_KEY=your_openrouteservice_api_key_here
OPEN_METEO_BASE_URL=https://api.open-meteo.com/v1/forecast
```

### `frontend/.env.example`
```env
VITE_API_BASE_URL=http://localhost:8000
VITE_MAP_STYLE_URL=https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json
```