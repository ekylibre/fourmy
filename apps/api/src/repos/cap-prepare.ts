import { sql, type SQL } from "drizzle-orm";
import { withFarm, type Database, type Tx } from "@fourmy/db";
import type { CapHedgeProposal, CapPrepareResult } from "@fourmy/contracts";
import {
  prepareCapDraft,
  type CapBaseIslet,
  type CapDraft,
  type CapParcelCover,
  type CapParcelCrop,
  type CapPiece,
  type CapPrepareMode,
} from "@fourmy/domain";
import { landscapeUrl, parseLandscape, type Bounds } from "@fourmy/geo-ign";
import { Conflict, NotFound } from "../routes/helpers.js";
import { activityCapCode } from "./activities.js";
import { getCapDeclaration } from "./cap-declarations.js";

/**
 * Préparation du brouillon de déclaration PAC depuis l'assolement (lot PA4,
 * claudedocs/conception_pac.md §5). Les intersections sont calculées ici en
 * PostGIS (Lambert 93) ; `prepareCapDraft` (@fourmy/domain) décide du reste ;
 * le brouillon est écrit en une transaction.
 *
 * - create : îlots, SNA et ZDH de la dernière déclaration déposée avant N
 *   (N-1 d'ordinaire), parcelles PAC tirées des parcelles Fourmy au 1er juin N ;
 * - update : sur le brouillon, seules les parcelles tirées de l'assolement
 *   (`derived`, reliées à une parcelle Fourmy) sont recalculées.
 *
 * Les points à vérifier et l'âge de l'herbe sont gardés dans `raw.prepare`,
 * que l'écrivain telepac ignore.
 */

type Geo = string; // GeoJSON WGS 84, tel que PostGIS le rend
const rows = async <T>(tx: Tx, q: SQL) => (await tx.execute(q)) as unknown as T[];
const uuids = (ids: string[]) => sql`${`{${ids.join(",")}}`}::uuid[]`;
const june1 = (year: number) => sql`make_date(${year}, 6, 1)`;
const HISTORY_FROM = 2015;
/** Haies BD TOPO à moins de 5 m d'une SNA : déjà déclarées. */
const HEDGE_NEAR_M = 5;
const ROLE = sql`coalesce(p.attrs->'cropPlan'->>'role', CASE WHEN p.attrs->>'secondary' = 'true' THEN 'secondary' ELSE 'main' END)`;

interface Base {
  declarationId: string;
  year: number;
  pacage: string | null;
  raw: unknown;
}

/** Parcelles Fourmy au 1er juin N, en Lambert 93 (table temporaire de la transaction). */
async function stageParcels(tx: Tx, year: number) {
  await tx.execute(sql`
    CREATE TEMP TABLE cap_prep_parcels ON COMMIT DROP AS
    SELECT v.land_parcel_id, ST_MakeValid(ST_Transform(v.shape, 2154)) AS g
    FROM land_parcel_versions v JOIN land_parcels lp ON lp.id = v.land_parcel_id
    WHERE v.valid @> ${june1(year)}::timestamptz`);
}

/** Îlots et parcelles de départ, en Lambert 93. */
async function stageIslets(tx: Tx, declarationId: string) {
  await tx.execute(sql`
    CREATE TEMP TABLE cap_prep_islets ON COMMIT DROP AS
    SELECT i.id, i.number, ST_MakeValid(coalesce(i.geom_l93, ST_Transform(i.geom, 2154))) AS g
    FROM cap_islets i WHERE i.declaration_id = ${declarationId}`);
  await tx.execute(sql`
    CREATE TEMP TABLE cap_prep_base ON COMMIT DROP AS
    SELECT p.id, p.islet_id, p.number, p.crop_code, p.precision, p.seed_production, p.iae, p.no_phyto, p.attached_number,
           p.inter_row, p.variety, p.origin, p.land_parcel_id,
           ST_MakeValid(coalesce(p.geom_l93, ST_Transform(p.geom, 2154))) AS g
    FROM cap_parcels p JOIN cap_prep_islets i ON i.id = p.islet_id`);
}

