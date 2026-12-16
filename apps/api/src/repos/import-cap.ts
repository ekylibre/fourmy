import { sql } from "drizzle-orm";
import type { Tx } from "@fourmy/db";
import { capDeclarationDiff, planarAreaM2, type CapDiffIslet, type DomainCtx } from "@fourmy/domain";
import type { CapFilingDiff } from "@fourmy/contracts";
import type { BundleCapDeclaration, ImportBundle } from "@fourmy/importers";
import type { ReconcilePlan } from "./import-reconcile.js";

/**
 * Déclaration PAC déposée tirée d'un dossier telepac importé (lot PA2,
 * claudedocs/conception_pac.md §3) : une déclaration `filed` par ferme et par
 * campagne, remplacée à chaque réimport. Les géométries Lambert 93 du fichier
 * sont gardées telles quelles (`geom_l93`) ; la géométrie WGS 84 (`geom`) en
 * est la projection, rendue valide.
 *
 * Retour après dépôt (lot PA7) : un brouillon de la même campagne passe en
 * `archived`, en lecture seule, avec l'écart calculé au réimport
 * (`raw.diff`) ; les parcelles Fourmy reliées prennent le numéro de leur îlot
 * (`land_parcel_versions.pac_islet`) quand la campagne est la plus récente.
 */

export interface CapDeclarationReport {
  islets: number;
  parcels: number;
  landscape: number;
  /** Une déclaration déposée de la même campagne a été remplacée. */
  replaced: number;
  /** Brouillon de la campagne archivé, avec son écart (lot PA7). */
  archived: { draftId: string; diff: CapFilingDiff } | null;
  /** Parcelles Fourmy dont le numéro d'îlot PAC a été mis à jour. */
  pacIslets: number;
}

const rows = async <T>(tx: Tx, q: ReturnType<typeof sql>) => (await tx.execute(q)) as unknown as T[];

/** Géométrie Lambert 93 d'origine, sans retouche ; NULL si le fichier n'en a pas. */
const l93 = (g: object | null, multi: boolean) =>
  g === null
    ? sql`NULL`
    : multi
      ? sql`ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(g)}), 2154))`
      : sql`ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(g)}), 2154)`;

/** WGS 84 : projection de la géométrie Lambert 93, sinon la conversion du lecteur ; rendue valide. */
const wgs = (g93: object | null, g: object, multi: boolean) => {
  const src = g93 === null ? sql`ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(g)}), 4326)` : sql`ST_Transform(${l93(g93, false)}, 4326)`;
  return multi ? sql`ST_Multi(ST_CollectionExtract(ST_MakeValid(${src}), 3))` : sql`ST_MakeValid(${src})`;
};

/** Clé de l'élément du paysage dans le bundle (cf. lecteur : numéro de SNA, sinon numéro de création). */
const landscapeKey = (year: number, item: BundleCapDeclaration["landscape"][number]) =>
  item.kind === "zdh" ? `telepac.zdh:${item.ref}` : `telepac.sna:${item.ref ?? `${year}-creation-${item.creationRef}`}`;

/** Îlots et parcelles du dossier tels que l'écriture les gardera (premier numéro d'îlot, géométrie présente). */
function filedSide(decl: BundleCapDeclaration): CapDiffIslet[] {
  const seen = new Set<number>();
  const out: CapDiffIslet[] = [];
  for (const islet of decl.islets) {
    if (!islet.shape || seen.has(islet.number)) continue;
    seen.add(islet.number);
    out.push({
      number: islet.number,
      parcels: islet.parcels
        .filter((p) => p.shape)
        .map((p) => ({
          number: p.number,
          cropCode: p.cropCode,
          precision: p.precision,
          areaM2: p.shapeL93 ? planarAreaM2(p.shapeL93) : (p.declaredAreaM2 ?? 0),
        })),
    });
  }
  return out;
}

/**
 * Écart entre le brouillon de la campagne du dossier et le dossier déposé
 * (aperçu de l'import et archivage) ; null sans brouillon.
 */
