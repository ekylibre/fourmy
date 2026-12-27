import { useEffect, useRef, useState } from "react";
import { Map as MlMap, NavigationControl, ScaleControl, type GeoJSONSource } from "maplibre-gl";
import type { Feature, FeatureCollection, Polygon } from "geojson";
import { CartoEditor } from "../../carto/editor";
import { addMapLabels, labelPoint } from "../../carto/map-label";
import { useFarmId } from "../../app/farm";
import { useMapPrefs } from "../../app/prefs";
import { whenStyleLoaded } from "../../carto/when-style-loaded";
import { ignSource } from "../map/ParcelMap"; // règle aussi le worker de MapLibre
import { PLACE_MAP_COLORS } from "./placeMapColors";

const EMPTY: FeatureCollection = { type: "FeatureCollection", features: [] };


export interface PlaceMapShape {
  id: string;
  footprint: Polygon;
  name?: string;
}

function boundsOf(shapes: Polygon[]): [[number, number], [number, number]] | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  for (const s of shapes)
    for (const ring of s.coordinates)
      for (const [x, y] of ring) {
        minX = Math.min(minX, x!); minY = Math.min(minY, y!); maxX = Math.max(maxX, x!); maxY = Math.max(maxY, y!);
      }
  return Number.isFinite(minX) ? [[minX, minY], [maxX, maxY]] : null;
}

const collection = (shapes: PlaceMapShape[], extra: (s: PlaceMapShape) => Record<string, unknown> = () => ({})): FeatureCollection => ({
  type: "FeatureCollection",
  features: shapes.map((s) => ({ type: "Feature", geometry: s.footprint, properties: { id: s.id, name: s.name ?? "", ...extra(s) } })),
});

/**
 * Carte des bâtiments (issue #230) : orthophoto IGN, lieux de la ferme en
 * bleu, bâtiments IGN proposés en jaune, le retenu en framboise
 * (`PLACE_MAP_COLORS`). Un clic sur une proposition la retient. En mode dessin,
 * l'éditeur carto commun trace le contour ; avec `initial`, il le modifie.
 */
