import { sql } from "drizzle-orm";
import { withFarm, type Database } from "@fourmy/db";
import { buildEvent, type DomainCtx } from "@fourmy/domain";
import { expand, IGN_LAYER_ZOOMS, tilesInBox } from "@fourmy/geo-ign";
import type {
  GeoJsonGeometry,
  PlaceAt,
  PlaceCreate,
  PlaceIdentify,
  PlaceKind,
  PlaceUsage,
  PlaceRename,
  PlaceRetire,
  PlaceRetirePreview,
  PlaceRetireResult,
  PlaceSummary,
  PlaceVersionWrite,
} from "@fourmy/contracts";
import { db as appDb } from "../db.js";
import { getTile } from "../ign/store.js";
import { BadRequest, Conflict, NotFound } from "../routes/helpers.js";
import { litersSql, moveContainerTx, retireContainerTx } from "./containers.js";
import { forgetFarmExtent } from "./plan3d.js";

/**
 * Bâtiments, locaux et lieux de stockage (issue #230,
 * claudedocs/conception_batiments.md §3 et §4) : lecture à une date,
 * création, renommage, versions datées, suppression, identification d'un
 * bâtiment IGN au clic.
 */

type Tx = Parameters<Parameters<typeof withFarm>[2]>[0];

type PlaceRow = {
  id: string;
  name: string;
  version_id: string;
  kind: PlaceKind;
  footprint: GeoJsonGeometry | null;
  height_m: string | null;
  source: "ign" | "ekylibre" | "manual";
  lower: string;
  upper: string | null;
  parent_id: string | null;
  ign_id: string | null;
  usage: PlaceUsage | null;
  role: "fallback" | null;
  retired_on: string | null;
};

const placeColumns = sql`
  p.id, p.name, v.id AS version_id, v.kind,
  CASE WHEN v.footprint IS NULL THEN NULL ELSE ST_AsGeoJSON(v.footprint)::json END AS footprint,
  v.height_m, v.source, lower(v.valid) AS lower, upper(v.valid) AS upper,
  v.parent_id, v.ign_id, v.usage, p.role, p.retired_on::text AS retired_on`;

const toPlace = (r: PlaceRow): PlaceAt => ({
  id: r.id,
  name: r.name,
  version: {
    id: r.version_id,
    placeId: r.id,
    kind: r.kind,
    footprint: r.footprint ?? undefined,
    heightM: r.height_m === null ? undefined : Number(r.height_m),
    source: r.source,
    valid: { lower: r.lower, upper: r.upper },
    parentId: r.parent_id,
    ignId: r.ign_id,
    usage: r.usage,
  },
  role: r.role,
  retiredOn: r.retired_on,
});

/** Bâtiments et locaux valides à une date, emprise en GeoJSON. */
export async function listPlacesAt(db: Database, farmId: string, at: string): Promise<PlaceAt[]> {
  return withFarm(db, farmId, async (tx) => {
    const rows = (await tx.execute(sql`
      SELECT ${placeColumns}
      FROM places p
      JOIN place_versions v ON v.place_id = p.id AND v.valid @> ${at}::timestamptz
      ORDER BY p.name`)) as unknown as PlaceRow[];
    return rows.map(toPlace);
  });
}

/** Dernière version d'un lieu (la courante, ou la dernière d'un lieu retiré). */
async function readPlace(tx: Tx, id: string): Promise<PlaceAt> {
  const [row] = (await tx.execute(sql`
    SELECT ${placeColumns} FROM places p JOIN place_versions v ON v.place_id = p.id
    WHERE p.id = ${id} ORDER BY lower(v.valid) DESC LIMIT 1`)) as unknown as PlaceRow[];
  if (!row) throw new NotFound(`Lieu ${id} introuvable.`);
  return toPlace(row);
}

/** Version courante verrouillée, ou 404 (inconnu) / 409 (retiré). */
async function currentForUpdate(tx: Tx, id: string) {
  const [row] = (await tx.execute(sql`
    SELECT ${placeColumns} FROM places p JOIN place_versions v ON v.place_id = p.id AND upper(v.valid) IS NULL
    WHERE p.id = ${id} FOR UPDATE OF v`)) as unknown as PlaceRow[];
  if (row) return row;
  const [exists] = (await tx.execute(sql`SELECT retired_on::text AS retired_on FROM places WHERE id = ${id}`)) as unknown as { retired_on: string | null }[];
  if (!exists) throw new NotFound(`Lieu ${id} introuvable.`);
  throw new Conflict(`Ce lieu est retiré depuis le ${exists.retired_on ?? "?"}.`);
}

