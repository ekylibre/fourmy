import { sql } from "drizzle-orm";
import type { Tx } from "@fourmy/db";
import type { ImportDecisions, ImportWarning, VineMapView, VineReconciliation, VinePlantingAttributes } from "@fourmy/contracts";
import {
  areaGap,
  buildEvent,
  cviDiff,
  DEFAULT_VINE_MATCH,
  matchCadastral,
  plantingKey,
  productGroupOf,
  proposeParcelNames,
  seasonBounds,
  VINE_PRODUCT_GROUP_LABELS,
  vineCampaignOf,
  parisMidnight,
  type DomainCtx,
  type VineProductGroup,
} from "@fourmy/domain";
import type { BundleVinePlanting, ImportBundle } from "@fourmy/importers";
import { lookupCadastralParcels } from "./cadastre-cache.js";
import { createPlantingIn, patchPlantingIn } from "./vine-plantings.js";

/**
 * Import du CVI (lot VI4, claudedocs/conception_vigne.md §4.3) :
 * rapprochement des parcelles cadastrales avec celles de la ferme (aperçu),
 * puis écriture en une transaction : parcelles orphelines créées sur la forme
 * cadastrale, références cadastre, plantations (création, mise à jour datée,
 * arrachage confirmé), activités par groupe de produit et productions de la
 * campagne viticole. Rien n'est arraché sans date donnée par l'utilisateur.
 */

const rows = async <T>(tx: Pick<Tx, "execute">, q: ReturnType<typeof sql>) => (await tx.execute(q)) as unknown as T[];
const list = (ids: string[]) => `{${ids.join(",")}}`;
/** Minuit, heure de Paris, d'un jour ISO (date d'effet). */
const parisStart = (day: string) => new Date(parisMidnight(day)).toISOString();

/** Champs comparés d'un CVI à l'autre (R-CVI-6). */
const DIFF_FIELDS = [
  "areaM2",
  "varietyCode",
  "varietyLabel",
  "color",
  "rootstockCode",
  "rootstockLabel",
  "productCode",
  "productLabel",
  "cru",
  "plantedOn",
  "plantingCampaign",
  "plantSpacingCm",
  "rowSpacingCm",
  "motive",
  "status",
  "landParcelId",
] as const;

type Comparable = Pick<VinePlantingAttributes, (typeof DIFF_FIELDS)[number]> & { cadastralRef: string; orderNo: string };

interface ExistingPlanting extends Comparable {
  id: string;
  source: string;
}

interface ParcelPlan {
  idu: string;
  cadastralRef: string;
  action: "attach" | "create" | "detach";
  landParcelId: string | null;
  name: string | null;
  found: boolean;
  label: string;
}

export interface VinePlan {
  summary: VineReconciliation;
  warnings: ImportWarning[];
  parcels: ParcelPlan[];
  incoming: (Comparable & { source: BundleVinePlanting })[];
  diff: ReturnType<typeof cviDiff<Comparable>>;
  existing: Map<string, ExistingPlanting>;
  grub: Map<string, string>;
  activities: { group: VineProductGroup; name: string; activityId: string; create: boolean }[];
  /** Parcelles qui reçoivent une production de vigne, et leur groupe de produit. */
  productions: { landParcelId: string; group: VineProductGroup }[];
  campaign: number;
  farmCvi: { file: string | null; farm: string | null };
}

const label = (p: { section: string; number: string; commune: string | null }) =>
  `${p.section.replace(/^0/, "")} ${p.number.replace(/^0+/, "")}${p.commune ? ` ${p.commune}` : ""}`;

