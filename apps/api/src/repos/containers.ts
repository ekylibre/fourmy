import { sql } from "drizzle-orm";
import { withFarm, type Database } from "@fourmy/db";
import {
  planStateCorrection,
  containerContents,
  resolveComposition,
  buildEvent,
  VOLUME_UNIT_FACTORS,
  type DomainCtx,
} from "@fourmy/domain";
import type {
  CaskAttrs,
  ContainerAt,
  ContainerBatch,
  ContainerContents,
  ContainerCorrectionWrite,
  ContainerCreate,
  ContainerKind,
  ContainerMove,
  ContainerMaterial,
  ContainerPlacementWrite,
  ContainerRetire,
  ContainerUpdate,
  LotLineage,
  Shape3d,
  StockMovement,
} from "@fourmy/contracts";
import { BadRequest, Conflict, NotFound } from "../routes/helpers.js";

/**
 * Dépôt « contenants » du chai : lecture à une date, contenu en volume et en
 * alcool pur (lot VI8), création (seule ou en série), modification, réforme,
 * placement 3D, correction tracée.
 */

type Tx = Parameters<Parameters<typeof withFarm>[2]>[0];

type Row = {
  id: string;
  place_id: string;
  name: string;
  code: string | null;
  retired_on: string | null;
  version_id: string;
  kind: ContainerKind;
  capacity_l: string;
  shape3d: Shape3d | null;
  placement: "auto" | "manual";
  material: ContainerMaterial | null;
  attrs: CaskAttrs | null;
  lower: string;
  upper: string | null;
};

const toContainer = (r: Row): ContainerAt => ({
  id: r.id,
  placeId: r.place_id,
  name: r.name,
  code: r.code,
  retiredOn: r.retired_on,
  version: {
    id: r.version_id,
    containerId: r.id,
    kind: r.kind,
    capacityL: Number(r.capacity_l),
    shape3d: r.shape3d,
    placement: r.placement,
    material: r.material,
    attrs: r.attrs,
    valid: { lower: r.lower, upper: r.upper },
  },
});

const columns = sql`
  c.id, v.place_id, c.name, c.code, c.retired_on::text AS retired_on, v.id AS version_id, v.kind, v.capacity_l, v.shape3d, v.placement,
  v.material, v.attrs, lower(v.valid) AS lower, upper(v.valid) AS upper`;

/**
 * Litres d'un mouvement en SQL : mêmes unités de volume que le domaine
 * (`VOLUME_UNIT_FACTORS`) ; NULL pour une autre unité, donc ignoré dans la somme.
 */
