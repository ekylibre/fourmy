import { sql, type SQL } from "drizzle-orm";
import { withFarm, type Database, type Tx } from "@fourmy/db";
import type { DomainCtx } from "@fourmy/domain";
import type { CapFixRequest, CapIsletWrite, CapLandscapeWrite, CapParcelWrite, CapWriteResult } from "@fourmy/contracts";
import { BadRequest, Conflict, NotFound } from "../routes/helpers.js";
import { blockingOf, runCapChecks } from "./cap-checks.js";

/**
 * Écritures sur le brouillon de déclaration PAC (lot PA5) : îlots, parcelles
 * PAC et éléments du paysage. Chaque écriture vérifie la révision lue
 * (`If-Match`), l'incrémente, est journalisée et rend les contrôles
 * recalculés dans la même transaction. La déclaration déposée ne s'écrit pas.
 */

const rows = async <T>(tx: Tx, q: SQL) => (await tx.execute(q)) as unknown as T[];

/** Révision périmée : 412, avec la révision courante. */
export class StaleCapRevision extends Error {
  constructor(readonly current: number) {
    super(`La déclaration a changé (révision ${current}) : relisez-la avant d'écrire.`);
  }
}

export type CapObject = "islets" | "parcels" | "landscape";
const TABLE: Record<CapObject, SQL> = { islets: sql`cap_islets`, parcels: sql`cap_parcels`, landscape: sql`cap_landscape_items` };
const ENTITY: Record<CapObject, string> = { islets: "cap_islet", parcels: "cap_parcel", landscape: "cap_landscape_item" };

/** Surface valide en Lambert 93, à partir d'une géométrie GeoJSON WGS 84. */
const surfaceL93 = (geometry: unknown) =>
  sql`ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(geometry)}), 4326), 2154)), 3))`;
const anyL93 = (geometry: unknown) => sql`ST_MakeValid(ST_Transform(ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(geometry)}), 4326), 2154))`;

interface Ctx {
  tx: Tx;
  farmId: string;
  ctx: DomainCtx;
  declarationId: string;
  year: number;
}

/** Brouillon de la campagne, verrouillé ; la révision lue doit être la courante. */
async function lockDraft(tx: Tx, year: number, ifMatch: number): Promise<{ id: string }> {
  const [d] = await rows<{ id: string; revision: number }>(
    tx,
    sql`SELECT id, revision FROM cap_declarations WHERE year = ${year} AND status = 'draft' ORDER BY created_at DESC LIMIT 1 FOR UPDATE`,
  );
  if (!d) throw new NotFound(`Aucun brouillon de déclaration PAC pour ${year} : la déclaration déposée ne se modifie pas.`);
  if (d.revision !== ifMatch) throw new StaleCapRevision(d.revision);
  return d;
}

async function audit(c: Ctx, entity: string, entityId: string, action: string, diff: unknown) {
  await c.tx.execute(sql`
    INSERT INTO audit_log (id, farm_id, actor, origin, entity, entity_id, action, diff)
    VALUES (${c.ctx.newId()}, ${c.farmId}, ${c.ctx.actor}, ${c.ctx.origin}, ${entity}, ${entityId}, ${action}, ${JSON.stringify(diff ?? {})}::jsonb)`);
}

/** Révision suivante et contrôles recalculés, dans la transaction. */
async function finish(c: Ctx, id: string | null): Promise<CapWriteResult> {
  const [d] = await rows<{ revision: number }>(
    c.tx,
    sql`UPDATE cap_declarations SET revision = revision + 1, updated_at = now() WHERE id = ${c.declarationId} RETURNING revision`,
  );
  const findings = await runCapChecks(c.tx, c.declarationId, c.year);
  return { revision: d!.revision, id, blocking: blockingOf(findings).length, findings };
}

function write(db: Database, farmId: string, ctx: DomainCtx, year: number, ifMatch: number, fn: (c: Ctx) => Promise<string | null>) {
  return withFarm(db, farmId, async (tx) => {
    const d = await lockDraft(tx, year, ifMatch);
    const c = { tx, farmId, ctx, declarationId: d.id, year };
    return finish(c, await fn(c));
  });
}

/** Objet du brouillon : îlot de la déclaration, parcelle d'un de ses îlots, élément de son paysage. */
async function own(c: Ctx, kind: CapObject, id: string) {
  const q =
    kind === "parcels"
      ? sql`SELECT p.id FROM cap_parcels p JOIN cap_islets i ON i.id = p.islet_id WHERE p.id = ${id} AND i.declaration_id = ${c.declarationId}`
      : sql`SELECT id FROM ${TABLE[kind]} WHERE id = ${id} AND declaration_id = ${c.declarationId}`;
  const [row] = await rows<{ id: string }>(c.tx, q);
  if (!row) throw new NotFound(`Objet ${id} absent du brouillon ${c.year}.`);
}

