import { sql, type SQL } from "drizzle-orm";
import { withFarm, type Database, type Tx } from "@fourmy/db";
import type { ControlFinding } from "@fourmy/contracts";
import { CAP_BORDER_CODES, CAP_CROPS_2026, RPG_2026 } from "@fourmy/certification-refs";
import { capAttributeFindings, rpgFinding } from "@fourmy/domain";
import { fetchCapParcels, RPG_YEARS } from "@fourmy/geo-ign";
import { NotFound } from "../routes/helpers.js";
import { capHistory } from "./cap-prepare.js";

/**
 * Contrôles de la déclaration PAC (lot PA5, conception_pac.md §6) : les
 * alertes graphiques de telepac aux mêmes codes, une requête PostGIS par
 * règle en Lambert 93 (index GiST des tables de travail, préfiltre `&&`),
 * plus les contrôles d'attributs du domaine et deux contrôles propres à
 * Fourmy (écart de surface avec la parcelle de la ferme ; îlots RPG voisins).
 */

const rows = async <T>(tx: Tx, q: SQL) => (await tx.execute(q)) as unknown as T[];
const texts = (v: readonly string[]) => sql`${`{${v.join(",")}}`}::text[]`;
const TOL = RPG_2026.overlapToleranceM2;
/** IP15, SN22, PP09 : recouvrement toléré (bruit de calcul), en m². */
const NOISE_M2 = 1;
/** Contiguïté : longueur de limite commune (à 5 cm près), en m. */
const SHARED_EDGE_M = 1;
const SNAP_M = 0.05;
/** SN17 : largeur calculée en deçà de laquelle la forme est jugée dégénérée (m). */
const HEDGE_MIN_COMPUTED_M = 0.1;
/** Écart de surface avec la parcelle de la ferme au-delà duquel on le signale. */
const AREA_GAP = 0.05;
const PP_CODES = CAP_CROPS_2026.filter((c) => c.landCategory === "PP").map((c) => c.code);
const L = RPG_2026.landscape;

interface Hit {
  ids: string[];
  label: string;
  value: number | null;
  bbox: [number, number, number, number] | null;
}

/** Emprise WGS 84 d'une géométrie Lambert 93. */
const bbox = (g: string) =>
  sql.raw(`(SELECT ARRAY[ST_XMin(e), ST_YMin(e), ST_XMax(e), ST_YMax(e)]::float8[] FROM (SELECT ST_Transform(ST_Envelope(${g}), 4326)::box2d AS e) x)`);
const name = (alias: string) => sql.raw(`'parcelle ' || ${alias}.islet_number || '.' || ${alias}.number`);

/** Tables de travail de la déclaration, en Lambert 93 (transaction). */
async function stage(tx: Tx, declarationId: string) {
  await tx.execute(sql`DROP TABLE IF EXISTS cap_chk_i, cap_chk_p, cap_chk_l`);
  await tx.execute(sql`
    CREATE TEMP TABLE cap_chk_i ON COMMIT DROP AS
    SELECT id, number, ST_MakeValid(coalesce(geom_l93, ST_Transform(geom, 2154))) AS g FROM cap_islets WHERE declaration_id = ${declarationId}`);
  await tx.execute(sql`
    CREATE TEMP TABLE cap_chk_p ON COMMIT DROP AS
    SELECT p.id, p.islet_id, i.number AS islet_number, p.number, p.crop_code, p.precision, p.secondary_code, p.attached_number,
           p.land_parcel_id, ST_MakeValid(coalesce(p.geom_l93, ST_Transform(p.geom, 2154))) AS g
    FROM cap_parcels p JOIN cap_chk_i i ON i.id = p.islet_id`);
  await tx.execute(sql`
    CREATE TEMP TABLE cap_chk_l ON COMMIT DROP AS
    SELECT id, kind, ref, type, width_m::float8 AS width_m, NULL::float8 AS w, raw, ST_MakeValid(coalesce(geom_l93, ST_Transform(geom, 2154))) AS g
    FROM cap_landscape_items WHERE declaration_id = ${declarationId}`);
  // Largeur d'une haie : saisie, sinon celle du rectangle de même surface et même périmètre
  // ((P - √(P² - 16A)) / 4), à défaut 2A/P pour une forme qui n'a pas de rectangle équivalent.
  await tx.execute(sql`
    UPDATE cap_chk_l SET w = coalesce(width_m, CASE
      WHEN ST_Dimension(g) <> 2 OR ST_Perimeter(g) = 0 THEN NULL
      WHEN ST_Perimeter(g) ^ 2 >= 16 * ST_Area(g) THEN (ST_Perimeter(g) - sqrt(ST_Perimeter(g) ^ 2 - 16 * ST_Area(g))) / 4
      ELSE 2 * ST_Area(g) / ST_Perimeter(g) END)
    WHERE kind = 'sna' AND type = 'V4'`);
  await tx.execute(sql`CREATE INDEX ON cap_chk_i USING gist (g)`);
  await tx.execute(sql`CREATE INDEX ON cap_chk_p USING gist (g)`);
  await tx.execute(sql`CREATE INDEX ON cap_chk_l USING gist (g)`);
  await tx.execute(sql`ANALYZE cap_chk_i`);
  await tx.execute(sql`ANALYZE cap_chk_p`);
  await tx.execute(sql`ANALYZE cap_chk_l`);
}

