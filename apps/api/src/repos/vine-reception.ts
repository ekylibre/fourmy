import { sql } from "drizzle-orm";
import { withFarm, type Database, type Tx } from "@fourmy/db";
import {
  analysisWarnings,
  harvestReceptionWrite,
  isHarvestReception,
  type HarvestReception,
  type HarvestReceptionRow,
  type HarvestReceptionWrite,
  type HarvestSummary,
  type InterventionTarget,
} from "@fourmy/contracts";
import {
  checkShares,
  destinationMasses,
  harvestSummary,
  proposeShares,
  receptionOrigins,
  receptionQuantities,
  ticketNumber,
  vineCampaignOf,
  type DomainCtx,
  type HarvestPlanting,
} from "@fourmy/domain";
import { BadRequest, Conflict } from "../routes/helpers.js";
import { plantingsAt, vineSettingsOf } from "./vine-plantings.js";

/**
 * Réception de vendange (lot VI9, claudedocs/conception_vigne.md §5.3,
 * R-REC-1 à 7) : ticket porté par une vendange, origines (cibles et leurs
 * parts), cuves de destination, lots de vendange et analyse.
 */

const rows = async <T>(tx: Pick<Tx, "execute">, q: ReturnType<typeof sql>) => (await tx.execute(q)) as unknown as T[];

/** Ce que la réception lit d'une saisie d'intervention. */
export interface ReceptionBody {
  procedure?: string;
  targets: InterventionTarget[];
  periods: { startedAt: string }[];
  plannedAt?: string | null;
  reception?: HarvestReceptionWrite | null;
}

const parcelTargets = (body: ReceptionBody) => body.targets.filter((t) => t.kind === "land_parcel");

/**
 * Parts des parcelles d'origine (R-REC-2), avant l'écriture des cibles :
 * données par la saisie (somme = 100 %), sinon proposées au prorata des
 * surfaces travaillées. Sans ticket, les parts saisies sont ignorées.
 */
export async function prepareReceptionTargets(tx: Tx, procedure: string, body: ReceptionBody): Promise<void> {
  const parcels = parcelTargets(body);
  if (!body.reception) {
    for (const t of body.targets) delete t.share;
    return;
  }
  if (!isHarvestReception(procedure)) throw new BadRequest("Un ticket de réception ne se saisit que sur une vendange.");
  if (!parcels.length) throw new BadRequest("Un ticket de réception a au moins une parcelle d'origine.");
  if (parcels.some((t) => t.share !== undefined)) {
    if (parcels.some((t) => t.share === undefined)) throw new BadRequest("Précisez la part de chaque parcelle d'origine.");
    try {
      checkShares(parcels.map((t) => t.share!));
    } catch (e) {
      throw new BadRequest((e as Error).message);
    }
    return;
  }
  const at = body.reception.receivedAt;
  const areas = await rows<{ id: string; area: number | null }>(
    tx,
    sql`SELECT land_parcel_id::text AS id, area_m2::float8 AS area FROM land_parcel_versions
        WHERE land_parcel_id IN (${sql.join(parcels.map((t) => sql`${t.id}`), sql`, `)}) AND valid @> ${at}::timestamptz`,
  );
  const areaOf = new Map(areas.map((a) => [a.id, a.area]));
  const shares = proposeShares(parcels.map((t) => ({ id: t.id, areaM2: t.workedAreaM2 ?? areaOf.get(t.id) ?? null })));
  for (const t of parcels) t.share = shares[t.id];
}

/** Numéro suivant de la campagne : « R2026-0001 », « R2026-0002 »… */
async function nextTicket(tx: Tx, campaign: number): Promise<string> {
  const [r] = await rows<{ n: number | null }>(
    tx,
    sql`SELECT max(substring(reception->>'ticketNo' FROM ${`^R${campaign}-(\\d+)$`})::int) AS n FROM interventions
        WHERE reception IS NOT NULL AND reception->>'ticketNo' LIKE ${`R${campaign}-%`}`,
  );
  return ticketNumber(campaign, (r?.n ?? 0) + 1);
}

