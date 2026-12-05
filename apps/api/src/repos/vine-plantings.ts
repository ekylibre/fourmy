import { sql } from "drizzle-orm";
import { withFarm, type Database, type Tx } from "@fourmy/db";
import type { DomainCtx } from "@fourmy/domain";
import { firstProductionCampaign, parcelSummary, plantingDensity, vineCampaignOf, type ProductionStart } from "@fourmy/domain";
import type { VineParcelSummary, VinePlanting, VinePlantingAttributes, VinePlantingCreate, VinePlantingPatch } from "@fourmy/contracts";
import { BadRequest, NotFound } from "../routes/helpers.js";

/**
 * Plantations de vigne (lot VI1, claudedocs/conception_vigne.md §2.1) :
 * lecture à une date, création, et nouvelle version datée pour une
 * correction, un surgreffage, un déplacement vers une autre parcelle ou un
 * arrachage. Rien n'est écrasé : la version en cours est close à la date
 * d'effet.
 */

const rows = async <T>(tx: Tx, q: ReturnType<typeof sql>) => (await tx.execute(q)) as unknown as T[];

type Row = {
  id: string;
  version_id: string;
  cadastral_ref: string;
  order_no: string;
  source: VinePlanting["source"];
  land_parcel_id: string | null;
  area_m2: string;
  variety_code: string | null;
  variety_label: string;
  color: string | null;
  rootstock_code: string | null;
  rootstock_label: string | null;
  product_code: string | null;
  product_label: string | null;
  cru: string | null;
  planted_on: string | null;
  planting_campaign: string | null;
  plant_spacing_cm: number | null;
  row_spacing_cm: number | null;
  motive: string | null;
  production_start_override: number | null;
  status: VinePlanting["status"];
  valid_from: string;
  valid_to: string | null;
};

const SELECT = sql`
  SELECT p.id, v.id AS version_id, p.cadastral_ref, p.order_no, p.source,
         v.land_parcel_id, v.area_m2, v.variety_code, v.variety_label, v.color,
         v.rootstock_code, v.rootstock_label, v.product_code, v.product_label, v.cru,
         v.planted_on::text, v.planting_campaign, v.plant_spacing_cm, v.row_spacing_cm, v.motive,
         v.production_start_override, v.status,
         lower(v.valid) AS valid_from, upper(v.valid) AS valid_to
  FROM vine_plantings p JOIN vine_planting_versions v ON v.planting_id = p.id`;

function attributes(r: Row): VinePlantingAttributes {
  return {
    landParcelId: r.land_parcel_id,
    areaM2: Number(r.area_m2),
    varietyCode: r.variety_code,
    varietyLabel: r.variety_label,
    color: r.color,
    rootstockCode: r.rootstock_code,
    rootstockLabel: r.rootstock_label,
    productCode: r.product_code,
    productLabel: r.product_label,
    cru: r.cru,
    plantedOn: r.planted_on,
    plantingCampaign: r.planting_campaign,
    plantSpacingCm: r.plant_spacing_cm,
    rowSpacingCm: r.row_spacing_cm,
    motive: r.motive,
    productionStartOverride: r.production_start_override,
    status: r.status,
  };
}

const iso = (v: string | Date | null): string | null => (v === null ? null : new Date(v).toISOString());

function toPlanting(r: Row): VinePlanting {
  const a = attributes(r);
  const start = firstProductionCampaign(a);
  return {
    ...a,
    id: r.id,
    versionId: r.version_id,
    cadastralRef: r.cadastral_ref,
    orderNo: r.order_no,
    source: r.source,
    validFrom: iso(r.valid_from)!,
    validTo: iso(r.valid_to),
    densityPerHa: plantingDensity(a.rowSpacingCm, a.plantSpacingCm),
    firstProductionCampaign: start.campaign,
    productionRule: start.rule,
    appellation: start.appellation,
  };
}

