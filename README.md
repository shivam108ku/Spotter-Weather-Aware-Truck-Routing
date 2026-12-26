# Spotter — Weather-Aware Truck Routing

A full-stack **React + TypeScript + MapLibre GL + Django REST Framework** dispatch tool that compares up to 3 truck routes using continuous weather risk intervals, load-weight wind escalation rules, ETA-interpolated route checkpoints, and a zero-network 0–48 hour corridor heatmap.

---

## Architecture Overview

```text
├── backend/
│   ├── config/                # Stateless Django 5 + DRF settings & WSGI entry
│   └── routing/
│       ├── engine/            # Pure, deterministic Python (zero network calls)
│       │   ├── risk.py        # Continuous weather brackets & load-weight rules
│       │   ├── ranking.py     # Distance-weighted summary & 5-tier route sort
│       │   └── geometry.py    # Haversine math, checkpoint sampling, corridor grid
│       ├── services/          # External API adapters + LocMemCache
│       │   ├── geocoder.py    # ORS Pelias primary + Photon OSM fallback
│       │   ├── router.py      # ORS driving-hgv primary + OSRM/detour fallback
│       │   └── weather.py     # Batched Open-Meteo client + unit normalization
│       └── tests/             # pytest suite (58 unit & mocked API tests)
└── frontend/
    └── src/
        ├── types/routing.ts   # Strict TypeScript mirrors of API schemas
        ├── api/client.ts      # Typed fetch client for /geocode & /routes/analyze
        ├── ai/routeContext.ts # Live trip/weather prompt builder for AI Connect
        └── components/
            ├── Copilot/       # RouteCopilot (TensorPass AI Connect chat drawer)
            ├── Sidebar/       # TripForm, LocationInput, RouteList, RouteCard
            ├── Map/           # RouteMap (WebGL layers), CheckpointPopup, MapLegend
            └── Heatmap/       # ForecastSlider (0–48h rAF-throttled animation)
```

---

## Weather & Load-Weight Risk Rules

Each checkpoint along a route is evaluated at its interpolated UTC arrival time (`ETA`) across three independent continuous weather dimensions plus truck load-weight escalations:

| Condition | LOW (1) | MODERATE (2) | HIGH (3) | SEVERE (4) | NO_TRAVEL (5) |
| :--- | :--- | :--- | :--- | :--- | :--- |
| **Wind (mph)** | `< 25.0` | `25.0 <= w < 35.0` | `35.0 <= w < 45.0` | `45.0 <= w < 55.0` | `>= 55.0` |
| **Rain (in/hr)** | `< 0.10` | `0.10 <= r <= 0.25` | `0.25 < r <= 0.50` | `0.50 < r <= 1.00` | `> 1.00` |
| **Snow (in/hr)** | `< 0.50` | `0.50 <= s <= 1.00` | `1.00 < s <= 2.00` | `2.00 < s <= 3.00` | `> 3.00` |

### Load-Weight Escalations
1. `wind_mph >= 55.0` (any load) → **`NO_TRAVEL`**
2. `45.0 <= wind_mph < 55.0` **AND** `load_weight_lbs > 30,000` → **`NO_TRAVEL`**
3. `35.0 <= wind_mph < 45.0` **AND** `load_weight_lbs > 40,000` → **`SEVERE`**

### Route Recommendation Ranking
Candidate routes are ranked ascending by:
1. `no_travel_miles` (avoid impassable corridors first)
2. `severe_miles`
3. `high_miles`
4. `avg_risk_score` (distance-weighted across midpoint-to-midpoint `segment_miles`)
5. `duration_minutes`

---

## Local Development Setup

### 1. Backend (Django + DRF)
```bash
cd backend
python -m venv .venv
# Windows: .venv\Scripts\activate  |  macOS/Linux: source .venv/bin/activate
pip install -r requirements.txt
cp .env.example .env
```

Optional: set `ORS_API_KEY` in `backend/.env` to use OpenRouteService `driving-hgv` routing and Pelias geocoding. When `ORS_API_KEY` is omitted or left as the placeholder, the backend automatically uses the zero-key OSRM + Photon fallback adapters.

Run the test suite and start the API server:
```bash
pytest -v
python manage.py runserver 8000
```

### 2. Frontend (React + Vite + MapLibre GL)
```bash
cd frontend
npm install
cp .env.example .env
npm run dev
```

Open `http://localhost:5173`.

Optional: to enable free answers in the AI Route Copilot for visitors without the AI Wallet browser extension, set `VITE_TENSORPASS_SITE_KEY` in `frontend/.env` to your public `tpk_...` key from `https://plan.tensorpass.app/sites` (or run `npx @tensorpass/aiconnect site-key <your-domain>`).

---

## AI Route Copilot (TensorPass AI Connect)

The frontend integrates [`@tensorpass/aiconnect`](https://github.com/tensorpass/aiconnect) directly inside a custom Spotter-themed **AI Route Copilot** drawer (`frontend/src/components/Copilot/RouteCopilot.tsx`):

- **Bring-your-own-AI architecture:** Runs on each visitor's own AI account (ChatGPT, Claude, Gemini, Grok, OpenRouter, or TensorPass plan) via AI Wallet — zero LLM API keys or per-query billing on the Spotter backend.
- **Live route & weather context:** Automatically injects the active trip metadata, load-weight escalation rules, ranked route summaries, and highest-risk checkpoints (`frontend/src/ai/routeContext.ts`) into every conversation turn.
- **Streaming & controls:** Uses `runConversation` and `answeringState` from `@tensorpass/aiconnect` with streaming output, abort/stop handling, contextual quick prompts, and automatic AI Wallet connection detection.

---

## API Endpoints

- `GET /api/health/` — Returns `200 OK` `{ "status": "ok" }`.
- `GET /api/geocode/?q=<query>` — Autocomplete search (min 2 chars, cached 30 min, up to 5 results).
- `POST /api/routes/analyze/` — Accepts `origin`, `destination`, `departure_time` (ISO-8601), `load_weight_lbs` (`0..200000`), and `sample_interval_miles` (`10 | 25 | 50`). Returns up to 3 ranked routes, checkpoint risk breakdowns, and a 49-frame (`0h..+48h`) corridor heatmap grid (`80–140` points).

---

## Production Deployment Notes

1. **Backend (Gunicorn / Linux):**
   - Set `DEBUG=False`, a strong `DJANGO_SECRET_KEY`, `ALLOWED_HOSTS`, and `CORS_ALLOWED_ORIGINS` (matching your frontend domain).
   - Start with:
     ```bash
     gunicorn config.wsgi:application --bind 0.0.0.0:8000 --workers 3
     ```
2. **Frontend (Static Bundle):**
   - Set `VITE_API_BASE_URL` to your deployed backend URL and `VITE_MAP_STYLE_URL` to your MapLibre vector style URL.
   - Build with `npm run build` and serve `frontend/dist/`.
