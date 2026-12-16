import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { Layers, LocateFixed } from "lucide-react";
import maplibregl, {
  type GeoJSONSource,
  type Map as MapLibreMap,
} from "maplibre-gl";
import type {
  Checkpoint,
  HeatmapMetric,
  RouteAnalyzeResponse,
  RouteOption,
} from "../../types/routing";
import { RISK_PALETTE } from "../../utils/colors";
import { formatDurationMinutes } from "../../utils/format";
import { CheckpointPopup } from "./CheckpointPopup";

type BaseMapMode = "map" | "dark";

const LIGHT_MAP_STYLE =
  import.meta.env.VITE_MAP_STYLE_URL ||
  "https://basemaps.cartocdn.com/gl/voyager-gl-style/style.json";

const DARK_MAP_STYLE =
  "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

function getStyleForMode(mode: BaseMapMode): string {
  return mode === "dark" ? DARK_MAP_STYLE : LIGHT_MAP_STYLE;
}

function getHeatmapColorExpression(
  metric: HeatmapMetric
): maplibregl.ExpressionSpecification {
  if (metric === "wind") {
    return [
      "interpolate",
      ["linear"],
      ["heatmap-density"],
      0,
      "rgba(56, 189, 248, 0)",
      0.16,
      "rgba(56, 189, 248, 0.45)",
      0.42,
      "rgba(234, 179, 8, 0.78)",
      0.66,
      "rgba(249, 115, 22, 0.88)",
      0.85,
      "rgba(239, 68, 68, 0.92)",
      1.0,
      "rgba(168, 85, 247, 0.96)",
    ];
  }
  if (metric === "precip") {
    return [
      "interpolate",
      ["linear"],
      ["heatmap-density"],
      0,
      "rgba(96, 165, 250, 0)",
      0.18,
      "rgba(96, 165, 250, 0.50)",
      0.48,
      "rgba(37, 99, 235, 0.82)",
      0.75,
      "rgba(124, 58, 237, 0.90)",
      1.0,
      "rgba(168, 85, 247, 0.96)",
    ];
  }
  return [
    "interpolate",
    ["linear"],
    ["heatmap-density"],
    0,
    "rgba(34, 197, 94, 0)",
    0.15,
    "rgba(34, 197, 94, 0.42)",
    0.38,
    "rgba(234, 179, 8, 0.78)",
    0.62,
    "rgba(249, 115, 22, 0.88)",
    0.84,
    "rgba(239, 68, 68, 0.92)",
    1.0,
    "rgba(168, 85, 247, 0.96)",
  ];
}

function getGridPointColorExpression(
  metric: HeatmapMetric
): maplibregl.ExpressionSpecification {
  if (metric === "wind") {
    return [
      "step",
      ["get", "wind"],
      "#38bdf8",
      25,
      "#eab308",
      35,
      "#f97316",
      45,
      "#ef4444",
      55,
      "#a855f7",
    ];
  }
  if (metric === "precip") {
    return [
      "step",
      ["get", "precip"],
      "#93c5fd",
      0.1,
      "#60a5fa",
      0.25,
      "#2563eb",
      0.5,
      "#7c3aed",
      1.0,
      "#a855f7",
    ];
  }
  return [
    "match",
    ["get", "risk"],
    1,
    RISK_PALETTE.LOW.hex,
    2,
    RISK_PALETTE.MODERATE.hex,
    3,
    RISK_PALETTE.HIGH.hex,
    4,
    RISK_PALETTE.SEVERE.hex,
    5,
    RISK_PALETTE.NO_TRAVEL.hex,
    RISK_PALETTE.LOW.hex,
  ];
}

const EMPTY_FC: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

interface RouteMapProps {
  analysis: RouteAnalyzeResponse | null;
  selectedRouteId: string | null;
  onSelectRoute: (routeId: string) => void;
  baseMode: BaseMapMode;
  onChangeBaseMode: (mode: BaseMapMode) => void;
  heatmapVisible?: boolean;
  heatmapMetric?: HeatmapMetric;
  heatmapFrameIndex?: number;
}