async function baseIslets(tx: Tx): Promise<CapBaseIslet[]> {
  const islets = await rows<{ id: string; number: number }>(tx, sql`SELECT id, number FROM cap_prep_islets ORDER BY number`);
  const parcels = await rows<{
    id: string;
    islet_id: string;
    number: number;
    crop_code: string | null;
    precision: string | null;
    seed_production: boolean;
    iae: boolean;
    no_phyto: boolean;
    attached_number: number | null;
    inter_row: string | null;
    variety: string | null;
    origin: "import" | "derived" | "manual";
    land_parcel_id: string | null;
    covered: number;
  }>(
    tx,
    sql`SELECT b.id, b.islet_id, b.number, b.crop_code, b.precision, b.seed_production, b.iae, b.no_phyto, b.attached_number,
               b.inter_row, b.variety, b.origin, b.land_parcel_id,
               coalesce((SELECT ST_Area(ST_Intersection(b.g, ST_Union(f.g))) FROM cap_prep_parcels f WHERE f.g && b.g)
                        / nullif(ST_Area(b.g), 0), 0)::float8 AS covered
        FROM cap_prep_base b ORDER BY b.number`,
  );
  return islets.map((i) => ({
    key: i.id,
    number: i.number,
    parcels: parcels
      .filter((p) => p.islet_id === i.id)
      .map((p) => ({
        key: p.id,
        number: p.number,
        cropCode: p.crop_code,
        precision: p.precision,
        seedProduction: p.seed_production,
        iae: p.iae,
        noPhyto: p.no_phyto,
        attachedNumber: p.attached_number,
        interRow: p.inter_row,
        variety: p.variety,
        origin: p.origin,
        landParcelId: p.land_parcel_id,
        coveredShare: Math.min(1, p.covered),
      })),
  }));
}

/** Morceaux parcelle Fourmy × îlot, avec le recouvrement mutuel des parcelles de l'îlot. */
async function pieces(tx: Tx): Promise<CapPiece<Geo>[]> {
  const list = await rows<{ islet_id: string; land_parcel_id: string; area: number; geometry: Geo; matches: { parcelKey: string; mutual: number }[] | null }>(
    tx,
    sql`SELECT i.id AS islet_id, f.land_parcel_id, ST_Area(x.g)::float8 AS area,
               ST_AsGeoJSON(ST_Transform(x.g, 4326), 9) AS geometry,
               (SELECT json_agg(json_build_object('parcelKey', b.id,
                  'mutual', least(ST_Area(ST_Intersection(b.g, x.g)) / nullif(ST_Area(x.g), 0), ST_Area(ST_Intersection(b.g, x.g)) / nullif(ST_Area(b.g), 0))))
                FROM cap_prep_base b WHERE b.islet_id = i.id AND b.g && x.g AND ST_Intersects(b.g, x.g)) AS matches
        FROM cap_prep_islets i
        JOIN cap_prep_parcels f ON f.g && i.g AND ST_Intersects(f.g, i.g)
        CROSS JOIN LATERAL (SELECT ST_Multi(ST_CollectionExtract(ST_Intersection(f.g, i.g), 3)) AS g) x
        WHERE NOT ST_IsEmpty(x.g)`,
  );
  return list.map((p) => ({ isletKey: p.islet_id, landParcelId: p.land_parcel_id, areaM2: p.area, geometry: p.geometry, matches: p.matches ?? [] }));
}

/** Part des parcelles Fourmy cultivées hors de tout îlot. */
async function outside(tx: Tx, cropped: string[]) {
  if (!cropped.length) return [];
  return (
    await rows<{ land_parcel_id: string; area: number; geometry: Geo }>(
      tx,
      sql`SELECT f.land_parcel_id, ST_Area(x.g)::float8 AS area, ST_AsGeoJSON(ST_Transform(x.g, 4326), 9) AS geometry
          FROM cap_prep_parcels f
          CROSS JOIN LATERAL (
            SELECT ST_Multi(ST_CollectionExtract(coalesce(ST_Difference(f.g, (SELECT ST_Union(i.g) FROM cap_prep_islets i WHERE i.g && f.g)), f.g), 3)) AS g
          ) x
          WHERE f.land_parcel_id = ANY(${uuids(cropped)}) AND NOT ST_IsEmpty(x.g)
          ORDER BY f.land_parcel_id`,
    )
  ).map((o) => ({ landParcelId: o.land_parcel_id, areaM2: o.area, geometry: o.geometry }));
}

