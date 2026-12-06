import { sql } from "drizzle-orm";
import { withFarm, type Database, type Tx } from "@fourmy/db";
import {
  cellarOperationOf,
  getProcedure,
  type CellarAnalysisKind,
  type CellarOperation,
  type CellarOperationWrite,
  type ContainerComposition,
  type HarvestOrigin,
  type InterventionTarget,
  type LotLineage,
  type StockMovement,
} from "@fourmy/contracts";
import {
  capacityWarnings,
  composition,
  containerContents,
  deliver,
  inventory,
  press,
  transfer,
  type CellarMovement,
  type ContentLot,
  type DomainCtx,
  type RootLot,
} from "@fourmy/domain";
import { BadRequest, NotFound } from "../routes/helpers.js";

/**
 * Opérations de chai (lot VI10, claudedocs/conception_vigne.md §5.4) : le
 * bloc `cellar` est enregistré au plan et à la réalisation ; à la
 * réalisation, l'opération du domaine est jouée sur le contenu des
 * contenants à son instant, et ses mouvements, lots enfants et filiation
 * sont écrits. Une correction contre-passe d'abord les mouvements de
 * l'intervention, puis rejoue l'opération en réutilisant ses lots.
 */

export interface CellarBody {
  procedure?: string;
  targets: InterventionTarget[];
  cellar?: CellarOperationWrite | null;
}

const rows = async <T>(tx: Tx, q: ReturnType<typeof sql>) =>
  (await tx.execute(q)) as unknown as T[];
const iso = (d: string | Date) => new Date(d).toISOString();
const inList = (ids: string[]) =>
  sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  );

/** Contenants cités par l'opération. */
export function containersOf(c: CellarOperationWrite): string[] {
  return [
    ...new Set([
      ...(c.sources ?? []).map((s) => s.containerId),
      ...(c.destinations ?? []).map((d) => d.containerId),
      ...(c.measured ?? []).map((m) => m.containerId),
      ...(c.containers ?? []),
    ]),
  ];
}

/** Les contenants de l'opération deviennent les cibles de l'intervention (sans doublon). */
export function prepareCellarTargets(
  procedure: string,
  body: CellarBody,
): void {
  if (getProcedure(procedure).shape !== "cellar" || !body.cellar) return;
  const have = new Set(
    body.targets.filter((t) => t.kind === "container").map((t) => t.id),
  );
  for (const id of containersOf(body.cellar))
    if (!have.has(id)) body.targets.push({ kind: "container", id });
}

/** Enregistre le bloc `cellar` (plan, réalisation, modification) ; garde les lots déjà créés. */
export async function writeCellar(
  tx: Tx,
  interventionId: string,
  procedure: string,
  body: CellarBody,
): Promise<void> {
  const op = cellarOperationOf(procedure);
  if (!op || !body.cellar) {
    await tx.execute(
      sql`UPDATE interventions SET cellar = NULL WHERE id = ${interventionId}`,
    );
    return;
  }
  const c = body.cellar;
  const ids = containersOf(c);
  if (ids.length) {
    const found = await rows<{ id: string }>(
      tx,
      sql`SELECT id::text AS id FROM containers WHERE id IN (${inList(ids)})`,
    );
    if (found.length !== ids.length)
      throw new BadRequest("Contenant inconnu dans l'opération de chai.");
  }
  if (op === "transfer" || op === "press") {
    if (!c.sources?.length)
      throw new BadRequest("Choisissez au moins un contenant source.");
    if (!c.destinations?.length)
      throw new BadRequest("Choisissez au moins un contenant de destination.");
  }
  if (op === "delivery" && !c.sources?.length)
    throw new BadRequest("Choisissez le contenant livré.");
  if (op === "inventory" && !c.measured?.length)
    throw new BadRequest("Indiquez le volume mesuré d'au moins un contenant.");
  if (
    procedure === "complete_wine_transfer" &&
    c.sources?.some((s) => s.volumeL !== undefined)
  ) {
    throw new BadRequest(
      "Soutirage complet : la cuve source est vidée, sans volume à saisir.",
    );
  }
  const [prev] = await rows<{ cellar: CellarOperation | null }>(
    tx,
    sql`SELECT cellar FROM interventions WHERE id = ${interventionId}`,
  );
  const lotOf = new Map(
    (prev?.cellar?.destinations ?? []).map((d) => [
      d.containerId,
      d.lotId ?? null,
    ]),
  );
  const stored: CellarOperation = {
    at: c.at ?? null,
    sources: (c.sources ?? []).map((s) => ({
      containerId: s.containerId,
      ...(s.volumeL !== undefined ? { volumeL: s.volumeL } : {}),
    })),
    destinations: (c.destinations ?? []).map((d) => ({
      ...d,
      lotId: lotOf.get(d.containerId) ?? null,
    })),
    lossL: c.lossL ?? null,
    ...(c.pomaceKg !== undefined ? { pomaceKg: c.pomaceKg } : {}),
    measured: c.measured ?? [],
    containers: c.containers ?? [],
    analysis: c.analysis ?? null,
    ...(prev?.cellar?.fermentedLotIds
      ? { fermentedLotIds: prev.cellar.fermentedLotIds }
      : {}),
  };
  await tx.execute(
    sql`UPDATE interventions SET cellar = ${JSON.stringify(stored)}::jsonb WHERE id = ${interventionId}`,
  );
}