/**
 * Ticket complété et enregistré (plan, réalisation ou modification) :
 * numéro, poids et volume, origines par plantation, cuves vérifiées. Les lots
 * de vendange ne sont créés qu'à la réalisation ({@link applyReceptionStock}).
 * Renvoie les avertissements (analyse hors plage plausible).
 */
export async function writeReception(tx: Tx, interventionId: string, procedure: string, body: ReceptionBody): Promise<string[]> {
  const [stored] = await rows<{ reception: HarvestReception | null }>(tx, sql`SELECT reception FROM interventions WHERE id = ${interventionId}`);
  if (!body.reception) {
    if (stored?.reception) await tx.execute(sql`UPDATE interventions SET reception = NULL WHERE id = ${interventionId}`);
    return [];
  }
  const parsed = harvestReceptionWrite.safeParse(body.reception);
  if (!parsed.success) throw new BadRequest(parsed.error.issues.map((i) => i.message).join(" "));
  const r = parsed.data;
  const settings = await vineSettingsOf(tx);
  const campaign = vineCampaignOf(r.receivedAt);

  let quantities;
  try {
    quantities = receptionQuantities({ massKg: r.massKg, volumeHl: r.volumeHl, destinationsHl: r.destinations.map((d) => d.volumeHl), rateKgPerHl: r.rateKgPerHl ?? settings.rateKgPerHl });
  } catch (e) {
    throw new BadRequest((e as Error).message);
  }

  // Cuves : en service à la réception, une seule fois chacune.
  const containerIds = r.destinations.map((d) => d.containerId);
  if (new Set(containerIds).size !== containerIds.length) throw new BadRequest("Une cuve apparaît deux fois dans les destinations.");
  if (containerIds.length) {
    const found = await rows<{ id: string }>(
      tx,
      sql`SELECT c.id::text AS id FROM containers c JOIN container_versions v ON v.container_id = c.id AND v.valid @> ${r.receivedAt}::timestamptz
          WHERE c.id IN (${sql.join(containerIds.map((id) => sql`${id}`), sql`, `)})`,
    );
    if (found.length !== containerIds.length) throw new BadRequest("Cuve de destination inconnue ou hors service à la date de réception.");
  }
  if (r.press) {
    const [eq] = await rows<{ id: string }>(tx, sql`SELECT id FROM equipments WHERE id = ${r.press.equipmentId}`);
    if (!eq) throw new BadRequest("Pressoir inconnu.");
  }
  if (r.articleId) {
    const [a] = await rows<{ kind: string }>(tx, sql`SELECT kind FROM articles WHERE id = ${r.articleId}`);
    if (a?.kind !== "harvest") throw new BadRequest("L'article des lots de vendange doit être une récolte.");
  }

  // Origines : plantations en place de chaque parcelle (ou la sélection), au prorata des surfaces.
  const targets = [];
  for (const t of parcelTargets(body)) {
    const planted = (await plantingsAt(tx, r.receivedAt, t.id)).filter((p) => p.status === "planted" && (!t.plantingIds?.length || t.plantingIds.includes(p.id)));
    targets.push({ landParcelId: t.id, share: t.share ?? 0, plantings: planted.map((p) => ({ id: p.id, areaM2: p.areaM2 })) });
  }

  // Numéro : saisi, sinon celui déjà donné, sinon le suivant de la campagne.
  const ticketNo = r.ticketNo ?? stored?.reception?.ticketNo ?? (await nextTicket(tx, campaign));
  const [dup] = await rows<{ id: string }>(
    tx,
    sql`SELECT id FROM interventions WHERE reception->>'ticketNo' = ${ticketNo} AND id <> ${interventionId} AND status <> 'cancelled'`,
  );
  if (dup) throw new Conflict(`Le ticket ${ticketNo} existe déjà.`);

  const previousLots = new Map((stored?.reception?.destinations ?? []).map((d) => [d.containerId, d.lotId]));
  const reception: HarvestReception = {
    ticketNo,
    receivedAt: r.receivedAt,
    massKg: quantities.massKg,
    volumeHl: quantities.volumeHl,
    estimated: quantities.estimated,
    rateKgPerHl: quantities.rateKgPerHl,
    harvestMode: r.harvestMode ?? (procedure === "mecanical_vine_harvest" ? "mechanical" : "manual"),
    transport: r.transport ?? null,
    lastLoad: r.lastLoad ?? false,
    articleId: r.articleId ?? null,
    origins: receptionOrigins(targets),
    destinations: r.destinations.map((d) => ({ ...d, lotId: previousLots.get(d.containerId) ?? null })),
    press: r.press ?? null,
    analysis: r.analysis as Record<string, number | string>,
    notes: r.notes ?? null,
  };
  await tx.execute(sql`UPDATE interventions SET reception = ${JSON.stringify(reception)}::jsonb WHERE id = ${interventionId}`);
  return analysisWarnings(reception.analysis);
}