/** Plantations à une date (par défaut, maintenant), éventuellement d'une seule parcelle. */
export async function listPlantings(db: Database, farmId: string, opts: { at?: string; landParcelId?: string } = {}): Promise<VinePlanting[]> {
  const at = opts.at ?? new Date().toISOString();
  return withFarm(db, farmId, async (tx) => {
    const r = await rows<Row>(
      tx,
      sql`${SELECT} WHERE v.valid @> ${at}::timestamptz
          ${opts.landParcelId ? sql`AND v.land_parcel_id = ${opts.landParcelId}` : sql``}
          ORDER BY p.cadastral_ref, p.order_no`,
    );
    return r.map(toPlanting);
  });
}

async function insertVersion(tx: Tx, farmId: string, ctx: DomainCtx, plantingId: string, a: VinePlantingAttributes, from: string) {
  await tx.execute(sql`
    INSERT INTO vine_planting_versions (
      id, planting_id, farm_id, land_parcel_id, area_m2, variety_code, variety_label, color,
      rootstock_code, rootstock_label, product_code, product_label, cru, planted_on, planting_campaign,
      plant_spacing_cm, row_spacing_cm, motive, production_start_override, status, valid)
    VALUES (
      ${ctx.newId()}, ${plantingId}, ${farmId}, ${a.landParcelId}, ${a.areaM2}, ${a.varietyCode}, ${a.varietyLabel}, ${a.color},
      ${a.rootstockCode}, ${a.rootstockLabel}, ${a.productCode}, ${a.productLabel}, ${a.cru}, ${a.plantedOn}::date, ${a.plantingCampaign},
      ${a.plantSpacingCm}, ${a.rowSpacingCm}, ${a.motive}, ${a.productionStartOverride}, ${a.status},
      tstzrange(${from}::timestamptz, NULL))`);
}

async function audit(tx: Tx, farmId: string, ctx: DomainCtx, entityId: string, action: string, diff: object) {
  await tx.execute(sql`
    INSERT INTO audit_log (id, farm_id, actor, origin, entity, entity_id, action, diff)
    VALUES (${ctx.newId()}, ${farmId}, ${ctx.actor}, ${ctx.origin}, 'vine_planting', ${entityId}, ${action}, ${JSON.stringify(diff)}::jsonb)`);
}

async function byId(tx: Tx, id: string, at: string): Promise<VinePlanting | null> {
  const [r] = await rows<Row>(tx, sql`${SELECT} WHERE p.id = ${id} AND v.valid @> ${at}::timestamptz`);
  return r ? toPlanting(r) : null;
}

/** Création dans une transaction déjà ouverte (import du CVI, lot VI4). */
export async function createPlantingIn(tx: Tx, farmId: string, ctx: DomainCtx, input: VinePlantingCreate): Promise<VinePlanting> {
  const id = ctx.newId();
  const from = input.validFrom ?? ctx.now;
  await tx.execute(sql`
    INSERT INTO vine_plantings (id, farm_id, cadastral_ref, order_no, source)
    VALUES (${id}, ${farmId}, ${input.cadastralRef}, ${input.orderNo}, ${input.source})`);
  const { cadastralRef: _c, orderNo: _o, source: _s, validFrom: _v, ...attrs } = input;
  await insertVersion(tx, farmId, ctx, id, attrs, from);
  await audit(tx, farmId, ctx, id, "create", { cadastralRef: input.cadastralRef, orderNo: input.orderNo, source: input.source });
  return (await byId(tx, id, from))!;
}

export function createPlanting(db: Database, farmId: string, ctx: DomainCtx, input: VinePlantingCreate): Promise<VinePlanting> {
  return withFarm(db, farmId, (tx) => createPlantingIn(tx, farmId, ctx, input));
}

/**
 * Nouvelle version datée (dans une transaction ouverte) : la version en place
 * à la date d'effet est close à cette date, la nouvelle reprend ses valeurs
 * et y applique le patch. Une date d'effet égale au début de la version en
 * place la remplace (correction le jour même), sans version vide.
 */