/** Une requête par règle ; `label` nomme les objets, `value` mesure l'écart. */
async function geometryFindings(tx: Tx): Promise<ControlFinding[]> {
  const out: ControlFinding[] = [];
  const add = (number: number, list: Hit[], message: (h: Hit) => string, unit = "m²", threshold?: number) => {
    for (const h of list) {
      out.push(
        rpgFinding(number, message(h), h.ids, {
          ...(h.value !== null ? { value: Math.round(h.value * 100) / 100, unit } : {}),
          ...(threshold !== undefined ? { threshold } : {}),
          ...(h.bbox ? { location: { bbox: h.bbox } } : {}),
        }),
      );
    }
  };
  const hits = (q: SQL) => rows<Hit>(tx, q);
  const m2 = (v: number | null) => `${Math.round(v ?? 0)} m²`;
  const ares = (v: number | null) => `${Math.round((v ?? 0) / 100)} ares`;

  // --- Bloquantes ---------------------------------------------------------------------
  add(
    654,
    await hits(sql`
      SELECT ARRAY[a.id::text, b.id::text] AS ids, 'îlots ' || a.number || ' et ' || b.number AS label, ST_Area(x.g) AS value, ${bbox("x.g")} AS bbox
      FROM cap_chk_i a JOIN cap_chk_i b ON a.id < b.id AND a.g && b.g AND ST_Intersects(a.g, b.g)
      CROSS JOIN LATERAL (SELECT ST_Intersection(a.g, b.g) AS g) x WHERE ST_Area(x.g) > ${TOL}`),
    (h) => `Îlots en chevauchement : ${h.label}, ${m2(h.value)} en commun.`,
    "m²",
    TOL,
  );
  add(
    655,
    await hits(sql`
      SELECT ARRAY[a.id::text, b.id::text] AS ids, ${name("a")} || ' et ' || ${name("b")} AS label, ST_Area(x.g) AS value, ${bbox("x.g")} AS bbox
      FROM cap_chk_p a JOIN cap_chk_p b ON a.id < b.id AND a.g && b.g AND ST_Intersects(a.g, b.g)
      CROSS JOIN LATERAL (SELECT ST_Intersection(a.g, b.g) AS g) x WHERE ST_Area(x.g) > ${TOL}`),
    (h) => `Parcelles en chevauchement : ${h.label}, ${m2(h.value)} en commun.`,
    "m²",
    TOL,
  );
  add(
    642,
    await hits(sql`
      SELECT ARRAY[i.id::text] AS ids, 'îlot ' || i.number AS label, ST_Area(x.g) AS value, ${bbox("x.g")} AS bbox
      FROM cap_chk_i i
      CROSS JOIN LATERAL (SELECT coalesce(ST_Difference(i.g, (SELECT ST_Union(p.g) FROM cap_chk_p p WHERE p.islet_id = i.id)), i.g) AS g) x
      WHERE ST_Area(x.g) > ${TOL}`),
    (h) => `Îlot non totalement couvert par des parcelles : ${h.label}, ${m2(h.value)} sans parcelle.`,
    "m²",
    TOL,
  );
  add(
    821,
    await hits(sql`
      SELECT ARRAY[p.id::text] AS ids, ${name("p")} AS label, ST_Area(x.g) AS value, ${bbox("x.g")} AS bbox
      FROM cap_chk_p p JOIN cap_chk_i i ON i.id = p.islet_id
      CROSS JOIN LATERAL (SELECT ST_Difference(p.g, i.g) AS g) x WHERE ST_Area(x.g) > ${NOISE_M2}`),
    (h) => `Parcelle non entièrement incluse dans son îlot : ${h.label}, ${m2(h.value)} hors de l'îlot.`,
  );
  add(
    645,
    await hits(sql`
      SELECT ARRAY[b.id::text] AS ids, ${name("b")} || ' (rattachée à la parcelle ' || b.attached_number || ')' AS label, NULL::float8 AS value, ${bbox("b.g")} AS bbox
      FROM cap_chk_p b
      WHERE b.crop_code = ANY(${texts(CAP_BORDER_CODES)}) AND b.attached_number IS NOT NULL
        AND NOT EXISTS (SELECT 1 FROM cap_chk_p t WHERE t.islet_id = b.islet_id AND t.number = b.attached_number AND t.id <> b.id
                          AND ST_DWithin(t.g, b.g, ${SNAP_M}))`),
    (h) => `Bordure ne bordant pas la parcelle indiquée : ${h.label}.`,
  );
  add(
    652,
    await hits(sql`
      SELECT ARRAY[p.id::text] AS ids, ${name("p")} AS label, ST_Area(x.g) AS value, ${bbox("x.g")} AS bbox
      FROM cap_chk_p p
      CROSS JOIN LATERAL (SELECT coalesce(ST_Difference(p.g, (SELECT ST_Union(z.g) FROM cap_chk_l z WHERE z.kind = 'zdh' AND z.g && p.g)), p.g) AS g) x
      WHERE p.crop_code = ANY(${texts(PP_CODES)}) AND ST_Area(x.g) > ${TOL}`),
    (h) => `Zone de densité manquante ou à étendre : ${h.label}, ${m2(h.value)} de prairie permanente sans ZDH.`,
    "m²",
    TOL,
  );
  add(
    650,
    await hits(sql`
      SELECT ARRAY[a.id::text, b.id::text] AS ids, 'SNA ' || coalesce(a.ref, '?') || ' et ' || coalesce(b.ref, '?') || ' (' || a.type || ')' AS label,
             ST_Area(x.g) AS value, ${bbox("x.g")} AS bbox
      FROM cap_chk_l a JOIN cap_chk_l b ON a.id < b.id AND a.kind = 'sna' AND b.kind = 'sna' AND a.type = b.type AND a.g && b.g AND ST_Intersects(a.g, b.g)
      CROSS JOIN LATERAL (SELECT ST_Intersection(a.g, b.g) AS g) x
      WHERE ST_Dimension(a.g) = 2 AND ST_Dimension(b.g) = 2 AND ST_Area(x.g) > ${NOISE_M2}`),
    (h) => `Superposition de surfaces non agricoles : ${h.label}, ${m2(h.value)}.`,
  );
  add(
    735,
    await hits(sql`
      SELECT ARRAY[l.id::text] AS ids, 'SNA ' || coalesce(l.ref, '?') AS label, NULL::float8 AS value, ${bbox("l.g")} AS bbox
      FROM cap_chk_l l
      WHERE l.kind = 'sna' AND l.type = 'V4' AND (l.w IS NULL OR l.w < ${HEDGE_MIN_COMPUTED_M})`),
    (h) => `Largeur de la haie non calculable (forme trop particulière), à saisir : ${h.label}.`,
  );
  // SN19 : arbres isolés (points) de plus de 100 par hectare de parcelle. Le nombre d'arbres
  // d'un alignement n'est pas dans le dossier (fiche SNA de telepac) : non vérifié ici.
  add(
    736,
    await hits(sql`
      SELECT ARRAY[p.id::text] || array_agg(l.id::text) AS ids, ${name("p")} AS label, count(*) / (ST_Area(p.g) / 10000) AS value, ${bbox("p.g")} AS bbox
      FROM cap_chk_p p JOIN cap_chk_l l ON l.kind = 'sna' AND l.type = 'V1' AND l.g && p.g AND ST_Within(l.g, p.g)
      WHERE ST_Area(p.g) > 0
      GROUP BY p.id, p.islet_number, p.number, p.g
      HAVING count(*) / (ST_Area(p.g) / 10000) > ${RPG_2026.maxTreesPerHa}`),
    (h) => `Densité d'arbres présumée supérieure à 100 arbres/ha : ${h.label}, ${Math.round(h.value ?? 0)} arbres/ha.`,
    "arbres/ha",
    RPG_2026.maxTreesPerHa,
  );
  add(
    738,
    await hits(sql`
      SELECT ARRAY[l.id::text] AS ids, 'SNA ' || coalesce(l.ref, '?') AS label, ST_Area(l.g) AS value, ${bbox("l.g")} AS bbox
      FROM cap_chk_l l WHERE l.kind = 'sna' AND l.type = 'V3' AND ST_Area(l.g) > ${L.groveMaxM2}`),
    (h) => `Bosquet de plus de 50 ares : ${h.label}, ${ares(h.value)}.`,
    "m²",
    L.groveMaxM2,
  );
  add(
    740,
    await hits(sql`
      SELECT ARRAY[l.id::text] AS ids, 'SNA ' || coalesce(l.ref, '?') AS label, l.w AS value, ${bbox("l.g")} AS bbox
      FROM cap_chk_l l WHERE l.kind = 'sna' AND l.type = 'V4' AND l.w > ${L.hedgeMaxWidthM}`),
    (h) => `Haie de plus de 20 m de largeur : ${h.label}, ${Math.round((h.value ?? 0) * 10) / 10} m.`,
    "m",
    L.hedgeMaxWidthM,
  );
  // N°816 (mare de plus de 50 ares) non contrôlé : le code de la mare n'est pas publié, et le
  // dossier pilote, accepté par telepac, porte un B3 de 61 ares (B3 n'est donc pas, ou pas
  // seulement, la mare de la table déduite dans importers/telepac.ts).

  // --- Informatives -------------------------------------------------------------------
  const sharedEdge = (a: string, b: string) =>
    sql.raw(`ST_Length(ST_Intersection(ST_Boundary(${a}.g), ST_Buffer(ST_Boundary(${b}.g), ${SNAP_M}))) > ${SHARED_EDGE_M}`);
  add(
    644,
    await hits(sql`
      SELECT ARRAY[a.id::text, b.id::text] AS ids, 'îlots ' || a.number || ' et ' || b.number AS label, NULL::float8 AS value, ${bbox("ST_Union(a.g, b.g)")} AS bbox
      FROM cap_chk_i a JOIN cap_chk_i b ON a.id < b.id AND ST_DWithin(a.g, b.g, ${SNAP_M})
      WHERE ${sharedEdge("a", "b")}`),
    (h) => `Îlots contigus : ${h.label}.`,
  );
  add(
    656,
    await hits(sql`
      SELECT ARRAY[i.id::text] AS ids, 'îlot ' || i.number AS label, ST_Area(i.g) AS value, ${bbox("i.g")} AS bbox
      FROM cap_chk_i i WHERE ST_Area(i.g) < ${RPG_2026.isletWarnUnderM2}`),
    (h) => `Îlot de moins d'un are : ${h.label}, ${m2(h.value)}.`,
    "m²",
    RPG_2026.isletWarnUnderM2,
  );
  add(
    643,
    await hits(sql`
      SELECT ARRAY[a.id::text, b.id::text] AS ids, ${name("a")} || ' et ' || ${name("b")} || ' (' || a.crop_code || ')' AS label, NULL::float8 AS value,
             ${bbox("ST_Union(a.g, b.g)")} AS bbox
      FROM cap_chk_p a JOIN cap_chk_p b ON a.id < b.id AND a.islet_id = b.islet_id AND ST_DWithin(a.g, b.g, ${SNAP_M})
      WHERE a.crop_code = b.crop_code AND a.precision IS NOT DISTINCT FROM b.precision
        AND a.secondary_code IS NOT DISTINCT FROM b.secondary_code AND ${sharedEdge("a", "b")}`),
    (h) => `Parcelles contiguës de mêmes caractéristiques : ${h.label}.`,
  );
  add(
    737,
    await hits(sql`
      SELECT ARRAY[p.id::text] AS ids, ${name("p")} AS label, ST_Area(p.g) AS value, ${bbox("p.g")} AS bbox
      FROM cap_chk_p p WHERE ST_Area(p.g) < ${RPG_2026.parcelZeroUnderM2}`),
    (h) => `Parcelle de moins de 50 m², comptée 0,00 ha : ${h.label}, ${m2(h.value)}.`,
    "m²",
    RPG_2026.parcelZeroUnderM2,
  );
  add(
    648,
    await hits(sql`
      SELECT ARRAY[a.id::text, b.id::text] AS ids, 'SNA ' || coalesce(a.ref, '?') || ' et ' || coalesce(b.ref, '?') || ' (' || a.type || ')' AS label,
             NULL::float8 AS value, ${bbox("ST_Union(a.g, b.g)")} AS bbox
      FROM cap_chk_l a JOIN cap_chk_l b ON a.id < b.id AND a.kind = 'sna' AND b.kind = 'sna' AND a.type = b.type AND ST_DWithin(a.g, b.g, ${SNAP_M})
      WHERE ST_Dimension(a.g) = 2 AND ST_Dimension(b.g) = 2 AND ${sharedEdge("a", "b")}`),
    (h) => `SNA contiguës de même type : ${h.label}.`,
  );
  add(
    739,
    await hits(sql`
      SELECT ARRAY[l.id::text] AS ids, 'SNA ' || coalesce(l.ref, '?') AS label, ST_Area(l.g) AS value, ${bbox("l.g")} AS bbox
      FROM cap_chk_l l WHERE l.kind = 'sna' AND l.type = 'V5' AND ST_Area(l.g) < ${L.forestMinM2}`),
    (h) => `Forêt de moins de 50 ares : ${h.label}, ${ares(h.value)}.`,
    "m²",
    L.forestMinM2,
  );
  add(
    653,
    await hits(sql`
      SELECT ARRAY[a.id::text, b.id::text] AS ids, 'ZDH ' || coalesce(a.ref, '?') || ' et ' || coalesce(b.ref, '?') AS label, ST_Area(x.g) AS value, ${bbox("x.g")} AS bbox
      FROM cap_chk_l a JOIN cap_chk_l b ON a.id < b.id AND a.kind = 'zdh' AND b.kind = 'zdh' AND a.g && b.g AND ST_Intersects(a.g, b.g)
      CROSS JOIN LATERAL (SELECT ST_Intersection(a.g, b.g) AS g) x WHERE ST_Area(x.g) > ${NOISE_M2}`),
    (h) => `Zones de densité en chevauchement : ${h.label}, ${m2(h.value)}.`,
  );
  return out;
}