/** Culture principale de la campagne (en place au 1er juin) par parcelle, comme l'assolement. */
async function crops(tx: Tx, year: number): Promise<Record<string, CapParcelCrop>> {
  const list = await rows<{ land_parcel_id: string; production_id: string; cap_code: string | null; label: string | null }>(
    tx,
    sql`SELECT DISTINCT ON (p.land_parcel_id) p.land_parcel_id, p.id AS production_id,
               coalesce(p.attrs->>'capCode', ${activityCapCode(year)}) AS cap_code, coalesce(a.name, p.nature) AS label
        FROM productions p JOIN campaigns c ON c.id = p.campaign_id LEFT JOIN activities a ON a.id = p.activity_id
        WHERE c.year = ${year}
        ORDER BY p.land_parcel_id, (${ROLE} = 'secondary'),
                 NOT (coalesce(p.started_on, '-infinity') <= ${june1(year)} AND coalesce(p.stopped_on, 'infinity') >= ${june1(year)}),
                 p.created_at`,
  );
  return Object.fromEntries(list.map((r) => [r.land_parcel_id, { productionId: r.production_id, capCode: r.cap_code, label: r.label }]));
}

/** Couvert semé après la culture N (campagne N+1) ; code PAC d'après l'espèce, s'il n'y en a qu'une. */
async function covers(tx: Tx, year: number): Promise<Record<string, CapParcelCover>> {
  const list = await rows<{ land_parcel_id: string; species: string | null; sown_on: string | null; destroyed_on: string | null; code: string | null }>(
    tx,
    sql`SELECT DISTINCT ON (cc.land_parcel_id) cc.land_parcel_id, cc.species, cc.sown_on::text AS sown_on, cc.destroyed_on::text AS destroyed_on,
               CASE WHEN coalesce(jsonb_array_length(CASE WHEN jsonb_typeof(cc.components) = 'array' THEN cc.components END), 0) <= 1 THEN (
                 SELECT k.cap_code FROM lexicon_productions lx JOIN lexicon_cap_codes k ON k.production = lx.reference_name
                 WHERE lx.specie = cc.species OR lower(lx.label) = lower(cc.species)
                 ORDER BY k.year DESC, k.is_seed, k.cap_code LIMIT 1) END AS code
        FROM cover_crops cc WHERE cc.campaign = ${year + 1}
        ORDER BY cc.land_parcel_id, cc.sown_on NULLS LAST`,
  );
  return Object.fromEntries(list.map((r) => [r.land_parcel_id, { code: r.code, label: r.species, sownOn: r.sown_on, destroyedOn: r.destroyed_on }]));
}

/**
 * Codes PAC des années passées, par parcelle Fourmy : déclarations déposées,
 * sinon cultures saisies ou importées, sinon références RPG.
 */