export async function capDraftDiff(tx: Tx, decl: BundleCapDeclaration): Promise<{ draftId: string; diff: CapFilingDiff } | null> {
  const [draft] = await rows<{ id: string }>(tx, sql`SELECT id FROM cap_declarations WHERE year = ${decl.year} AND status = 'draft'`);
  if (!draft) return null;
  const list = await rows<{ islet: number; number: number | null; crop_code: string | null; precision: string | null; area_m2: number | null }>(
    tx,
    sql`SELECT i.number AS islet, p.number, p.crop_code, p.precision,
               ST_Area(coalesce(p.geom_l93, ST_Transform(p.geom, 2154)))::float8 AS area_m2
        FROM cap_islets i LEFT JOIN cap_parcels p ON p.islet_id = i.id
        WHERE i.declaration_id = ${draft.id} ORDER BY i.number, p.number`,
  );
  const islets = new Map<number, CapDiffIslet>();
  for (const r of list) {
    const islet = islets.get(r.islet) ?? { number: r.islet, parcels: [] };
    islets.set(r.islet, islet);
    if (r.number !== null) islet.parcels.push({ number: r.number, cropCode: r.crop_code, precision: r.precision, areaM2: Number(r.area_m2 ?? 0) });
  }
  return { draftId: draft.id, diff: capDeclarationDiff([...islets.values()], filedSide(decl)) };
}

