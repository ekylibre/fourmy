import { sql } from "drizzle-orm";
import { withFarm, type Database, type Tx } from "@fourmy/db";
import type { CapDeclaration, CapDeclarationList, CapDeclarationStatus, CapFilingDiff, CapToCheck } from "@fourmy/contracts";
import { NotFound } from "../routes/helpers.js";

/**
 * Lecture des déclarations PAC (lot PA2, claudedocs/conception_pac.md §3 et
 * §9) : la liste par campagne et une déclaration complète, îlots, parcelles
 * PAC et éléments du paysage en GeoJSON WGS 84. Surfaces graphiques calculées
 * en Lambert 93, comme telepac.
 */

const rows = async <T>(tx: Tx, q: ReturnType<typeof sql>) => (await tx.execute(q)) as unknown as T[];
const iso = (d: Date | string) => new Date(d).toISOString();
const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));

/** Surface en m², en Lambert 93 (la géométrie d'origine si elle existe). */
const areaL93 = (alias: string) => sql.raw(`ST_Area(coalesce(${alias}.geom_l93, ST_Transform(${alias}.geom, 2154)))::float8`);

interface DeclRow {
  id: string;
  year: number;
  status: CapDeclarationStatus;
  revision: number;
  pacage: string | null;
  xsd: string | null;
  source_import_id: string | null;
  backfilled: boolean;
  prepared_from: { declarationId: string | null; cropPlan: { id: string; version: number | null; status: string } | null; at: string } | null;
  archived: { at: string; diff: CapFilingDiff } | null;
  updated_at: Date | string;
}

const declFields = (d: DeclRow) => ({
  id: d.id,
  year: d.year,
  status: d.status,
  revision: d.revision,
  pacage: d.pacage,
  xsd: d.xsd,
  sourceImportId: d.source_import_id,
  backfilled: d.backfilled,
  preparedFrom: d.prepared_from,
  archived: d.archived ? { at: iso(d.archived.at), diff: d.archived.diff } : null,
  updatedAt: iso(d.updated_at),
});

const DECL_COLUMNS = sql`d.id, d.year, d.status, d.revision, d.pacage, d.xsd, d.source_import_id,
  (d.raw ? 'backfill') AS backfilled, d.prepared_from,
  CASE WHEN d.status = 'archived' AND d.raw ? 'diff' THEN jsonb_build_object('at', d.raw->>'archivedAt', 'diff', d.raw->'diff') END AS archived,
  d.updated_at`;

export async function listCapDeclarations(db: Database, farmId: string): Promise<CapDeclarationList> {
  return withFarm(db, farmId, async (tx) => {
    const list = await rows<DeclRow & { islet_count: number; parcel_count: number }>(
      tx,
      sql`SELECT ${DECL_COLUMNS},
                 (SELECT count(*) FROM cap_islets i WHERE i.declaration_id = d.id)::int AS islet_count,
                 (SELECT count(*) FROM cap_parcels p JOIN cap_islets i ON i.id = p.islet_id WHERE i.declaration_id = d.id)::int AS parcel_count
          FROM cap_declarations d
          ORDER BY d.year DESC, d.status, d.created_at DESC`,
    );
    return { declarations: list.map((d) => ({ ...declFields(d), isletCount: d.islet_count, parcelCount: d.parcel_count })) };
  });
}