export async function capHistory(tx: Tx, year: number, parcelIds: string[]) {
  const out: Record<string, Record<number, string | null>> = {};
  if (!parcelIds.length) return out;
  const list = await rows<{ land_parcel_id: string; year: number; code: string | null }>(
    tx,
    sql`SELECT DISTINCT ON (land_parcel_id, year) land_parcel_id, year, code FROM (
          SELECT p.land_parcel_id, d.year, p.crop_code AS code, 1 AS rank, ST_Area(p.geom::geography) AS weight
          FROM cap_parcels p JOIN cap_islets i ON i.id = p.islet_id JOIN cap_declarations d ON d.id = i.declaration_id
          WHERE d.status = 'filed' AND p.land_parcel_id = ANY(${uuids(parcelIds)})
          UNION ALL
          SELECT p.land_parcel_id, c.year, coalesce(p.attrs->>'capCode', ${activityCapCode(sql`c.year`)}), 2,
                 CASE WHEN ${ROLE} = 'secondary' THEN 0 ELSE 1 END
          FROM productions p JOIN campaigns c ON c.id = p.campaign_id LEFT JOIN activities a ON a.id = p.activity_id
          WHERE p.land_parcel_id = ANY(${uuids(parcelIds)})
          UNION ALL
          SELECT r.land_parcel_id, r.year, r.code, 3, coalesce(r.overlap_m2, 0)
          FROM parcel_references r WHERE r.kind = 'cap' AND r.land_parcel_id = ANY(${uuids(parcelIds)})
        ) h
        WHERE year >= ${HISTORY_FROM} AND year < ${year}
        ORDER BY land_parcel_id, year, rank, weight DESC`,
  );
  for (const r of list) (out[r.land_parcel_id] ??= {})[r.year] = r.code;
  return out;
}

/** Brouillon écrit : îlots, parcelles et paysage. */
async function write(tx: Tx, farmId: string, declarationId: string, draft: CapDraft<Geo>, mode: CapPrepareMode, base: Base | null) {
  const isletIds = new Map<string, string>();
  for (const islet of draft.islets) {
    if (mode === "update" && islet.source.kind === "copy") {
      isletIds.set(islet.key, islet.source.isletKey); // îlot du brouillon, inchangé
      continue;
    }
    const id = crypto.randomUUID();
    isletIds.set(islet.key, id);
    if (islet.source.kind === "copy") {
      await tx.execute(sql`
        INSERT INTO cap_islets (id, farm_id, declaration_id, number, reference, filiation, commune_insee, geom, geom_l93, raw)
        SELECT ${id}, ${farmId}, ${declarationId}, ${islet.number}, reference, 'reference', commune_insee, geom, geom_l93, raw
        FROM cap_islets WHERE id = ${islet.source.isletKey}`);
    } else {
      await tx.execute(sql`
        INSERT INTO cap_islets (id, farm_id, declaration_id, number, reference, filiation, change_reason, geom, raw)
        VALUES (${id}, ${farmId}, ${declarationId}, ${islet.number}, NULL, ${islet.filiation}, ${islet.changeReason},
                ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(${islet.source.geometry}), 4326)), 3)),
                ${JSON.stringify({ prepare: { toCheck: islet.toCheck } })}::jsonb)`);
    }
  }

  if (draft.replaced.length) await tx.execute(sql`DELETE FROM cap_parcels WHERE id = ANY(${uuids(draft.replaced)})`);
  for (const p of draft.parcels) {
    const prepare = JSON.stringify({ grassAge: p.grassAge, toCheck: p.toCheck });
    const raw = p.rawFrom
      ? sql`(SELECT raw - 'prepare' FROM cap_parcels WHERE id = ${p.rawFrom}) || jsonb_build_object('prepare', ${prepare}::jsonb)`
      : sql`jsonb_build_object('prepare', ${prepare}::jsonb)`;
    const geom =
      p.geometry.kind === "piece"
        ? { g: sql`ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_SetSRID(ST_GeomFromGeoJSON(${p.geometry.geometry}), 4326)), 3))`, l93: sql`NULL` }
        : {
            g: sql`(SELECT geom FROM cap_parcels WHERE id = ${p.geometry.parcelKey})`,
            l93: sql`(SELECT geom_l93 FROM cap_parcels WHERE id = ${p.geometry.parcelKey})`,
          };
    await tx.execute(sql`
      INSERT INTO cap_parcels (id, farm_id, islet_id, number, crop_code, precision, secondary_code, seed_production, iae, no_phyto,
                               attached_number, variety, inter_row, geom, geom_l93, land_parcel_id, production_id, origin, raw)
      VALUES (${crypto.randomUUID()}, ${farmId}, ${isletIds.get(p.isletKey)!}, ${p.number}, ${p.cropCode}, ${p.precision}, ${p.secondaryCode},
              ${p.seedProduction}, ${p.iae}, ${p.noPhyto}, ${p.attachedNumber}, ${p.variety}, ${p.interRow}, ${geom.g}, ${geom.l93},
              ${p.landParcelId}, ${p.productionId}, 'derived', ${raw})`);
  }

  if (mode !== "create" || !base) return 0;
  const copied = await rows<{ id: string }>(
    tx,
    sql`INSERT INTO cap_landscape_items (id, farm_id, declaration_id, kind, ref, creation_ref, category, type, width_m, density,
                                         change_reason, valid_year, geom, geom_l93, feature_id, raw)
        SELECT gen_random_uuid(), ${farmId}, ${declarationId}, kind, ref, creation_ref, category, type, width_m, density,
               change_reason, valid_year, geom, geom_l93, feature_id, raw
        FROM cap_landscape_items WHERE declaration_id = ${base.declarationId}
        RETURNING id`,
  );
  return copied.length;
}

