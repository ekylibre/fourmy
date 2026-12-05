import { useEffect, useRef, useState } from "react";
import { Paper } from "@mantine/core";
import { Map as MlMap, NavigationControl, ScaleControl, type GeoJSONSource, type LngLatBoundsLike } from "maplibre-gl";
import type { FeatureCollection, Geometry } from "geojson";
import type { VineMapView } from "@fourmy/contracts";
import { useFarmId } from "../../app/farm";
import { whenStyleLoaded } from "../../carto/when-style-loaded";
import { ignSource } from "../map/ParcelMap"; // règle aussi le worker de MapLibre

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };

/** Couleurs des statuts de rattachement (légende dans VineMatching). */
export const VINE_STATUS_COLORS = { sure: "#5C940D", ambiguous: "#E8B500", orphan: "#1C7ED6", unknown: "#C92A2A" } as const;

function bounds(features: { geometry: { coordinates: unknown[] } }[]): LngLatBoundsLike | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const visit = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === "number") {
      const [x, y] = c as [number, number];
      minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    } else if (Array.isArray(c)) c.forEach(visit);
  };
  features.forEach((f) => visit(f.geometry.coordinates));
  return Number.isFinite(minX) ? [[minX, minY], [maxX, maxY]] : null;
}

/**
 * Carte du rapprochement d'un CVI (lot VI5) : parcelles de la ferme en
 * contour blanc, parcelles cadastrales du CVI colorées selon leur statut
 * (sûre, ambiguë, orpheline) ; clic pour choisir une parcelle cadastrale.
 */
export function VineMatchMap({ data, selected, onSelect, height = 420 }: { data: VineMapView; selected: string | null; onSelect: (idu: string) => void; height?: number }) {
  const farmId = useFarmId();
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MlMap | null>(null);
  const latest = useRef(onSelect);
  latest.current = onSelect;

  useEffect(() => {
    if (!container.current) return;
    const m = new MlMap({
      container: container.current,
      center: [2.5, 46.5],
      zoom: 5,
      attributionControl: { compact: true },
      style: {
        version: 8,
        sources: { ortho: ignSource(farmId, "ortho"), parcels: { type: "geojson", data: EMPTY }, cadastral: { type: "geojson", data: EMPTY } },
        layers: [
          { id: "ortho", type: "raster", source: "ortho" },
          { id: "cadastral-fill", type: "fill", source: "cadastral", paint: { "fill-color": ["get", "color"], "fill-opacity": 0.35 } },
          { id: "cadastral-line", type: "line", source: "cadastral", paint: { "line-color": ["get", "color"], "line-width": ["case", ["get", "selected"], 4, 1.5] } },
          { id: "parcels-line", type: "line", source: "parcels", paint: { "line-color": "#FFFFFF", "line-width": 2, "line-dasharray": [2, 1] } },
        ],
      },
    });
    m.addControl(new NavigationControl({ showCompass: false }), "top-right");
    m.addControl(new ScaleControl({ unit: "metric" }), "bottom-left");
    whenStyleLoaded(m, () => setMap(m));
    m.on("click", "cadastral-fill", (e) => {
      const idu = e.features?.[0]?.properties?.idu as string | undefined;
      if (idu) latest.current(idu);
    });
    m.on("mouseenter", "cadastral-fill", () => (m.getCanvas().style.cursor = "pointer"));
    m.on("mouseleave", "cadastral-fill", () => (m.getCanvas().style.cursor = ""));
    return () => {
      setMap(null);
      m.remove();
    };
  }, [farmId]);

  const fitted = useRef(false);
  useEffect(() => {
    if (!map) return;
    (map.getSource("parcels") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: data.parcels.map((f) => ({ type: "Feature", geometry: f.geometry as Geometry, properties: f.properties })),
    });
    (map.getSource("cadastral") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: data.cadastral.map((f) => ({
        type: "Feature",
        geometry: f.geometry as Geometry,
        properties: { idu: f.properties.idu, color: VINE_STATUS_COLORS[f.properties.status], selected: f.properties.idu === selected },
      })),
    });
    if (!fitted.current) {
      const b = bounds(data.cadastral.length ? data.cadastral : data.parcels);
      if (b) {
        map.fitBounds(b, { padding: 30, duration: 0 });
        fitted.current = true;
      }
    }
  }, [map, data, selected]);

  return (
    <Paper withBorder style={{ height, position: "relative", overflow: "hidden" }}>
      <div ref={container} style={{ position: "absolute", inset: 0 }} data-testid="vine-match-map" />
    </Paper>
  );
}