/** Jour calendaire (Europe/Paris) d'un instant ISO. */
const parisDay = (iso: string) => new Date(iso).toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
/** Début d'un jour, au même format que la réforme d'une cuve (minuit UTC). */
export const dayStart = (day: string) => `${day}T00:00:00Z`;

async function audit(tx: Tx, farmId: string, ctx: DomainCtx, entity: string, entityId: string, action: string, diff: unknown) {
  await tx.execute(sql`
    INSERT INTO audit_log (id, farm_id, actor, origin, entity, entity_id, action, diff, at)
    VALUES (${ctx.newId()}, ${farmId}, ${ctx.actor}, ${ctx.origin}, ${entity}, ${entityId}, ${action}, ${JSON.stringify(diff)}::jsonb, ${ctx.now}::timestamptz)`);
}

async function publish(tx: Tx, farmId: string, ctx: DomainCtx, data: Record<string, unknown>) {
  const event = buildEvent(ctx, farmId, "place.changed", data);
  await tx.execute(sql`
    INSERT INTO outbox_events (id, farm_id, type, payload)
    VALUES (${event.id}, ${farmId}, ${event.type}, ${JSON.stringify(event)}::jsonb)`);
}

const MAX_AREA_M2 = 50_000;

/**
 * Règles d'une version (§3.2) : contour d'un bâtiment, parent d'un local,
 * contour valide et raisonnable. `requireFootprint` : un bâtiment repris
 * d'Ekylibre sans contour reste modifiable tant qu'on ne touche pas au contour.
 */
async function checkVersion(
  tx: Tx,
  placeId: string | null,
  v: { kind: PlaceKind; parentId: string | null; footprint: string | null; at: string },
  requireFootprint: boolean,
) {
  if (v.kind === "building") {
    if (v.parentId) throw new BadRequest("Un bâtiment n'est rattaché à aucun autre lieu.");
    if (requireFootprint && !v.footprint) throw new BadRequest("Un bâtiment a un contour : cliquez sur un bâtiment de la carte ou dessinez-le.");
  }
  if (v.kind === "room" && !v.parentId) throw new BadRequest("Un local se trouve dans un bâtiment : choisissez-le.");
  if (v.parentId) {
    if (v.parentId === placeId) throw new BadRequest("Un lieu ne peut pas être son propre bâtiment.");
    const [parent] = (await tx.execute(sql`
      SELECT v.kind FROM place_versions v WHERE v.place_id = ${v.parentId} AND v.valid @> ${v.at}::timestamptz`)) as unknown as { kind: PlaceKind }[];
    if (!parent) throw new BadRequest("Ce bâtiment n'existe pas à cette date.");
    if (parent.kind !== "building") throw new BadRequest("Un local ou un lieu de stockage se rattache à un bâtiment.");
  }
  if (v.footprint) {
    const [g] = (await tx.execute(sql`
      SELECT ST_IsValid(g) AS valid, ST_Area(g::geography) AS area
      FROM (SELECT ST_SetSRID(ST_GeomFromGeoJSON(${v.footprint}), 4326) AS g) s`)) as unknown as { valid: boolean; area: number }[];
    if (!g?.valid) throw new BadRequest("Contour invalide : ses bords se croisent.");
    if (g.area > MAX_AREA_M2) throw new BadRequest("Contour trop grand pour un bâtiment (5 ha au plus).");
  }
}

const geomSql = (footprint: string | null) => (footprint ? sql`ST_SetSRID(ST_GeomFromGeoJSON(${footprint}), 4326)` : sql`NULL`);