/** Contenu de chaque contenant à l'instant `at` (lots, volume, alcool pur). */
export async function contentsAt(
  tx: Tx,
  ids: string[],
  at: string,
): Promise<Map<string, ContentLot[]>> {
  const out = new Map<string, ContentLot[]>(ids.map((id) => [id, []]));
  if (!ids.length) return out;
  const movements = (
    await rows<StockMovement>(
      tx,
      sql`SELECT id, farm_id AS "farmId", lot_id AS "lotId", place_id AS "placeId", container_id AS "containerId",
                 quantity::float8 AS quantity, unit, occurred_at AS "occurredAt", cause,
                 intervention_id AS "interventionId", created_at AS "createdAt", pure_alcohol_l::float8 AS "pureAlcoholL"
          FROM stock_movements WHERE container_id IN (${inList(ids)}) AND occurred_at <= ${at}::timestamptz`,
    )
  ).map((m) => ({
    ...m,
    occurredAt: iso(m.occurredAt),
    createdAt: iso(m.createdAt),
  }));
  for (const id of ids) out.set(id, containerContents(id, movements, at).lots);
  return out;
}

/** Article des lots de moût : celui de la ferme, créé au besoin (unité litre). */
async function mustArticle(
  tx: Tx,
  farmId: string,
  ctx: DomainCtx,
): Promise<string> {
  const [a] = await rows<{ id: string }>(
    tx,
    sql`SELECT id FROM articles WHERE kind = 'must' AND name = 'Moût' LIMIT 1`,
  );
  if (a) return a.id;
  const id = ctx.newId();
  await tx.execute(
    sql`INSERT INTO articles (id, farm_id, name, kind, unit) VALUES (${id}, ${farmId}, 'Moût', 'must', 'Litre')`,
  );
  return id;
}

const ANALYSIS_KIND: Partial<Record<string, CellarAnalysisKind>> = {
  grape_pressing: "must",
  must_settling: "must",
  fermentation: "fermentation",
};

/**
 * À la réalisation : joue l'opération, écrit ses mouvements (litres et
 * alcool pur), ses lots de moût et leur filiation, passe les lots fermentés
 * au stade vin, copie l'analyse. Renvoie les avertissements (capacité).
 */