/** Déclaration d'une campagne ; la déposée par défaut, l'archivée la plus récente pour `archived`. */
export async function getCapDeclaration(db: Database, farmId: string, year: number, status: CapDeclarationStatus = "filed"): Promise<CapDeclaration> {
  return withFarm(db, farmId, async (tx) => {
    const [d] = await rows<DeclRow>(
      tx,
      sql`SELECT ${DECL_COLUMNS} FROM cap_declarations d
          WHERE d.year = ${year} AND d.status = ${status}
          ORDER BY d.created_at DESC LIMIT 1`,
    );
    if (!d) throw new NotFound(`Aucune déclaration PAC ${status === "filed" ? "déposée" : status === "draft" ? "en brouillon" : "archivée"} pour ${year}.`);

    const islets = await rows<{
      id: string;
      number: number;
      reference: string | null;
      filiation: "reference" | "modified" | "new";
      change_reason: string | null;
      to_check: CapToCheck[] | null;
      commune_insee: string | null;
      area_m2: number;
      geometry: unknown;
    }>(
      tx,
      sql`SELECT i.id, i.number, i.reference, i.filiation, i.change_reason, i.raw->'prepare'->'toCheck' AS to_check, i.commune_insee, ${areaL93("i")} AS area_m2,
                 ST_AsGeoJSON(i.geom, 7)::json AS geometry
          FROM cap_islets i WHERE i.declaration_id = ${d.id} ORDER BY i.number`,
    );
    const parcels = await rows<{
      id: string;
      islet_id: string;
      number: number;
      crop_code: string | null;
      precision: string | null;
      secondary_code: string | null;
      seed_production: boolean;
      iae: boolean;
      no_phyto: boolean;
      attached_number: number | null;
      variety: string | null;
      inter_row: string | null;
      declared_area_m2: string | number | null;
      area_m2: number;
      land_parcel_id: string | null;
      production_id: string | null;
      origin: "import" | "derived" | "manual";
      grass_age: number | null;
      to_check: CapToCheck[] | null;
      geometry: unknown;
    }>(
      tx,
      sql`SELECT p.id, p.islet_id, p.number, p.crop_code, p.precision, p.secondary_code, p.seed_production, p.iae, p.no_phyto,
                 p.attached_number, p.variety, p.inter_row, p.declared_area_m2, ${areaL93("p")} AS area_m2,
                 p.land_parcel_id, p.production_id, p.origin,
                 (p.raw->'prepare'->>'grassAge')::int AS grass_age, p.raw->'prepare'->'toCheck' AS to_check, ST_AsGeoJSON(p.geom, 7)::json AS geometry
          FROM cap_parcels p JOIN cap_islets i ON i.id = p.islet_id
          WHERE i.declaration_id = ${d.id} ORDER BY i.number, p.number`,
    );
    const landscape = await rows<{
      id: string;
      kind: "sna" | "zdh";
      ref: string | null;
      creation_ref: string | null;
      category: string | null;
      type: string | null;
      width_m: string | number | null;
      density: string | null;
      feature_id: string | null;
      geometry: unknown;
    }>(
      tx,
      sql`SELECT l.id, l.kind, l.ref, l.creation_ref, l.category, l.type, l.width_m, l.density, l.feature_id,
                 ST_AsGeoJSON(l.geom, 7)::json AS geometry
          FROM cap_landscape_items l WHERE l.declaration_id = ${d.id} ORDER BY l.kind, l.ref NULLS LAST, l.id`,
    );

    const byIslet = new Map<string, CapDeclaration["islets"][number]["parcels"]>();
    for (const p of parcels) {
      const list = byIslet.get(p.islet_id) ?? [];
      list.push({
        id: p.id,
        number: p.number,
        cropCode: p.crop_code,
        precision: p.precision,
        secondaryCode: p.secondary_code,
        seedProduction: p.seed_production,
        iae: p.iae,
        noPhyto: p.no_phyto,
        attachedNumber: p.attached_number,
        variety: p.variety,
        interRow: p.inter_row,
        declaredAreaM2: numOrNull(p.declared_area_m2),
        areaM2: Number(p.area_m2),
        landParcelId: p.land_parcel_id,
        productionId: p.production_id,
        origin: p.origin,
        grassAge: p.grass_age,
        toCheck: p.to_check ?? [],
        geometry: p.geometry as CapDeclaration["islets"][number]["geometry"],
      });
      byIslet.set(p.islet_id, list);
    }
    return {
      ...declFields(d),
      islets: islets.map((i) => ({
        id: i.id,
        number: i.number,
        reference: i.reference,
        filiation: i.filiation,
        changeReason: i.change_reason,
        toCheck: i.to_check ?? [],
        communeInsee: i.commune_insee,
        areaM2: Number(i.area_m2),
        geometry: i.geometry as CapDeclaration["islets"][number]["geometry"],
        parcels: byIslet.get(i.id) ?? [],
      })),
      landscape: landscape.map((l) => ({
        id: l.id,
        kind: l.kind,
        ref: l.ref,
        creationRef: l.creation_ref,
        category: l.category,
        type: l.type,
        widthM: numOrNull(l.width_m),
        density: l.density,
        featureId: l.feature_id,
        geometry: l.geometry as CapDeclaration["landscape"][number]["geometry"],
      })),
    };
  });
}
