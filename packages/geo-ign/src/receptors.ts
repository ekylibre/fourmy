import type { Bounds } from "./tiles.js";
import { fetchBuildings, GEOPF_WFS, type IgnBuilding } from "./bdtopo.js";

/**
 * Bâtiments et lieux sensibles de la BD TOPO pour la ZNT bâtiments (#222) :
 * habitations (usage « Résidentiel » des bâtiments) et lieux accueillant des
 * personnes vulnérables (zones d'activité d'enseignement et de santé).
 * L'élevage n'est pas distingué par l'IGN : l'exploitant reclasse à la main.
 */

export type ReceptorCategory = "dwelling" | "vulnerable" | "livestock" | "other";

export interface IgnReceptor {
  id: string;
  source: "ign_building" | "ign_activity";
  category: ReceptorCategory;
  /** Usage IGN d'un bâtiment, ou nature d'une zone d'activité. */
  ignUsage: string | null;
  name: string | null;
  geometry: { type: string; coordinates: unknown };
}

/** États qui ne portent pas de ZNT : rien n'y habite. */
const GONE = new Set(["En projet", "En construction", "En ruine", "Démoli", "Non exploité"]);

/** Catégorie d'un bâtiment IGN d'après ses usages. */
export function buildingCategory(usages: string[]): ReceptorCategory {
  return usages.includes("Résidentiel") ? "dwelling" : "other";
}

/**
 * Une zone d'activité accueille-t-elle des personnes vulnérables ?
 * Santé : hôpitaux, cliniques, maisons de retraite… ; enseignement : écoles,
 * collèges, lycées, accueil de personnes handicapées, hors enseignement
 * supérieur et recherche (relevé du WFS, décembre 2026).
 */
export function isVulnerableZone(category: string | null, nature: string | null): boolean {
  if (category === "Santé") return true;
  if (category === "Science et enseignement") return !/supérieur|recherche|science/i.test(nature ?? "");
  return false;
}

export function activityZonesUrl(b: Bounds, startIndex = 0, count = 500, base = GEOPF_WFS): string {
  const p = new URLSearchParams({
    SERVICE: "WFS",
    VERSION: "2.0.0",
    REQUEST: "GetFeature",
    TYPENAMES: "BDTOPO_V3:zone_d_activite_ou_d_interet",
    SRSNAME: "EPSG:4326",
    BBOX: `${b.south},${b.west},${b.north},${b.east},urn:ogc:def:crs:EPSG::4326`,
    OUTPUTFORMAT: "application/json",
    COUNT: String(count),
    STARTINDEX: String(startIndex),
  });
  return `${base}?${p.toString()}`;
}

type Feature = { id?: string; geometry: IgnReceptor["geometry"] | null; properties: Record<string, unknown> };
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/** Zones d'activité vulnérables d'une réponse WFS. */
export function parseActivityZones(json: { features?: Feature[] }): IgnReceptor[] {
  return (json.features ?? [])
    .filter((f) => f.geometry && f.properties.fictif !== true && !GONE.has(String(f.properties.etat_de_l_objet ?? "")))
    .filter((f) => isVulnerableZone(str(f.properties.categorie), str(f.properties.nature)))
    .map((f, i) => ({
      id: String(f.properties.cleabs ?? f.id ?? `zone-${i}`),
      source: "ign_activity" as const,
      category: "vulnerable" as const,
      ignUsage: str(f.properties.nature_detaillee) ?? str(f.properties.nature),
      name: str(f.properties.toponyme),
      geometry: f.geometry!,
    }));
}

/** Bâtiments IGN en récepteurs : les bâtiments disparus ou en projet sont écartés. */
export function buildingReceptors(buildings: IgnBuilding[]): IgnReceptor[] {
  return buildings
    .filter((b) => !GONE.has(b.state ?? ""))
    .map((b) => ({
      id: b.id,
      source: "ign_building" as const,
      category: buildingCategory(b.usages ?? []),
      ignUsage: b.usages?.length ? b.usages.join(", ") : null,
      name: null,
      geometry: b.geometry,
    }));
}

/** Bâtiments et zones vulnérables d'une emprise. */
export async function fetchReceptors(b: Bounds, fetchImpl: typeof fetch = fetch): Promise<IgnReceptor[]> {
  const items = buildingReceptors(await fetchBuildings(b, fetchImpl));
  for (let page = 0; page < 20; page++) {
    const res = await fetchImpl(activityZonesUrl(b, page * 500), { signal: AbortSignal.timeout(30_000) });
    if (!res.ok) throw new Error(`BD TOPO (zones d'activité) indisponible (${res.status})`);
    const json = (await res.json()) as { features?: Feature[] };
    items.push(...parseActivityZones(json));
    if ((json.features ?? []).length < 500) break;
  }
  return items;
}
