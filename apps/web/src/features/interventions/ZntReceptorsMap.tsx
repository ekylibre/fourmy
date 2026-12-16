import { useEffect, useRef, useState } from "react";
import { Map as MlMap, NavigationControl, ScaleControl, type GeoJSONSource } from "maplibre-gl";
import type { Feature, FeatureCollection, Polygon } from "geojson";
import type { ZntReceptorProperties } from "@fourmy/contracts";
import { CartoEditor } from "../../carto/editor";
import { useFarmId } from "../../app/farm";
import { whenStyleLoaded } from "../../carto/when-style-loaded";
import { ignSource } from "../map/ParcelMap"; // règle aussi le worker de MapLibre

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

/** Couleurs par catégorie (légende du panneau). */
export const RECEPTOR_COLORS = {
  dwelling: "#C2410C",
  vulnerable: "#9D174D",
  livestock: "#7C5A1E",
  other: "#6B7280",
  ignored: "#D1D5DB",
} as const;

function boundsOf(fc: FeatureCollection): [[number, number], [number, number]] | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const visit = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === "number") {
      minX = Math.min(minX, c[0] as number); minY = Math.min(minY, c[1] as number); maxX = Math.max(maxX, c[0] as number); maxY = Math.max(maxY, c[1] as number);
    } else if (Array.isArray(c)) c.forEach(visit);
  };
  for (const f of fc.features) visit((f.geometry as { coordinates?: unknown })?.coordinates);
  return Number.isFinite(minX) ? [[minX, minY], [maxX, maxY]] : null;
}

/**
 * Carte des bâtiments sensibles (issue #222, F2 à F4) : orthophoto, parcelles,
 * bâtiments et lieux colorés par catégorie (ignorés en gris). Un clic choisit
 * un objet ; en mode « point », il pose un lieu ; en mode « contour », l'éditeur
 * carto commun trace un polygone.
 */
export function ZntReceptorsMap({
  receptors,
  parcels,
  selected = null,
  mode = "select",
  onSelect,
  onPoint,
  onDrawn,
  height = 460,
}: {
  receptors: FeatureCollection;
  parcels: FeatureCollection;
  selected?: string | null;
  mode?: "select" | "point" | "draw";
  onSelect?: (p: ZntReceptorProperties | null) => void;
  onPoint?: (lngLat: [number, number]) => void;
  onDrawn?: (shape: Polygon | null) => void;
  height?: number;
}) {
  const farmId = useFarmId();
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MlMap | null>(null);
  const editor = useRef<CartoEditor | null>(null);
  const latest = useRef({ mode, onSelect, onPoint, onDrawn });
  latest.current = { mode, onSelect, onPoint, onDrawn };

  useEffect(() => {
    if (!container.current) return;
    const color = ["case", ["get", "ignored"], RECEPTOR_COLORS.ignored, ["match", ["get", "category"], "dwelling", RECEPTOR_COLORS.dwelling, "vulnerable", RECEPTOR_COLORS.vulnerable, "livestock", RECEPTOR_COLORS.livestock, RECEPTOR_COLORS.other]] as never;
    const m = new MlMap({
      container: container.current,
      center: [2.5, 46.5],
      zoom: 5,
      attributionControl: { compact: true },
      style: {
        version: 8,
        sources: {
          ortho: ignSource(farmId, "ortho"),
          parcels: { type: "geojson", data: EMPTY },
          receptors: { type: "geojson", data: EMPTY },
        },
        layers: [
          { id: "ortho", type: "raster", source: "ortho" },
          { id: "parcels-line", type: "line", source: "parcels", paint: { "line-color": "#FFFFFF", "line-width": 1.5, "line-dasharray": [2, 1] } },
          { id: "receptors-fill", type: "fill", source: "receptors", filter: ["==", ["geometry-type"], "Polygon"], paint: { "fill-color": color, "fill-opacity": 0.55 } },
          { id: "receptors-line", type: "line", source: "receptors", filter: ["==", ["geometry-type"], "Polygon"], paint: { "line-color": ["case", ["get", "selected"], "#FFFFFF", color] as never, "line-width": ["case", ["get", "selected"], 3, 1] as never } },
          { id: "receptors-point", type: "circle", source: "receptors", filter: ["==", ["geometry-type"], "Point"], paint: { "circle-color": color, "circle-radius": 7, "circle-stroke-color": "#FFFFFF", "circle-stroke-width": ["case", ["get", "selected"], 3, 1] as never } },
        ],
      },
    });
    m.addControl(new NavigationControl({ showCompass: false }), "top-right");
    m.addControl(new ScaleControl({ unit: "metric" }), "bottom-left");
    whenStyleLoaded(m, () => {
      editor.current = new CartoEditor(m, { onChange: (features: Feature<Polygon>[]) => latest.current.onDrawn?.(features.at(-1)?.geometry ?? null) });
      editor.current.setTool("none");
      setMap(m);
    });
    m.on("click", (e) => {
      const { mode: md, onSelect: sel, onPoint: pt } = latest.current;
      if (md === "draw") return;
      if (md === "point") return pt?.([e.lngLat.lng, e.lngLat.lat]);
      const hit = m.queryRenderedFeatures(e.point, { layers: ["receptors-fill", "receptors-point"] })[0];
      sel?.(hit ? (hit.properties as unknown as ZntReceptorProperties) : null);
    });
    return () => {
      editor.current?.destroy();
      editor.current = null;
      setMap(null);
      m.remove();
    };
  }, [farmId]);

  useEffect(() => {
    if (!map) return;
    (map.getSource("parcels") as GeoJSONSource).setData(parcels);
    (map.getSource("receptors") as GeoJSONSource).setData({
      ...receptors,
      features: receptors.features.map((f) => ({ ...f, properties: { ...f.properties, selected: f.properties?.id === selected } })),
    });
  }, [map, receptors, parcels, selected]);

  useEffect(() => {
    if (!map) return;
    map.getCanvas().style.cursor = mode === "point" ? "crosshair" : "";
    const ed = editor.current;
    if (!ed) return;
    ed.load([]);
    ed.setTool(mode === "draw" ? "draw" : "none");
  }, [map, mode]);

  // Cadrage sur les parcelles, une fois.
  const framed = useRef(false);
  useEffect(() => {
    if (!map || framed.current) return;
    const b = boundsOf(parcels.features.length ? parcels : receptors);
    if (!b) return;
    framed.current = true;
    map.fitBounds(b, { padding: 40, duration: 0, maxZoom: 17 });
  }, [map, parcels, receptors]);

  return <div ref={container} style={{ height, width: "100%" }} aria-label="Carte des bâtiments sensibles" />;
}