export async function applyCapDeclaration(
  tx: Tx,
  farmId: string,
  ctx: DomainCtx,
  runId: string,
  bundle: ImportBundle,
  plan: ReconcilePlan,
): Promise<CapDeclarationReport | null> {
  const decl = bundle.capDeclaration;
  if (!decl || !decl.islets.length) return null;
  const report: CapDeclarationReport = { islets: 0, parcels: 0, landscape: 0, replaced: 0, archived: null, pacIslets: 0 };

  // Brouillon de la campagne : archivé avec l'écart, en lecture seule (Q-C3).
  const archived = await capDraftDiff(tx, decl);
  if (archived) {
    await tx.execute(sql`
      UPDATE cap_declarations
      SET status = 'archived', revision = revision + 1, updated_at = now(),
          raw = raw || jsonb_build_object('diff', ${JSON.stringify(archived.diff)}::jsonb, 'archivedAt', now(), 'filedImportId', ${runId}::text)
      WHERE id = ${archived.draftId}`);
    report.archived = archived;
  }

  const replaced = await rows<{ id: string }>(
    tx,
    sql`DELETE FROM cap_declarations WHERE year = ${decl.year} AND status = 'filed' RETURNING id`,
  );
  report.replaced = replaced.length;

  const declarationId = ctx.newId();
  await tx.execute(sql`
    INSERT INTO cap_declarations (id, farm_id, year, status, pacage, xsd, source_import_id, raw)
    VALUES (${declarationId}, ${farmId}, ${decl.year}, 'filed', ${decl.pacage}, ${decl.xsd}, ${runId}, ${JSON.stringify(decl.raw)}::jsonb)`);

  // Parcelle et culture Fourmy de chaque parcelle PAC : celles que le rapprochement a retenues.
  const production = new Map(plan.productions.map((p) => [`${p.parcel.campaign}:${p.parcel.key}`, p]));
  const feature = new Map(plan.landscape.map((l) => [`${l.feature.source}:${l.feature.ref}`, l.id]));

  const seen = new Set<number>();
  for (const islet of decl.islets) {
    // Un numéro d'îlot en double (fichier corrompu) : le premier est gardé.
    if (!islet.shape || seen.has(islet.number)) continue;
    seen.add(islet.number);
    const isletId = ctx.newId();
    await tx.execute(sql`
      INSERT INTO cap_islets (id, farm_id, declaration_id, number, reference, commune_insee, geom, geom_l93, raw)
      VALUES (${isletId}, ${farmId}, ${declarationId}, ${islet.number}, ${islet.reference}, ${islet.commune},
              ${wgs(islet.shapeL93, islet.shape, true)}, ${l93(islet.shapeL93, true)}, ${JSON.stringify(islet.raw)}::jsonb)`);
    report.islets++;
    for (const p of islet.parcels) {
      if (!p.shape) continue;
      const matched = production.get(`${decl.year}:${p.key}`);
      // Sans rapprochement (parcelle laissée de côté), la parcelle Fourmy actuelle qui la recouvre le plus.
      const landParcel = matched
        ? sql`(SELECT id FROM land_parcels WHERE id = ${matched.landParcelId}::uuid)`
        : sql`(SELECT v.land_parcel_id FROM land_parcel_versions v JOIN land_parcels lp ON lp.id = v.land_parcel_id
                WHERE lp.farm_id = ${farmId} AND upper(v.valid) IS NULL AND ST_Intersects(v.shape, g.g)
                ORDER BY ST_Area(ST_Intersection(v.shape, g.g)::geography) DESC LIMIT 1)`;
      const productionId = matched ? sql`(SELECT id FROM productions WHERE id = ${matched.productionId}::uuid)` : sql`NULL::uuid`;
      const inserted = await rows<{ id: string }>(
        tx,
        sql`
        WITH g AS (SELECT ${wgs(p.shapeL93, p.shape, true)} AS g)
        INSERT INTO cap_parcels (id, farm_id, islet_id, number, crop_code, precision, secondary_code, seed_production, iae, no_phyto,
                                 attached_number, inter_row, declared_area_m2, geom, geom_l93, land_parcel_id, production_id, origin, raw)
        SELECT ${ctx.newId()}, ${farmId}, ${isletId}, ${p.number}, ${p.cropCode}, ${p.precision}, ${p.secondaryCode}, ${p.seedProduction},
               ${p.iae}, ${p.noPhyto}, ${p.attachedNumber}, ${p.interRow}, ${p.declaredAreaM2}, g.g, ${l93(p.shapeL93, true)},
               ${landParcel}, ${productionId}, 'import', ${JSON.stringify(p.raw)}::jsonb
        FROM g
        ON CONFLICT (islet_id, number) DO NOTHING
        RETURNING id`,
      );
      report.parcels += inserted.length;
    }
  }

  for (const item of decl.landscape) {
    // Élément du paysage de la ferme (HVE) rapproché : seulement s'il existe (création ignorée en doublon).
    const featureId = feature.get(landscapeKey(decl.year, item));
    const featureRef = featureId ? sql`(SELECT id FROM farm_landscape_features WHERE id = ${featureId}::uuid)` : sql`NULL::uuid`;
    await tx.execute(sql`
      INSERT INTO cap_landscape_items (id, farm_id, declaration_id, kind, ref, creation_ref, category, type, width_m, density,
                                       geom, geom_l93, feature_id, raw)
      VALUES (${ctx.newId()}, ${farmId}, ${declarationId}, ${item.kind}, ${item.ref}, ${item.creationRef}, ${item.category}, ${item.type},
              ${item.widthM}, ${item.density}, ${wgs(item.geometryL93, item.geometry, false)}, ${l93(item.geometryL93, false)},
              ${featureRef}, ${JSON.stringify(item.raw)}::jsonb)`);
    report.landscape++;
  }

  // Numéro d'îlot des parcelles Fourmy reliées (fiche parcelle, MCP), si aucune campagne plus récente n'est déposée.
  const updated = await rows<{ id: string }>(
    tx,
    sql`
    WITH best AS (
      SELECT DISTINCT ON (p.land_parcel_id) p.land_parcel_id, i.number::text AS islet
      FROM cap_parcels p JOIN cap_islets i ON i.id = p.islet_id
      WHERE i.declaration_id = ${declarationId} AND p.land_parcel_id IS NOT NULL
      ORDER BY p.land_parcel_id, ST_Area(p.geom::geography) DESC
    )
    UPDATE land_parcel_versions v SET pac_islet = best.islet
    FROM best
    WHERE v.land_parcel_id = best.land_parcel_id AND upper(v.valid) IS NULL
      AND v.pac_islet IS DISTINCT FROM best.islet
      AND NOT EXISTS (SELECT 1 FROM cap_declarations d WHERE d.status = 'filed' AND d.year > ${decl.year})
    RETURNING v.id`,
  );
  report.pacIslets = updated.length;
  return report;
}
