import { sql } from "drizzle-orm";
import type { Tx } from "@fourmy/db";
import { fetchCadastralParcelByRef, type CadastralRefQuery } from "@fourmy/geo-ign";

/**
 * Parcelles cadastrales retrouvées par leur référence (lot VI2,
 * claudedocs/conception_vigne.md §2.2 et §4.3), pour l'import du CVI : le
 * cache commun à toutes les fermes (`cadastral_parcels_cache`, données
 * publiques) d'abord, l'API Carto de l'IGN ensuite. Une référence inconnue du
 * cadastre est gardée vide (cache négatif) pour ne pas la redemander à chaque
 * import.
 */

/** Validité d'une parcelle trouvée, puis d'une référence introuvable. */
export const CADASTRE_TTL_DAYS = 180;
export const CADASTRE_NEGATIVE_TTL_DAYS = 7;
/** Appels simultanés à l'API Carto au plus. */
export const CADASTRE_CONCURRENCY = 5;

export interface CadastralLookup {
  idu: string;
  /** false : référence inconnue du cadastre (ou API injoignable, `error`). */
  found: boolean;
  contenanceM2: number | null;
  /** MultiPolygon GeoJSON (WGS 84), ou null. */
  shape: { type: "MultiPolygon"; coordinates: unknown } | null;
  /** D'où vient la réponse. */
  from: "cache" | "ign";
  /** Erreur de l'API Carto : la référence n'est pas mise en cache. */
  error?: string;
}

export type CadastralRefInput = CadastralRefQuery & { idu: string };

type CacheRow = { idu: string; contenance_m2: string | null; shape: CadastralLookup["shape"]; fresh: boolean };

const toMulti = (g: { type: string; coordinates: unknown } | null): CadastralLookup["shape"] =>
  !g ? null : g.type === "MultiPolygon" ? (g as CadastralLookup["shape"]) : g.type === "Polygon" ? { type: "MultiPolygon", coordinates: [g.coordinates] } : null;

/**
 * Parcelles cadastrales des références, dans l'ordre reçu (doublons
 * fusionnés). `fetchImpl` remplace `fetch` dans les tests ; `now` fixe l'heure
 * pour la validité du cache.
 */
export async function lookupCadastralParcels(
  db: Pick<Tx, "execute">,
  refs: CadastralRefInput[],
  opts: { fetchImpl?: typeof fetch; now?: Date } = {},
): Promise<Map<string, CadastralLookup>> {
  const now = opts.now ?? new Date();
  const unique = [...new Map(refs.map((r) => [r.idu, r])).values()];
  const out = new Map<string, CadastralLookup>();
  if (!unique.length) return out;

  const cached = (await db.execute(sql`
    SELECT idu, contenance_m2, ST_AsGeoJSON(shape)::json AS shape,
           fetched_at > ${now.toISOString()}::timestamptz
             - (CASE WHEN shape IS NULL THEN ${CADASTRE_NEGATIVE_TTL_DAYS}::int ELSE ${CADASTRE_TTL_DAYS}::int END) * interval '1 day' AS fresh
    FROM cadastral_parcels_cache WHERE idu = ANY(${`{${unique.map((r) => r.idu).join(",")}}`}::text[])`)) as unknown as CacheRow[];
  for (const c of cached) {
    if (!c.fresh) continue;
    out.set(c.idu, { idu: c.idu, found: c.shape !== null, contenanceM2: c.contenance_m2 === null ? null : Number(c.contenance_m2), shape: c.shape, from: "cache" });
  }

  const todo = unique.filter((r) => !out.has(r.idu));
  let next = 0;
  const worker = async () => {
    while (next < todo.length) {
      const ref = todo[next++]!;
      try {
        const p = await fetchCadastralParcelByRef(ref, opts.fetchImpl ?? fetch);
        const shape = toMulti(p?.geometry ?? null);
        const hit: CadastralLookup = { idu: ref.idu, found: shape !== null, contenanceM2: p?.areaM2 ?? null, shape, from: "ign" };
        out.set(ref.idu, hit);
        await db.execute(sql`
          INSERT INTO cadastral_parcels_cache (idu, insee, prefix, section, number, contenance_m2, shape, fetched_at)
          VALUES (${ref.idu}, ${ref.insee}, ${ref.prefix}, ${ref.section}, ${ref.number}, ${hit.contenanceM2},
                  ${shape ? sql`ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(shape)}), 4326))` : sql`NULL`}, ${now.toISOString()}::timestamptz)
          ON CONFLICT (idu) DO UPDATE SET contenance_m2 = EXCLUDED.contenance_m2, shape = EXCLUDED.shape, fetched_at = EXCLUDED.fetched_at`);
      } catch (e) {
        out.set(ref.idu, { idu: ref.idu, found: false, contenanceM2: null, shape: null, from: "ign", error: e instanceof Error ? e.message : String(e) });
      }
    }
  };
  await Promise.all(Array.from({ length: Math.min(CADASTRE_CONCURRENCY, todo.length) }, worker));

  return new Map(refs.map((r) => [r.idu, out.get(r.idu)!]));
}
