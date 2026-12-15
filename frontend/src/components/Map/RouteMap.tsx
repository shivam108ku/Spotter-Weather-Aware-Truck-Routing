import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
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
import { CheckpointPopup } from "./CheckpointPopup";

const DEFAULT_STYLE_URL =
  import.meta.env.VITE_MAP_STYLE_URL ||
  "https://basemaps.cartocdn.com/gl/dark-matter-gl-style/style.json";

const EMPTY_FC: GeoJSON.FeatureCollection = {
  type: "FeatureCollection",
  features: [],
};

interface RouteMapProps {
  analysis: RouteAnalyzeResponse | null;
  selectedRouteId: string | null;
  onSelectRoute: (routeId: string) => void;
  heatmapVisible?: boolean;
  heatmapMetric?: HeatmapMetric;
  heatmapFrameIndex?: number;
}

interface ActivePopupState {
  checkpoint: Checkpoint;
  routeName: string;
  lngLat: [number, number];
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

export function RouteMap({
  analysis,
  selectedRouteId,
  onSelectRoute,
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

  const [mapReady, setMapReady] = useState(false);
  const [activePopup, setActivePopup] = useState<ActivePopupState | null>(null);

  if (!popupContainerRef.current && typeof document !== "undefined") {
    popupContainerRef.current = document.createElement("div");
  }

  // Pre-allocate GeoJSON coordinate features once per analysis response
  // so 0-48h slider updates only swap numeric weights in memory (0 network calls).
  const heatmapGeoJsonTemplate = useMemo(() => {
    const pts = analysis?.heatmap.points ?? [];
    const features: GeoJSON.Feature<GeoJSON.Point, { weight: number }>[] =
      pts.map((pt) => ({
        type: "Feature",
        properties: { weight: 0 },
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
      } as GeoJSON.FeatureCollection<GeoJSON.Point, { weight: number }>,
    };
  }, [analysis]);

  useEffect(() => {
    if (!containerRef.current || mapRef.current) return;

    const map = new maplibregl.Map({
      container: containerRef.current,
      style: DEFAULT_STYLE_URL,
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

    map.on("load", () => {
      // 1. Weather Heatmap Layer
      map.addSource("weather-heatmap", {
        type: "geojson",
        data: EMPTY_FC,
      });

      map.addLayer({
        id: "weather-heatmap-layer",
        type: "heatmap",
        source: "weather-heatmap",
        layout: {
          visibility: heatmapVisible ? "visible" : "none",
        },
        paint: {
          "heatmap-weight": ["coalesce", ["get", "weight"], 0],
          "heatmap-intensity": [
            "interpolate",
            ["linear"],
            ["zoom"],
            2,
            0.75,
            8,
            1.35,
          ],
          "heatmap-radius": [
            "interpolate",
            ["linear"],
            ["zoom"],
            3,
            24,
            6,
            38,
            9,
            52,
          ],
          "heatmap-opacity": 0.65,
          "heatmap-color": [
            "interpolate",
            ["linear"],
            ["heatmap-density"],
            0,
            "rgba(0,0,0,0)",
            0.2,
            RISK_PALETTE.LOW.hex,
            0.45,
            RISK_PALETTE.MODERATE.hex,
            0.65,
            RISK_PALETTE.HIGH.hex,
            0.85,
            RISK_PALETTE.SEVERE.hex,
            1.0,
            RISK_PALETTE.NO_TRAVEL.hex,
          ],
        },
      });

      // 2. Routes Source & Layers (filtered dynamically by routeId)
      map.addSource("routes-source", {
        type: "geojson",
        data: EMPTY_FC,
      });

      map.addLayer({
        id: "routes-alternative",
        type: "line",
        source: "routes-source",
        filter: ["!=", ["get", "routeId"], ""],
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": "#64748b",
          "line-width": 4,
          "line-opacity": 0.65,
          "line-dasharray": [2, 1.5],
        },
      });

      map.addLayer({
        id: "routes-selected-casing",
        type: "line",
        source: "routes-source",
        filter: ["==", ["get", "routeId"], ""],
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": "#020617",
          "line-width": 9,
          "line-opacity": 0.85,
        },
      });

      map.addLayer({
        id: "routes-selected",
        type: "line",
        source: "routes-source",
        filter: ["==", ["get", "routeId"], ""],
        layout: { "line-join": "round", "line-cap": "round" },
        paint: {
          "line-color": "#38bdf8",
          "line-width": 5.5,
          "line-opacity": 0.95,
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
          "circle-opacity": 0.35,
          "circle-stroke-width": 1,
          "circle-stroke-color": "#0f172a",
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
            "case",
            ["boolean", ["feature-state", "hover"], false],
            9,
            5.5,
          ],
          "circle-opacity": 0.95,
          "circle-stroke-width": 2,
          "circle-stroke-color": "#0f172a",
        },
      });

      // 4. Origin & Destination WebGL Pins
      map.addSource("endpoints-source", {
        type: "geojson",
        data: EMPTY_FC,
      });

      map.addLayer({
        id: "endpoints-circle",
        type: "circle",
        source: "endpoints-source",
        paint: {
          "circle-radius": 10,
          "circle-color": [
            "match",
            ["get", "kind"],
            "origin",
            "#10b981",
            "#f43f5e",
          ],
          "circle-stroke-width": 2.5,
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
          "text-allow-overlap": true,
        },
        paint: {
          "text-color": "#ffffff",
        },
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

      map.on("click", "routes-alternative", (e) => {
        const routeId = e.features?.[0]?.properties?.routeId as
          | string
          | undefined;
        if (routeId) onSelectRouteRef.current(routeId);
      });

      for (const layerId of ["routes-alternative", "checkpoints-unselected"]) {
        map.on("mouseenter", layerId, () => {
          map.getCanvas().style.cursor = "pointer";
        });
        map.on("mouseleave", layerId, () => {
          map.getCanvas().style.cursor = "";
        });
      }

      setMapReady(true);
    });

    mapRef.current = map;

    return () => {
      if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
      if (popupRef.current) popupRef.current.remove();
      map.remove();
      mapRef.current = null;
    };
  }, []);

  // Sync React portal Popup onto MapLibre map when activePopup changes
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !popupContainerRef.current) return;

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
  }, [activePopup, mapReady]);

  // Populate static GeoJSON sources only when `analysis` changes (zero work on route switch)
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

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
  }, [analysis, mapReady]);

  // Switch active route filter + smooth fitBounds without re-serializing GeoJSON
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;

    const activeId = selectedRouteId ?? "";
    if (map.getLayer("routes-alternative")) {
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

    if (!analysis) return;
    const targetRoute =
      analysis.routes.find((r) => r.id === selectedRouteId) ??
      analysis.routes[0];
    if (targetRoute && targetRoute.geometry.coordinates.length > 0) {
      const bounds = new maplibregl.LngLatBounds();
      for (const coord of targetRoute.geometry.coordinates) {
        bounds.extend(coord as [number, number]);
      }
      map.fitBounds(bounds, {
        padding: { top: 80, bottom: 135, left: 60, right: 80 },
        duration: 550,
        maxZoom: 11,
      });
    }
  }, [analysis, selectedRouteId, mapReady]);

  // Toggle heatmap layer visibility cleanly
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady || !map.getLayer("weather-heatmap-layer")) return;
    map.setLayoutProperty(
      "weather-heatmap-layer",
      "visibility",
      heatmapVisible ? "visible" : "none"
    );
  }, [heatmapVisible, mapReady]);

  // Zero-network, requestAnimationFrame-throttled heatmap frame updates
  useEffect(() => {
    const map = mapRef.current;
    if (!map || !mapReady) return;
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
        let weight = 0;
        if (heatmapMetric === "risk") {
          const score = pt.hourly_risk[t] ?? 1;
          weight = score <= 1 ? 0.08 : (score - 1) / 4;
        } else if (heatmapMetric === "wind") {
          const wind = pt.hourly_wind[t] ?? 0;
          weight = Math.min(1, Math.max(0, wind / 60));
        } else {
          const precip = pt.hourly_precip[t] ?? 0;
          weight = Math.min(1, Math.max(0, precip / 1.5));
        }
        featureCollection.features[i].properties.weight = weight;
      }

      source.setData(featureCollection);
      rafRef.current = null;
    });
  }, [heatmapGeoJsonTemplate, heatmapMetric, heatmapFrameIndex, mapReady]);

  return (
    <>
      <div ref={containerRef} className="w-full h-full" />
      {activePopup &&
        popupContainerRef.current &&
        createPortal(
          <CheckpointPopup
            checkpoint={activePopup.checkpoint}
            routeName={activePopup.routeName}
          />,
          popupContainerRef.current
        )}
    </>
  );
}