export const litersSql = sql.raw(
  `(m.quantity * CASE regexp_replace(lower(btrim(m.unit)), 's$', '') ${Object.entries(VOLUME_UNIT_FACTORS)
    .map(([u, f]) => `WHEN '${u.replace(/'/g, "''")}' THEN ${f}`)
    .join(" ")} END)`,
);

async function volumeAt(tx: Tx, containerId: string, at: string): Promise<number> {
  const [r] = (await tx.execute(sql`
    SELECT coalesce(sum(${litersSql}), 0)::float8 AS v FROM stock_movements m
    WHERE m.container_id = ${containerId} AND m.occurred_at <= ${at}::timestamptz`)) as unknown as { v: number }[];
  return r?.v ?? 0;
}

export async function listContainersAt(
  db: Database,
  farmId: string,
  at: string,
): Promise<(ContainerAt & { volumeL: number })[]> {
  return withFarm(db, farmId, async (tx) => {
    const rows = (await tx.execute(sql`
      SELECT ${columns},
             coalesce((SELECT sum(${litersSql}) FROM stock_movements m
                        WHERE m.container_id = c.id AND m.occurred_at <= ${at}::timestamptz), 0) AS volume_l
      FROM containers c
      JOIN container_versions v ON v.container_id = c.id AND v.valid @> ${at}::timestamptz
      ORDER BY c.name`)) as unknown as (Row & { volume_l: string })[];
    return rows.map((r) => ({ ...toContainer(r), volumeL: Number(r.volume_l) }));
  });
}

/** Version courante (ouverte) verrouillée pour mise à jour, ou NotFound. */
async function currentForUpdate(tx: Tx, containerId: string) {
  const rows = (await tx.execute(sql`
    SELECT ${columns} FROM containers c
    JOIN container_versions v ON v.container_id = c.id AND upper(v.valid) IS NULL
    WHERE c.id = ${containerId}
    FOR UPDATE OF v`)) as unknown as Row[];
  const row = rows[0];
  if (!row) throw new NotFound(`Cuve ${containerId} introuvable ou sans version courante.`);
  return row;
}

/**
 * Contenu d'une cuve à une date (US-9) : calcul par les fonctions pures du
 * domaine, enrichi des codes et attributs de lots, et de la composition
 * d'origine (assemblages dépliés via lot_lineage).
 */
export async function containerContentsAt(
  db: Database,
  farmId: string,
  containerId: string,
  at: string,
): Promise<ContainerContents & { origins: Record<string, number> }> {
  return withFarm(db, farmId, async (tx) => {
    const exists = (await tx.execute(sql`SELECT 1 FROM containers WHERE id = ${containerId}`)) as unknown[];
    if (exists.length === 0) throw new NotFound(`Cuve ${containerId} introuvable.`);
    const movements = (await tx.execute(sql`
      SELECT id, farm_id AS "farmId", lot_id AS "lotId", place_id AS "placeId", container_id AS "containerId",
             quantity::float8 AS quantity, unit, occurred_at AS "occurredAt", cause,
             intervention_id AS "interventionId", created_at AS "createdAt", pure_alcohol_l::float8 AS "pureAlcoholL"
      FROM stock_movements WHERE container_id = ${containerId} AND occurred_at <= ${at}::timestamptz`)) as unknown as StockMovement[];
    const normalized = movements.map((m) => ({
      ...m,
      occurredAt: new Date(m.occurredAt).toISOString(),
      createdAt: new Date(m.createdAt).toISOString(),
    }));
    const { lots: _lots, ...contents } = containerContents(containerId, normalized, at);

    const lotIds = contents.composition.map((p) => p.lotId);
    const lots = lotIds.length
      ? ((await tx.execute(sql`
          SELECT id, code, attrs FROM lots WHERE id IN (${sql.join(lotIds.map((id) => sql`${id}`), sql`, `)})`)) as unknown as {
          id: string;
          code: string;
          attrs: Record<string, unknown> | null;
        }[])
      : [];
    const lineage = (await tx.execute(sql`
      SELECT id, child_lot_id AS "childLotId", parent_lot_id AS "parentLotId", share::float8 AS share
      FROM lot_lineage`)) as unknown as LotLineage[];

    const byId = new Map(lots.map((l) => [l.id, l]));
    const origins: Record<string, number> = {};
    for (const part of contents.composition) {
      const lot = byId.get(part.lotId);
      part.lotCode = lot?.code ?? part.lotId;
      part.attrs = lot?.attrs ?? undefined;
      for (const [root, share] of Object.entries(resolveComposition(part.lotId, lineage))) {
        const code = byId.get(root)?.code ?? root;
        origins[code] = (origins[code] ?? 0) + share * part.share;
      }
    }
    return { ...contents, origins };
  });
}

/**
 * Placement 3D d'une cuve dans son bâtiment (ADR-10) : met à jour la version
 * courante (placement « manual »), trace l'opération et publie
 * `container.placed`.
 */
export async function placeContainer(
  db: Database,
  farmId: string,
  ctx: DomainCtx,
  containerId: string,
  input: ContainerPlacementWrite,
): Promise<ContainerAt> {
  return withFarm(db, farmId, async (tx) => {
    const row = await currentForUpdate(tx, containerId);
    await tx.execute(sql`
      UPDATE container_versions SET shape3d = ${JSON.stringify(input.shape3d)}::jsonb, placement = 'manual'
      WHERE id = ${row.version_id}`);
    await tx.execute(sql`
      INSERT INTO audit_log (id, farm_id, actor, origin, entity, entity_id, action, diff, at)
      VALUES (${ctx.newId()}, ${farmId}, ${ctx.actor}, ${ctx.origin}, 'container_versions', ${row.version_id},
              'placed', ${JSON.stringify({ before: row.shape3d, after: input.shape3d })}::jsonb, ${ctx.now}::timestamptz)`);
    const event = buildEvent(ctx, farmId, "container.placed", { containerId, shape3d: input.shape3d });
    await tx.execute(sql`
      INSERT INTO outbox_events (id, farm_id, type, payload)
      VALUES (${event.id}, ${farmId}, ${event.type}, ${JSON.stringify(event)}::jsonb)`);
    return toContainer({ ...row, shape3d: input.shape3d, placement: "manual" });
  });
}

/**
 * Corrige la version courante d'une cuve (erreur de saisie) : mise à jour en
 * place + entrée d'audit (avant/après/motif), dans une seule transaction.
 */
export async function correctContainer(
  db: Database,
  farmId: string,
  ctx: DomainCtx,
  containerId: string,
  input: ContainerCorrectionWrite,
): Promise<ContainerAt> {
  return withFarm(db, farmId, async (tx) => {
    const row = await currentForUpdate(tx, containerId);
    const plan = planStateCorrection(ctx, {
      farmId,
      entity: "container_versions",
      entityId: row.version_id,
      before: { capacityL: Number(row.capacity_l), kind: row.kind },
      patch: { capacityL: input.capacityL, kind: input.kind },
      reason: input.reason,
    });
    await tx.execute(sql`
      UPDATE container_versions SET capacity_l = ${plan.after.capacityL}, kind = ${plan.after.kind}
      WHERE id = ${row.version_id}`);
    await tx.execute(sql`
      INSERT INTO audit_log (id, farm_id, actor, origin, entity, entity_id, action, diff, at)
      VALUES (${plan.audit.id}, ${farmId}, ${plan.audit.actor}, ${plan.audit.origin},
              ${plan.audit.entity}, ${plan.audit.entityId}, ${plan.audit.action},
              ${JSON.stringify(plan.audit.diff)}::jsonb, ${plan.audit.at}::timestamptz)`);
    return toContainer({ ...row, capacity_l: String(plan.after.capacityL), kind: plan.after.kind });
  });
}

async function audit(tx: Tx, farmId: string, ctx: DomainCtx, entity: string, entityId: string, action: string, diff: unknown) {
  await tx.execute(sql`
    INSERT INTO audit_log (id, farm_id, actor, origin, entity, entity_id, action, diff, at)
    VALUES (${ctx.newId()}, ${farmId}, ${ctx.actor}, ${ctx.origin}, ${entity}, ${entityId}, ${action}, ${JSON.stringify(diff)}::jsonb, ${ctx.now}::timestamptz)`);
}

async function assertPlace(tx: Tx, placeId: string) {
  const [found] = (await tx.execute(sql`SELECT retired_on::text AS retired_on FROM places WHERE id = ${placeId}`)) as unknown as { retired_on: string | null }[];
  if (!found) throw new BadRequest(`Bâtiment ${placeId} introuvable.`);
  if (found.retired_on) throw new BadRequest(`Ce bâtiment est retiré depuis le ${found.retired_on}.`);
}

async function assertFreeCodes(tx: Tx, codes: string[], except?: string) {
  if (!codes.length) return;
  const taken = (await tx.execute(sql`
    SELECT code FROM containers WHERE code = ANY(${`{${codes.map((c) => `"${c.replace(/(["\\])/g, "\\$1")}"`).join(",")}}`}::text[])
    ${except ? sql`AND id <> ${except}` : sql``} LIMIT 5`)) as unknown as { code: string }[];
  if (taken.length) throw new Conflict(`Numéro déjà utilisé : ${taken.map((r) => r.code).join(", ")}.`);
}

/** Les attributs de fût n'ont de sens que pour un fût ou un foudre. */
function attrsFor(kind: ContainerKind, attrs: CaskAttrs | null | undefined): CaskAttrs | null {
  if (!attrs || !Object.keys(attrs).length) return null;
  if (kind !== "cask" && kind !== "vat" && kind !== "barrel") throw new BadRequest("Origine du bois, chauffe et état : seulement pour un fût ou un foudre.");
  return attrs;
}

async function insertContainer(tx: Tx, farmId: string, ctx: DomainCtx, input: ContainerCreate & { name: string }) {
  const id = ctx.newId();
  const since = input.since ? `${input.since}T00:00:00Z` : ctx.now;
  await tx.execute(sql`
    INSERT INTO containers (id, farm_id, place_id, name, code) VALUES (${id}, ${farmId}, ${input.placeId}, ${input.name}, ${input.code ?? null})`);
  await tx.execute(sql`
    INSERT INTO container_versions (id, container_id, place_id, kind, capacity_l, placement, material, attrs, valid)
    VALUES (${ctx.newId()}, ${id}, ${input.placeId}, ${input.kind}, ${input.capacityL}, 'auto', ${input.material ?? null},
            ${input.attrs ? JSON.stringify(attrsFor(input.kind, input.attrs)) : null}::jsonb, tstzrange(${since}::timestamptz, NULL))`);
  return id;
}

async function readCurrent(tx: Tx, id: string): Promise<ContainerAt> {
  const [row] = (await tx.execute(sql`
    SELECT ${columns} FROM containers c
    JOIN container_versions v ON v.container_id = c.id
    WHERE c.id = ${id} ORDER BY lower(v.valid) DESC LIMIT 1`)) as unknown as Row[];
  if (!row) throw new NotFound(`Contenant ${id} introuvable.`);
  return toContainer(row);
}

/** Création d'un contenant (R-CHAI-1). */
export async function createContainer(db: Database, farmId: string, ctx: DomainCtx, input: ContainerCreate): Promise<ContainerAt> {
  return withFarm(db, farmId, async (tx) => {
    await assertPlace(tx, input.placeId);
    if (input.code) await assertFreeCodes(tx, [input.code]);
    const id = await insertContainer(tx, farmId, ctx, input);
    await audit(tx, farmId, ctx, "containers", id, "created", { after: input });
    return readCurrent(tx, id);
  });
}

/** Noms d'une série : préfixe et numéro, avec des zéros devant si demandé. */
export function batchNames(b: { prefix?: string; from: number; to: number; digits?: number }): string[] {
  return Array.from({ length: b.to - b.from + 1 }, (_, k) => `${b.prefix ?? ""}${String(b.from + k).padStart(b.digits ?? 0, "0")}`);
}

/** Fûts en série : un contenant par numéro, le nom sert de numéro peint. */
export async function createContainerBatch(db: Database, farmId: string, ctx: DomainCtx, input: ContainerBatch): Promise<ContainerAt[]> {
  return withFarm(db, farmId, async (tx) => {
    await assertPlace(tx, input.placeId);
    const names = batchNames(input);
    await assertFreeCodes(tx, names);
    const ids: string[] = [];
    for (const name of names) ids.push(await insertContainer(tx, farmId, ctx, { ...input, kind: input.kind, capacityL: input.capacityL, placeId: input.placeId, name, code: name }));
    await audit(tx, farmId, ctx, "containers", ids[0]!, "created_batch", { count: ids.length, from: names[0], to: names.at(-1), input });
    const rows = (await tx.execute(sql`
      SELECT ${columns} FROM containers c JOIN container_versions v ON v.container_id = c.id
      WHERE c.id = ANY(${`{${ids.join(",")}}`}::uuid[]) ORDER BY c.code`)) as unknown as Row[];
    return rows.map(toContainer);
  });
}

/** Modification : nom, numéro, bâtiment (contenant), matériau et attributs (version courante). */
export async function updateContainer(db: Database, farmId: string, ctx: DomainCtx, id: string, input: ContainerUpdate): Promise<ContainerAt> {
  return withFarm(db, farmId, async (tx) => {
    const row = await currentForUpdate(tx, id);
    if (input.placeId) await assertPlace(tx, input.placeId);
    if (input.code) await assertFreeCodes(tx, [input.code], id);
    const after = {
      name: input.name ?? row.name,
      code: input.code === undefined ? row.code : input.code,
      placeId: input.placeId ?? row.place_id,
      material: input.material === undefined ? row.material : input.material,
      attrs: input.attrs === undefined ? row.attrs : attrsFor(row.kind, input.attrs),
    };
    // Changer le bâtiment ici corrige la version courante (erreur de saisie) ;
    // un déménagement daté passe par moveContainer. Le lieu de mise en service
    // (containers.place_id) ne suit que si la cuve n'a qu'une version.
    await tx.execute(sql`
      UPDATE containers SET name = ${after.name}, code = ${after.code}, updated_at = now(),
        place_id = CASE WHEN (SELECT count(*) FROM container_versions WHERE container_id = ${id}) = 1 THEN ${after.placeId}::uuid ELSE place_id END
      WHERE id = ${id}`);
    await tx.execute(sql`
      UPDATE container_versions SET place_id = ${after.placeId}, material = ${after.material}, attrs = ${after.attrs ? JSON.stringify(after.attrs) : null}::jsonb WHERE id = ${row.version_id}`);
    // Un changement de lieu ici est une correction de saisie, tracée comme telle.
    await audit(tx, farmId, ctx, "containers", id, after.placeId !== row.place_id ? "corrected" : "updated", {
      before: { name: row.name, code: row.code, placeId: row.place_id, material: row.material, attrs: row.attrs },
      after,
    });
    return readCurrent(tx, id);
  });
}

/**
 * Réforme (R-CHAI-1) : le contenant n'existe plus à partir de `retiredOn`
 * (version courante fermée), son historique reste lisible. Refusée s'il
 * contient encore du volume à cette date ou si des mouvements suivent.
 * Prend la transaction : le retrait d'un bâtiment (BA5) l'appelle aussi.
 */
export async function retireContainerTx(tx: Tx, farmId: string, ctx: DomainCtx, id: string, input: ContainerRetire): Promise<ContainerAt> {
  const row = await currentForUpdate(tx, id);
  const at = `${input.retiredOn}T00:00:00Z`;
  if (new Date(at) <= new Date(row.lower)) throw new BadRequest("La réforme doit suivre la mise en service du contenant.");
  const volume = await volumeAt(tx, id, at);
  if (volume > 1e-3) throw new Conflict(`Le contenant contient encore ${Math.round(volume * 10) / 10} l au ${input.retiredOn} : le vider avant de le réformer.`);
  const later = (await tx.execute(sql`SELECT 1 FROM stock_movements WHERE container_id = ${id} AND occurred_at >= ${at}::timestamptz LIMIT 1`)) as unknown[];
  if (later.length) throw new Conflict("Des mouvements suivent la date de réforme.");
  await tx.execute(sql`UPDATE containers SET retired_on = ${input.retiredOn}::date, updated_at = now() WHERE id = ${id}`);
  await tx.execute(sql`UPDATE container_versions SET valid = tstzrange(lower(valid), ${at}::timestamptz) WHERE id = ${row.version_id}`);
  await audit(tx, farmId, ctx, "containers", id, "retired", { retiredOn: input.retiredOn, reason: input.reason ?? null });
  return readCurrent(tx, id);
}

export async function retireContainer(db: Database, farmId: string, ctx: DomainCtx, id: string, input: ContainerRetire): Promise<ContainerAt> {
  return withFarm(db, farmId, (tx) => retireContainerTx(tx, farmId, ctx, id, input));
}

/**
 * Déplacer un contenant (issue #230, D8) : la version courante se ferme le
 * jour `on`, une copie s'ouvre dans le nouveau lieu, à replacer dans le plan
 * 3D (forme effacée, placement automatique). Le contenu suit la cuve : les
 * mouvements sont rattachés au contenant, pas au lieu.
 */
export async function moveContainerTx(tx: Tx, farmId: string, ctx: DomainCtx, id: string, input: ContainerMove): Promise<ContainerAt> {
  const row = await currentForUpdate(tx, id);
  const at = `${input.on}T00:00:00Z`;
  if (new Date(at) <= new Date(row.lower))
    throw new BadRequest(`Le déplacement doit suivre le début de la version en cours (${row.lower.slice(0, 10)}).`);
  if (input.placeId === row.place_id) throw new BadRequest("Le contenant est déjà dans ce lieu.");
  const [dest] = (await tx.execute(sql`
    SELECT p.role, p.retired_on::text AS retired_on, v.id AS version_id
    FROM places p
    LEFT JOIN place_versions v ON v.place_id = p.id AND v.valid @> ${at}::timestamptz
    WHERE p.id = ${input.placeId}`)) as unknown as { role: string | null; retired_on: string | null; version_id: string | null }[];
  if (!dest) throw new BadRequest(`Lieu ${input.placeId} introuvable.`);
  if (dest.role === "fallback") throw new BadRequest("On ne range pas un contenant dans le lieu « Stock non localisé ».");
  if (dest.retired_on && dest.retired_on <= input.on) throw new BadRequest(`Ce lieu est retiré depuis le ${dest.retired_on}.`);
  if (!dest.version_id) throw new BadRequest(`Ce lieu n'existe pas encore le ${input.on}.`);
  await tx.execute(sql`UPDATE container_versions SET valid = tstzrange(lower(valid), ${at}::timestamptz) WHERE id = ${row.version_id}`);
  await tx.execute(sql`
    INSERT INTO container_versions (id, container_id, place_id, kind, capacity_l, shape3d, placement, material, attrs, valid)
    VALUES (${ctx.newId()}, ${id}, ${input.placeId}, ${row.kind}, ${row.capacity_l}, NULL, 'auto', ${row.material},
            ${row.attrs ? JSON.stringify(row.attrs) : null}::jsonb, tstzrange(${at}::timestamptz, NULL))`);
  await tx.execute(sql`UPDATE containers SET updated_at = now() WHERE id = ${id}`);
  await audit(tx, farmId, ctx, "containers", id, "moved", { from: row.place_id, to: input.placeId, on: input.on });
  const event = buildEvent(ctx, farmId, "container.moved", { containerId: id, fromPlaceId: row.place_id, toPlaceId: input.placeId, on: input.on });
  await tx.execute(sql`
    INSERT INTO outbox_events (id, farm_id, type, payload)
    VALUES (${event.id}, ${farmId}, ${event.type}, ${JSON.stringify(event)}::jsonb)`);
  return readCurrent(tx, id);
}

export async function moveContainer(db: Database, farmId: string, ctx: DomainCtx, id: string, input: ContainerMove): Promise<ContainerAt> {
  return withFarm(db, farmId, (tx) => moveContainerTx(tx, farmId, ctx, id, input));
}