/** Article de vendange des lots : celui du ticket, sinon « Vendange » (créé au besoin). */
async function harvestArticle(tx: Tx, farmId: string, ctx: DomainCtx, articleId: string | null): Promise<string> {
  if (articleId) return articleId;
  const [a] = await rows<{ id: string }>(tx, sql`SELECT id FROM articles WHERE kind = 'harvest' AND name = 'Vendange' LIMIT 1`);
  if (a) return a.id;
  const id = ctx.newId();
  await tx.execute(sql`INSERT INTO articles (id, farm_id, name, kind, unit) VALUES (${id}, ${farmId}, 'Vendange', 'harvest', 'Litre')`);
  return id;
}

/**
 * À la réalisation (R-REC-6) : un lot de vendange par cuve, qui hérite des
 * origines du ticket (`attrs = {vintage, stage, origins, ticketNo}`), et un
 * mouvement en volume avec la masse au prorata et la nature de la mesure (V8).
 * L'analyse est copiée dans `cellar_analyses`. Une nouvelle réalisation
 * (correction) réutilise les lots déjà créés.
 */
export async function applyReceptionStock(tx: Tx, farmId: string, ctx: DomainCtx, interventionId: string): Promise<void> {
  const [row] = await rows<{ reception: HarvestReception | null }>(tx, sql`SELECT reception FROM interventions WHERE id = ${interventionId}`);
  const r = row?.reception;
  await tx.execute(sql`DELETE FROM cellar_analyses WHERE intervention_id = ${interventionId} AND kind = 'harvest'`);
  if (!r) return;
  const campaign = vineCampaignOf(r.receivedAt);
  if (r.destinations.length) {
    const articleId = await harvestArticle(tx, farmId, ctx, r.articleId);
    const names = new Map(
      (
        await rows<{ id: string; name: string }>(
          tx,
          sql`SELECT id::text AS id, name FROM containers WHERE id IN (${sql.join(r.destinations.map((d) => sql`${d.containerId}`), sql`, `)})`,
        )
      ).map((c) => [c.id, c.name]),
    );
    const masses = destinationMasses(r.massKg, r.destinations.map((d) => d.volumeHl));
    const measure = {
      volume: r.estimated === "volume" ? "estimated" : "measured",
      ...(r.massKg !== null ? { mass: r.estimated === "mass" ? "estimated" : "measured" } : {}),
      ...(r.rateKgPerHl ? { rateKgPerHl: r.rateKgPerHl } : {}),
    };
    const attrs = { vintage: campaign, stage: "harvest", origins: r.origins, ticketNo: r.ticketNo };
    for (const [k, d] of r.destinations.entries()) {
      let lotId = d.lotId;
      if (lotId) {
        await tx.execute(sql`UPDATE lots SET attrs = ${JSON.stringify(attrs)}::jsonb WHERE id = ${lotId}`);
      } else {
        lotId = ctx.newId();
        await tx.execute(sql`
          INSERT INTO lots (id, farm_id, article_id, code, attrs)
          VALUES (${lotId}, ${farmId}, ${articleId}, ${`${r.ticketNo} ${names.get(d.containerId) ?? ""}`.trim()}, ${JSON.stringify(attrs)}::jsonb)`);
        d.lotId = lotId;
      }
      await tx.execute(sql`
        INSERT INTO stock_movements (id, farm_id, lot_id, place_id, container_id, quantity, unit, occurred_at, cause, intervention_id, mass_kg, measure)
        VALUES (${ctx.newId()}, ${farmId}, ${lotId}, NULL, ${d.containerId}, ${d.volumeHl * 100}, 'liter', ${r.receivedAt}::timestamptz,
                'intervention', ${interventionId}, ${masses[k]}, ${JSON.stringify(measure)}::jsonb)`);
    }
    await tx.execute(sql`UPDATE interventions SET reception = ${JSON.stringify(r)}::jsonb WHERE id = ${interventionId}`);
  }
  await tx.execute(sql`
    INSERT INTO cellar_analyses (id, farm_id, intervention_id, sampled_at, kind, "values")
    VALUES (${ctx.newId()}, ${farmId}, ${interventionId}, ${r.receivedAt}::timestamptz, 'harvest', ${JSON.stringify(r.analysis)}::jsonb)`);
}