/** Haies BD TOPO près des îlots, sans SNA à moins de 5 m : proposées, pas ajoutées (FR-TP1-3). */
async function hedgeProposals(db: Database, farmId: string, declarationId: string): Promise<{ hedges: CapHedgeProposal[]; unavailable: string | null }> {
  const [box] = await withFarm(db, farmId, (tx) =>
    rows<{ west: number | null; south: number; east: number; north: number }>(
      tx,
      sql`SELECT ST_XMin(e) AS west, ST_YMin(e) AS south, ST_XMax(e) AS east, ST_YMax(e) AS north
          FROM (SELECT ST_Extent(geom) AS e FROM cap_islets WHERE declaration_id = ${declarationId}) x`,
    ),
  );
  if (!box || box.west === null) return { hedges: [], unavailable: null };
  const bounds: Bounds = { west: box.west, south: box.south, east: box.east, north: box.north };
  const found: ReturnType<typeof parseLandscape> = [];
  try {
    for (let page = 0; page < 10; page++) {
      const res = await fetch(landscapeUrl("hedge", bounds, 500, page * 500), { signal: AbortSignal.timeout(20_000) });
      if (!res.ok) throw new Error(`BD TOPO indisponible (${res.status}).`);
      const json = (await res.json()) as Parameters<typeof parseLandscape>[1];
      found.push(...parseLandscape("hedge", json));
      if ((json.features?.length ?? 0) < 500) break;
    }
  } catch (e) {
    return { hedges: [], unavailable: e instanceof Error ? e.message : "BD TOPO indisponible." };
  }
  if (!found.length) return { hedges: [], unavailable: null };
  const kept = await withFarm(db, farmId, (tx) =>
    rows<{ id: string; length_m: number; geometry: CapHedgeProposal["geometry"] }>(
      tx,
      sql`WITH h AS (
            SELECT e->>'id' AS id, ST_SetSRID(ST_GeomFromGeoJSON(e->'geometry'), 4326) AS g
            FROM jsonb_array_elements(${JSON.stringify(found.map((f) => ({ id: f.id, geometry: f.geometry })))}::jsonb) e
          )
          SELECT h.id, ST_Length(h.g::geography)::float8 AS length_m, ST_AsGeoJSON(h.g, 7)::json AS geometry
          FROM h
          WHERE EXISTS (SELECT 1 FROM cap_islets i WHERE i.declaration_id = ${declarationId}
                          AND ST_DWithin(ST_Transform(i.geom, 2154), ST_Transform(h.g, 2154), ${HEDGE_NEAR_M}))
            AND NOT EXISTS (SELECT 1 FROM cap_landscape_items l WHERE l.declaration_id = ${declarationId}
                              AND ST_DWithin(ST_Transform(l.geom, 2154), ST_Transform(h.g, 2154), ${HEDGE_NEAR_M}))
          ORDER BY h.id`,
    ),
  );
  return { hedges: kept.map((h) => ({ id: h.id, lengthM: Math.round(h.length_m * 10) / 10, geometry: h.geometry })), unavailable: null };
}