interface ActivePopupState {
  checkpoint: Checkpoint;
  routeName: string;
  lngLat: [number, number];
}

interface HoveredGridPoint {
  lat: number;
  lng: number;
  risk: number;
  wind: number;
  precip: number;
}

interface HeatmapFeatureProps {
  weight: number;
  risk: number;
  wind: number;
  precip: number;
}

function buildRoutesGeoJson(routes: RouteOption[]): GeoJSON.FeatureCollection {
  return {
    type: "FeatureCollection",
    features: routes.map((r) => ({
      type: "Feature",
      properties: { routeId: r.id },
      geometry: r.geometry,
    })),
  };
}

function buildEndpointsGeoJson(
  analysis: RouteAnalyzeResponse | null
): GeoJSON.FeatureCollection {
  if (!analysis) return EMPTY_FC;
  const { origin, destination } = analysis.meta;
  return {
    type: "FeatureCollection",
    features: [
      {
        type: "Feature",
        properties: { kind: "origin", label: "A" },
        geometry: { type: "Point", coordinates: [origin.lng, origin.lat] },
      },
      {
        type: "Feature",
        properties: { kind: "destination", label: "B" },
        geometry: {
          type: "Point",
          coordinates: [destination.lng, destination.lat],
        },
      },
    ],
  };
}

function buildRouteCalloutsGeoJson(
  routes: RouteOption[],
  selectedRouteId: string | null
): GeoJSON.FeatureCollection {
  const fractions = [0.5, 0.36, 0.65];
  return {
    type: "FeatureCollection",
    features: routes
      .filter((r) => r.geometry.coordinates.length >= 2)
      .map((r, idx) => {
        const coords = r.geometry.coordinates;
        const frac = fractions[idx % fractions.length];
        const pt = coords[Math.min(coords.length - 1, Math.floor(coords.length * frac))];
        const isSelected = r.id === selectedRouteId;
        const dur = formatDurationMinutes(r.duration_minutes);
        const tag = r.is_recommended ? `${dur} · Best` : dur;
        return {
          type: "Feature",
          properties: {
            routeId: r.id,
            selected: isSelected,
            label: tag,
          },
          geometry: { type: "Point", coordinates: pt },
        };
      }),
  };
}