async function isletOf(c: Ctx, isletId: string) {
  const [i] = await rows<{ id: string }>(c.tx, sql`SELECT id FROM cap_islets WHERE id = ${isletId} AND declaration_id = ${c.declarationId}`);
  if (!i) throw new BadRequest(`Îlot ${isletId} absent du brouillon ${c.year}.`);
}

/** Numéro libre suivant (îlots de la déclaration, parcelles d'un îlot). */
async function nextNumber(c: Ctx, kind: "islets" | "parcels", isletId?: string): Promise<number> {
  const [r] = await rows<{ n: number }>(
    c.tx,
    kind === "islets"
      ? sql`SELECT coalesce(max(number), 0) + 1 AS n FROM cap_islets WHERE declaration_id = ${c.declarationId}`
      : sql`SELECT coalesce(max(number), 0) + 1 AS n FROM cap_parcels WHERE islet_id = ${isletId!}`,
  );
  return r!.n;
}

/** Affectations SQL des champs présents dans le corps. */
function sets(pairs: [unknown, SQL][]): SQL[] {
  return pairs.filter(([v]) => v !== undefined).map(([, s]) => s);
}

async function update(c: Ctx, kind: CapObject, id: string, assignments: SQL[], diff: unknown, action = "update") {
  if (!assignments.length) throw new BadRequest("Aucun champ à modifier.");
  await c.tx.execute(sql`UPDATE ${TABLE[kind]} SET ${sql.join(assignments, sql`, `)} WHERE id = ${id}`);
  await audit(c, ENTITY[kind], id, action, diff);
}

const emptyGuard = async (c: Ctx, g: SQL) => {
  const [r] = await rows<{ empty: boolean }>(c.tx, sql`SELECT ST_IsEmpty(${g}) OR ST_Area(${g}) = 0 AS empty`);
  if (r!.empty) throw new BadRequest("Géométrie vide après validation.");
};

// --- Îlots ---------------------------------------------------------------------------

export function patchCapIslet(db: Database, farmId: string, ctx: DomainCtx, year: number, ifMatch: number, id: string, body: CapIsletWrite) {
  return write(db, farmId, ctx, year, ifMatch, async (c) => {
    await own(c, "islets", id);
    if (body.geometry && !body.changeReason) throw new BadRequest("Motif exigé quand le contour d'un îlot change (changeReason).");
    if (body.geometry) await emptyGuard(c, surfaceL93(body.geometry));
    await update(
      c,
      "islets",
      id,
      sets([
        [body.number, sql`number = ${body.number}`],
        [body.communeInsee, sql`commune_insee = ${body.communeInsee ?? null}`],
        [body.geometry, sql`geom_l93 = ${surfaceL93(body.geometry)}, geom = ST_Transform(${surfaceL93(body.geometry)}, 4326)`],
        [body.geometry, sql`filiation = CASE WHEN filiation = 'new' THEN 'new' ELSE 'modified' END, change_reason = ${body.changeReason ?? null}`],
        [!body.geometry ? body.changeReason : undefined, sql`change_reason = ${body.changeReason ?? null}`],
      ]),
      { ...body, geometry: body.geometry ? "modifiée" : undefined },
    );
    return id;
  });
}

export function createCapIslet(db: Database, farmId: string, ctx: DomainCtx, year: number, ifMatch: number, body: CapIsletWrite) {
  return write(db, farmId, ctx, year, ifMatch, async (c) => {
    if (!body.geometry) throw new BadRequest("Contour de l'îlot exigé.");
    await emptyGuard(c, surfaceL93(body.geometry));
    const id = c.ctx.newId();
    const number = body.number ?? (await nextNumber(c, "islets"));
    await c.tx.execute(sql`
      INSERT INTO cap_islets (id, farm_id, declaration_id, number, filiation, change_reason, commune_insee, geom, geom_l93)
      VALUES (${id}, ${farmId}, ${c.declarationId}, ${number}, 'new', ${body.changeReason ?? "nouvelle surface"}, ${body.communeInsee ?? null},
              ST_Transform(${surfaceL93(body.geometry)}, 4326), ${surfaceL93(body.geometry)})`);
    await audit(c, ENTITY.islets, id, "create", { number });
    return id;
  });
}

// --- Parcelles -------------------------------------------------------------------------