export async function patchPlantingIn(tx: Tx, farmId: string, ctx: DomainCtx, id: string, patch: VinePlantingPatch): Promise<VinePlanting> {
  const at = patch.at ?? ctx.now;
  const [cur] = await rows<Row>(tx, sql`${SELECT} WHERE p.id = ${id} AND v.valid @> ${at}::timestamptz FOR UPDATE OF v`);
  if (!cur) throw new NotFound("Plantation introuvable à cette date");
  const [later] = await rows<{ n: number }>(
    tx,
    sql`SELECT count(*)::int AS n FROM vine_planting_versions WHERE planting_id = ${id} AND lower(valid) > ${at}::timestamptz`,
  );
  if (later!.n > 0) throw new BadRequest("Une version plus récente existe : la date d'effet doit être après elle");
  const { at: _at, ...changes } = patch;
  const next: VinePlantingAttributes = { ...attributes(cur), ...changes };
  const changed = Object.keys(changes).filter((k) => JSON.stringify(changes[k as keyof typeof changes]) !== JSON.stringify(attributes(cur)[k as keyof VinePlantingAttributes]));
  if (!changed.length) return toPlanting(cur);
  if (new Date(cur.valid_from).getTime() === new Date(at).getTime()) {
    await tx.execute(sql`DELETE FROM vine_planting_versions WHERE id = ${cur.version_id}`);
  } else {
    await tx.execute(sql`UPDATE vine_planting_versions SET valid = tstzrange(lower(valid), ${at}::timestamptz) WHERE id = ${cur.version_id}`);
  }
  await insertVersion(tx, farmId, ctx, id, next, at);
  await tx.execute(sql`UPDATE vine_plantings SET updated_at = now() WHERE id = ${id}`);
  await audit(tx, farmId, ctx, id, "version", {
    at,
    fields: changed,
    before: Object.fromEntries(changed.map((k) => [k, attributes(cur)[k as keyof VinePlantingAttributes]])),
    after: Object.fromEntries(changed.map((k) => [k, next[k as keyof VinePlantingAttributes]])),
  });
  return (await byId(tx, id, at))!;
}

export function patchPlanting(db: Database, farmId: string, ctx: DomainCtx, id: string, patch: VinePlantingPatch): Promise<VinePlanting> {
  return withFarm(db, farmId, (tx) => patchPlantingIn(tx, farmId, ctx, id, patch));
}

/** Rattacher une plantation à une autre parcelle viticole, à une date. */
export function movePlanting(db: Database, farmId: string, ctx: DomainCtx, id: string, landParcelId: string, at?: string): Promise<VinePlanting> {
  return patchPlanting(db, farmId, ctx, id, { landParcelId, at });
}

/** Arracher une plantation, en totalité (statut) ou en partie (surface restante). */
export function grubPlanting(db: Database, farmId: string, ctx: DomainCtx, id: string, opts: { at?: string; remainingAreaM2?: number } = {}): Promise<VinePlanting> {
  if (opts.remainingAreaM2 !== undefined) {
    if (!(opts.remainingAreaM2 > 0)) throw new BadRequest("La surface restante d'un arrachage partiel doit être positive");
    return patchPlanting(db, farmId, ctx, id, { areaM2: opts.remainingAreaM2, at: opts.at });
  }
  return patchPlanting(db, farmId, ctx, id, { status: "grubbed", at: opts.at });
}

/** Résumé viticole d'une parcelle (R-PLT-1), à la campagne viticole de `at`. */
export async function parcelVineSummary(db: Database, farmId: string, landParcelId: string, at?: string): Promise<VineParcelSummary> {
  const day = at ?? new Date().toISOString();
  const campaign = vineCampaignOf(day);
  const plantings = await listPlantings(db, farmId, { at: day, landParcelId });
  const s = parcelSummary(
    plantings.map((p) => ({
      areaM2: p.areaM2,
      varietyLabel: p.varietyLabel,
      plantedOn: p.plantedOn,
      rowSpacingCm: p.rowSpacingCm,
      plantSpacingCm: p.plantSpacingCm,
      status: p.status,
      start: { campaign: p.firstProductionCampaign, rule: p.productionRule, appellation: p.appellation } satisfies ProductionStart,
    })),
    campaign,
  );
  return { landParcelId, campaign, ...s };
}