// --- Registre et récapitulatif ------------------------------------------------

/** Bornes d'une campagne viticole N : du 1er novembre N-1 au 31 octobre N (heure de Paris). */
export const campaignBounds = (campaign: number) => ({ from: `${campaign - 1}-11-01T00:00:00+01:00`, to: `${campaign}-11-01T00:00:00+01:00` });

type ReceptionRow = { id: string; procedure: string; status: string; reception: HarvestReception };

async function receptionsOf(tx: Tx, campaign: number): Promise<ReceptionRow[]> {
  const { from, to } = campaignBounds(campaign);
  return rows<ReceptionRow>(
    tx,
    sql`SELECT id::text AS id, procedure, status, reception FROM interventions
        WHERE reception IS NOT NULL AND status <> 'cancelled'
          AND (reception->>'receivedAt')::timestamptz >= ${from}::timestamptz AND (reception->>'receivedAt')::timestamptz < ${to}::timestamptz
        ORDER BY (reception->>'receivedAt')::timestamptz, reception->>'ticketNo'`,
  );
}

/** Registre de réception d'une campagne (R-REC-1). */
export async function harvestReceptions(db: Database, farmId: string, campaign: number): Promise<HarvestReceptionRow[]> {
  return withFarm(db, farmId, async (tx) => {
    const list = await receptionsOf(tx, campaign);
    if (!list.length) return [];
    const parcelIds = [...new Set(list.flatMap((r) => r.reception.origins.map((o) => o.landParcelId)))];
    const containerIds = [...new Set(list.flatMap((r) => r.reception.destinations.map((d) => d.containerId)))];
    const plantingIds = [...new Set(list.flatMap((r) => r.reception.origins.map((o) => o.plantingId).filter((id): id is string => !!id)))];
    const parcels = new Map(
      parcelIds.length
        ? (await rows<{ id: string; name: string }>(tx, sql`SELECT id::text AS id, name FROM land_parcels WHERE id IN (${sql.join(parcelIds.map((id) => sql`${id}`), sql`, `)})`)).map((p) => [p.id, p.name])
        : [],
    );
    const containers = new Map(
      containerIds.length
        ? (await rows<{ id: string; name: string }>(tx, sql`SELECT id::text AS id, name FROM containers WHERE id IN (${sql.join(containerIds.map((id) => sql`${id}`), sql`, `)})`)).map((c) => [c.id, c.name])
        : [],
    );
    const varieties = new Map(
      plantingIds.length
        ? (
            await rows<{ id: string; variety: string }>(
              tx,
              sql`SELECT DISTINCT ON (planting_id) planting_id::text AS id, variety_label AS variety FROM vine_planting_versions
                  WHERE planting_id IN (${sql.join(plantingIds.map((id) => sql`${id}`), sql`, `)}) ORDER BY planting_id, lower(valid) DESC`,
            )
          ).map((p) => [p.id, p.variety])
        : [],
    );
    return list.map(({ id, procedure, status, reception: r }) => {
      const byParcel = new Map<string, number>();
      for (const o of r.origins) byParcel.set(o.landParcelId, (byParcel.get(o.landParcelId) ?? 0) + o.share);
      return {
        ...r,
        interventionId: id,
        procedure,
        status,
        parcels: [...byParcel].map(([landParcelId, share]) => ({ landParcelId, name: parcels.get(landParcelId) ?? "?", share: Math.round(share * 10_000) / 10_000 })),
        varieties: [...new Set(r.origins.map((o) => (o.plantingId ? varieties.get(o.plantingId) : undefined)).filter((v): v is string => !!v))].sort(),
        containers: r.destinations.map((d) => ({ containerId: d.containerId, name: containers.get(d.containerId) ?? "?", volumeHl: d.volumeHl })),
      };
    });
  });
}