/** Au-delà de telepac : parcelles PAC d'une parcelle de la ferme dont la surface s'écarte de plus de 5 % de la sienne. */
async function areaGaps(tx: Tx, year: number): Promise<ControlFinding[]> {
  const list = await rows<{ land_parcel_id: string; name: string; ids: string[]; cap: number; farm: number }>(
    tx,
    sql`SELECT p.land_parcel_id, lp.name, array_agg(p.id::text) AS ids, sum(ST_Area(p.g))::float8 AS cap, ST_Area(ST_Transform(v.shape, 2154))::float8 AS farm
        FROM cap_chk_p p JOIN land_parcels lp ON lp.id = p.land_parcel_id
        JOIN land_parcel_versions v ON v.land_parcel_id = p.land_parcel_id AND v.valid @> make_date(${year}, 6, 1)::timestamptz
        GROUP BY p.land_parcel_id, lp.name, v.shape
        HAVING abs(sum(ST_Area(p.g)) - ST_Area(ST_Transform(v.shape, 2154))) > ${AREA_GAP} * ST_Area(ST_Transform(v.shape, 2154))`,
  );
  return list.map((r) => ({
    ruleId: "pac.area-gap",
    level: "warning" as const,
    message: `Parcelle « ${r.name} » : ${(r.cap / 10000).toFixed(2)} ha déclarés pour ${(r.farm / 10000).toFixed(2)} ha dans Fourmy (${Math.round((100 * (r.cap - r.farm)) / r.farm)} %).`,
    value: Math.round(r.cap),
    threshold: Math.round(r.farm),
    unit: "m²",
    refs: { capIds: r.ids, parcelIds: [r.land_parcel_id] },
    source: "Fourmy : surface déclarée et parcelle de la ferme (écart de plus de 5 %)",
  }));
}