export function patchCapParcel(db: Database, farmId: string, ctx: DomainCtx, year: number, ifMatch: number, id: string, body: CapParcelWrite) {
  return write(db, farmId, ctx, year, ifMatch, async (c) => {
    await own(c, "parcels", id);
    if (body.isletId) await isletOf(c, body.isletId);
    if (body.geometry) await emptyGuard(c, surfaceL93(body.geometry));
    await update(
      c,
      "parcels",
      id,
      sets([
        [body.isletId, sql`islet_id = ${body.isletId ?? null}`],
        [body.number, sql`number = ${body.number}`],
        [body.cropCode, sql`crop_code = ${body.cropCode ?? null}`],
        [body.precision, sql`precision = ${body.precision ?? null}`],
        [body.secondaryCode, sql`secondary_code = ${body.secondaryCode ?? null}`],
        [body.seedProduction, sql`seed_production = ${body.seedProduction ?? false}`],
        [body.iae, sql`iae = ${body.iae ?? false}`],
        [body.noPhyto, sql`no_phyto = ${body.noPhyto ?? false}`],
        [body.attachedNumber, sql`attached_number = ${body.attachedNumber ?? null}`],
        [body.geometry, sql`geom_l93 = ${surfaceL93(body.geometry)}, geom = ST_Transform(${surfaceL93(body.geometry)}, 4326), declared_area_m2 = NULL`],
      ]),
      { ...body, geometry: body.geometry ? "modifiée" : undefined },
    );
    return id;
  });
}

export function createCapParcel(db: Database, farmId: string, ctx: DomainCtx, year: number, ifMatch: number, body: CapParcelWrite) {
  return write(db, farmId, ctx, year, ifMatch, async (c) => {
    if (!body.isletId || !body.geometry) throw new BadRequest("Îlot (isletId) et contour exigés.");
    await isletOf(c, body.isletId);
    await emptyGuard(c, surfaceL93(body.geometry));
    const id = c.ctx.newId();
    const number = body.number ?? (await nextNumber(c, "parcels", body.isletId));
    await c.tx.execute(sql`
      INSERT INTO cap_parcels (id, farm_id, islet_id, number, crop_code, precision, secondary_code, seed_production, iae, no_phyto,
                               attached_number, geom, geom_l93, origin)
      VALUES (${id}, ${farmId}, ${body.isletId}, ${number}, ${body.cropCode ?? null}, ${body.precision ?? null}, ${body.secondaryCode ?? null},
              ${body.seedProduction ?? false}, ${body.iae ?? false}, ${body.noPhyto ?? false}, ${body.attachedNumber ?? null},
              ST_Transform(${surfaceL93(body.geometry)}, 4326), ${surfaceL93(body.geometry)}, 'manual')`);
    await audit(c, ENTITY.parcels, id, "create", { ...body, geometry: undefined, number });
    return id;
  });
}

// --- Éléments du paysage ---------------------------------------------------------------

export function patchCapLandscape(db: Database, farmId: string, ctx: DomainCtx, year: number, ifMatch: number, id: string, body: CapLandscapeWrite) {
  return write(db, farmId, ctx, year, ifMatch, async (c) => {
    await own(c, "landscape", id);
    if (body.kind === "zdh" && body.geometry && !["Polygon", "MultiPolygon"].includes(body.geometry.type)) throw new BadRequest("Une ZDH est un polygone.");
    await update(
      c,
      "landscape",
      id,
      sets([
        [body.kind, sql`kind = ${body.kind ?? "sna"}`],
        [body.type, sql`type = ${body.type ?? null}`],
        [body.widthM, sql`width_m = ${body.widthM ?? null}`],
        [body.changeReason, sql`change_reason = ${body.changeReason ?? null}`],
        [body.geometry, sql`geom_l93 = ${anyL93(body.geometry)}, geom = ST_Transform(${anyL93(body.geometry)}, 4326)`],
      ]),
      { ...body, geometry: body.geometry ? "modifiée" : undefined },
    );
    return id;
  });
}

export function createCapLandscape(db: Database, farmId: string, ctx: DomainCtx, year: number, ifMatch: number, body: CapLandscapeWrite) {
  return write(db, farmId, ctx, year, ifMatch, async (c) => {
    if (!body.kind || !body.geometry) throw new BadRequest("Nature (kind) et géométrie exigées.");
    const id = c.ctx.newId();
    await c.tx.execute(sql`
      INSERT INTO cap_landscape_items (id, farm_id, declaration_id, kind, type, width_m, change_reason, valid_year, geom, geom_l93)
      VALUES (${id}, ${farmId}, ${c.declarationId}, ${body.kind}, ${body.type ?? null}, ${body.widthM ?? null}, ${body.changeReason ?? null}, ${year},
              ST_Transform(${anyL93(body.geometry)}, 4326), ${anyL93(body.geometry)})`);
    await audit(c, ENTITY.landscape, id, "create", { kind: body.kind, type: body.type });
    return id;
  });
}