/** Créer un lieu (F1 à F7). */
export async function createPlace(db: Database, farmId: string, ctx: DomainCtx, input: PlaceCreate): Promise<PlaceAt> {
  const placeAt = await withFarm(db, farmId, async (tx) => {
    const since = input.since ?? parisDay(ctx.now);
    const footprint = input.footprint ? JSON.stringify(input.footprint) : null;
    await checkVersion(tx, null, { kind: input.kind, parentId: input.parentId ?? null, footprint, at: dayStart(since) }, true);
    const id = ctx.newId();
    await tx.execute(sql`INSERT INTO places (id, farm_id, name) VALUES (${id}, ${farmId}, ${input.name})`);
    await tx.execute(sql`
      INSERT INTO place_versions (id, place_id, kind, footprint, height_m, source, valid, parent_id, ign_id, usage)
      VALUES (${ctx.newId()}, ${id}, ${input.kind}, ${geomSql(footprint)}, ${input.heightM ?? null},
              ${input.ignId ? "ign" : "manual"}, tstzrange(${dayStart(since)}::timestamptz, NULL), ${input.parentId ?? null}, ${input.ignId ?? null},
              ${input.usage ?? null})`);
    await audit(tx, farmId, ctx, "places", id, "created", { after: { ...input, since, footprint: footprint ? "…" : null } });
    await publish(tx, farmId, ctx, { placeId: id, change: "created" });
    return readPlace(tx, id);
  });
  forgetFarmExtent(farmId);
  return placeAt;
}

/** Renommer (F12) : le nom n'est pas daté. */
export async function renamePlace(db: Database, farmId: string, ctx: DomainCtx, id: string, input: PlaceRename): Promise<PlaceAt> {
  return withFarm(db, farmId, async (tx) => {
    const [row] = (await tx.execute(sql`SELECT name FROM places WHERE id = ${id} FOR UPDATE`)) as unknown as { name: string }[];
    if (!row) throw new NotFound(`Lieu ${id} introuvable.`);
    if (row.name !== input.name) {
      await tx.execute(sql`UPDATE places SET name = ${input.name}, updated_at = now() WHERE id = ${id}`);
      await audit(tx, farmId, ctx, "places", id, "renamed", { before: row.name, after: input.name });
      await publish(tx, farmId, ctx, { placeId: id, change: "renamed" });
    }
    return readPlace(tx, id);
  });
}

/**
 * Nouvelle version à une date d'effet (F13), ou correction de la version
 * courante si `on` est son premier jour.
 */
export async function writePlaceVersion(db: Database, farmId: string, ctx: DomainCtx, id: string, input: PlaceVersionWrite): Promise<PlaceAt> {
  const placeAt = await withFarm(db, farmId, (tx) => writePlaceVersionTx(tx, farmId, ctx, id, input));
  forgetFarmExtent(farmId);
  return placeAt;
}

/** Nouvelle version datée (ou correction le premier jour), dans la transaction donnée. */
async function writePlaceVersionTx(tx: Tx, farmId: string, ctx: DomainCtx, id: string, input: PlaceVersionWrite): Promise<PlaceAt> {
  const cur = await currentForUpdate(tx, id);
  const startDay = parisDay(cur.lower);
  if (input.on < startDay) throw new BadRequest(`La version en cours commence le ${startDay} : on ne réécrit pas les versions passées.`);
  const footprintTouched = input.footprint !== undefined;
  const footprint = footprintTouched ? (input.footprint ? JSON.stringify(input.footprint) : null) : cur.footprint ? JSON.stringify(cur.footprint) : null;
  const next = {
    kind: input.kind ?? cur.kind,
    parentId: input.parentId === undefined ? cur.parent_id : input.parentId,
    heightM: input.heightM === undefined ? (cur.height_m === null ? null : Number(cur.height_m)) : input.heightM,
    footprint,
    // Un contour retouché à la main n'est plus celui de l'IGN.
    source: footprintTouched ? "manual" : cur.source,
    ignId: footprintTouched ? null : cur.ign_id,
    usage: input.usage === undefined ? cur.usage : input.usage,
  };
  const at = dayStart(input.on);
  await checkVersion(tx, id, { kind: next.kind, parentId: next.parentId, footprint: next.footprint, at }, footprintTouched || next.kind !== cur.kind);
  if (cur.kind === "building" && next.kind !== "building") {
    const children = (await tx.execute(sql`
      SELECT 1 FROM place_versions WHERE parent_id = ${id} AND (upper(valid) IS NULL OR upper(valid) > ${at}::timestamptz) LIMIT 1`)) as unknown[];
    if (children.length) throw new Conflict("Ce bâtiment contient des locaux : rattachez-les ailleurs avant de changer sa nature.");
  }
  const before = { kind: cur.kind, parentId: cur.parent_id, heightM: cur.height_m === null ? null : Number(cur.height_m), footprint: cur.footprint ? "…" : null, usage: cur.usage };
  const after = { kind: next.kind, parentId: next.parentId, heightM: next.heightM, footprint: next.footprint ? "…" : null, usage: next.usage };
  if (input.on === startDay) {
    await tx.execute(sql`
      UPDATE place_versions SET kind = ${next.kind}, parent_id = ${next.parentId}, height_m = ${next.heightM},
        footprint = ${geomSql(next.footprint)}, source = ${next.source}, ign_id = ${next.ignId}, usage = ${next.usage}
      WHERE id = ${cur.version_id}`);
    await audit(tx, farmId, ctx, "place_versions", cur.version_id, "corrected", { before, after });
  } else {
    await tx.execute(sql`UPDATE place_versions SET valid = tstzrange(lower(valid), ${at}::timestamptz) WHERE id = ${cur.version_id}`);
    const versionId = ctx.newId();
    await tx.execute(sql`
      INSERT INTO place_versions (id, place_id, kind, footprint, height_m, source, valid, parent_id, ign_id, usage)
      VALUES (${versionId}, ${id}, ${next.kind}, ${geomSql(next.footprint)}, ${next.heightM}, ${next.source},
              tstzrange(${at}::timestamptz, NULL), ${next.parentId}, ${next.ignId}, ${next.usage})`);
    await audit(tx, farmId, ctx, "place_versions", versionId, "versioned", { on: input.on, before, after });
  }
  await tx.execute(sql`UPDATE places SET updated_at = now() WHERE id = ${id}`);
  await publish(tx, farmId, ctx, { placeId: id, change: "versioned", on: input.on });
  return readPlace(tx, id);
}

