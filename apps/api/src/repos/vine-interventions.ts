import { sql } from "drizzle-orm";
import { withFarm, type Database, type Tx } from "@fourmy/db";
import { getProcedure, isPruning, type CertificationCheck, type InterventionTarget, type VinePlanting } from "@fourmy/contracts";
import { appellationCheck, evaluateVineIntervention, vineCampaignOf, type AppellationPlanting } from "@fourmy/domain";
import { BadRequest } from "../routes/helpers.js";
import { plantingsAt } from "./vine-plantings.js";

/**
 * Interventions au vignoble (lot VI7, claudedocs/conception_vigne.md §5) :
 * options métier de la procédure, yeux francs à la taille, intervention
 * restreinte à certaines plantations, constats des règles d'appellation.
 */

/** Ce que la vigne lit d'une saisie d'intervention. */
export interface VineBody {
  targets: InterventionTarget[];
  periods: { startedAt: string }[];
  plannedAt?: string | null;
  purposes: string[];
  options?: string[];
  vine?: { budsPerPlant?: number | null } | null;
}

/** Instant de référence d'une saisie : début de la première période, date prévue, sinon maintenant. */
const atOf = (body: VineBody) => body.periods[0]?.startedAt ?? body.plannedAt ?? new Date().toISOString();

/**
 * Cibles restreintes à des plantations (R-INT-3) : chaque plantation doit
 * être en place sur la parcelle ciblée à la date de l'intervention ; la
 * surface travaillée devient la somme de leurs surfaces.
 */
export async function resolvePlantingTargets(tx: Tx, body: VineBody): Promise<void> {
  const at = atOf(body);
  for (const t of body.targets) {
    if (!t.plantingIds?.length) continue;
    if (t.kind !== "land_parcel") throw new BadRequest("Seule une parcelle peut être restreinte à des plantations.");
    const ids = [...new Set(t.plantingIds)];
    const found = (await tx.execute(sql`
      SELECT v.planting_id::text AS id, v.area_m2::float8 AS area_m2 FROM vine_planting_versions v
      WHERE v.planting_id IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})
        AND v.valid @> ${at}::timestamptz AND v.land_parcel_id = ${t.id} AND v.status = 'planted'`)) as unknown as { id: string; area_m2: number }[];
    if (found.length !== ids.length) throw new BadRequest("Plantation absente de la parcelle ciblée à la date de l'intervention.");
    t.plantingIds = ids;
    t.workedAreaM2 = Math.round(found.reduce((s, r) => s + r.area_m2, 0));
  }
}

/** Options et données vigne : contrôlées par le catalogue, puis enregistrées. */
export async function writeVine(tx: Tx, interventionId: string, procedure: string, body: VineBody): Promise<void> {
  const def = getProcedure(procedure);
  // Options liées à un motif (zone d'un herbicide) : ignorées sans ce motif.
  const applicable = !def.optionsWhenPurpose || body.purposes.includes(def.optionsWhenPurpose);
  const options = applicable ? [...new Set(body.options ?? [])] : [];
  const known = new Set(def.options.map((o) => o.value));
  const unknown = options.filter((o) => !known.has(o));
  if (unknown.length) throw new BadRequest(`Option inconnue pour « ${def.label} » : ${unknown.join(", ")}.`);
  const buds = body.vine?.budsPerPlant ?? null;
  if (buds !== null && !isPruning(procedure)) throw new BadRequest("Le nombre d'yeux par pied ne se saisit qu'à la taille.");
  await tx.execute(sql`
    UPDATE interventions SET options = ${sql`ARRAY[${sql.join(options.map((o) => sql`${o}`), sql`, `)}]::text[]`},
      vine = ${buds !== null ? JSON.stringify({ budsPerPlant: buds }) : null}::jsonb
    WHERE id = ${interventionId}`);
}

const toAppellation = (p: VinePlanting): AppellationPlanting => ({
  id: p.id,
  landParcelId: p.landParcelId,
  varietyLabel: p.varietyLabel,
  areaM2: p.areaM2,
  densityPerHa: p.densityPerHa,
  rowSpacingCm: p.rowSpacingCm,
  plantedOn: p.plantedOn,
  productLabel: p.productLabel,
  firstProductionCampaign: p.firstProductionCampaign,
});

/**
 * Constats d'appellation d'une saisie (CG-4, CG-5, CG-7) sur les plantations
 * travaillées : toutes celles des parcelles ciblées, ou la sélection. `null`
 * sans plantation d'appellation ni constat.
 */
export async function checkAppellation(tx: Tx, procedure: string, body: VineBody): Promise<CertificationCheck | null> {
  const def = getProcedure(procedure);
  const parcels = body.targets.filter((t) => t.kind === "land_parcel");
  if (!parcels.length) return null;
  const at = atOf(body);
  const plantings: AppellationPlanting[] = [];
  for (const t of parcels) {
    const list = (await plantingsAt(tx, at, t.id)).filter((p) => p.status === "planted" && (!t.plantingIds?.length || t.plantingIds.includes(p.id)));
    plantings.push(...list.map(toAppellation));
  }
  if (!plantings.length) return null;
  const applicable = !def.optionsWhenPurpose || body.purposes.includes(def.optionsWhenPurpose);
  const findings = evaluateVineIntervention({
    procedure,
    campaign: vineCampaignOf(at),
    options: applicable ? (body.options ?? []) : [],
    purposes: body.purposes,
    budsPerPlant: body.vine?.budsPerPlant ?? null,
    plantings,
    harvest: def.shape === "harvest" && def.category === "vine",
  });
  return appellationCheck(findings, new Date().toISOString());
}

/** Enregistre les constats avec l'intervention ; ils n'empêchent jamais l'enregistrement (V9). */
export async function recordAppellationCheck(tx: Tx, interventionId: string, procedure: string, body: VineBody): Promise<void> {
  const check = await checkAppellation(tx, procedure, body);
  await tx.execute(sql`UPDATE interventions SET appellation_check = ${check ? JSON.stringify(check) : null}::jsonb WHERE id = ${interventionId}`);
}

/** Constats d'appellation d'un brouillon (formulaire), sans écriture. */
export function checkAppellationFor(db: Database, farmId: string, procedure: string, body: VineBody): Promise<CertificationCheck | null> {
  return withFarm(db, farmId, (tx) => checkAppellation(tx, procedure, { ...body, targets: body.targets.map((t) => ({ ...t })) }));
}