export async function applyCellarStock(
  tx: Tx,
  farmId: string,
  ctx: DomainCtx,
  interventionId: string,
  procedure: string,
  stoppedAt: string,
): Promise<string[]> {
  const op = cellarOperationOf(procedure);
  if (!op) return [];
  await tx.execute(
    sql`DELETE FROM cellar_analyses WHERE intervention_id = ${interventionId}`,
  );
  const [row] = await rows<{ cellar: CellarOperation | null }>(
    tx,
    sql`SELECT cellar FROM interventions WHERE id = ${interventionId}`,
  );
  const c = row?.cellar;
  if (!c) return [];
  const at = c.at ?? stoppedAt;
  const ids = [
    ...new Set([
      ...c.sources.map((s) => s.containerId),
      ...c.destinations.map((d) => d.containerId),
      ...c.measured.map((m) => m.containerId),
      ...c.containers,
    ]),
  ];
  const info = new Map(
    (
      await rows<{
        id: string;
        name: string;
        capacity_l: number | null;
        retired_on: string | null;
      }>(
        tx,
        sql`SELECT c.id::text AS id, c.name, v.capacity_l::float8 AS capacity_l, c.retired_on::text AS retired_on
            FROM containers c LEFT JOIN container_versions v ON v.container_id = c.id AND v.valid @> ${at}::timestamptz
            WHERE c.id IN (${ids.length ? inList(ids) : sql`NULL`})`,
      )
    ).map((r) => [r.id, r]),
  );
  for (const id of ids) {
    const r = info.get(id);
    if (!r) throw new NotFound(`Contenant ${id} introuvable.`);
    if (r.retired_on && r.retired_on <= at.slice(0, 10))
      throw new BadRequest(`${r.name} est réformé à la date de l'opération.`);
  }
  const contents = await contentsAt(tx, ids, at);
  const sources = c.sources.map((s) => ({
    containerId: s.containerId,
    lots: contents.get(s.containerId)!,
    volumeL: s.volumeL ?? null,
  }));
  const warnings: string[] = [];
  let movements: CellarMovement[] = [];

  if (op === "transfer") {
    const r = transfer(sources, c.destinations, c.lossL);
    movements = r.movements;
    c.lossL = r.lossL;
  } else if (op === "delivery") {
    const r = deliver(sources, c.lossL);
    movements = r.movements;
    c.lossL = r.lossL;
  } else if (op === "inventory") {
    for (const m of c.measured) {
      const r = inventory(
        { containerId: m.containerId, lots: contents.get(m.containerId)! },
        m,
      );
      movements.push(...r.movements);
      warnings.push(
        ...r.warnings.map((w) => `${info.get(m.containerId)!.name} : ${w}`),
      );
    }
  } else if (op === "press") {
    const r = press(sources, c.destinations, c.lossL);
    c.lossL = r.lossL;
    // Lots pressés : de la vendange, sinon avertissement.
    const pressed = [
      ...new Set(sources.flatMap((s) => s.lots.map((l) => l.lotId))),
    ];
    const parentLots = pressed.length
      ? await rows<{
          id: string;
          attrs: { stage?: string; vintage?: number } | null;
        }>(
          tx,
          sql`SELECT id::text AS id, attrs FROM lots WHERE id IN (${inList(pressed)})`,
        )
      : [];
    if (parentLots.some((l) => l.attrs?.stage !== "harvest"))
      warnings.push(
        "Pressurage : un contenant source ne contient pas que de la vendange.",
      );
    const vintage =
      parentLots
        .map((l) => l.attrs?.vintage)
        .find((v) => typeof v === "number") ?? null;
    const articleId = await mustArticle(tx, farmId, ctx);
    const keys = new Map<string, string>();
    for (const [i, child] of r.children.entries()) {
      const dest = c.destinations[i]!;
      let lotId = dest.lotId ?? null;
      const attrs = { vintage, stage: "must" };
      if (lotId) {
        await tx.execute(
          sql`UPDATE lots SET attrs = ${JSON.stringify(attrs)}::jsonb, updated_at = now() WHERE id = ${lotId}`,
        );
        await tx.execute(
          sql`DELETE FROM lot_lineage WHERE child_lot_id = ${lotId}`,
        );
      } else {
        lotId = ctx.newId();
        const code = `Moût ${info.get(child.containerId)!.name} ${at.slice(0, 10)}`;
        await tx.execute(
          sql`INSERT INTO lots (id, farm_id, article_id, code, attrs) VALUES (${lotId}, ${farmId}, ${articleId}, ${code}, ${JSON.stringify(attrs)}::jsonb)`,
        );
        dest.lotId = lotId;
      }
      for (const p of child.parents) {
        await tx.execute(
          sql`INSERT INTO lot_lineage (id, child_lot_id, parent_lot_id, share) VALUES (${ctx.newId()}, ${lotId}, ${p.lotId}, ${p.share})`,
        );
      }
      keys.set(child.key, lotId);
    }
    movements = r.movements.map((m) =>
      keys.has(m.lotId) ? { ...m, lotId: keys.get(m.lotId)! } : m,
    );
  } else if (op === "ferment") {
    // Fermentation : les lots de moût des contenants passent au stade vin (sans mouvement de volume).
    const lotIds = [
      ...new Set(
        [...c.containers, ...c.sources.map((s) => s.containerId)].flatMap(
          (id) => (contents.get(id) ?? []).map((l) => l.lotId),
        ),
      ),
    ];
    const musts = lotIds.length
      ? await rows<{ id: string }>(
          tx,
          sql`SELECT id::text AS id FROM lots WHERE id IN (${inList(lotIds)}) AND attrs->>'stage' = 'must'`,
        )
      : [];
    for (const l of musts)
      await tx.execute(
        sql`UPDATE lots SET attrs = jsonb_set(attrs, '{stage}', '"wine"'), updated_at = now() WHERE id = ${l.id}`,
      );
    c.fermentedLotIds = [
      ...new Set([...(c.fermentedLotIds ?? []), ...musts.map((l) => l.id)]),
    ];
    if (!lotIds.length)
      warnings.push("Fermentation : le contenant est vide à cette date.");
  }

  for (const m of movements) {
    await tx.execute(sql`
      INSERT INTO stock_movements (id, farm_id, lot_id, place_id, container_id, quantity, unit, occurred_at, cause, intervention_id, pure_alcohol_l)
      VALUES (${ctx.newId()}, ${farmId}, ${m.lotId}, NULL, ${m.containerId}, ${m.quantityL}, 'liter', ${at}::timestamptz, ${m.cause}, ${interventionId}, ${m.pureAlcoholL})`);
  }
  if (movements.length) {
    const after = await contentsAt(tx, ids, at);
    warnings.push(
      ...capacityWarnings(
        ids.map((id) => ({
          name: info.get(id)!.name,
          volumeL: (after.get(id) ?? []).reduce((s, l) => s + l.volumeL, 0),
          capacityL: info.get(id)!.capacity_l,
        })),
      ),
    );
  }
  if (c.analysis && Object.keys(c.analysis).length) {
    const containerId =
      c.destinations[0]?.containerId ??
      c.containers[0] ??
      c.sources[0]?.containerId ??
      c.measured[0]?.containerId ??
      null;
    await tx.execute(sql`
      INSERT INTO cellar_analyses (id, farm_id, container_id, intervention_id, sampled_at, kind, "values")
      VALUES (${ctx.newId()}, ${farmId}, ${containerId}, ${interventionId}, ${at}::timestamptz, ${ANALYSIS_KIND[procedure] ?? "wine"}, ${JSON.stringify(c.analysis)}::jsonb)`);
  }
  await tx.execute(
    sql`UPDATE interventions SET cellar = ${JSON.stringify(c)}::jsonb WHERE id = ${interventionId}`,
  );
  return warnings;
}