/** Suppression ; un îlot emporte ses parcelles (cascade). */
export function deleteCapObject(db: Database, farmId: string, ctx: DomainCtx, year: number, ifMatch: number, kind: CapObject, id: string) {
  return write(db, farmId, ctx, year, ifMatch, async (c) => {
    await own(c, kind, id);
    await c.tx.execute(sql`DELETE FROM ${TABLE[kind]} WHERE id = ${id}`);
    await audit(c, ENTITY[kind], id, "delete", {});
    return null;
  });
}

// --- Corrections automatiques ----------------------------------------------------------

/** En deçà (m²), un reste est du bruit de calcul, pas une surface à déclarer. */
const FIX_NOISE_M2 = 1;
const l93 = (alias: string) => sql.raw(`ST_MakeValid(coalesce(${alias}.geom_l93, ST_Transform(${alias}.geom, 2154)))`);
const surfaceOf = (g: SQL) => sql`ST_Multi(ST_CollectionExtract(ST_MakeValid(${g}), 3))`;

/** Remplace le contour d'une parcelle par `g` (Lambert 93), journalisé avec les surfaces avant et après. */
async function reshapeParcel(c: Ctx, id: string, g: SQL, action: string): Promise<void> {
  const [r] = await rows<{ before: number; after: number; empty: boolean }>(
    c.tx,
    sql`SELECT ST_Area(${l93("p")}) AS before, ST_Area(n.g) AS after, ST_IsEmpty(n.g) OR ST_Area(n.g) = 0 AS empty
        FROM cap_parcels p CROSS JOIN LATERAL (SELECT ${surfaceOf(g)} AS g) n WHERE p.id = ${id}`,
  );
  if (r!.empty) throw new Conflict("La correction ne laisse rien de la parcelle : supprimez-la plutôt.");
  await c.tx.execute(sql`
    UPDATE cap_parcels p SET geom_l93 = n.g, geom = ST_Transform(n.g, 4326), declared_area_m2 = NULL
    FROM (SELECT ${surfaceOf(g)} AS g) n WHERE p.id = ${id}`);
  await audit(c, ENTITY.parcels, id, action, { beforeM2: Math.round(r!.before), afterM2: Math.round(r!.after) });
}

export function applyCapFix(db: Database, farmId: string, ctx: DomainCtx, year: number, ifMatch: number, fix: CapFixRequest) {
  return write(db, farmId, ctx, year, ifMatch, async (c) => {
    switch (fix.rule) {
      // IP15 : la parcelle est rognée à son îlot.
      case "IP15": {
        await own(c, "parcels", fix.parcelId);
        await reshapeParcel(
          c,
          fix.parcelId,
          sql`(SELECT ST_Intersection(${l93("p")}, ${l93("i")}) FROM cap_parcels p JOIN cap_islets i ON i.id = p.islet_id WHERE p.id = ${fix.parcelId})`,
          "fix:IP15",
        );
        return fix.parcelId;
      }
      // IP04 : la partie de l'îlot sans parcelle devient une parcelle, culture à renseigner.
      case "IP04": {
        await own(c, "islets", fix.isletId);
        const rest = sql`(SELECT ST_Difference(${l93("i")}, coalesce((SELECT ST_Union(${l93("p")}) FROM cap_parcels p WHERE p.islet_id = i.id), 'POLYGON EMPTY'::geometry(Polygon, 2154)))
                          FROM cap_islets i WHERE i.id = ${fix.isletId})`;
        const [r] = await rows<{ area: number }>(c.tx, sql`SELECT coalesce(ST_Area(${surfaceOf(rest)}), 0) AS area`);
        if (r!.area < FIX_NOISE_M2) throw new Conflict("L'îlot est déjà couvert par ses parcelles.");
        const id = c.ctx.newId();
        const number = await nextNumber(c, "parcels", fix.isletId);
        await c.tx.execute(sql`
          INSERT INTO cap_parcels (id, farm_id, islet_id, number, geom, geom_l93, origin)
          SELECT ${id}, ${farmId}, ${fix.isletId}, ${number}, ST_Transform(g, 4326), g, 'manual' FROM (SELECT ${surfaceOf(rest)} AS g) x`);
        await audit(c, ENTITY.parcels, id, "fix:IP04", { isletId: fix.isletId, number, areaM2: Math.round(r!.area) });
        return id;
      }
      // IP14 : la partie commune est retirée d'une des deux parcelles.
      case "IP14": {
        if (fix.keepId === fix.trimId) throw new BadRequest("Deux parcelles différentes attendues.");
        await own(c, "parcels", fix.keepId);
        await own(c, "parcels", fix.trimId);
        await reshapeParcel(
          c,
          fix.trimId,
          sql`(SELECT ST_Difference(${l93("t")}, ${l93("k")}) FROM cap_parcels t, cap_parcels k WHERE t.id = ${fix.trimId} AND k.id = ${fix.keepId})`,
          "fix:IP14",
        );
        return fix.trimId;
      }
    }
  });
}