/** Registre en CSV (séparateur « ; », décimales à la française). */
export function receptionsCsv(items: HarvestReceptionRow[]): string {
  const num = (x: number | null | undefined, d = 2) => (x === null || x === undefined ? "" : x.toLocaleString("fr-FR", { maximumFractionDigits: d, useGrouping: false }));
  const cell = (s: string) => (/[;"\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s);
  const head = ["Ticket", "Date", "Mode", "Parcelles", "Cépages", "Poids (kg)", "Volume (hl)", "Estimé", "Taux (kg/hl)", "TAV probable", "Cuves", "Dernier chargement"];
  const lines = items.map((r) =>
    [
      r.ticketNo,
      new Date(r.receivedAt).toLocaleString("fr-FR", { timeZone: "Europe/Paris" }),
      r.harvestMode === "mechanical" ? "Mécanique" : "Manuelle",
      r.parcels.map((p) => `${p.name} (${num(p.share * 100, 1)} %)`).join(", "),
      r.varieties.join(", "),
      num(r.massKg, 1),
      num(r.volumeHl),
      r.estimated === "mass" ? "poids" : r.estimated === "volume" ? "volume" : "",
      num(r.rateKgPerHl),
      num(typeof r.analysis.potential_abv === "number" ? r.analysis.potential_abv : null),
      r.containers.map((c) => `${c.name} (${num(c.volumeHl)} hl)`).join(", "),
      r.lastLoad ? "oui" : "",
    ]
      .map((v) => cell(String(v)))
      .join(";"),
  );
  return [head.join(";"), ...lines].join("\r\n") + "\r\n";
}

/** Récapitulatif de vendange d'une campagne (R-REC-7, CG-8). */
export async function vineHarvestSummary(db: Database, farmId: string, campaign: number): Promise<HarvestSummary> {
  return withFarm(db, farmId, async (tx) => {
    const list = await receptionsOf(tx, campaign);
    const settings = await vineSettingsOf(tx);
    const plantingIds = [...new Set(list.flatMap((r) => r.reception.origins.map((o) => o.plantingId).filter((id): id is string => !!id)))];
    const plantings = new Map<string, HarvestPlanting>();
    if (plantingIds.length) {
      // Plantations à la fin de la campagne (ou arrachées depuis : dernière version connue).
      const at = new Date(Math.min(Date.parse(campaignBounds(campaign).to) - 1, Date.now())).toISOString();
      const known = new Map((await plantingsAt(tx, at)).map((p) => [p.id, p]));
      for (const id of plantingIds) {
        const p = known.get(id);
        if (!p) continue;
        plantings.set(id, {
          id,
          areaM2: p.areaM2,
          variety: p.varietyLabel,
          product: p.productLabel,
          cru: p.cru,
          inProduction: p.firstProductionCampaign !== null && p.firstProductionCampaign <= campaign,
        });
      }
    }
    const parcelIds = [...new Set(list.flatMap((r) => r.reception.origins.map((o) => o.landParcelId)))];
    const parcelNames = new Map(
      parcelIds.length
        ? (await rows<{ id: string; name: string }>(tx, sql`SELECT id::text AS id, name FROM land_parcels WHERE id IN (${sql.join(parcelIds.map((id) => sql`${id}`), sql`, `)})`)).map((p) => [p.id, p.name])
        : [],
    );
    return harvestSummary({
      campaign,
      receptions: list.map(({ reception: r }) => ({
        massKg: r.massKg,
        volumeHl: r.volumeHl,
        estimated: r.estimated,
        potentialAbv: typeof r.analysis.potential_abv === "number" ? r.analysis.potential_abv : null,
        origins: r.origins,
      })),
      plantings,
      parcelNames,
      maxYield: settings.maxYield[String(campaign)] ?? null,
    });
  });
}