/** Composition d'un contenu à une date : cépage, cru, millésime, parcelle (filiation jusqu'aux lots de vendange). */
export async function containerCompositionAt(
  db: Database,
  farmId: string,
  containerId: string,
  at: string,
): Promise<ContainerComposition> {
  return withFarm(db, farmId, async (tx) => {
    const exists = await rows(
      tx,
      sql`SELECT 1 FROM containers WHERE id = ${containerId}`,
    );
    if (!exists.length)
      throw new NotFound(`Contenant ${containerId} introuvable.`);
    const lots = (await contentsAt(tx, [containerId], at)).get(containerId)!;
    const lineage = await rows<LotLineage>(
      tx,
      sql`SELECT id, child_lot_id::text AS "childLotId", parent_lot_id::text AS "parentLotId", share::float8 AS share FROM lot_lineage`,
    );
    const lotRows = await rows<{
      id: string;
      attrs: { vintage?: number; origins?: HarvestOrigin[] } | null;
    }>(tx, sql`SELECT id::text AS id, attrs FROM lots`);
    const roots = new Map<string, RootLot>(
      lotRows.map((l) => [
        l.id,
        {
          vintage:
            typeof l.attrs?.vintage === "number" ? l.attrs.vintage : null,
          origins: l.attrs?.origins ?? null,
        },
      ]),
    );
    const plantingIds = [
      ...new Set(
        lotRows.flatMap((l) =>
          (l.attrs?.origins ?? [])
            .map((o) => o.plantingId)
            .filter((id): id is string => !!id),
        ),
      ),
    ];
    const plantings = new Map(
      plantingIds.length
        ? (
            await rows<{
              id: string;
              variety: string | null;
              cru: string | null;
              land_parcel_id: string | null;
            }>(
              tx,
              sql`SELECT DISTINCT ON (p.id) p.id::text AS id, v.variety_label AS variety, v.cru, v.land_parcel_id::text AS land_parcel_id
                  FROM vine_plantings p JOIN vine_planting_versions v ON v.planting_id = p.id
                  WHERE p.id IN (${inList(plantingIds)}) ORDER BY p.id, lower(v.valid) DESC`,
            )
          ).map((p) => [
            p.id,
            { variety: p.variety, cru: p.cru, landParcelId: p.land_parcel_id },
          ])
        : [],
    );
    const parcelNames = new Map(
      (
        await rows<{ id: string; name: string }>(
          tx,
          sql`SELECT id::text AS id, name FROM land_parcels`,
        )
      ).map((p) => [p.id, p.name]),
    );
    return {
      containerId,
      at,
      ...composition({ lots, lineage, roots, plantings, parcelNames }),
    };
  });
}