/** Ce qui cite un lieu ; vide = suppression définitive possible (F18). */
async function citations(tx: Tx, id: string): Promise<string[]> {
  const [r] = (await tx.execute(sql`
    SELECT
      (SELECT count(*) FROM containers WHERE place_id = ${id})
        + (SELECT count(*) FROM container_versions WHERE place_id = ${id})        AS containers,
      (SELECT count(*) FROM stock_movements WHERE place_id = ${id})               AS movements,
      (SELECT count(*) FROM intervention_parameters WHERE ref_type = 'place' AND ref_id = ${id}) AS interventions,
      (SELECT count(*) FROM place_versions WHERE parent_id = ${id})               AS children,
      (SELECT role FROM places WHERE id = ${id})                                  AS role`)) as unknown as {
    containers: string;
    movements: string;
    interventions: string;
    children: string;
    role: string | null;
  }[];
  const out: string[] = [];
  if (Number(r?.containers)) out.push("des contenants");
  if (Number(r?.movements)) out.push("des mouvements de stock");
  if (Number(r?.interventions)) out.push("des interventions");
  if (Number(r?.children)) out.push("des locaux ou lieux de stockage");
  if (r?.role === "fallback") out.push("le stock non localisé de Fourmy");
  return out;
}

/** Supprimer définitivement un lieu que rien ne cite (F18). */
export async function deletePlace(db: Database, farmId: string, ctx: DomainCtx, id: string): Promise<void> {
  await withFarm(db, farmId, async (tx) => {
    const place = await readPlace(tx, id);
    const cited = await citations(tx, id);
    if (cited.length) throw new Conflict(`Ce lieu est cité par ${cited.join(", ")} : retirez-le plutôt à une date.`);
    await audit(tx, farmId, ctx, "places", id, "deleted", { name: place.name, kind: place.version.kind, source: place.version.source });
    await tx.execute(sql`DELETE FROM places WHERE id = ${id}`);
    await publish(tx, farmId, ctx, { placeId: id, change: "deleted" });
  });
  forgetFarmExtent(farmId);
}

/** Contenants en service dans un lieu à une date, avec leur volume. */
export async function containersInPlace(tx: Tx, id: string, at: string) {
  return (await tx.execute(sql`
    SELECT c.id, c.name, v.capacity_l::float8 AS capacity_l,
           coalesce((SELECT sum(${litersSql}) FROM stock_movements m
                     WHERE m.container_id = c.id AND m.occurred_at <= ${at}::timestamptz), 0)::float8 AS volume_l
    FROM containers c JOIN container_versions v ON v.container_id = c.id AND v.valid @> ${at}::timestamptz
    WHERE v.place_id = ${id} ORDER BY c.name`)) as unknown as { id: string; name: string; capacity_l: number; volume_l: number }[];
}

