import { useEffect, useRef, useState } from "react";
import { Paper } from "@mantine/core";
import { Map as MlMap, NavigationControl, ScaleControl, type GeoJSONSource, type LngLatBoundsLike } from "maplibre-gl";
import type { Feature, FeatureCollection, Geometry, Polygon } from "geojson";
import type { CapDeclaration, ControlFinding } from "@fourmy/contracts";
import { polygons } from "@fourmy/carto";
import { CartoEditor } from "../../carto/editor";
import { whenStyleLoaded } from "../../carto/when-style-loaded";
import { useFarmId } from "../../app/farm";
import { ignSource } from "../map/ParcelMap"; // règle aussi le worker de MapLibre

/** Objet de la déclaration désigné sur la carte. */
export type CapPick = { kind: "islets" | "parcels" | "landscape"; id: string };

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };
const SNA = "#2F9E44";
const ZDH = "#94D82D";
const DANGER = "#E03131";
const WARNING = "#F08C00";

/** Couleur stable d'un code culture (teinte tirée du code). */
export function cropColor(code: string | null): string {
  if (!code) return "#868E96";
  let h = 0;
  for (const ch of code) h = (h * 31 + ch.charCodeAt(0)) % 360;
  return `hsl(${h}, 62%, 52%)`;
}

function boundsOf(geoms: Geometry[]): LngLatBoundsLike | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const visit = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === "number") {
      const [x, y] = c as [number, number];
      minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    } else if (Array.isArray(c)) c.forEach(visit);
  };
  for (const g of geoms) if ("coordinates" in g) visit(g.coordinates);
  return Number.isFinite(minX) ? [[minX, minY], [maxX, maxY]] : null;
}

/** Pastilles d'alerte : centre de l'emprise de chaque constat localisé. */
function alertPoints(findings: readonly ControlFinding[]): FeatureCollection {
  return {
    type: "FeatureCollection",
    features: findings
      .filter((f) => f.location && (f.level === "danger" || f.level === "warning"))
      .map((f, i) => {
        const [w, s, e, n] = f.location!.bbox;
        return {
          type: "Feature",
          id: i,
          properties: { level: f.level, rule: f.ruleId.replace(/^pac\./, "") },
          geometry: { type: "Point", coordinates: [(w + e) / 2, (s + n) / 2] },
        };
      }),
  };
}

/**
 * Carte de la déclaration PAC (lot PA6a, conception §9.2) : îlots, parcelles
 * colorées par code culture, SNA, ZDH et pastilles d'alerte. Clic : fiche de
 * l'objet. `editing` : le contour de l'objet est chargé dans l'éditeur carto
 * (sommets déplaçables), `onShape` reçoit le nouveau contour.
 */