export function RouteMap({
  analysis,
  selectedRouteId,
  onSelectRoute,
  baseMode,
  onChangeBaseMode,
  heatmapVisible = true,
  heatmapMetric = "risk",
  heatmapFrameIndex = 0,
}: RouteMapProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const mapRef = useRef<MapLibreMap | null>(null);
  const popupRef = useRef<maplibregl.Popup | null>(null);
  const popupContainerRef = useRef<HTMLDivElement | null>(null);
  const hoveredIdRef = useRef<number | string | null>(null);
  const rafRef = useRef<number | null>(null);
  const checkpointLookupRef = useRef<
    Map<number, { cp: Checkpoint; routeName: string; routeId: string }>
  >(new Map());

  const onSelectRouteRef = useRef(onSelectRoute);
  onSelectRouteRef.current = onSelectRoute;

  const [styleRevision, setStyleRevision] = useState(0);
  const [activePopup, setActivePopup] = useState<ActivePopupState | null>(null);
  const [hoveredGridPoint, setHoveredGridPoint] =
    useState<HoveredGridPoint | null>(null);

  // Keep latest props in refs so `style.load` re-syncs immediately after basemap toggle
  const baseModeRef = useRef(baseMode);
  baseModeRef.current = baseMode;
  const heatmapVisibleRef = useRef(heatmapVisible);
  heatmapVisibleRef.current = heatmapVisible;
  const heatmapMetricRef = useRef(heatmapMetric);
  heatmapMetricRef.current = heatmapMetric;

  if (!popupContainerRef.current && typeof document !== "undefined") {
    popupContainerRef.current = document.createElement("div");
  }

  // Pre-allocate GeoJSON coordinate features once per analysis response
  // so 0-48h slider updates only swap numeric properties in memory (0 network calls).
  const heatmapGeoJsonTemplate = useMemo(() => {
    const pts = analysis?.heatmap.points ?? [];
    const features: GeoJSON.Feature<GeoJSON.Point, HeatmapFeatureProps>[] =
      pts.map((pt, idx) => ({
        type: "Feature",
        id: idx + 1,
        properties: { weight: 0, risk: 1, wind: 0, precip: 0 },
        geometry: {
          type: "Point",
          coordinates: [pt.lng, pt.lat],
        },
      }));
    return {
      points: pts,
      featureCollection: {
        type: "FeatureCollection",
        features,
      } as GeoJSON.FeatureCollection<GeoJSON.Point, HeatmapFeatureProps>,
    };
  }, [analysis]);

  const installCustomLayers = useCallback((map: MapLibreMap) => {
    if (map.getSource("weather-heatmap")) return;
    const isDark = baseModeRef.current === "dark";

    // Lift Carto Dark Matter low-contrast state borders, water, and land so routes & roads stay readable
    if (isDark) {
      if (map.getLayer("background")) {
        map.setPaintProperty("background", "background-color", "#111827");
      }
      if (map.getLayer("water")) {
        map.setPaintProperty("water", "fill-color", "#1e293b");
      }
      if (map.getLayer("boundary_state")) {
        map.setPaintProperty("boundary_state", "line-color", "#64748b");
      }
      if (map.getLayer("boundary_country_inner")) {
        map.setPaintProperty("boundary_country_inner", "line-color", "#94a3b8");
      }
      if (map.getLayer("place_state")) {
        map.setPaintProperty("place_state", "text-color", "#cbd5e1");
      }
    }

    // 1. Weather Heatmap Source & Calibrated Layer (prevents Low false accumulation)
    map.addSource("weather-heatmap", {
      type: "geojson",
      data: EMPTY_FC,
    });

    map.addLayer({
      id: "weather-heatmap-layer",
      type: "heatmap",
      source: "weather-heatmap",
      layout: {
        visibility: heatmapVisibleRef.current ? "visible" : "none",
      },
      paint: {
        "heatmap-weight": ["coalesce", ["get", "weight"], 0],
        "heatmap-intensity": [
          "interpolate",
          ["linear"],
          ["zoom"],
          2,
          0.65,
          5,
          0.85,
          8,
          1.15,
        ],
        "heatmap-radius": [
          "interpolate",
          ["linear"],
          ["zoom"],
          2,
          24,
          4,
          38,
          6,
          56,
          8,
          82,
        ],
        "heatmap-opacity": isDark ? 0.72 : 0.56,
        "heatmap-color": getHeatmapColorExpression(heatmapMetricRef.current),
      },
    });

    // Exact per-location grid anchors (zero Gaussian smearing; hoverable for exact weather)
    map.addLayer({
      id: "weather-grid-points",
      type: "circle",
      source: "weather-heatmap",
      layout: {
        visibility: heatmapVisibleRef.current ? "visible" : "none",
      },
      paint: {
        "circle-color": getGridPointColorExpression(heatmapMetricRef.current),
        "circle-radius": [
          "interpolate",
          ["linear"],
          ["zoom"],
          4,
          ["case", ["boolean", ["feature-state", "hover"], false], 6.5, 2.6],
          7,
          ["case", ["boolean", ["feature-state", "hover"], false], 8, 4.2],
        ],
        "circle-opacity": [
          "case",
          ["<=", ["get", "weight"], 0],
          0,
          ["boolean", ["feature-state", "hover"], false],
          0.95,
          0.45,
        ],
        "circle-stroke-width": 1,
        "circle-stroke-color": "rgba(255,255,255,0.7)",
        "circle-stroke-opacity": ["case", ["<=", ["get", "weight"], 0], 0, 0.75],
      },
    });

    // 2. Google-Maps-style Routes (casing + fill for alternative & selected)
    map.addSource("routes-source", {
      type: "geojson",
      data: EMPTY_FC,
    });

    map.addLayer({
      id: "routes-alternative-casing",
      type: "line",
      source: "routes-source",
      filter: ["!=", ["get", "routeId"], ""],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": isDark ? "#0f172a" : "#64748b",
        "line-width": 7,
        "line-opacity": isDark ? 0.8 : 0.55,
      },
    });

    map.addLayer({
      id: "routes-alternative",
      type: "line",
      source: "routes-source",
      filter: ["!=", ["get", "routeId"], ""],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": isDark ? "#94a3b8" : "#cbd5e1",
        "line-width": 4.5,
        "line-opacity": 0.9,
      },
    });

    map.addLayer({
      id: "routes-selected-casing",
      type: "line",
      source: "routes-source",
      filter: ["==", ["get", "routeId"], ""],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": isDark ? "#020617" : "#174ea6",
        "line-width": 10,
        "line-opacity": 0.95,
      },
    });

    map.addLayer({
      id: "routes-selected",
      type: "line",
      source: "routes-source",
      filter: ["==", ["get", "routeId"], ""],
      layout: { "line-join": "round", "line-cap": "round" },
      paint: {
        "line-color": isDark ? "#38bdf8" : "#1a73e8",
        "line-width": 6.5,
        "line-opacity": 1,
      },
    });

    // 3. Checkpoints Source & GPU Circle Layers (NO DOM markers)
    map.addSource("checkpoints-source", {
      type: "geojson",
      data: EMPTY_FC,
    });

    const riskColorMatch: maplibregl.ExpressionSpecification = [
      "match",
      ["get", "risk_level"],
      "LOW",
      RISK_PALETTE.LOW.hex,
      "MODERATE",
      RISK_PALETTE.MODERATE.hex,
      "HIGH",
      RISK_PALETTE.HIGH.hex,
      "SEVERE",
      RISK_PALETTE.SEVERE.hex,
      "NO_TRAVEL",
      RISK_PALETTE.NO_TRAVEL.hex,
      RISK_PALETTE.LOW.hex,
    ];

    map.addLayer({
      id: "checkpoints-unselected",
      type: "circle",
      source: "checkpoints-source",
      filter: ["!=", ["get", "routeId"], ""],
      paint: {
        "circle-color": riskColorMatch,
        "circle-radius": 3.5,
        "circle-opacity": isDark ? 0.65 : 0.45,
        "circle-stroke-width": 1.25,
        "circle-stroke-color": isDark ? "#0f172a" : "#ffffff",
      },
    });

    map.addLayer({
      id: "checkpoints-selected",
      type: "circle",
      source: "checkpoints-source",
      filter: ["==", ["get", "routeId"], ""],
      paint: {
        "circle-color": riskColorMatch,
        "circle-radius": [
          "interpolate",
          ["linear"],
          ["zoom"],
          4,
          ["case", ["boolean", ["feature-state", "hover"], false], 8, 3.8],
          7,
          ["case", ["boolean", ["feature-state", "hover"], false], 9.5, 5.5],
        ],
        "circle-opacity": 0.95,
        "circle-stroke-width": 1.5,
        "circle-stroke-color": isDark ? "#0f172a" : "#ffffff",
      },
    });

    // 4. Route Duration Callout Bubbles (WebGL symbol layer, max 3 route pills)
    map.addSource("route-callouts-source", {
      type: "geojson",
      data: EMPTY_FC,
    });

    map.addLayer({
      id: "route-callouts-pill",
      type: "circle",
      source: "route-callouts-source",
      paint: {
        "circle-radius": 0,
      },
    });

    map.addLayer({
      id: "route-callouts-text",
      type: "symbol",
      source: "route-callouts-source",
      layout: {
        "text-field": ["get", "label"],
        "text-size": 12,
        "text-font": ["Open Sans Bold", "Noto Sans Regular"],
        "text-padding": 6,
        "text-allow-overlap": true,
      },
      paint: {
        "text-color": [
          "case",
          ["boolean", ["get", "selected"], false],
          isDark ? "#38bdf8" : "#1a73e8",
          isDark ? "#f1f5f9" : "#334155",
        ],
        "text-halo-color": isDark ? "#0f172a" : "#ffffff",
        "text-halo-width": 3,
      },
    });

    // 5. Origin & Destination Google-style Pins
    map.addSource("endpoints-source", {
      type: "geojson",
      data: EMPTY_FC,
    });

    map.addLayer({
      id: "endpoints-circle",
      type: "circle",
      source: "endpoints-source",
      paint: {
        "circle-radius": 11,
        "circle-color": [
          "match",
          ["get", "kind"],
          "origin",
          "#059669",
          "#ea4335",
        ],
        "circle-stroke-width": 3,
        "circle-stroke-color": "#ffffff",
      },
    });

    map.addLayer({
      id: "endpoints-label",
      type: "symbol",
      source: "endpoints-source",
      layout: {
        "text-field": ["get", "label"],
        "text-size": 11,
        "text-font": ["Open Sans Bold", "Noto Sans Regular"],
        "text-allow-overlap": true,
      },
      paint: {
        "text-color": "#ffffff",
      },
    });
  }, []);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: LIGHT_MAP_STYLE,
      center: [-96.0, 39.5],
      zoom: 4,
      attributionControl: false,
    });

    map.addControl(
      new maplibregl.NavigationControl({ showCompass: false }),
      "bottom-right"
    );
    map.addControl(
      new maplibregl.AttributionControl({ compact: true }),
      "bottom-left"
    );

    const syncCustomLayers = () => {
      if (!map.getSource("weather-heatmap")) {
        installCustomLayers(map);
        setStyleRevision((r) => r + 1);
      }
    };

    map.on("style.load", syncCustomLayers);
    map.on("styledata", () => {
      if (map.isStyleLoaded()) {
        syncCustomLayers();
      }
    });

    // Hover state on exact weather grid points
    let hoveredGridId: number | string | null = null;
    map.on("mousemove", "weather-grid-points", (e) => {
      const feat = e.features?.[0];
      if (!feat || feat.id === undefined) return;
      if (hoveredGridId !== null) {
        map.setFeatureState(
          { source: "weather-heatmap", id: hoveredGridId },
          { hover: false }
        );
      }
      hoveredGridId = feat.id;
      map.setFeatureState(
        { source: "weather-heatmap", id: feat.id },
        { hover: true }
      );
      const coords = (feat.geometry as GeoJSON.Point).coordinates;
      const props = feat.properties as HeatmapFeatureProps;
      setHoveredGridPoint({
        lat: Number(coords[1]),
        lng: Number(coords[0]),
        risk: Number(props.risk ?? 1),
        wind: Number(props.wind ?? 0),
        precip: Number(props.precip ?? 0),
      });
    });

    map.on("mouseleave", "weather-grid-points", () => {
      if (hoveredGridId !== null) {
        map.setFeatureState(
          { source: "weather-heatmap", id: hoveredGridId },
          { hover: false }
        );
        hoveredGridId = null;
      }
      setHoveredGridPoint(null);
    });

    // Hover state on active checkpoints
    map.on("mousemove", "checkpoints-selected", (e) => {
      map.getCanvas().style.cursor = "pointer";
      const feat = e.features?.[0];
      if (!feat || feat.id === undefined) return;
      if (hoveredIdRef.current !== null) {
        map.setFeatureState(
          { source: "checkpoints-source", id: hoveredIdRef.current },
          { hover: false }
        );
      }
      hoveredIdRef.current = feat.id;
      map.setFeatureState(
        { source: "checkpoints-source", id: feat.id },
        { hover: true }
      );
    });

    map.on("mouseleave", "checkpoints-selected", () => {
      map.getCanvas().style.cursor = "";
      if (hoveredIdRef.current !== null) {
        map.setFeatureState(
          { source: "checkpoints-source", id: hoveredIdRef.current },
          { hover: false }
        );
        hoveredIdRef.current = null;
      }
    });

    const handleCheckpointClick = (
      e: maplibregl.MapLayerMouseEvent,
      switchRouteFirst: boolean
    ) => {
      const feat = e.features?.[0];
      if (!feat || typeof feat.id !== "number") return;
      const entry = checkpointLookupRef.current.get(feat.id);
      if (!entry) return;

      if (switchRouteFirst) {
        onSelectRouteRef.current(entry.routeId);
      }
      const coords = (feat.geometry as GeoJSON.Point).coordinates as [
        number,
        number
      ];
      setActivePopup({
        checkpoint: entry.cp,
        routeName: entry.routeName,
        lngLat: coords,
      });
    };

    map.on("click", "checkpoints-selected", (e) =>
      handleCheckpointClick(e, false)
    );
    map.on("click", "checkpoints-unselected", (e) =>
      handleCheckpointClick(e, true)
    );

    for (const altLayer of [
      "routes-alternative",
      "routes-alternative-casing",
      "route-callouts-text",
    ]) {
      map.on("click", altLayer, (e) => {
        const routeId = e.features?.[0]?.properties?.routeId as
          | string
          | undefined;
        if (routeId) onSelectRouteRef.current(routeId);
      });
    }

    for (const hoverLayer of [
      "routes-alternative",
      "routes-alternative-casing",
      "checkpoints-unselected",
      "route-callouts-text",
    ]) {
      map.on("mouseenter", hoverLayer, () => {
        map.getCanvas().style.cursor = "pointer";
      });
      map.on("mouseleave", hoverLayer, () => {
        map.getCanvas().style.cursor = "";
      });
    }

    mapRef.current = map;

    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (popupRef.current) popupRef.current.remove();
      map.remove();
      mapRef.current = null;
    };
  }, [installCustomLayers]);

  // Switch basemap style cleanly (Map / Dark) without losing custom layers
  function handleSwitchBaseMode(nextMode: BaseMapMode) {
    if (nextMode === baseMode) return;
    baseModeRef.current = nextMode;
    onChangeBaseMode(nextMode);
    const map = mapRef.current;
    if (map) {
      map.setStyle(getStyleForMode(nextMode), { diff: false });
    }
  }

  const fitSelectedOrAllRoutes = useCallback(() => {
    const map = mapRef.current;
    if (!map || !analysis || analysis.routes.length === 0) return;

    const targetRoute =
      analysis.routes.find((r) => r.id === selectedRouteId) ??
      analysis.routes[0];
    if (!targetRoute || targetRoute.geometry.coordinates.length === 0) return;

    const bounds = new maplibregl.LngLatBounds();
    for (const coord of targetRoute.geometry.coordinates) {
      bounds.extend(coord as [number, number]);
    }
    map.fitBounds(bounds, {
      padding: { top: 80, bottom: 140, left: 60, right: 80 },
      duration: 550,
      maxZoom: 11,
    });
  }, [analysis, selectedRouteId]);

  // Sync React portal Popup onto MapLibre map when activePopup changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleRevision === 0 || !popupContainerRef.current) return;

    if (popupRef.current) {
      popupRef.current.remove();
      popupRef.current = null;
    }

    if (!activePopup) return;

    const popup = new maplibregl.Popup({
      closeButton: true,
      closeOnClick: true,
      className: "spotter-popup",
      maxWidth: "320px",
      offset: 10,
    })
      .setLngLat(activePopup.lngLat)
      .setDOMContent(popupContainerRef.current)
      .addTo(map);

    popup.on("close", () => {
      setActivePopup((current) =>
        current?.lngLat === activePopup.lngLat ? null : current
      );
    });
    popupRef.current = popup;
  }, [activePopup, styleRevision]);

  // Populate static GeoJSON sources when `analysis` or basemap style updates
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleRevision === 0) return;

    const routesSource = map.getSource("routes-source") as
      | GeoJSONSource
      | undefined;
    const checkpointsSource = map.getSource("checkpoints-source") as
      | GeoJSONSource
      | undefined;
    const endpointsSource = map.getSource("endpoints-source") as
      | GeoJSONSource
      | undefined;

    setActivePopup(null);
    checkpointLookupRef.current.clear();

    if (!analysis) {
      routesSource?.setData(EMPTY_FC);
      checkpointsSource?.setData(EMPTY_FC);
      endpointsSource?.setData(EMPTY_FC);
      return;
    }

    const cpFeatures: GeoJSON.Feature[] = [];
    let featureId = 1;
    for (const route of analysis.routes) {
      for (const cp of route.checkpoints) {
        const id = featureId++;
        checkpointLookupRef.current.set(id, {
          cp,
          routeName: route.name,
          routeId: route.id,
        });
        cpFeatures.push({
          type: "Feature",
          id,
          properties: {
            routeId: route.id,
            risk_level: cp.risk_level,
          },
          geometry: {
            type: "Point",
            coordinates: [cp.lng, cp.lat],
          },
        });
      }
    }

    routesSource?.setData(buildRoutesGeoJson(analysis.routes));
    checkpointsSource?.setData({
      type: "FeatureCollection",
      features: cpFeatures,
    });
    endpointsSource?.setData(buildEndpointsGeoJson(analysis));
  }, [analysis, styleRevision]);

  // Update lightweight route duration pills + switch active route filter + smooth fitBounds
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleRevision === 0) return;

    const calloutsSource = map.getSource("route-callouts-source") as
      | GeoJSONSource
      | undefined;
    calloutsSource?.setData(
      analysis ? buildRouteCalloutsGeoJson(analysis.routes, selectedRouteId) : EMPTY_FC
    );

    const activeId = selectedRouteId ?? "";
    if (map.getLayer("routes-alternative")) {
      map.setFilter("routes-alternative-casing", [
        "!=",
        ["get", "routeId"],
        activeId,
      ]);
      map.setFilter("routes-alternative", ["!=", ["get", "routeId"], activeId]);
      map.setFilter("routes-selected-casing", [
        "==",
        ["get", "routeId"],
        activeId,
      ]);
      map.setFilter("routes-selected", ["==", ["get", "routeId"], activeId]);
      map.setFilter("checkpoints-unselected", [
        "!=",
        ["get", "routeId"],
        activeId,
      ]);
      map.setFilter("checkpoints-selected", [
        "==",
        ["get", "routeId"],
        activeId,
      ]);
    }

    fitSelectedOrAllRoutes();
  }, [analysis, selectedRouteId, styleRevision, fitSelectedOrAllRoutes]);

  // Toggle heatmap layer visibility cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleRevision === 0 || !map.getLayer("weather-heatmap-layer"))
      return;
    const vis = heatmapVisible ? "visible" : "none";
    map.setLayoutProperty("weather-heatmap-layer", "visibility", vis);
    if (map.getLayer("weather-grid-points")) {
      map.setLayoutProperty("weather-grid-points", "visibility", vis);
    }
    if (!heatmapVisible) setHoveredGridPoint(null);
  }, [heatmapVisible, styleRevision]);

  // Update heatmap color palette cleanly when active metric changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleRevision === 0 || !map.getLayer("weather-heatmap-layer"))
      return;
    map.setPaintProperty(
      "weather-heatmap-layer",
      "heatmap-color",
      getHeatmapColorExpression(heatmapMetric)
    );
    if (map.getLayer("weather-grid-points")) {
      map.setPaintProperty(
        "weather-grid-points",
        "circle-color",
        getGridPointColorExpression(heatmapMetric)
      );
    }
  }, [heatmapMetric, styleRevision]);

  // Zero-network, requestAnimationFrame-throttled heatmap frame updates
  useEffect(() => {
    const map = mapRef.current;
    if (!map || styleRevision === 0) return;
    const source = map.getSource("weather-heatmap") as
      | GeoJSONSource
      | undefined;
    if (!source) return;

    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
    }

    rafRef.current = requestAnimationFrame(() => {
      const { points, featureCollection } = heatmapGeoJsonTemplate;
      if (points.length === 0) {
        source.setData(EMPTY_FC);
        return;
      }

      const maxIdx = Math.max(0, (points[0]?.hourly_risk.length ?? 1) - 1);
      const t = Math.max(0, Math.min(heatmapFrameIndex, maxIdx));

      for (let i = 0; i < points.length; i++) {
        const pt = points[i];
        const score = pt.hourly_risk[t] ?? 1;
        const wind = pt.hourly_wind[t] ?? 0;
        const precip = pt.hourly_precip[t] ?? 0;

        let weight = 0;
        if (heatmapMetric === "risk") {
          weight =
            score <= 1
              ? 0.06
              : score === 2
              ? 0.38
              : score === 3
              ? 0.62
              : score === 4
              ? 0.84
              : 1.0;
        } else if (heatmapMetric === "wind") {
          weight =
            wind < 15
              ? 0.05
              : wind < 25
              ? 0.14
              : wind < 35
              ? 0.42
              : wind < 45
              ? 0.66
              : wind < 55
              ? 0.86
              : 1.0;
        } else {
          weight =
            precip <= 0.005
              ? 0
              : precip < 0.1
              ? 0.14
              : precip <= 0.25
              ? 0.42
              : precip <= 0.5
              ? 0.66
              : precip <= 1.0
              ? 0.86
              : 1.0;
        }

        const props = featureCollection.features[i].properties;
        props.weight = weight;
        props.risk = score;
        props.wind = wind;
        props.precip = precip;
      }

      source.setData(featureCollection);
      rafRef.current = null;
    });
  }, [heatmapGeoJsonTemplate, heatmapMetric, heatmapFrameIndex, styleRevision]);

  return (
    <div className="relative w-full h-full">
      <div ref={containerRef} className="w-full h-full" />

      {/* Live Hover Exact Heatmap Location Inspector (0 network calls) */}
      {hoveredGridPoint && (
        <div className="absolute bottom-28 sm:bottom-36 left-3 z-20 pointer-events-none bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 rounded-xl px-3 py-2 shadow-lg text-[11px] text-slate-800 dark:text-slate-100 space-y-0.5 tabular-nums">
          <div className="font-semibold text-slate-900 dark:text-white">
            Exact Grid Weather ({hoveredGridPoint.lat.toFixed(2)}°,{" "}
            {hoveredGridPoint.lng.toFixed(2)}°)
          </div>
          <div className="flex items-center gap-2.5 text-slate-600 dark:text-slate-300">
            <span>
              Risk: <strong>{hoveredGridPoint.risk}/5</strong>
            </span>
            <span>
              Wind: <strong>{hoveredGridPoint.wind.toFixed(1)} mph</strong>
            </span>
            <span>
              Precip: <strong>{hoveredGridPoint.precip.toFixed(2)} in/h</strong>
            </span>
          </div>
        </div>
      )}

      {/* Google Maps-style Top-Right Map Style Switcher (stacked cleanly below Legend) */}
      <div className="absolute top-3 sm:top-[224px] right-3 z-10 bg-white/95 dark:bg-slate-900/95 backdrop-blur-md border border-slate-200 dark:border-slate-700 rounded-xl p-1 shadow-lg flex items-center gap-0.5 text-[11px] font-medium">
        <Layers className="w-3.5 h-3.5 text-slate-400 mx-1.5" />
        {(
          [
            { id: "map", label: "Map" },
            { id: "dark", label: "Dark" },
          ] as const
        ).map((item) => {
          const active = baseMode === item.id;
          return (
            <button
              key={item.id}
              type="button"
              onClick={() => handleSwitchBaseMode(item.id)}
              className={`px-2.5 py-1 rounded-lg transition ${
                active
                  ? "bg-[#1a73e8] dark:bg-sky-500 text-white dark:text-slate-950 font-semibold shadow-xs"
                  : "text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800 hover:text-slate-900 dark:hover:text-white"
              }`}
            >
              {item.label}
            </button>
          );
        })}
      </div>

      {/* Google Maps-style Bottom-Right Recenter Button */}
      {analysis && (
        <button
          type="button"
          onClick={fitSelectedOrAllRoutes}
          title="Recenter selected route"
          className="absolute bottom-[86px] right-[10px] z-10 w-[29px] h-[29px] rounded-lg bg-white dark:bg-slate-900 border border-slate-200 dark:border-slate-700 shadow-md flex items-center justify-center text-slate-700 dark:text-slate-200 hover:bg-slate-50 dark:hover:bg-slate-800 hover:text-[#1a73e8] dark:hover:text-sky-400 transition"
        >
          <LocateFixed className="w-4 h-4" />
        </button>
      )}

      {activePopup &&
        popupContainerRef.current &&
        createPortal(
          <CheckpointPopup
            checkpoint={activePopup.checkpoint}
            routeName={activePopup.routeName}
          />,
          popupContainerRef.current
        )}
    </div>
  );
}