/** Stock rangé au lieu (hors cuves) à une date, par lot et unité. */
export async function stockInPlace(tx: Tx, id: string, at: string) {
  return (await tx.execute(sql`
    SELECT l.id AS lot_id, l.code AS lot_code, a.name AS article_name, sum(m.quantity)::float8 AS quantity, m.unit
    FROM stock_movements m JOIN lots l ON l.id = m.lot_id JOIN articles a ON a.id = l.article_id
    WHERE m.place_id = ${id} AND m.container_id IS NULL AND m.occurred_at <= ${at}::timestamptz
    GROUP BY l.id, l.code, a.name, m.unit
    HAVING abs(sum(m.quantity)) > 1e-9
    ORDER BY a.name, l.code`)) as unknown as { lot_id: string; lot_code: string | null; article_name: string; quantity: number; unit: string }[];
}

/** Locaux et lieux de stockage rattachés à un bâtiment à une date. */
export async function childrenOf(tx: Tx, id: string, at: string) {
  return (await tx.execute(sql`
    SELECT p.id, p.name, v.kind FROM places p JOIN place_versions v ON v.place_id = p.id AND v.valid @> ${at}::timestamptz
    WHERE v.parent_id = ${id} ORDER BY p.name`)) as unknown as { id: string; name: string; kind: PlaceKind }[];
}

/** Contenu d'un lieu à une date (F8, F10). */
export async function placeSummary(db: Database, farmId: string, id: string, at: string): Promise<PlaceSummary> {
  return withFarm(db, farmId, async (tx) => {
    await readPlace(tx, id);
    const [containers, stock, children, cited] = [
      await containersInPlace(tx, id, at),
      await stockInPlace(tx, id, at),
      await childrenOf(tx, id, at),
      await citations(tx, id),
    ];
    return {
      id,
      at,
      containers: containers.map((c) => ({ id: c.id, name: c.name, volumeL: c.volume_l, capacityL: c.capacity_l })),
      stock: stock.map((s) => ({ lotId: s.lot_id, lotCode: s.lot_code, articleName: s.article_name, quantity: s.quantity, unit: s.unit })),
      children,
      deletable: cited.length === 0,
    };
  });
}

/* ------------------------------------------------------------------ */
/* Retirer un lieu à une date (D7, F15 à F17)                          */
/* ------------------------------------------------------------------ */

/** L'aperçu a changé entre l'affichage et la confirmation : 409 avec le nouvel aperçu. */
export class StaleRetire extends Conflict {
  constructor(
    message: string,
    readonly preview: PlaceRetirePreview,
  ) {
    super(message);
  }
}

/** Ce qui empêche de retirer un lieu le jour `on`. */
async function retireBlockers(tx: Tx, id: string, role: string | null, on: string): Promise<PlaceRetirePreview["blockers"]> {
  const at = dayStart(on);
  const out: PlaceRetirePreview["blockers"] = [];
  if (role === "fallback") out.push({ kind: "fallback", label: "« Stock non localisé » est tenu par Fourmy pour le stock sans lieu : il ne se retire pas." });
  const [r] = (await tx.execute(sql`
    SELECT
      (SELECT count(*) FROM stock_movements WHERE place_id = ${id} AND occurred_at > ${at}::timestamptz) AS movements,
      (SELECT count(*) FROM intervention_parameters ip JOIN interventions i ON i.id = ip.intervention_id
        WHERE ip.ref_type = 'place' AND ip.ref_id = ${id} AND coalesce(i.started_at, i.stopped_at) >= ${at}::timestamptz) AS interventions,
      (SELECT count(*) FROM place_versions WHERE place_id = ${id} AND lower(valid) >= ${at}::timestamptz)
        + (SELECT count(*) FROM place_versions WHERE parent_id = ${id} AND lower(valid) > ${at}::timestamptz)
        + (SELECT count(*) FROM container_versions WHERE place_id = ${id} AND lower(valid) >= ${at}::timestamptz) AS versions`)) as unknown as {
    movements: string;
    interventions: string;
    versions: string;
  }[];
  const day = on.split("-").reverse().join("/");
  if (Number(r?.movements)) out.push({ kind: "later_movement", label: `${r!.movements} mouvement(s) de stock au lieu après le ${day}.` });
  if (Number(r?.interventions)) out.push({ kind: "later_intervention", label: `${r!.interventions} intervention(s) au lieu à partir du ${day}.` });
  if (Number(r?.versions)) out.push({ kind: "later_version", label: `Le lieu, un local ou un contenant y change à partir du ${day} : choisissez une date plus tardive.` });
  return out;
}