/** Contrôles d'attributs : parcelles, historique de la parcelle de la ferme, déclaration déposée N-1. */
async function attributeFindings(tx: Tx, year: number): Promise<ControlFinding[]> {
  const parcels = await rows<{
    id: string;
    islet_number: number;
    number: number;
    crop_code: string | null;
    precision: string | null;
    iae: boolean;
    no_phyto: boolean;
    attached_number: number | null;
    land_parcel_id: string | null;
    previous_iae: boolean;
    reimplant: boolean;
  }>(
    tx,
    sql`SELECT c.id, c.islet_number, c.number, c.crop_code, p.precision, p.iae, p.no_phyto, p.attached_number, c.land_parcel_id,
               coalesce(prev.crop_code = 'JAC' AND prev.iae, false) AS previous_iae,
               coalesce(position('<obligation-reimplantation-pp>true' IN prev.raw::text) > 0, false) AS reimplant
        FROM cap_chk_p c JOIN cap_parcels p ON p.id = c.id
        LEFT JOIN LATERAL (
          SELECT q.crop_code, q.iae, q.raw FROM cap_parcels q JOIN cap_islets qi ON qi.id = q.islet_id JOIN cap_declarations qd ON qd.id = qi.declaration_id
          WHERE qd.status = 'filed' AND qd.year = ${year - 1} AND q.geom && ST_Transform(ST_Envelope(c.g), 4326)
            AND ST_Area(ST_Intersection(ST_MakeValid(ST_Transform(q.geom, 2154)), c.g)) > 0.5 * ST_Area(c.g)
          LIMIT 1) prev ON true
        ORDER BY c.islet_number, c.number`,
  );
  const ids = [...new Set(parcels.map((p) => p.land_parcel_id).filter((x): x is string => !!x))];
  const history = await capHistory(tx, year, ids);
  return capAttributeFindings(
    year,
    parcels.map((p) => ({
      id: p.id,
      isletNumber: p.islet_number,
      number: p.number,
      cropCode: p.crop_code,
      precision: p.precision,
      iae: p.iae,
      noPhyto: p.no_phyto,
      attachedNumber: p.attached_number,
      history: (p.land_parcel_id && history[p.land_parcel_id]) || {},
      previousIae: p.previous_iae,
      reimplant: p.reimplant,
    })),
  );
}