/** Le rapprochement (lecture seule) : il sert l'aperçu et, recalculé, l'écriture. */
export async function prepareVineImport(
  tx: Tx,
  farmId: string,
  bundle: ImportBundle,
  decisions: ImportDecisions,
  opts: { fetchImpl?: typeof fetch; now?: Date } = {},
): Promise<VinePlan> {
  const now = opts.now ?? new Date();
  const campaign = vineCampaignOf(now.toISOString());
  const choice = decisions.vine ?? {};
  const warnings: ImportWarning[] = [];

  // Identité (R-CVI-2) : numéro CVI du fichier et de « Ma ferme ».
  const [farm] = await rows<{ cvi: string | null }>(tx, sql`SELECT cvi FROM farms WHERE id = ${farmId}`);
  const farmCvi = { file: bundle.farm.cvi ?? null, farm: farm?.cvi ?? null };
  if (farmCvi.file && farmCvi.farm && farmCvi.file !== farmCvi.farm) {
    warnings.push(
      decisions.confirmCvi
        ? { level: "info", message: `Numéro CVI du fichier (${farmCvi.file}) différent de celui de la ferme : import confirmé.` }
        : {
            level: "blocking",
            message: `Ce CVI porte le numéro ${farmCvi.file}, la ferme a le numéro ${farmCvi.farm} : confirmez qu'il s'agit bien de votre ferme.`,
            ref: "cvi",
          },
    );
  }

  // Parcelles cadastrales : forme et contenance (cache, puis IGN).
  const byIdu = new Map<string, BundleVinePlanting[]>();
  for (const p of bundle.vinePlantings) byIdu.set(p.idu, [...(byIdu.get(p.idu) ?? []), p]);
  const refs = [...byIdu.values()].map((ps) => ps[0]!);
  const lookups = await lookupCadastralParcels(tx, refs, { fetchImpl: opts.fetchImpl, now });

  // Parcelles de la ferme recouvertes (surface commune, m²) ; surface des formes cadastrales.
  const idus = [...byIdu.keys()];
  const shapes = await rows<{ idu: string; area: number }>(
    tx,
    sql`SELECT idu, ST_Area(shape::geography)::float8 AS area FROM cadastral_parcels_cache
        WHERE idu = ANY(${list(idus)}::text[]) AND shape IS NOT NULL`,
  );
  const shapeArea = new Map(shapes.map((s) => [s.idu, s.area]));
  const overlaps = await rows<{ idu: string; land_parcel_id: string; overlap: number }>(
    tx,
    sql`SELECT c.idu, v.land_parcel_id, ST_Area(ST_Intersection(ST_MakeValid(c.shape), ST_MakeValid(v.shape))::geography)::float8 AS overlap
        FROM cadastral_parcels_cache c
        JOIN land_parcel_versions v ON upper_inf(v.valid) AND ST_Intersects(c.shape, v.shape)
        WHERE c.idu = ANY(${list(idus)}::text[]) AND c.shape IS NOT NULL`,
  );
  const parcels = await rows<{ id: string; name: string; area: number }>(
    tx,
    sql`SELECT lp.id, lp.name, v.area_m2::float8 AS area FROM land_parcels lp
        JOIN land_parcel_versions v ON v.land_parcel_id = lp.id AND upper_inf(v.valid)`,
  );
  const parcelOf = new Map(parcels.map((p) => [p.id, p]));

  const existingRows = await rows<{
    id: string;
    cadastral_ref: string;
    order_no: string;
    source: string;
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
    status: "planted" | "grubbed";
  }>(
    tx,
    sql`SELECT p.id, p.cadastral_ref, p.order_no, p.source, v.land_parcel_id, v.area_m2, v.variety_code, v.variety_label, v.color,
               v.rootstock_code, v.rootstock_label, v.product_code, v.product_label, v.cru, v.planted_on::text, v.planting_campaign,
               v.plant_spacing_cm, v.row_spacing_cm, v.motive, v.status
        FROM vine_plantings p JOIN vine_planting_versions v ON v.planting_id = p.id AND v.valid @> ${now.toISOString()}::timestamptz`,
  );
  const existing = new Map<string, ExistingPlanting>(
    existingRows.map((r) => {
      const e: ExistingPlanting = {
        id: r.id,
        source: r.source,
        cadastralRef: r.cadastral_ref,
        orderNo: r.order_no,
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
        status: r.status,
      };
      return [plantingKey(e), e];
    }),
  );
  // Réimport : sans décision, une parcelle cadastrale garde la parcelle de ses plantations existantes.
  const existingParcelOf = new Map<string, Set<string | null>>();
  for (const e of existing.values()) existingParcelOf.set(e.cadastralRef, (existingParcelOf.get(e.cadastralRef) ?? new Set()).add(e.landParcelId));

  // Rattachement de chaque parcelle cadastrale, et décisions de l'utilisateur.
  const planParcels: ParcelPlan[] = [];
  const summaryParcels: VineReconciliation["parcels"] = [];
  const counts = { sure: 0, ambiguous: 0, orphan: 0, unknown: 0 };
  for (const r of refs) {
    const ps = byIdu.get(r.idu)!;
    const cviM2 = ps.reduce((s, p) => s + p.areaM2, 0);
    const lookup = lookups.get(r.idu);
    const match = matchCadastral(
      {
        idu: r.idu,
        shapeAreaM2: shapeArea.get(r.idu) ?? null,
        cviAreaM2: cviM2,
        overlaps: overlaps.filter((o) => o.idu === r.idu).map((o) => ({ landParcelId: o.land_parcel_id, overlapM2: o.overlap })),
      },
      DEFAULT_VINE_MATCH,
    );
    counts[match.status]++;
    const decided = choice.parcels?.[r.idu];
    let action: ParcelPlan["action"] =
      decided?.action ?? (match.status === "unknown" ? "detach" : match.status === "orphan" ? "create" : "attach");
    let landParcelId = action === "attach" ? (decided?.landParcelId ?? match.proposed) : null;
    const kept = existingParcelOf.get(r.cadastralRef);
    if (!decided && kept?.size === 1) {
      const [only] = [...kept];
      if (only && parcelOf.has(only)) [action, landParcelId] = ["attach", only];
      else if (only === null) [action, landParcelId] = ["detach", null];
    }
    if (action === "attach" && (!landParcelId || !parcelOf.has(landParcelId))) action = match.status === "unknown" ? "detach" : "create";
    if (action === "create" && match.status === "unknown") action = "detach";
    if (action !== "attach") landParcelId = null;
    // Nom d'une parcelle à créer : choisi par l'utilisateur, sinon proposé plus bas (une fois toutes les actions connues).
    const name = action === "create" ? (decided?.name ?? null) : landParcelId ? parcelOf.get(landParcelId)!.name : null;
    const contenanceCvi = r.cadastralAreaM2;
    const plan: ParcelPlan = { idu: r.idu, cadastralRef: r.cadastralRef, action, landParcelId, name, found: !!lookup?.found, label: label(r) };
    planParcels.push(plan);
    summaryParcels.push({
      idu: r.idu,
      cadastralRef: r.cadastralRef,
      label: plan.label,
      locality: r.locality,
      status: match.status,
      action,
      landParcelId,
      name,
      candidates: match.candidates.map((c) => ({ landParcelId: c.landParcelId, name: parcelOf.get(c.landParcelId)?.name ?? "?", coverage: Math.round(c.coverage * 1000) / 1000 })),
      plantings: ps.length,
      areas: { cviM2: Math.round(cviM2), cadastralM2: lookup?.contenanceM2 ?? null, contenanceCviM2: contenanceCvi },
    });
    // Contenance du CVI et du cadastre actuel, à 1 % près (R-CVI-5) : la parcelle a pu être redécoupée.
    if (lookup?.found && lookup.contenanceM2 && contenanceCvi && areaGap(lookup.contenanceM2, contenanceCvi) > 0.01) {
      warnings.push({
        level: "warning",
        message: `Parcelle ${plan.label} : contenance de ${(contenanceCvi / 10_000).toFixed(4)} ha au CVI, ${(lookup.contenanceM2 / 10_000).toFixed(4)} ha au cadastre actuel.`,
        ref: r.cadastralRef,
      });
    }
    if (lookup?.error) warnings.push({ level: "warning", message: `Parcelle ${plan.label} : cadastre injoignable (${lookup.error}).`, ref: r.cadastralRef });
  }
  // Noms des parcelles à créer (R-RAP-5) : lieu-dit, puis cépage, puis numéro ; noms de la ferme évités.
  const toName = planParcels.filter((p) => p.action === "create" && !p.name);
  const proposedNames = proposeParcelNames(
    toName.map((p) => {
      const ps = byIdu.get(p.idu)!;
      const main = [...ps].sort((a, b) => b.areaM2 - a.areaM2)[0]!;
      return { key: p.idu, locality: main.locality, variety: main.varietyLabel, fallback: p.label };
    }),
    [...parcels.map((p) => p.name), ...planParcels.filter((p) => p.action === "create" && p.name).map((p) => p.name!)],
  );
  for (const p of toName) {
    p.name = proposedNames.get(p.idu)!;
    summaryParcels.find((s) => s.idu === p.idu)!.name = p.name;
  }

  if (counts.unknown) {
    warnings.push({
      level: "warning",
      message: `${counts.unknown} référence(s) cadastrale(s) inconnue(s) du cadastre (parcelle divisée ou renumérotée) : leurs plantations seront créées sans parcelle.`,
    });
  }
  if (counts.ambiguous) {
    warnings.push({ level: "warning", message: `${counts.ambiguous} parcelle(s) cadastrale(s) à rattachement ambigu : la parcelle qui la recouvre le plus est proposée, à vérifier.` });
  }

  // Plantations : création, mise à jour, inchangées, disparues (R-CVI-6).
  const planOf = new Map(planParcels.map((p) => [p.idu, p]));
  const incoming = bundle.vinePlantings.map((p) => ({
    cadastralRef: p.cadastralRef,
    orderNo: p.orderNo,
    areaM2: p.areaM2,
    varietyCode: p.varietyCode,
    varietyLabel: p.varietyLabel.slice(0, 120),
    color: p.color?.slice(0, 20) ?? null,
    rootstockCode: p.rootstockCode,
    rootstockLabel: p.rootstockLabel?.slice(0, 120) ?? null,
    productCode: p.productCode,
    productLabel: p.productLabel?.slice(0, 250) ?? null,
    cru: p.cru,
    plantedOn: p.plantedOn,
    plantingCampaign: p.plantingCampaign,
    plantSpacingCm: p.plantSpacingCm,
    rowSpacingCm: p.rowSpacingCm,
    motive: p.motive?.slice(0, 120) ?? null,
    status: "planted" as const,
    // Parcelle à créer : son identifiant n'existe qu'à l'écriture (comparaison faite alors).
    landParcelId: planOf.get(p.idu)!.landParcelId,
    source: p,
  }));
  const comparable = (x: Comparable): Comparable => Object.fromEntries(["cadastralRef", "orderNo", ...DIFF_FIELDS].map((k) => [k, x[k as keyof Comparable]])) as Comparable;
  const diff = cviDiff<Comparable>(
    [...existing.values()].filter((e) => e.status === "planted" || incoming.some((i) => plantingKey(i) === plantingKey(e))).map(comparable),
    incoming.map(comparable),
    [...DIFF_FIELDS],
  );
  const grub = new Map(Object.entries(choice.grub ?? {}));
  const missing = diff.missing.map((m) => {
    const key = plantingKey(m);
    return { key, label: `${m.cadastralRef} n° ${m.orderNo} (${m.varietyLabel})`, areaM2: m.areaM2, grubOn: grub.get(key) ?? null };
  });
  if (missing.some((m) => !m.grubOn)) {
    warnings.push({
      level: "warning",
      message: `${missing.filter((m) => !m.grubOn).length} plantation(s) de la ferme absente(s) de ce CVI : arrachées seulement si vous donnez la date d'arrachage.`,
    });
  }

  // Surfaces par parcelle de la ferme (R-RAP-3) : CVI rattaché, surface de la parcelle.
  const cviByParcel = new Map<string, number>();
  for (const i of incoming) if (i.landParcelId) cviByParcel.set(i.landParcelId, (cviByParcel.get(i.landParcelId) ?? 0) + i.areaM2);
  const landParcels = [...cviByParcel].map(([id, cviM2]) => {
    const p = parcelOf.get(id)!;
    return { landParcelId: id, name: p.name, cviM2: Math.round(cviM2), parcelM2: Math.round(p.area), gapPct: Math.round(areaGap(cviM2, p.area) * 1000) / 10 };
  });
  for (const l of landParcels) {
    if (l.gapPct > DEFAULT_VINE_MATCH.areaGapWarn * 100) {
      warnings.push({
        level: "info",
        message: `Parcelle « ${l.name} » : ${(l.cviM2 / 10_000).toFixed(2)} ha plantés au CVI pour ${(l.parcelM2 / 10_000).toFixed(2)} ha de parcelle (écart de ${l.gapPct} %).`,
        ref: l.landParcelId,
      });
    }
  }

  // Productions de la campagne viticole : parcelles rattachées ou créées qui n'en ont pas.
  const current = await rows<{ land_parcel_id: string; nature: string; activity_id: string | null }>(
    tx,
    sql`SELECT DISTINCT ON (p.land_parcel_id) p.land_parcel_id, p.nature, p.activity_id
        FROM productions p JOIN campaigns c ON c.id = p.campaign_id
        WHERE c.year = ${campaign} AND NOT p.declared ORDER BY p.land_parcel_id, (p.nature = 'vine') DESC`,
  );
  const currentOf = new Map(current.map((c) => [c.land_parcel_id, c]));
  const groupAreas = new Map<string, Map<VineProductGroup, number>>();
  // Parcelles à créer regroupées sous un même nom : une seule parcelle, donc une seule production
  // (clé : la première parcelle cadastrale du groupe).
  const firstOfName = new Map<string, string>();
  for (const p of planParcels) if (p.action === "create" && !firstOfName.has(p.name!.toLowerCase())) firstOfName.set(p.name!.toLowerCase(), p.idu);
  for (const i of incoming) {
    const plan = planOf.get(i.source.idu)!;
    const key = i.landParcelId ?? (plan.action === "create" ? `new:${firstOfName.get(plan.name!.toLowerCase())}` : null);
    if (!key) continue;
    const g = groupAreas.get(key) ?? new Map<VineProductGroup, number>();
    const group = productGroupOf(i.productLabel);
    g.set(group, (g.get(group) ?? 0) + i.areaM2);
    groupAreas.set(key, g);
  }
  const productions: VinePlan["productions"] = [];
  for (const [key, groups] of groupAreas) {
    const group = [...groups].sort((a, b) => b[1] - a[1])[0]![0];
    const cur = key.startsWith("new:") ? undefined : currentOf.get(key);
    if (cur?.nature === "vine") continue;
    if (cur) {
      warnings.push({
        level: "warning",
        message: `Parcelle « ${parcelOf.get(key)?.name ?? key} » : plantée en vigne au CVI, mais elle porte une autre culture en ${campaign} ; aucune production de vigne n'est ajoutée.`,
        ref: key,
      });
      continue;
    }
    productions.push({ landParcelId: key, group });
  }

  // Parcelles en vigne cette campagne sans plantation du CVI (parcelle redessinée, vigne arrachée ?).
  const attached = new Set(incoming.map((i) => i.landParcelId).filter((x): x is string => !!x));
  const vineWithoutCvi = current
    .filter((c) => c.nature === "vine" && !attached.has(c.land_parcel_id))
    .map((c) => ({ landParcelId: c.land_parcel_id, name: parcelOf.get(c.land_parcel_id)?.name ?? "?", areaM2: Math.round(parcelOf.get(c.land_parcel_id)?.area ?? 0) }));
  if (vineWithoutCvi.length) {
    warnings.push({
      level: "warning",
      message: `${vineWithoutCvi.length} parcelle(s) en vigne en ${campaign} sans plantation de ce CVI (${(vineWithoutCvi.reduce((s, v) => s + v.areaM2, 0) / 10_000).toFixed(2)} ha) : parcelle redessinée, vigne arrachée ou hors CVI ?`,
    });
  }

  // Activités par groupe de produit (Q10) : choix de l'utilisateur, activité du même nom, sinon
  // l'activité viticole la plus utilisée de la ferme ; à défaut, une par groupe.
  const vineActivities = await rows<{ id: string; name: string; n: number }>(
    tx,
    sql`SELECT a.id, a.name, count(p.id)::int AS n FROM activities a LEFT JOIN productions p ON p.activity_id = a.id
        WHERE a.family = 'vine_farming' GROUP BY a.id, a.name ORDER BY count(p.id) DESC, a.name`,
  );
  const activities: VinePlan["activities"] = [];
  for (const group of [...new Set(productions.map((p) => p.group))].sort()) {
    const d = choice.activities?.[group];
    const byId = d?.activityId ? vineActivities.find((a) => a.id === d.activityId) : undefined;
    const name = d?.name ?? VINE_PRODUCT_GROUP_LABELS[group];
    const planned = activities.find((a) => a.name.toLowerCase() === name.toLowerCase());
    if (planned) {
      activities.push({ ...planned, group, create: false });
      continue;
    }
    const found = byId ?? vineActivities.find((a) => a.name.toLowerCase() === name.toLowerCase()) ?? (d ? undefined : vineActivities[0]);
    activities.push(found ? { group, name: found.name, activityId: found.id, create: false } : { group, name, activityId: crypto.randomUUID(), create: true });
  }

  const summary: VineReconciliation = {
    parcels: summaryParcels,
    counts,
    landParcels,
    vineWithoutCvi,
    plantings: { create: diff.added.length, update: diff.updated.length, unchanged: diff.unchanged.length, missing },
    activities: activities.map((a) => ({ group: a.group, name: a.name, action: a.create ? "create" : "link", productions: productions.filter((p) => p.group === a.group).length })),
    campaign,
  };
  return { summary, warnings, parcels: planParcels, incoming, diff, existing, grub, activities, productions, campaign, farmCvi };
}