/** Bâtiment en service le plus proche (hors le lieu lui-même et les lieux tenus par Fourmy). */
async function nearestBuilding(tx: Tx, id: string, at: string): Promise<string | null> {
  const [r] = (await tx.execute(sql`
    WITH ref AS (SELECT footprint FROM place_versions WHERE place_id = ${id} AND valid @> ${at}::timestamptz)
    SELECT p.id FROM places p JOIN place_versions v ON v.place_id = p.id AND v.valid @> ${at}::timestamptz
    WHERE p.id <> ${id} AND p.role IS NULL AND v.kind = 'building'
    ORDER BY CASE WHEN v.footprint IS NULL OR (SELECT footprint FROM ref) IS NULL THEN 1e12
                  ELSE ST_Distance(v.footprint::geography, (SELECT footprint FROM ref)::geography) END, p.name
    LIMIT 1`)) as unknown as { id: string }[];
  return r?.id ?? null;
}

async function previewTx(tx: Tx, cur: PlaceRow, on: string): Promise<PlaceRetirePreview> {
  const id = cur.id;
  const at = dayStart(on);
  const parent = cur.parent_id;
  const nearest = await nearestBuilding(tx, id, at);
  const suggested = parent ?? nearest;
  let stockPlace = suggested;
  if (!stockPlace) {
    const [f] = (await tx.execute(sql`SELECT id FROM places WHERE role = 'fallback' AND id <> ${id} LIMIT 1`)) as unknown as { id: string }[];
    stockPlace = f?.id ?? null;
  }
  const [containers, stock, children] = [await containersInPlace(tx, id, at), await stockInPlace(tx, id, at), await childrenOf(tx, id, at)];
  return {
    on,
    containers: containers.map((c) => ({ id: c.id, name: c.name, volumeL: c.volume_l, suggestedPlaceId: suggested })),
    stock: stock.map((x) => ({ lotId: x.lot_id, lotCode: x.lot_code, articleName: x.article_name, quantity: x.quantity, unit: x.unit })),
    suggestedStockPlaceId: stock.length ? stockPlace : null,
    children: children.map((c) => ({ ...c, suggestedParentId: c.kind === "room" ? nearest : null })),
    blockers: await retireBlockers(tx, id, cur.role, on),
  };
}

/** Aperçu du retrait d'un lieu le jour `on`. */
export async function retirePreview(db: Database, farmId: string, id: string, on: string): Promise<PlaceRetirePreview> {
  return withFarm(db, farmId, async (tx) => {
    const cur = await currentForUpdate(tx, id);
    return previewTx(tx, cur, on);
  });
}

const sameIds = (a: { id: string }[], b: { id: string }[]) => a.length === b.length && a.every((x) => b.some((y) => y.id === x.id));

/** Le lieu de destination existe, est en service le jour `on` et n'est pas retiré dans la même opération. */
async function assertDestination(tx: Tx, placeId: string, on: string, leaving: Set<string>) {
  if (leaving.has(placeId)) throw new BadRequest("La destination est retirée dans la même opération.");
  const [d] = (await tx.execute(sql`
    SELECT p.retired_on::text AS retired_on, v.id AS version_id FROM places p
    LEFT JOIN place_versions v ON v.place_id = p.id AND v.valid @> ${dayStart(on)}::timestamptz
    WHERE p.id = ${placeId}`)) as unknown as { retired_on: string | null; version_id: string | null }[];
  if (!d) throw new BadRequest(`Lieu ${placeId} introuvable.`);
  if ((d.retired_on && d.retired_on <= on) || !d.version_id) throw new BadRequest("La destination n'est pas en service à cette date.");
}

/** Ferme la version en cours d'un lieu le jour `on` et pose sa date de retrait. */
async function closePlace(tx: Tx, farmId: string, ctx: DomainCtx, cur: PlaceRow, on: string, diff: Record<string, unknown>) {
  await tx.execute(sql`UPDATE place_versions SET valid = tstzrange(lower(valid), ${dayStart(on)}::timestamptz) WHERE id = ${cur.version_id}`);
  await tx.execute(sql`UPDATE places SET retired_on = ${on}::date, updated_at = now() WHERE id = ${cur.id}`);
  await audit(tx, farmId, ctx, "places", cur.id, "retired", { on, ...diff });
  await publish(tx, farmId, ctx, { placeId: cur.id, change: "retired", on });
}

/**
 * Retirer un lieu (D7) en une transaction : contenants déplacés ou réformés,
 * stock transféré (deux mouvements `transfer` par lot et unité), locaux
 * rattachés ailleurs ou retirés, puis version fermée et date de retrait.
 */