/** Tous les contrôles d'une déclaration, dans la transaction donnée (écritures, export). */
export async function runCapChecks(tx: Tx, declarationId: string, year: number): Promise<ControlFinding[]> {
  await stage(tx, declarationId);
  // Constats d'attributs : emprise de la parcelle en cause, pour la centrer sur la carte.
  const boxes = new Map(
    (await rows<{ id: string; bbox: [number, number, number, number] }>(tx, sql`SELECT id::text, ${bbox("g")} AS bbox FROM cap_chk_p`)).map((r) => [r.id, r.bbox]),
  );
  const attributes = (await attributeFindings(tx, year)).map((f) => {
    const box = boxes.get(f.refs.capIds?.[0] ?? "");
    return box && !f.location ? { ...f, location: { bbox: box } } : f;
  });
  return [...attributes, ...(await geometryFindings(tx)), ...(await areaGaps(tx, year))];
}

export const blockingOf = (findings: readonly ControlFinding[]) => findings.filter((f) => f.level === "danger");

/**
 * Au-delà de telepac (Q-C2) : parcelles du dernier RPG publié qui recoupent
 * un îlot sur plus de 50 m² mais sont pour l'essentiel hors des îlots de la
 * ferme : un voisin a peut-être déclaré la même surface. Informatif, avec la
 * réserve d'un RPG de plusieurs années.
 */