export function CapMap({
  declaration,
  findings,
  selected,
  onPick,
  focus,
  editing,
  onShape,
  onError,
  height = 560,
}: {
  declaration: CapDeclaration;
  findings: readonly ControlFinding[];
  selected: CapPick | null;
  onPick: (pick: CapPick | null) => void;
  /** Emprise à centrer ([ouest, sud, est, nord]) ; change à chaque demande. */
  focus: { bbox: [number, number, number, number]; at: number } | null;
  editing: CapPick | null;
  onShape: (geometry: Polygon) => void;
  onError?: (message: string) => void;
  height?: number;
}) {
  const farmId = useFarmId();
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MlMap | null>(null);
  const editor = useRef<CartoEditor | null>(null);
  const latest = useRef({ onPick, onShape, onError, editing });
  latest.current = { onPick, onShape, onError, editing };

  useEffect(() => {
    if (!container.current) return;
    const m = new MlMap({
      container: container.current,
      center: [2.5, 46.5],
      zoom: 5,
      attributionControl: { compact: true },
      style: {
        version: 8,
        sources: {
          ortho: ignSource(farmId, "ortho"),
          islets: { type: "geojson", data: EMPTY },
          parcels: { type: "geojson", data: EMPTY },
          landscape: { type: "geojson", data: EMPTY },
          alerts: { type: "geojson", data: EMPTY },
        },
        layers: [
          { id: "ortho", type: "raster", source: "ortho" },
          { id: "zdh-fill", type: "fill", source: "landscape", filter: ["==", ["get", "kind"], "zdh"], paint: { "fill-color": ZDH, "fill-opacity": 0.18 } },
          { id: "parcels-fill", type: "fill", source: "parcels", paint: { "fill-color": ["get", "color"], "fill-opacity": 0.45 } },
          { id: "parcels-line", type: "line", source: "parcels", paint: { "line-color": ["get", "color"], "line-width": 1.5 } },
          { id: "islets-line", type: "line", source: "islets", paint: { "line-color": "#FFFFFF", "line-width": 2.5 } },
          {
            id: "sna-fill",
            type: "fill",
            source: "landscape",
            filter: ["all", ["==", ["get", "kind"], "sna"], ["==", ["geometry-type"], "Polygon"]],
            paint: { "fill-color": SNA, "fill-opacity": 0.6 },
          },
          {
            id: "sna-line",
            type: "line",
            source: "landscape",
            filter: ["all", ["==", ["get", "kind"], "sna"], ["==", ["geometry-type"], "LineString"]],
            paint: { "line-color": SNA, "line-width": 3 },
          },
          {
            id: "sna-point",
            type: "circle",
            source: "landscape",
            filter: ["all", ["==", ["get", "kind"], "sna"], ["==", ["geometry-type"], "Point"]],
            paint: { "circle-color": SNA, "circle-radius": 4, "circle-stroke-color": "#FFFFFF", "circle-stroke-width": 1 },
          },
          {
            id: "selected-line",
            type: "line",
            source: "parcels",
            filter: ["==", ["get", "selected"], true],
            paint: { "line-color": "#FFD43B", "line-width": 4 },
          },
          {
            id: "selected-islet",
            type: "line",
            source: "islets",
            filter: ["==", ["get", "selected"], true],
            paint: { "line-color": "#FFD43B", "line-width": 4, "line-dasharray": [2, 1] },
          },
          {
            id: "alerts",
            type: "circle",
            source: "alerts",
            paint: {
              "circle-color": ["match", ["get", "level"], "danger", DANGER, WARNING],
              "circle-radius": 7,
              "circle-stroke-color": "#FFFFFF",
              "circle-stroke-width": 2,
            },
          },
        ],
      },
    });
    m.addControl(new NavigationControl({ showCompass: false }), "top-right");
    m.addControl(new ScaleControl({ unit: "metric" }), "bottom-left");
    whenStyleLoaded(m, () => {
      editor.current = new CartoEditor(m, {
        onChange: (features: Feature<Polygon>[]) => {
          if (latest.current.editing && features[0]) latest.current.onShape(features[0].geometry);
        },
        onError: (message) => latest.current.onError?.(message),
      });
      editor.current.setTool("none");
      setMap(m);
    });
    // Clic : SNA d'abord (petits objets), puis parcelle, puis îlot (bord).
    m.on("click", (e) => {
      if (latest.current.editing) return;
      const pad = 4;
      const box: [[number, number], [number, number]] = [
        [e.point.x - pad, e.point.y - pad],
        [e.point.x + pad, e.point.y + pad],
      ];
      const order = ["sna-point", "sna-line", "sna-fill", "parcels-fill", "islets-line", "zdh-fill"];
      const hits = m.queryRenderedFeatures(box, { layers: order });
      hits.sort((a, b) => order.indexOf(a.layer.id) - order.indexOf(b.layer.id));
      const hit = hits[0];
      if (!hit) return latest.current.onPick(null);
      const kind = hit.layer.id.startsWith("parcels") ? "parcels" : hit.layer.id.startsWith("islets") ? "islets" : "landscape";
      latest.current.onPick({ kind, id: hit.properties!.id as string });
    });
    for (const layer of ["parcels-fill", "sna-fill", "sna-point", "sna-line"]) {
      m.on("mouseenter", layer, () => (m.getCanvas().style.cursor = "pointer"));
      m.on("mouseleave", layer, () => (m.getCanvas().style.cursor = ""));
    }
    return () => {
      editor.current?.destroy();
      editor.current = null;
      setMap(null);
      m.remove();
    };
  }, [farmId]);

  // Données.
  const fitted = useRef(false);
  useEffect(() => {
    if (!map) return;
    const isSel = (kind: CapPick["kind"], id: string) => selected?.kind === kind && selected.id === id;
    (map.getSource("islets") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: declaration.islets.map((i) => ({
        type: "Feature",
        geometry: i.geometry as Geometry,
        properties: { id: i.id, number: i.number, selected: isSel("islets", i.id) },
      })),
    });
    (map.getSource("parcels") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: declaration.islets.flatMap((i) =>
        i.parcels.map((p) => ({
          type: "Feature" as const,
          geometry: p.geometry as Geometry,
          properties: { id: p.id, code: p.cropCode ?? "", color: cropColor(p.cropCode), selected: isSel("parcels", p.id) },
        })),
      ),
    });
    (map.getSource("landscape") as GeoJSONSource).setData({
      type: "FeatureCollection",
      features: declaration.landscape.map((l) => ({
        type: "Feature",
        geometry: l.geometry as Geometry,
        properties: { id: l.id, kind: l.kind, type: l.type ?? "" },
      })),
    });
    (map.getSource("alerts") as GeoJSONSource).setData(alertPoints(findings));
    if (!fitted.current) {
      const b = boundsOf(declaration.islets.map((i) => i.geometry as Geometry));
      if (b) {
        map.fitBounds(b, { padding: 30, duration: 0 });
        fitted.current = true;
      }
    }
  }, [map, declaration, findings, selected]);

  // Centrage demandé (alerte).
  useEffect(() => {
    if (!map || !focus) return;
    const [w, s, e, n] = focus.bbox;
    map.fitBounds([[w, s], [e, n]], { padding: 80, maxZoom: 18, duration: 400 });
  }, [map, focus]);

  // Édition d'un contour : l'objet seul dans l'éditeur, outil « select » (sommets).
  useEffect(() => {
    const ed = editor.current;
    if (!map || !ed) return;
    const geometry = editing ? geometryOf(declaration, editing) : null;
    const parts = geometry ? polygons(geometry as Parameters<typeof polygons>[0]) : [];
    if (editing && parts.length === 1) {
      ed.load([{ type: "Feature", id: editing.id, properties: {}, geometry: parts[0]! }]);
      ed.select([editing.id]);
      ed.setTool("select");
    } else {
      if (editing && parts.length !== 1) latest.current.onError?.("Seul un contour d'un seul tenant se modifie sur la carte.");
      ed.load([]);
      ed.setTool("none");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps -- rechargé quand l'objet édité change, pas à chaque rendu
  }, [map, editing?.kind, editing?.id]);

  return (
    <Paper withBorder style={{ height, position: "relative", overflow: "hidden" }}>
      <div ref={container} style={{ position: "absolute", inset: 0 }} data-testid="cap-map" aria-label="Carte de la déclaration PAC" />
    </Paper>
  );
}

/** Géométrie d'un objet de la déclaration. */
export function geometryOf(d: CapDeclaration, pick: CapPick): Geometry | null {
  if (pick.kind === "islets") return (d.islets.find((i) => i.id === pick.id)?.geometry as Geometry) ?? null;
  if (pick.kind === "parcels") return (d.islets.flatMap((i) => i.parcels).find((p) => p.id === pick.id)?.geometry as Geometry) ?? null;
  return (d.landscape.find((l) => l.id === pick.id)?.geometry as Geometry) ?? null;
}