export async function retirePlace(db: Database, farmId: string, ctx: DomainCtx, id: string, input: PlaceRetire): Promise<PlaceRetireResult> {
  const result = await withFarm(db, farmId, async (tx) => {
    const cur = await currentForUpdate(tx, id);
    const preview = await previewTx(tx, cur, input.on);
    if (preview.blockers.length) throw new StaleRetire(preview.blockers.map((b) => b.label).join(" "), preview);
    if (!sameIds(preview.containers, input.containers) || !sameIds(preview.children, input.children) || (preview.stock.length > 0 && !input.stock))
      throw new StaleRetire("Le contenu du lieu a changé depuis l'aperçu : vérifiez les destinations.", preview);
    const at = dayStart(input.on);
    const leaving = new Set([id, ...input.children.filter((c) => "retire" in c.to).map((c) => c.id)]);
    const out = { moved: 0, retired: 0, transferred: 0, children: 0 };

    for (const c of input.containers) {
      if ("retire" in c.to) {
        await retireContainerTx(tx, farmId, ctx, c.id, { retiredOn: input.on, reason: `Retrait de « ${cur.name} »` });
        out.retired++;
      } else {
        await assertDestination(tx, c.to.placeId, input.on, leaving);
        await moveContainerTx(tx, farmId, ctx, c.id, { placeId: c.to.placeId, on: input.on });
        out.moved++;
      }
    }

    if (preview.stock.length && input.stock) {
      await assertDestination(tx, input.stock.placeId, input.on, leaving);
      for (const x of preview.stock) {
        await tx.execute(sql`
          INSERT INTO stock_movements (id, farm_id, lot_id, place_id, quantity, unit, occurred_at, cause)
          VALUES (${ctx.newId()}, ${farmId}, ${x.lotId}, ${id}, ${-x.quantity}, ${x.unit}, ${at}::timestamptz, 'transfer'),
                 (${ctx.newId()}, ${farmId}, ${x.lotId}, ${input.stock.placeId}, ${x.quantity}, ${x.unit}, ${at}::timestamptz, 'transfer')`);
        out.transferred++;
      }
    }

    for (const c of input.children) {
      if ("retire" in c.to) {
        const child = await currentForUpdate(tx, c.id);
        const [inner, stock, kids] = [await containersInPlace(tx, c.id, at), await stockInPlace(tx, c.id, at), await childrenOf(tx, c.id, at)];
        if (inner.length || stock.length || kids.length)
          throw new BadRequest(`« ${child.name} » contient encore des contenants ou du stock : retirez-le à part, ou rattachez-le ailleurs.`);
        const blockers = await retireBlockers(tx, c.id, child.role, input.on);
        if (blockers.length) throw new BadRequest(`« ${child.name} » : ${blockers.map((b) => b.label).join(" ")}`);
        await closePlace(tx, farmId, ctx, child, input.on, { with: id });
      } else {
        if (c.to.parentId) await assertDestination(tx, c.to.parentId, input.on, leaving);
        await writePlaceVersionTx(tx, farmId, ctx, c.id, { on: input.on, parentId: c.to.parentId });
      }
      out.children++;
    }

    await closePlace(tx, farmId, ctx, cur, input.on, out);
    return out;
  });
  forgetFarmExtent(farmId);
  return result;
}

/* ------------------------------------------------------------------ */
/* Identifier un bâtiment IGN au clic (F2, N4)                         */
/* ------------------------------------------------------------------ */

const BUILDINGS_ZOOM = IGN_LAYER_ZOOMS.buildings.zone![0];
/** Distance au-delà de laquelle un bâtiment n'est plus proposé (clic à côté). */
const NEAR_M = 15;
/** Attente maximale de l'IGN : au-delà, on propose de dessiner (§10). */
export const identifyConfig = { timeoutMs: 8000 };

type IgnFeature = { id: string; geometry: { type: string; coordinates: unknown }; heightM: number | null };

function withinBox(coords: unknown, box: { west: number; south: number; east: number; north: number }): boolean {
  if (Array.isArray(coords) && typeof coords[0] === "number") {
    const [lon, lat] = coords as number[];
    return lon! >= box.west && lon! <= box.east && lat! >= box.south && lat! <= box.north;
  }
  return Array.isArray(coords) && coords.some((c) => withinBox(c, box));
}