async function neighbourFindings(db: Database, farmId: string, declarationId: string): Promise<ControlFinding[]> {
  const source = `Fourmy : RPG ${RPG_YEARS.last} (API Carto), contrôle des îlots voisins (Q-C2)`;
  const [u] = await withFarm(db, farmId, (tx) =>
    rows<{ g: Parameters<typeof fetchCapParcels>[0] | null }>(
      tx,
      sql`SELECT ST_AsGeoJSON(ST_Union(geom), 7)::json AS g FROM cap_islets WHERE declaration_id = ${declarationId}`,
    ),
  );
  if (!u?.g) return [];
  let rpg: Awaited<ReturnType<typeof fetchCapParcels>>;
  try {
    rpg = await fetchCapParcels(u.g, RPG_YEARS.last);
  } catch {
    return [{ ruleId: "pac.rpg-neighbour", level: "na", message: `RPG ${RPG_YEARS.last} injoignable (API Carto) : îlots voisins non vérifiés.`, refs: {}, source }];
  }
  if (!rpg.length) return [];
  const found = await withFarm(db, farmId, (tx) =>
    rows<{ rpg_id: string; ids: string[]; area: number; bbox: [number, number, number, number] }>(
      tx,
      sql`WITH r AS (
            SELECT e->>'id' AS rpg_id, ST_MakeValid(ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON(e->'geometry'), 4326), 2154)) AS g
            FROM jsonb_array_elements(${JSON.stringify(rpg.map((p) => ({ id: p.id, geometry: p.geometry })))}::jsonb) e
          ), i AS (SELECT id, ST_MakeValid(coalesce(geom_l93, ST_Transform(geom, 2154))) AS g FROM cap_islets WHERE declaration_id = ${declarationId})
          SELECT r.rpg_id, array_agg(i.id::text) AS ids, sum(ST_Area(ST_Intersection(r.g, i.g)))::float8 AS area,
                 (SELECT ARRAY[ST_XMin(e), ST_YMin(e), ST_XMax(e), ST_YMax(e)]::float8[] FROM (SELECT ST_Transform(ST_Envelope(r.g), 4326)::box2d AS e) x) AS bbox
          FROM r JOIN i ON r.g && i.g AND ST_Intersects(r.g, i.g)
          GROUP BY r.rpg_id, r.g
          HAVING sum(ST_Area(ST_Intersection(r.g, i.g))) > ${TOL} AND sum(ST_Area(ST_Intersection(r.g, i.g))) < 0.5 * ST_Area(r.g)`,
    ),
  );
  return found.map((f) => ({
    ruleId: "pac.rpg-neighbour",
    level: "warning" as const,
    message: `Parcelle RPG ${RPG_YEARS.last} ${f.rpg_id}, surtout hors de vos îlots, recoupée sur ${Math.round(f.area)} m² : vérifiez la limite avec le voisin (RPG de ${RPG_YEARS.last}, elle a pu changer depuis).`,
    value: Math.round(f.area),
    threshold: TOL,
    unit: "m²",
    refs: { capIds: f.ids },
    location: { bbox: f.bbox },
    source,
  }));
}

export interface CapChecks {
  year: number;
  status: string;
  revision: number;
  blocking: number;
  findings: ControlFinding[];
}

/** `GET /cap/declarations/:year/checks` : recalcul complet ; `neighbours` interroge le RPG en plus. */
export async function capChecks(db: Database, farmId: string, year: number, status: string, neighbours: boolean): Promise<CapChecks> {
  const done = await withFarm(db, farmId, async (tx) => {
    const [d] = await rows<{ id: string; revision: number }>(
      tx,
      sql`SELECT id, revision FROM cap_declarations WHERE year = ${year} AND status = ${status} ORDER BY created_at DESC LIMIT 1`,
    );
    if (!d) throw new NotFound(`Aucune déclaration PAC ${year} (${status}).`);
    return { ...d, findings: await runCapChecks(tx, d.id, year) };
  });
  const findings = neighbours ? [...done.findings, ...(await neighbourFindings(db, farmId, done.id))] : done.findings;
  return { year, status, revision: done.revision, blocking: blockingOf(findings).length, findings };
}