export async function prepareCapDeclaration(db: Database, farmId: string, year: number, mode: CapPrepareMode): Promise<CapPrepareResult> {
  const done = await withFarm(db, farmId, async (tx) => {
    const [existing] = await rows<{ id: string }>(tx, sql`SELECT id FROM cap_declarations WHERE year = ${year} AND status = 'draft'`);
    if (mode === "create" && existing) throw new Conflict(`Un brouillon de déclaration ${year} existe déjà : mettez-le à jour (mode « update »).`);
    if (mode === "update" && !existing) throw new NotFound(`Aucun brouillon de déclaration ${year} à mettre à jour.`);

    // Déclaration de départ : la dernière déposée avant N (une reprise sans dossier d'origine convient aussi).
    const [base] = await rows<Base>(
      tx,
      sql`SELECT d.id AS "declarationId", d.year, coalesce(d.pacage, f.pacage) AS pacage, d.raw
          FROM cap_declarations d JOIN farms f ON f.id = d.farm_id
          WHERE d.status = 'filed' AND d.year < ${year}
          ORDER BY d.year DESC LIMIT 1`,
    );
    const [plan] = await rows<{ id: string; version: number | null; status: string }>(
      tx,
      sql`SELECT id, current_version AS version, status FROM crop_plans WHERE year = ${year}`,
    );

    await stageParcels(tx, year);
    const declarationId = existing?.id ?? crypto.randomUUID();
    if (mode === "create") {
      const [farm] = await rows<{ pacage: string | null }>(tx, sql`SELECT pacage FROM farms WHERE id = ${farmId}`);
      // Demandeur et éléments non lus de la déclaration d'avant : repris, à revoir avant l'export (PA6).
      const raw = base?.raw && typeof base.raw === "object" && !("backfill" in base.raw) ? base.raw : {};
      await tx.execute(sql`
        INSERT INTO cap_declarations (id, farm_id, year, status, pacage, raw)
        VALUES (${declarationId}, ${farmId}, ${year}, 'draft', ${base?.pacage ?? farm?.pacage ?? null}, ${JSON.stringify(raw)}::jsonb)`);
      // Sans déclaration de départ, aucun îlot : chaque production devient un nouvel îlot.
      await stageIslets(tx, base?.declarationId ?? declarationId);
    } else {
      await stageIslets(tx, declarationId);
    }

    const cropOf = await crops(tx, year);
    const parcelIds = Object.keys(cropOf);
    const draft = prepareCapDraft<Geo>({
      year,
      mode,
      islets: await baseIslets(tx),
      pieces: await pieces(tx),
      outside: await outside(tx, parcelIds),
      crops: cropOf,
      covers: await covers(tx, year),
      history: await capHistory(tx, year, parcelIds),
    });
    const landscape = await write(tx, farmId, declarationId, draft, mode, base ?? null);
    const preparedFrom = { declarationId: base?.declarationId ?? null, cropPlan: plan ?? null, at: new Date().toISOString() };
    await tx.execute(sql`
      UPDATE cap_declarations SET prepared_from = ${JSON.stringify(preparedFrom)}::jsonb,
             revision = revision + ${mode === "update" ? 1 : 0}, updated_at = now()
      WHERE id = ${declarationId}`);
    const derived = draft.parcels.filter((p) => p.geometry.kind === "piece");
    return {
      declarationId,
      report: {
        mode,
        fromYear: base?.year ?? null,
        islets: draft.islets.length,
        newIslets: draft.islets.filter((i) => i.source.kind === "new").length,
        parcels: derived.length,
        copied: draft.parcels.length - derived.length,
        kept: draft.kept.length,
        replaced: draft.replaced.length,
        toCheck: draft.parcels.reduce((n, p) => n + p.toCheck.length, 0) + draft.islets.reduce((n, i) => n + i.toCheck.length, 0),
        landscape,
      },
    };
  });
  const { hedges, unavailable } = await hedgeProposals(db, farmId, done.declarationId);
  return {
    declaration: await getCapDeclaration(db, farmId, year, "draft"),
    report: { ...done.report, hedges, hedgesUnavailable: unavailable },
  };
}