async function ignBuildingsNear(lat: number, lon: number, fetchImpl?: typeof fetch): Promise<IgnFeature[]> {
  const box = expand({ west: lon, east: lon, south: lat, north: lat }, NEAR_M + 5);
  const tiles = tilesInBox(box.west, box.south, box.east, box.north, BUILDINGS_ZOOM);
  const byId = new Map<string, IgnFeature>();
  for (const t of tiles) {
    const tile = await getTile(appDb(), "buildings", t.z, t.x, t.y, fetchImpl);
    for (const b of tile ? (JSON.parse(tile.bytes.toString("utf8")) as IgnFeature[]) : []) byId.set(b.id, b);
  }
  // Tri grossier en mémoire (sommets proches du clic), le reste en PostGIS.
  const wide = expand(box, 200);
  return [...byId.values()].filter((b) => withinBox(b.geometry.coordinates, wide));
}

/** Bâtiments sous un clic : BD TOPO, et lieux de la ferme qui contiennent le point. */
export async function identifyBuildings(db: Database, farmId: string, lat: number, lon: number, fetchImpl?: typeof fetch): Promise<PlaceIdentify> {
  if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new BadRequest("Coordonnées invalides.");
  let candidates: IgnFeature[] = [];
  let ignUnavailable = false;
  try {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<never>((_, reject) => {
      timer = setTimeout(() => reject(new Error("IGN trop lent")), identifyConfig.timeoutMs);
    });
    candidates = await Promise.race([ignBuildingsNear(lat, lon, fetchImpl), timeout]).finally(() => clearTimeout(timer));
  } catch {
    ignUnavailable = true;
  }
  return withFarm(db, farmId, async (tx) => {
    const point = sql`ST_SetSRID(ST_MakePoint(${lon}, ${lat}), 4326)`;
    const ign = candidates.length
      ? ((await tx.execute(sql`
          WITH b AS (
            SELECT e->>'id' AS ign_id, nullif(e->>'heightM', '')::float8 AS height_m,
                   ST_CollectionExtract(ST_MakeValid(ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON(e->>'geometry'), 4326))), 3) AS g
            FROM json_array_elements(${JSON.stringify(candidates.map((c) => ({ id: c.id, heightM: c.heightM, geometry: JSON.stringify(c.geometry) })))}::json) e
          ), near AS (
            SELECT b.*, ST_Contains(g, ${point}) AS inside, ST_Distance(g::geography, ${point}::geography) AS dist,
                   ST_NumGeometries(g) AS parts,
                   (SELECT d.geom FROM ST_Dump(g) d ORDER BY ST_Area(d.geom) DESC LIMIT 1) AS poly
            FROM b WHERE NOT ST_IsEmpty(g)
          )
          SELECT n.ign_id, n.height_m, ST_AsGeoJSON(n.poly, 7)::json AS footprint, ST_Area(n.poly::geography) AS area_m2,
                 n.parts > 1 AS partial,
                 (SELECT p.id FROM places p JOIN place_versions v ON v.place_id = p.id AND upper(v.valid) IS NULL
                  WHERE v.ign_id = n.ign_id
                     OR (v.footprint IS NOT NULL AND ST_Intersects(v.footprint, n.poly)
                         AND ST_Area(ST_Intersection(v.footprint, n.poly)::geography) > 0.5 * ST_Area(n.poly::geography))
                  ORDER BY (v.ign_id = n.ign_id) DESC NULLS LAST LIMIT 1) AS known_place_id
          FROM near n WHERE n.inside OR n.dist <= ${NEAR_M}
          ORDER BY n.inside DESC, n.dist LIMIT 5`)) as unknown as {
          ign_id: string;
          height_m: number | null;
          footprint: { type: "Polygon"; coordinates: [number, number][][] };
          area_m2: number;
          partial: boolean;
          known_place_id: string | null;
        }[])
      : [];
    const places = (await tx.execute(sql`
      SELECT p.id, p.name, v.kind FROM places p JOIN place_versions v ON v.place_id = p.id AND upper(v.valid) IS NULL
      WHERE v.footprint IS NOT NULL AND ST_Contains(v.footprint, ${point}) ORDER BY p.name`)) as unknown as { id: string; name: string; kind: PlaceKind }[];
    return {
      ign: ign.map((r) => ({
        ignId: r.ign_id,
        footprint: r.footprint,
        heightM: r.height_m,
        areaM2: Math.round(r.area_m2),
        knownPlaceId: r.known_place_id,
        partial: r.partial,
      })),
      places,
      ignUnavailable,
    };
  });
}