export interface VineImportReport {
  parcels: { created: number; attached: number; detached: number };
  cadastreRefs: number;
  plantings: { created: number; updated: number; unchanged: number; grubbed: number; missing: number };
  activities: { created: number };
  productions: { created: number };
}

/** Écriture (dans la transaction de l'import) : ordre parcelles → références → plantations → activités → productions. */
export async function applyVineImport(tx: Tx, farmId: string, ctx: DomainCtx, runId: string, bundle: ImportBundle, plan: VinePlan): Promise<VineImportReport> {
  const report: VineImportReport = {
    parcels: { created: 0, attached: 0, detached: 0 },
    cadastreRefs: 0,
    plantings: { created: 0, updated: 0, unchanged: plan.diff.unchanged.length, grubbed: 0, missing: 0 },
    activities: { created: 0 },
    productions: { created: 0 },
  };
  const link = (namespace: string, key: string, entity: string, entityId: string, created: boolean) =>
    tx.execute(sql`
      INSERT INTO import_links (farm_id, namespace, key, entity, entity_id, run_id, created)
      VALUES (${farmId}, ${namespace}, ${key.slice(0, 255)}, ${entity}, ${entityId}, ${runId}, ${created})
      ON CONFLICT (farm_id, namespace, key, entity) DO NOTHING`);

  if (plan.farmCvi.file && !plan.farmCvi.farm) await tx.execute(sql`UPDATE farms SET cvi = ${plan.farmCvi.file} WHERE id = ${farmId} AND cvi IS NULL`);
  if (bundle.farm.siret) await tx.execute(sql`UPDATE farms SET siret = ${bundle.farm.siret} WHERE id = ${farmId} AND siret IS NULL`);

  // Parcelles orphelines : créées sur la forme cadastrale. Celles qui portent le même nom
  // (regroupées par l'utilisateur) forment une seule parcelle, sur l'union de leurs formes.
  const parcelOf = new Map<string, string | null>();
  const groups = new Map<string, ParcelPlan[]>();
  for (const p of plan.parcels.filter((x) => x.action === "create")) {
    const key = p.name!.trim().toLowerCase();
    groups.set(key, [...(groups.get(key) ?? []), p]);
  }
  for (const members of groups.values()) {
    const id = ctx.newId();
    const idus = members.map((m) => m.idu);
    await tx.execute(sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${id}, ${farmId}, ${members[0]!.name})`);
    await tx.execute(sql`
      INSERT INTO land_parcel_versions (id, land_parcel_id, shape, area_m2, valid)
      SELECT ${ctx.newId()}, ${id}, g, ST_Area(g::geography), tstzrange(${ctx.now}::timestamptz, NULL)
      FROM (SELECT ST_Multi(ST_CollectionExtract(ST_MakeValid(ST_Union(ST_MakeValid(shape))), 3)) AS g
            FROM cadastral_parcels_cache WHERE idu = ANY(${list(idus)}::text[]) AND shape IS NOT NULL) u`);
    for (const m of members) {
      await link("vine.parcel", m.idu, "land_parcel", id, true);
      parcelOf.set(m.idu, id);
    }
    report.parcels.created++;
  }
  for (const p of plan.parcels.filter((x) => x.action !== "create")) {
    parcelOf.set(p.idu, p.landParcelId);
    report.parcels[p.action === "attach" ? "attached" : "detached"]++;
  }

  // Références cadastre de la parcelle (source « cvi » : gardées par le rafraîchissement IGN).
  for (const p of plan.parcels) {
    const landParcelId = parcelOf.get(p.idu);
    if (!landParcelId || !p.found) continue;
    const [commune] = bundle.vinePlantings.filter((v) => v.idu === p.idu).map((v) => v.commune);
    await tx.execute(sql`
      INSERT INTO parcel_references (id, farm_id, land_parcel_id, kind, ref, year, label, area_m2, overlap_m2, attrs, geom)
      SELECT ${ctx.newId()}, ${farmId}, ${landParcelId}, 'cadastre', c.idu, 0, ${p.label}, c.contenance_m2,
             ST_Area(ST_Intersection(ST_MakeValid(c.shape), ST_MakeValid(v.shape))::geography),
             ${JSON.stringify({ source: "cvi", runId, commune: commune ?? null, cadastralRef: p.cadastralRef })}::jsonb, c.shape
      FROM cadastral_parcels_cache c
      JOIN land_parcel_versions v ON v.land_parcel_id = ${landParcelId} AND upper_inf(v.valid)
      WHERE c.idu = ${p.idu} AND c.shape IS NOT NULL
      ON CONFLICT (land_parcel_id, kind, ref, year) DO NOTHING`);
    report.cadastreRefs++;
  }

  // Plantations.
  const incomingOf = new Map(plan.incoming.map((i) => [plantingKey(i), i]));
  const attrsOf = (i: (typeof plan.incoming)[number]): VinePlantingAttributes => ({
    landParcelId: i.landParcelId ?? (plan.parcels.find((p) => p.idu === i.source.idu)?.action === "create" ? parcelOf.get(i.source.idu)! : null),
    areaM2: i.areaM2,
    varietyCode: i.varietyCode,
    varietyLabel: i.varietyLabel,
    color: i.color,
    rootstockCode: i.rootstockCode,
    rootstockLabel: i.rootstockLabel,
    productCode: i.productCode,
    productLabel: i.productLabel,
    cru: i.cru,
    plantedOn: i.plantedOn,
    plantingCampaign: i.plantingCampaign,
    plantSpacingCm: i.plantSpacingCm,
    rowSpacingCm: i.rowSpacingCm,
    motive: i.motive,
    productionStartOverride: null,
    status: "planted",
  });
  for (const a of plan.diff.added) {
    const i = incomingOf.get(plantingKey(a))!;
    // En place depuis la plantation (l'historique se lit à toute date) ; date inconnue : depuis l'import.
    const validFrom = i.plantedOn ? parisStart(i.plantedOn) : ctx.now;
    const created = await createPlantingIn(tx, farmId, ctx, { ...attrsOf(i), cadastralRef: i.cadastralRef, orderNo: i.orderNo, source: "cvi", validFrom });
    await link("vine.planting", plantingKey(i), "vine_planting", created.id, true);
    report.plantings.created++;
  }
  for (const u of plan.diff.updated) {
    const i = incomingOf.get(plantingKey(u.after))!;
    const e = plan.existing.get(plantingKey(u.after))!;
    const next = attrsOf(i);
    const patch = Object.fromEntries(u.fields.map((f) => [f, next[f as keyof VinePlantingAttributes]]));
    await patchPlantingIn(tx, farmId, ctx, e.id, { ...patch, at: ctx.now });
    await link("vine.planting", plantingKey(i), "vine_planting", e.id, false);
    report.plantings.updated++;
  }
  for (const m of plan.diff.missing) {
    const key = plantingKey(m);
    const on = plan.grub.get(key);
    if (!on) {
      report.plantings.missing++;
      continue;
    }
    await patchPlantingIn(tx, farmId, ctx, plan.existing.get(key)!.id, { status: "grubbed", at: parisStart(on) });
    report.plantings.grubbed++;
  }

  // Activités et productions de la campagne viticole.
  for (const a of plan.activities.filter((x) => x.create)) {
    await tx.execute(sql`
      INSERT INTO activities (id, farm_id, name, family, reference, cultivation)
      VALUES (${a.activityId}, ${farmId}, ${a.name}, 'vine_farming', 'vine', 'vitis')`);
    await link("vine.activity", a.group, "activity", a.activityId, true);
    report.activities.created++;
  }
  if (plan.productions.length) {
    const [camp] = await rows<{ id: string }>(tx, sql`SELECT id FROM campaigns WHERE year = ${plan.campaign} ORDER BY created_at LIMIT 1`);
    const campaignId = camp?.id ?? ctx.newId();
    if (!camp) {
      await tx.execute(sql`
        INSERT INTO campaigns (id, farm_id, year, starts_on, stops_on)
        VALUES (${campaignId}, ${farmId}, ${plan.campaign}, make_date(${plan.campaign}, 1, 1), make_date(${plan.campaign}, 12, 31))`);
    }
    const activityOf = new Map(plan.activities.map((a) => [a.group, a.activityId]));
    const { startsOn, stopsOn } = seasonBounds(plan.campaign);
    for (const p of plan.productions) {
      const landParcelId = p.landParcelId.startsWith("new:") ? parcelOf.get(p.landParcelId.slice(4))! : p.landParcelId;
      const id = ctx.newId();
      await tx.execute(sql`
        INSERT INTO productions (id, farm_id, campaign_id, land_parcel_id, nature, cultivation, activity_id, declared, attrs, started_on, stopped_on, cycle)
        VALUES (${id}, ${farmId}, ${campaignId}, ${landParcelId}, 'vine', 'vitis', ${activityOf.get(p.group)!}, false,
                ${JSON.stringify({ source: "cvi" })}::jsonb, ${startsOn}::date, ${stopsOn}::date, 'perennial')`);
      await link("vine.production", `${plan.campaign}:${landParcelId}`, "production", id, true);
      report.productions.created++;
    }
  }

  const event = buildEvent(ctx, farmId, "vine.import.applied", { runId, campaign: plan.campaign, ...report });
  await tx.execute(sql`
    INSERT INTO outbox_events (id, farm_id, type, payload)
    VALUES (${event.id}, ${farmId}, ${event.type}, ${JSON.stringify(event)}::jsonb)`);
  return report;
}

/**
 * Carte du rapprochement d'un CVI (lot VI5) : formes cadastrales des parcelles
 * de l'aperçu, avec leur statut et l'action prévue, et parcelles actuelles de
 * la ferme. Les formes viennent du cache cadastral rempli par l'aperçu.
 */
export async function vineMap(tx: Tx, runId: string): Promise<VineMapView> {
  const [run] = await rows<{ preview: { reconciliation?: { vine?: VineReconciliation | null } | null } | null }>(
    tx,
    sql`SELECT preview FROM import_runs WHERE id = ${runId} AND format = 'cvi'`,
  );
  const vine = run?.preview?.reconciliation?.vine;
  if (!vine) return { cadastral: [], parcels: [] };
  const byIdu = new Map(vine.parcels.map((p) => [p.idu, p]));
  const shapes = await rows<{ idu: string; geometry: VineMapView["cadastral"][number]["geometry"] }>(
    tx,
    sql`SELECT idu, ST_AsGeoJSON(shape, 7)::json AS geometry FROM cadastral_parcels_cache
        WHERE idu = ANY(${list([...byIdu.keys()])}::text[]) AND shape IS NOT NULL`,
  );
  const parcels = await rows<{ id: string; name: string; geometry: VineMapView["parcels"][number]["geometry"] }>(
    tx,
    sql`SELECT lp.id, lp.name, ST_AsGeoJSON(v.shape, 7)::json AS geometry
        FROM land_parcels lp JOIN land_parcel_versions v ON v.land_parcel_id = lp.id AND v.valid @> now()
        WHERE v.shape IS NOT NULL ORDER BY lp.name`,
  );
  return {
    cadastral: shapes.map((s) => {
      const p = byIdu.get(s.idu)!;
      return { type: "Feature" as const, geometry: s.geometry, properties: { idu: s.idu, label: p.label, status: p.status, action: p.action, landParcelId: p.landParcelId } };
    }),
    parcels: parcels.map((p) => ({ type: "Feature" as const, geometry: p.geometry, properties: { id: p.id, name: p.name } })),
  };
}