export function PlaceMap({
  places,
  proposals = [],
  chosen = null,
  drawing = false,
  initial = null,
  onMapClick,
  onPlaceClick,
  onProposalClick,
  onDrawn,
  focus = null,
  height = 420,
}: {
  places: PlaceMapShape[];
  proposals?: PlaceMapShape[];
  chosen?: string | null;
  /** Outil « Dessiner » actif : les clics tracent au lieu d'interroger l'IGN. */
  drawing?: boolean;
  /** Contour à modifier (sommets déplaçables). */
  initial?: Polygon | null;
  onMapClick?: (lngLat: { lng: number; lat: number }) => void;
  onPlaceClick?: (id: string) => void;
  /** Clic sur un bâtiment proposé : il devient le retenu, sans nouvelle recherche. */
  onProposalClick?: (id: string) => void;
  onDrawn?: (shape: Polygon | null) => void;
  /** Contour sur lequel cadrer (bâtiment d'un local) ; sinon les lieux. */
  focus?: Polygon | null;
  height?: number;
}) {
  const farmId = useFarmId();
  const { home } = useMapPrefs();
  const container = useRef<HTMLDivElement>(null);
  const [map, setMap] = useState<MlMap | null>(null);
  const editor = useRef<CartoEditor | null>(null);
  const latest = useRef({ drawing, onMapClick, onPlaceClick, onProposalClick, onDrawn, editing: !!initial });
  latest.current = { drawing, onMapClick, onPlaceClick, onProposalClick, onDrawn, editing: !!initial };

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
          places: { type: "geojson", data: EMPTY },
          proposals: { type: "geojson", data: EMPTY },
        },
        layers: [
          { id: "ortho", type: "raster", source: "ortho" },
          { id: "places-fill", type: "fill", source: "places", paint: { "fill-color": PLACE_MAP_COLORS.place, "fill-opacity": 0.45 } },
          { id: "places-line", type: "line", source: "places", paint: { "line-color": PLACE_MAP_COLORS.place, "line-width": 2 } },
          { id: "proposals-fill", type: "fill", source: "proposals", paint: { "fill-color": ["case", ["get", "chosen"], PLACE_MAP_COLORS.chosen, PLACE_MAP_COLORS.proposal], "fill-opacity": ["case", ["get", "chosen"], 0.35, 0.15] } },
          { id: "proposals-line", type: "line", source: "proposals", filter: ["!", ["get", "chosen"]], paint: { "line-color": PLACE_MAP_COLORS.proposal, "line-width": 2, "line-dasharray": [2, 1.5] } },
          { id: "chosen-casing", type: "line", source: "proposals", filter: ["get", "chosen"], paint: { "line-color": "#FFFFFF", "line-width": 7 } },
          { id: "chosen-line", type: "line", source: "proposals", filter: ["get", "chosen"], paint: { "line-color": PLACE_MAP_COLORS.chosen, "line-width": 4 } },
        ],
      },
    });
    m.addControl(new NavigationControl({ showCompass: false }), "top-right");
    m.addControl(new ScaleControl({ unit: "metric" }), "bottom-left");
    whenStyleLoaded(m, () => {
      editor.current = new CartoEditor(m, {
        onChange: (features: Feature<Polygon>[]) => latest.current.onDrawn?.(features.at(-1)?.geometry ?? null),
      });
      editor.current.setTool("none");
      setMap(m);
    });
    m.on("click", (e) => {
      if (latest.current.drawing || latest.current.editing) return;
      if (latest.current.onProposalClick) {
        const proposal = m.queryRenderedFeatures(e.point, { layers: ["proposals-fill"] })[0];
        if (proposal) return latest.current.onProposalClick(String(proposal.properties?.id));
      }
      const hit = m.queryRenderedFeatures(e.point, { layers: ["places-fill"] })[0];
      if (hit && latest.current.onPlaceClick) return latest.current.onPlaceClick(String(hit.properties?.id));
      latest.current.onMapClick?.({ lng: e.lngLat.lng, lat: e.lngLat.lat });
    });
    if (latest.current.onMapClick) m.getCanvas().style.cursor = "crosshair";
    return () => {
      editor.current?.destroy();
      editor.current = null;
      setMap(null);
      m.remove();
    };
  }, [farmId]);

  useEffect(() => {
    if (!map) return;
    (map.getSource("places") as GeoJSONSource).setData(collection(places));
    (map.getSource("proposals") as GeoJSONSource).setData(collection(proposals, (s) => ({ chosen: s.id === chosen })));
  }, [map, places, proposals, chosen]);

  // Noms des lieux sur la carte (retour de recette du 16/12) : on sait quel bâtiment est dessiné.
  // Clé stable : les formes sont recalculées à chaque rendu de l'appelant.
  const labelsKey = JSON.stringify(places.filter((p) => p.name).map((p) => [p.name, labelPoint(p.footprint)]));
  useEffect(() => {
    if (!map) return;
    const labels = JSON.parse(labelsKey) as [string, [number, number]][];
    return addMapLabels(map, labels.map(([text, at]) => ({ text, at })));
  }, [map, labelsKey]);

  // Dessin ou modification d'un contour dans l'éditeur commun.
  useEffect(() => {
    const ed = editor.current;
    if (!map || !ed) return;
    if (initial) {
      ed.load([{ type: "Feature", id: "edit", properties: {}, geometry: initial }]);
      ed.select(["edit"]);
      ed.setTool("select");
    } else if (drawing) {
      ed.load([]);
      ed.setTool("draw");
    } else {
      ed.load([]);
      ed.setTool("none");
    }
  }, [map, drawing, initial]);

  // Cadrage : le bâtiment visé, sinon les lieux et propositions ; une seule fois par cible.
  const framed = useRef<string>("");
  useEffect(() => {
    if (!map) return;
    const shapes = focus ? [focus] : [...places, ...proposals].map((s) => s.footprint);
    const key = JSON.stringify(boundsOf(shapes));
    if (key === framed.current) return;
    const b = boundsOf(shapes);
    if (!b) {
      // Aucun lieu encore : on s'ouvre sur le siège de la ferme, à l'échelle d'un bâtiment.
      if (home && framed.current !== "home") {
        framed.current = "home";
        map.jumpTo({ center: [home.lon, home.lat], zoom: 17 });
      }
      return;
    }
    framed.current = key;
    if (!focus && proposals.length) return; // on ne bouge pas sous le clic de l'utilisateur
    map.fitBounds(b, { padding: 60, duration: 0, maxZoom: 19 });
  }, [map, places, proposals, focus, home]);

  return <div ref={container} style={{ height, width: "100%" }} aria-label="Carte des bâtiments" />;
}
