import { sql } from "drizzle-orm";
import { withFarm, type Database, type Tx } from "@fourmy/db";
import { appellationOfProduct, type AppellationRules } from "@fourmy/certification-refs";
import { cellarOperationOf, getProcedure, isCellarShape, isPruning, type CellarOperationWrite, type CertificationCheck, type ControlFinding, type InterventionTarget, type VinePlanting } from "@fourmy/contracts";
import {
  appellationCheck,
  evaluateAgeing,
  evaluateCellarIntervention,
  evaluateDistillation,
  evaluateVineIntervention,
  vineCampaignOf,
  type AppellationPlanting,
  type CellarTool,
  type ContentLot,
  type StillTool,
} from "@fourmy/domain";
import { BadRequest } from "../routes/helpers.js";
import { containersOf, contentsAt } from "./cellar-operations.js";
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
  /** Matériels outils (CG-9) : en saisie libre ou par attelage. */
  tools?: { equipmentId: string }[];
  crews?: { tools: { equipmentId: string }[] }[];
  /** Intrants (CG-10 : sucre, SO₂ reconnus à leur nom). */
  inputs?: { articleId: string }[];
  cellar?: CellarOperationWrite | null;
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

export const toAppellation = (p: VinePlanting): AppellationPlanting => ({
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
 * Constats d'appellation d'une saisie (CG-4, CG-5, CG-7, CG-9 à la vendange)
 * sur les plantations travaillées : toutes celles des parcelles ciblées, ou
 * la sélection ; au chai, CG-9 et CG-10 sur le contenu des contenants.
 * `null` sans appellation ni constat.
 */
export async function checkAppellation(tx: Tx, procedure: string, body: VineBody): Promise<CertificationCheck | null> {
  const def = getProcedure(procedure);
  if (isCellarShape(def.shape)) return appellationCheck(await cellarFindings(tx, procedure, body), new Date().toISOString());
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
  // CG-9 à la vendange : pompe de transfert, selon l'appellation des plantations vendangées.
  if (def.shape === "harvest" && def.category === "vine") {
    const appellations = plantings.map((p) => appellationOfProduct(p.productLabel)).filter((a): a is AppellationRules => !!a);
    if (appellations.length) findings.push(...evaluateCellarIntervention({ procedure, appellations, tools: await cellarTools(tx, body), options: [], inputNames: [], fermenting: false }));
  }
  return appellationCheck(findings, new Date().toISOString());
}

/** Matériels outils de la saisie et leur type de chai (pompe, pressoir). */
async function cellarTools(tx: Tx, body: VineBody): Promise<CellarTool[]> {
  const ids = [...new Set([...(body.tools ?? []), ...(body.crews ?? []).flatMap((c) => c.tools)].map((t) => t.equipmentId))];
  if (!ids.length) return [];
  const r = (await tx.execute(sql`
    SELECT name, cellar->'pump'->>'kind' AS pump, cellar->'press'->>'kind' AS press FROM equipments
    WHERE id IN (${sql.join(ids.map((id) => sql`${id}`), sql`, `)})`)) as unknown as { name: string; pump: string | null; press: string | null }[];
  return r.map((e) => ({ name: e.name, pumpKind: e.pump, pressKind: e.press }));
}

const ids = (xs: string[]) => sql.join(xs.map((id) => sql`${id}`), sql`, `);

/** Alambics outils de la saisie (fiche chai du matériel). */
async function stillTools(tx: Tx, body: VineBody): Promise<StillTool[]> {
  const list = [...new Set([...(body.tools ?? []), ...(body.crews ?? []).flatMap((c) => c.tools)].map((t) => t.equipmentId))];
  if (!list.length) return [];
  const r = (await tx.execute(sql`
    SELECT name, cellar->'still' AS still FROM equipments WHERE id IN (${ids(list)}) AND cellar ? 'still' AND jsonb_typeof(cellar->'still') = 'object'`)) as unknown as {
    name: string;
    still: { boilerHl: number; chargeHl: number; firstHeatingOnly?: boolean };
  }[];
  return r.map((e) => ({ name: e.name, boilerHl: e.still.boilerHl, chargeHl: e.still.chargeHl, firstHeatingOnly: !!e.still.firstHeatingOnly }));
}

/** Origine viticole de chaque lot (filiation jusqu'aux lots de vendange) : produits et crus des plantations. */
async function lotOrigins(tx: Tx, lotIds: string[]): Promise<Map<string, { labels: Set<string>; crus: Set<string> }>> {
  const out = new Map(lotIds.map((id) => [id, { labels: new Set<string>(), crus: new Set<string>() }]));
  if (!lotIds.length) return out;
  const list = sql.join(lotIds.map((id) => sql`${id}::uuid`), sql`, `);
  const r = (await tx.execute(sql`
    WITH RECURSIVE up(start, id) AS (
      SELECT x, x FROM unnest(ARRAY[${list}]) x
      UNION SELECT up.start, l.parent_lot_id FROM lot_lineage l JOIN up ON l.child_lot_id = up.id)
    SELECT DISTINCT up.start::text AS start, v.product_label, v.cru FROM up
      JOIN lots lo ON lo.id = up.id
      CROSS JOIN LATERAL jsonb_array_elements(coalesce(lo.attrs->'origins', '[]'::jsonb)) o
      JOIN LATERAL (SELECT product_label, cru FROM vine_planting_versions
                    WHERE planting_id::text = o->>'plantingId' ORDER BY lower(valid) DESC LIMIT 1) v ON true`)) as unknown as {
    start: string;
    product_label: string | null;
    cru: string | null;
  }[];
  for (const x of r) {
    const o = out.get(x.start)!;
    if (x.product_label) o.labels.add(x.product_label);
    if (x.cru) o.crus.add(x.cru);
  }
  return out;
}

/** Stade et millésime des lots. */
async function lotAttrs(tx: Tx, lotIds: string[]): Promise<Map<string, { stage: string | null; vintage: number | null }>> {
  if (!lotIds.length) return new Map();
  const r = (await tx.execute(sql`SELECT id::text AS id, attrs->>'stage' AS stage, attrs->>'vintage' AS vintage FROM lots WHERE id IN (${ids(lotIds)})`)) as unknown as {
    id: string;
    stage: string | null;
    vintage: string | null;
  }[];
  return new Map(r.map((l) => [l.id, { stage: l.stage, vintage: l.vintage && /^\d+$/.test(l.vintage) ? Number(l.vintage) : null }]));
}

const youngest = (vs: (number | null | undefined)[]) => {
  const known = vs.filter((v): v is number => typeof v === "number");
  return known.length ? Math.max(...known) : null;
};

/**
 * Constats du chai : l'appellation est celle des lots de vendange dont
 * descend le contenu des contenants de l'opération (filiation).
 * - CG-9 et CG-10 (lot VI10b) : le contenu est « en fermentation » s'il
 *   porte un lot encore au stade moût ;
 * - chauffe (lot VI11) : CG-11 à CG-15, sur la charge ;
 * - entonnage : CG-16, sur les contenants reçus.
 */
async function cellarFindings(tx: Tx, procedure: string, body: VineBody): Promise<ControlFinding[]> {
  const c = body.cellar;
  if (!c) return [];
  const at = c.at ?? atOf(body);
  const containerIds = containersOf(c);
  if (!containerIds.length) return [];
  const contents = await contentsAt(tx, containerIds, at);
  const lotIds = [...new Set([...contents.values()].flat().map((l) => l.lotId))];
  if (!lotIds.length) return [];
  const origins = await lotOrigins(tx, lotIds);
  const appellations = [...new Set([...origins.values()].flatMap((o) => [...o.labels]))]
    .map((l) => appellationOfProduct(l))
    .filter((a): a is AppellationRules => !!a);
  if (!appellations.length) return [];
  const op = cellarOperationOf(procedure);
  const sources = c.sources ?? [];
  const sourceLots = (id: string): ContentLot[] => contents.get(id) ?? [];

  if (op === "distill") {
    const attrs = await lotAttrs(tx, lotIds);
    const names = new Map(
      ((await tx.execute(sql`SELECT id::text AS id, name FROM containers WHERE id IN (${ids(sources.map((s) => s.containerId))})`)) as unknown as { id: string; name: string }[]).map((x) => [
        x.id,
        x.name,
      ]),
    );
    // Volume pris à chaque lot de la charge (au prorata du contenu).
    const taken: { lotId: string; volumeL: number }[] = [];
    let chargeL = 0;
    for (const s of sources) {
      const lots = sourceLots(s.containerId);
      const total = lots.reduce((a, l) => a + l.volumeL, 0);
      const take = Math.min(s.volumeL ?? total, total);
      chargeL += take;
      for (const l of lots) if (total > 0) taken.push({ lotId: l.lotId, volumeL: (take * l.volumeL) / total });
    }
    const isFraction = (lotId: string) => attrs.get(lotId)?.stage === "fraction";
    const mainCrus = new Set(taken.filter((t) => !isFraction(t.lotId)).flatMap((t) => [...(origins.get(t.lotId)?.crus ?? [])]));
    const otherCruRecycledL = mainCrus.size
      ? taken.filter((t) => isFraction(t.lotId) && ![...(origins.get(t.lotId)?.crus ?? [])].some((x) => mainCrus.has(x))).reduce((a, t) => a + t.volumeL, 0)
      : 0;
    // Vins de la charge : TAV saisi, sinon la dernière analyse du contenant ; acidité volatile de l'analyse.
    const wines: { name: string; abv: number | null; volatileAcidity: number | null }[] = [];
    if (procedure === "first_heating") {
      for (const s of sources) {
        if (!sourceLots(s.containerId).some((l) => attrs.get(l.lotId)?.stage === "wine")) continue;
        const [a] = (await tx.execute(sql`
          SELECT ("values"->>'abv')::float8 AS abv, ("values"->>'volatile_acidity')::float8 AS va FROM cellar_analyses
          WHERE container_id = ${s.containerId} AND sampled_at <= ${at}::timestamptz AND ("values" ? 'abv' OR "values" ? 'volatile_acidity')
          ORDER BY sampled_at DESC LIMIT 1`)) as unknown as { abv: number | null; va: number | null }[];
        wines.push({ name: names.get(s.containerId) ?? "Cuve", abv: s.abv ?? a?.abv ?? null, volatileAcidity: a?.va ?? null });
      }
    }
    return evaluateDistillation({
      procedure,
      at,
      appellations,
      vintage: youngest(taken.map((t) => attrs.get(t.lotId)?.vintage)),
      stills: await stillTools(tx, body),
      chargeL,
      wines,
      fractions: (c.fractions ?? []).map((f) => ({ kind: f.kind, abv: f.abv })),
      otherCruRecycledL,
    });
  }

  if (appellations.some((a) => a.distillation.ageing.procedures.includes(procedure))) {
    const attrs = await lotAttrs(tx, lotIds);
    const dest = (c.destinations ?? []).map((d) => d.containerId);
    const materials = dest.length
      ? ((await tx.execute(sql`
          SELECT c.name, v.material FROM containers c LEFT JOIN container_versions v ON v.container_id = c.id AND v.valid @> ${at}::timestamptz
          WHERE c.id IN (${ids(dest)})`)) as unknown as { name: string; material: string | null }[])
      : [];
    return evaluateAgeing({
      procedure,
      at,
      appellations,
      vintage: youngest(sources.flatMap((s) => sourceLots(s.containerId).map((l) => attrs.get(l.lotId)?.vintage))),
      destinations: materials,
    });
  }

  // Contenu traité (ajout, fermentation) : contenants sans mouvement et sources.
  const treated = [...new Set([...(c.containers ?? []), ...sources.map((s) => s.containerId)])];
  const treatedLots = [...new Set(treated.flatMap((id) => sourceLots(id).map((l) => l.lotId)))];
  const fermenting = treatedLots.length
    ? ((await tx.execute(sql`SELECT 1 FROM lots WHERE id IN (${ids(treatedLots)}) AND attrs->>'stage' = 'must' LIMIT 1`)) as unknown[]).length > 0
    : false;
  const articleIds = [...new Set((body.inputs ?? []).map((i) => i.articleId))];
  const inputNames = articleIds.length ? ((await tx.execute(sql`SELECT name FROM articles WHERE id IN (${ids(articleIds)})`)) as unknown as { name: string }[]).map((a) => a.name) : [];
  const def = getProcedure(procedure);
  const known = new Set(def.options.map((o) => o.value));
  return evaluateCellarIntervention({
    procedure,
    appellations,
    tools: await cellarTools(tx, body),
    options: (body.options ?? []).filter((o) => known.has(o)),
    inputNames,
    fermenting,
  });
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
