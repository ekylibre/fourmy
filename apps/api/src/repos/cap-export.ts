import { sql } from "drizzle-orm";
import { withFarm, type Database, type Tx } from "@fourmy/db";
import { writeTelepac, type CapExportModel, type CapRaw, type TelepacFile } from "@fourmy/importers";
import type { ControlFinding } from "@fourmy/contracts";
import { Conflict, NotFound } from "../routes/helpers.js";
import { blockingOf, runCapChecks } from "./cap-checks.js";

/**
 * Modèle d'export telepac d'une déclaration (lot PA3, conception_pac.md §8.1) :
 * coordonnées Lambert 93 d'origine (`geom_l93`), sinon la projection de la
 * géométrie WGS 84, au millimètre. La déclaration déposée est réexportée
 * telle quelle ; un brouillon n'est exporté que sans alerte bloquante (PA5).
 */

const rows = async <T>(tx: Tx, q: ReturnType<typeof sql>) => (await tx.execute(q)) as unknown as T[];
const l93 = (alias: string) => sql.raw(`ST_AsGeoJSON(coalesce(${alias}.geom_l93, ST_Transform(${alias}.geom, 2154)), 3)::json`);
const numOrNull = (v: unknown) => (v === null || v === undefined ? null : Number(v));
const isRaw = (v: unknown): v is CapRaw => !!v && typeof v === "object" && "unread" in v;
const rawPart = (v: unknown) => (isRaw(v) ? v : undefined);

/** Export refusé : le brouillon porte des alertes bloquantes (409, avec la liste). */
export class CapBlocking extends Conflict {
  constructor(readonly findings: ControlFinding[]) {
    super(`${findings.length} alerte(s) bloquante(s) : corrigez-les avant d'exporter le brouillon.`);
  }
}

export type CapExportStatus = "filed" | "draft";

export async function capExportModelFromDb(
  tx: Tx,
  year: number,
  status: CapExportStatus = "filed",
): Promise<{ model: CapExportModel; pacage: string | null; declarationId: string }> {
  const [d] = await rows<{ id: string; pacage: string | null; xsd: string | null; raw: Record<string, unknown> }>(
    tx,
    sql`SELECT id, pacage, xsd, raw FROM cap_declarations WHERE year = ${year} AND status = ${status} ORDER BY created_at DESC LIMIT 1`,
  );
  if (!d) throw new NotFound(status === "filed" ? `Aucune déclaration PAC déposée pour ${year}.` : `Aucun brouillon de déclaration PAC pour ${year}.`);
  // Reprise des références PAC (migration 0100) : ni demandeur ni XML d'origine à réécrire.
  if (status === "filed" && "backfill" in d.raw) {
    throw new Conflict(`Déclaration ${year} reprise des références PAC, sans le dossier d'origine : réimportez le dossier TelePAC pour pouvoir la réexporter.`);
  }

  type Geometry = CapExportModel["islets"][number]["geometry"];
  const islets = await rows<{ id: string; number: number; reference: string | null; commune_insee: string | null; raw: unknown; geometry: Geometry }>(
    tx,
    sql`SELECT i.id, i.number, i.reference, i.commune_insee, i.raw, ${l93("i")} AS geometry
        FROM cap_islets i WHERE i.declaration_id = ${d.id} ORDER BY i.number`,
  );
  const parcels = await rows<{
    islet_id: string;
    number: number;
    crop_code: string | null;
    precision: string | null;
    secondary_code: string | null;
    seed_production: boolean;
    iae: boolean;
    no_phyto: boolean;
    attached_number: number | null;
    inter_row: string | null;
    declared_area_m2: string | number | null;
    raw: Record<string, unknown> | null;
    geometry: Geometry;
  }>(
    tx,
    sql`SELECT p.islet_id, p.number, p.crop_code, p.precision, p.secondary_code, p.seed_production, p.iae, p.no_phyto,
               p.attached_number, p.inter_row, p.declared_area_m2, p.raw, ${l93("p")} AS geometry
        FROM cap_parcels p JOIN cap_islets i ON i.id = p.islet_id
        WHERE i.declaration_id = ${d.id} ORDER BY p.number`,
  );
  const landscape = await rows<{
    kind: "sna" | "zdh";
    ref: string | null;
    creation_ref: string | null;
    category: string | null;
    type: string | null;
    width_m: string | number | null;
    density: string | null;
    raw: unknown;
    geometry: CapExportModel["landscape"][number]["geometry"];
  }>(
    tx,
    sql`SELECT l.kind, l.ref, l.creation_ref, l.category, l.type, l.width_m, l.density, l.raw, ${l93("l")} AS geometry
        FROM cap_landscape_items l WHERE l.declaration_id = ${d.id}
        ORDER BY l.kind, l.ref NULLS LAST, l.creation_ref`,
  );

  const model: CapExportModel = {
    year,
    pacage: d.pacage,
    xsd: d.xsd,
    raw: { producer: rawPart(d.raw.producer), rpg: rawPart(d.raw.rpg) },
    islets: islets.map((i) => ({
      number: i.number,
      reference: i.reference,
      commune: i.commune_insee,
      geometry: i.geometry,
      raw: rawPart(i.raw),
      parcels: parcels
        .filter((p) => p.islet_id === i.id)
        .map((p) => ({
          number: p.number,
          cropCode: p.crop_code,
          precision: p.precision,
          secondaryCode: p.secondary_code,
          seedProduction: p.seed_production,
          iae: p.iae,
          noPhyto: p.no_phyto,
          attachedNumber: p.attached_number,
          interRow: p.inter_row,
          declaredAreaM2: numOrNull(p.declared_area_m2),
          geometry: p.geometry,
          raw: { parcel: rawPart(p.raw?.parcel), descriptif: rawPart(p.raw?.descriptif), culture: rawPart(p.raw?.culture) },
        })),
    })),
    landscape: landscape.map((l) => ({
      kind: l.kind,
      ref: l.ref,
      creationRef: l.creation_ref,
      category: l.category,
      type: l.type,
      widthM: numOrNull(l.width_m),
      density: l.density,
      geometry: l.geometry,
      raw: rawPart(l.raw),
    })),
  };
  return { model, pacage: d.pacage, declarationId: d.id };
}

/** Dossier telepac d'une campagne (déposé, ou brouillon contrôlé), avec le nom de fichier proposé. */
export async function exportCapDeclaration(
  db: Database,
  farmId: string,
  year: number,
  status: CapExportStatus = "filed",
): Promise<TelepacFile & { fileName: string }> {
  return withFarm(db, farmId, async (tx) => {
    const { model, pacage, declarationId } = await capExportModelFromDb(tx, year, status);
    if (status === "draft") {
      const blocking = blockingOf(await runCapChecks(tx, declarationId, year));
      if (blocking.length) throw new CapBlocking(blocking);
    }
    const suffix = status === "draft" ? "-brouillon" : "";
    return { ...writeTelepac(model), fileName: `telepac-${pacage ?? "dossier"}-${year}${suffix}.xml` };
  });
}
