import { Marker, type Map as MlMap } from "maplibre-gl";
import type { Geometry } from "geojson";

/**
 * Étiquettes de carte en HTML (retours de recette du 16/12) : les cartes de
 * Fourmy n'ont pas de polices pour les couches de texte de MapLibre, on pose
 * donc des marqueurs qui laissent passer les clics.
 */

/** Point d'ancrage : centre de l'emprise (point lui-même pour un Point). */
export function labelPoint(geometry: Geometry): [number, number] | null {
  let minX = Infinity, minY = Infinity, maxX = -Infinity, maxY = -Infinity;
  const visit = (c: unknown): void => {
    if (Array.isArray(c) && typeof c[0] === "number") {
      const [x, y] = c as [number, number];
      minX = Math.min(minX, x); minY = Math.min(minY, y); maxX = Math.max(maxX, x); maxY = Math.max(maxY, y);
    } else if (Array.isArray(c)) c.forEach(visit);
  };
  // Contour extérieur seulement : les trous ne déplacent pas l'étiquette.
  if (geometry.type === "Polygon") visit(geometry.coordinates[0]);
  else if ("coordinates" in geometry) visit(geometry.coordinates);
  return Number.isFinite(minX) ? [(minX + maxX) / 2, (minY + maxY) / 2] : null;
}

export function mapLabelElement(text: string, color = "#1F3347"): HTMLElement {
  const el = document.createElement("div");
  el.textContent = text;
  el.className = "fourmy-map-label";
  Object.assign(el.style, {
    pointerEvents: "none",
    padding: "1px 6px",
    borderRadius: "4px",
    background: "rgba(255, 255, 255, 0.85)",
    color,
    font: "600 12px/1.4 system-ui, sans-serif",
    whiteSpace: "nowrap",
    boxShadow: "0 1px 2px rgba(0, 0, 0, 0.3)",
  });
  return el;
}

/** Pose les étiquettes ; la fonction rendue les retire. */
export function addMapLabels(map: MlMap, labels: { text: string; at: [number, number]; color?: string; offsetY?: number }[]): () => void {
  const markers = labels.map((l) =>
    new Marker({ element: mapLabelElement(l.text, l.color), anchor: l.offsetY ? "bottom" : "center", offset: [0, -(l.offsetY ?? 0)] }).setLngLat(l.at).addTo(map),
  );
  return () => markers.forEach((m) => m.remove());
}
