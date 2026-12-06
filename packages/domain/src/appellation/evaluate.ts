import type { ControlFinding, ControlLevel } from "@fourmy/contracts";
import { appellationOfProduct, cite, type AppellationRules } from "@fourmy/certification-refs";
import { worstControlLevel } from "../certification/report.js";
import { parisDay } from "../meter.js";

/**
 * Règles d'appellation au vignoble (lot VI7, claudedocs/conception_vigne.md
 * §3.5) : fonctions pures. Chaque règle **avertit** (V9) : aucun constat
 * n'est en `danger`, aucune saisie n'est bloquée. Seules les plantations dont
 * le produit relève d'une appellation connue sont concernées.
 */

/** Plantation vue par les règles (version en place à la date du contrôle). */
export interface AppellationPlanting {
  id: string;
  landParcelId: string | null;
  varietyLabel: string;
  areaM2: number;
  densityPerHa: number | null;
  rowSpacingCm: number | null;
  plantedOn: string | null;
  productLabel: string | null;
  /** Première campagne de production (règle déjà appliquée), null si inconnue. */
  firstProductionCampaign: number | null;
}

/** Libellé de cépage du CVI ramené à sa forme de référence (« Ugni blanc B » → « UGNI BLANC »). */
export function normalizeVariety(label: string): string {
  return label
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .toUpperCase()
    .replace(/\s+(B|N|G|RS|RG)$/, "")
    .replace(/\s+/g, " ")
    .trim();
}

const ha = (m2: number) => `${(m2 / 10_000).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} ha`;
const pct = (x: number) => `${Math.round(x * 1000) / 10} %`.replace(".", ",");

function f(rules: AppellationRules, rule: string, level: ControlLevel, message: string, source: Parameters<typeof cite>[0], extra: Partial<ControlFinding> = {}): ControlFinding {
  return { ruleId: `${rules.id}.${rule}`, level, message: `${rules.label} : ${message}`, refs: {}, source: cite(source), ...extra };
}

/** Plantations d'une appellation, regroupées par appellation. */
function byAppellation(plantings: AppellationPlanting[]): Map<AppellationRules, AppellationPlanting[]> {
  const out = new Map<AppellationRules, AppellationPlanting[]>();
  for (const p of plantings) {
    const a = appellationOfProduct(p.productLabel);
    if (!a) continue;
    out.set(a, [...(out.get(a) ?? []), p]);
  }
  return out;
}

/**
 * CG-1 et CG-2 (import du CVI, fiche de la parcelle) : cépages admis, part
 * des cépages limités dans l'encépagement de l'appellation, densité minimale
 * et écartement maximal (mesure transitoire des vignes plus anciennes).
 */
export function evaluatePlantings(plantings: AppellationPlanting[], campaign: number): ControlFinding[] {
  const out: ControlFinding[] = [];
  for (const [rules, list] of byAppellation(plantings)) {
    const v = rules.vineyard.varieties;
    const total = list.reduce((s, p) => s + p.areaM2, 0);
    const foreign = list.filter((p) => !v.allowed.includes(normalizeVariety(p.varietyLabel)));
    for (const p of foreign) {
      out.push(
        f(rules, "CG-1", "warning", `le cépage « ${p.varietyLabel} » n'est pas admis (${ha(p.areaM2)}).`, v.source, {
          refs: { parcelIds: p.landParcelId ? [p.landParcelId] : [] },
        }),
      );
    }
    for (const limit of v.limited) {
      const area = list.filter((p) => normalizeVariety(p.varietyLabel) === limit.variety).reduce((s, p) => s + p.areaM2, 0);
      if (total > 0 && area / total > limit.maxShare) {
        out.push(
          f(rules, "CG-1", "warning", `le ${limit.variety.toLowerCase()} représente ${pct(area / total)} de l'encépagement, au plus ${pct(limit.maxShare)}.`, v.source, {
            value: area / total,
            threshold: limit.maxShare,
          }),
        );
      }
    }
    const c = rules.vineyard.conduct;
    for (const p of list) {
      const problems: string[] = [];
      if (p.densityPerHa !== null && p.densityPerHa < c.minDensityPerHa) problems.push(`densité de ${Math.round(p.densityPerHa)} pieds/ha (au moins ${c.minDensityPerHa})`);
      if (p.rowSpacingCm !== null && p.rowSpacingCm > c.maxRowSpacingCm) problems.push(`écartement de ${p.rowSpacingCm / 100} m entre rangs (au plus ${c.maxRowSpacingCm / 100} m)`.replace(/\./g, ","));
      if (!problems.length) continue;
      const transitional = !!p.plantedOn && p.plantedOn < c.transitional.plantedBefore && campaign <= c.transitional.untilHarvest;
      out.push(
        transitional
          ? f(
              rules,
              "CG-2",
              "ok",
              `${problems.join(", ")} ; plantée avant le ${c.transitional.plantedBefore.split("-").reverse().join("/")}, admise jusqu'à la récolte ${c.transitional.untilHarvest} (mesure transitoire).`,
              c.transitional.source,
              { refs: { parcelIds: p.landParcelId ? [p.landParcelId] : [] } },
            )
          : f(rules, "CG-2", "warning", `${p.varietyLabel} (${ha(p.areaM2)}) : ${problems.join(", ")}.`, c.source, { refs: { parcelIds: p.landParcelId ? [p.landParcelId] : [] } }),
      );
    }
  }
  return out;
}

/** Intervention vue par les règles du vignoble. */
export interface AppellationIntervention {
  procedure: string;
  /** Campagne viticole de l'intervention. */
  campaign: number;
  options: string[];
  purposes: string[];
  /** Taille : yeux francs laissés par pied, si saisis. */
  budsPerPlant: number | null;
  /** Plantations travaillées (toutes celles des parcelles ciblées, ou la sélection). */
  plantings: AppellationPlanting[];
  /** Procédure de vendange (forme `harvest` de la vigne). */
  harvest: boolean;
}

/**
 * Constats d'une intervention au vignoble : CG-4 (charge en yeux à la
 * taille), CG-5 (vendange d'une jeune vigne), CG-7 (désherbage chimique hors
 * du rang).
 */
export function evaluateVineIntervention(i: AppellationIntervention): ControlFinding[] {
  const out: ControlFinding[] = [];
  for (const [rules, list] of byAppellation(i.plantings)) {
    const v = rules.vineyard;
    const parcelIds = (ps: AppellationPlanting[]) => [...new Set(ps.map((p) => p.landParcelId).filter((x): x is string => !!x))];
    // CG-4 : yeux par hectare = yeux par pied × densité.
    if (v.pruning.procedures.includes(i.procedure) && i.budsPerPlant !== null) {
      const over = list.filter((p) => p.densityPerHa !== null && i.budsPerPlant! * p.densityPerHa > v.buds.maxPerHa);
      if (over.length) {
        // Un seul constat : la plantation la plus dense donne la charge la plus forte.
        const perHa = Math.round(i.budsPerPlant * Math.max(...over.map((p) => p.densityPerHa!)));
        const where = over.length > 1 ? ` sur ${over.length} plantations` : "";
        out.push(
          f(rules, "CG-4", "warning", `${i.budsPerPlant} yeux par pied font jusqu'à ${perHa.toLocaleString("fr-FR")} yeux/ha${where}, au plus ${v.buds.maxPerHa.toLocaleString("fr-FR")}.`, v.buds.source, {
            value: perHa,
            threshold: v.buds.maxPerHa,
            unit: "yeux/ha",
            refs: { parcelIds: parcelIds(over) },
          }),
        );
      }
    }
    // CG-5 : une jeune vigne vendangée ne produit pas pour l'appellation.
    if (i.harvest) {
      const young = list.filter((p) => p.firstProductionCampaign !== null && p.firstProductionCampaign > i.campaign);
      if (young.length) {
        out.push(
          f(
            rules,
            "CG-5",
            "warning",
            `${young.length} jeune(s) vigne(s) vendangée(s) (${ha(young.reduce((s, p) => s + p.areaM2, 0))}), pas encore en production pour l'appellation : leur récolte en est exclue.`,
            rules.youngVines.source,
            { refs: { parcelIds: parcelIds(young) } },
          ),
        );
      }
    }
    // CG-7 : désherbage chimique, seulement sur le rang.
    const chemical = v.weeding.chemicalProcedures.includes(i.procedure) || i.purposes.includes("herbicide");
    if (chemical) {
      const zones = i.options.filter((o) => WEEDING_ZONES.includes(o));
      const forbidden = zones.filter((z) => !v.weeding.allowedZones.includes(z));
      if (forbidden.length) {
        out.push(
          f(rules, "CG-7", "warning", `désherbage chimique ${forbidden.map((z) => WEEDING_ZONE_LABELS[z]).join(", ")} interdit ; seul le rang peut être désherbé chimiquement.`, v.weeding.source, {
            refs: { parcelIds: parcelIds(list) },
          }),
        );
      } else if (!zones.length) {
        out.push(
          f(rules, "CG-7", "warning", "désherbage chimique : précisez la zone. Seul le rang peut l'être ; inter-rangs et tournières se travaillent mécaniquement.", v.weeding.source, {
            refs: { parcelIds: parcelIds(list) },
          }),
        );
      }
    }
  }
  return out;
}

/** Zones d'un désherbage (options du catalogue). */
const WEEDING_ZONE_LABELS: Record<string, string> = { under_row: "du rang", inter_row: "des inter-rangs", headland: "des tournières", total: "en plein" };
const WEEDING_ZONES = Object.keys(WEEDING_ZONE_LABELS);

/**
 * CG-3 (tableau de conformité, VI12) : parcelles portant des plantations
 * d'appellation en production sans taille enregistrée dans la campagne.
 */
export function evaluatePruning(plantings: AppellationPlanting[], campaign: number, prunedParcelIds: Set<string>): ControlFinding[] {
  const out: ControlFinding[] = [];
  for (const [rules, list] of byAppellation(plantings)) {
    const productive = list.filter((p) => p.landParcelId && (p.firstProductionCampaign === null || p.firstProductionCampaign <= campaign));
    const missing = [...new Set(productive.map((p) => p.landParcelId!))].filter((id) => !prunedParcelIds.has(id));
    if (missing.length) {
      out.push(
        f(rules, "CG-3", "warning", `${missing.length} parcelle(s) sans taille enregistrée pour la campagne ${campaign}.`, rules.vineyard.pruning.source, { refs: { parcelIds: missing } }),
      );
    }
  }
  return out;
}

/** Part de pieds morts ou manquants admise pour une densité (CG-6). */
export function maxMissingShare(rules: AppellationRules, densityPerHa: number): number {
  const band = rules.vineyard.missingPlants.bands.find((b) => b.upToDensity === null || densityPerHa <= b.upToDensity)!;
  return band.maxShare;
}

/**
 * CG-6 (comptage des pieds, VI9) : part de pieds morts ou manquants d'une
 * plantation comparée au seuil de sa densité.
 */
export function evaluateMissingPlants(p: AppellationPlanting, missingShare: number): ControlFinding[] {
  const rules = appellationOfProduct(p.productLabel);
  if (!rules || p.densityPerHa === null) return [];
  const max = maxMissingShare(rules, p.densityPerHa);
  return [
    f(
      rules,
      "CG-6",
      missingShare > max ? "warning" : "ok",
      `${pct(missingShare)} de pieds morts ou manquants (${p.varietyLabel}), au plus ${pct(max)} à ${Math.round(p.densityPerHa)} pieds/ha.`,
      rules.vineyard.missingPlants.source,
      { value: missingShare, threshold: max, refs: { parcelIds: p.landParcelId ? [p.landParcelId] : [] } },
    ),
  ];
}

/** Matériel outil d'une intervention, vu par CG-9 (fiche chai du matériel). */
export interface CellarTool {
  name: string;
  pumpKind: string | null;
  pressKind: string | null;
}

/** Ce que les règles du chai lisent d'une intervention (lot VI10b). */
export interface CellarAppellationInput {
  procedure: string;
  /** Appellations du contenu traité (par filiation) ou des plantations vendangées. */
  appellations: AppellationRules[];
  tools: CellarTool[];
  options: string[];
  /** Noms des intrants : reconnaissance du sucre ou du SO₂ quand la nature n'est pas cochée. */
  inputNames: string[];
  /** Contenu en fermentation (lots encore au stade moût) à la date de l'opération. */
  fermenting: boolean;
}

/**
 * Constats du chai : CG-9 (pompe centrifuge à palettes pour la vendange,
 * presse continue) et CG-10 (enrichissement ; SO₂ pendant les
 * fermentations). Avertissements seulement (V9).
 */
export function evaluateCellarIntervention(i: CellarAppellationInput): ControlFinding[] {
  const out: ControlFinding[] = [];
  const names = (tools: CellarTool[]) => tools.map((t) => t.name).join(", ");
  for (const rules of new Set(i.appellations)) {
    const c = rules.cellar;
    if (c.pumps.procedures.includes(i.procedure)) {
      const bad = i.tools.filter((t) => t.pumpKind && c.pumps.forbiddenKinds.includes(t.pumpKind));
      if (bad.length) out.push(f(rules, "CG-9", "warning", `pompe centrifuge à palettes (${names(bad)}) interdite pour transférer la vendange.`, c.pumps.source));
    }
    if (c.presses.procedures.includes(i.procedure)) {
      const bad = i.tools.filter((t) => t.pressKind && c.presses.forbiddenKinds.includes(t.pressKind));
      if (bad.length) out.push(f(rules, "CG-9", "warning", `pressoir continu (${names(bad)}) interdit.`, c.presses.source));
    }
    const matches = (pattern: string) => i.inputNames.filter((n) => new RegExp(pattern, "i").test(n));
    if (c.enrichment.procedures.includes(i.procedure)) {
      const byName = matches(c.enrichment.inputPattern);
      if (i.options.some((o) => c.enrichment.options.includes(o)) || byName.length) {
        out.push(f(rules, "CG-10", "warning", `enrichissement interdit${byName.length ? ` (${byName.join(", ")})` : ""}.`, c.enrichment.source));
      }
    }
    if (c.sulfur.procedures.includes(i.procedure) && i.fermenting) {
      const byName = matches(c.sulfur.inputPattern);
      if (i.options.some((o) => c.sulfur.options.includes(o)) || byName.length) {
        out.push(
          f(rules, "CG-10", "warning", `anhydride sulfureux interdit pendant les fermentations${byName.length ? ` (${byName.join(", ")})` : ""} : le contenu n'est pas encore fermenté.`, c.sulfur.source),
        );
      }
    }
  }
  return out;
}

/** Constats d'appellation d'une saisie, comme `certification_check` ; null sans constat. */
export function appellationCheck(findings: ControlFinding[], checkedAt: string): { level: ControlLevel; findings: ControlFinding[]; checkedAt: string } | null {
  if (!findings.length) return null;
  return { level: worstControlLevel(findings.map((x) => x.level)), findings, checkedAt };
}

/** Alambic outil d'une chauffe (fiche chai du matériel). */
export interface StillTool {
  name: string;
  boilerHl: number;
  chargeHl: number;
  firstHeatingOnly: boolean;
}

/** Ce que les règles de distillation lisent d'une chauffe (lot VI11). */
export interface DistillationAppellationInput {
  procedure: string;
  /** Instant de la chauffe (ISO). */
  at: string;
  appellations: AppellationRules[];
  /** Millésime distillé, le plus jeune de la charge (CG-12) ; null s'il n'est pas connu. */
  vintage: number | null;
  stills: StillTool[];
  chargeL: number;
  /** Vins chargés à la première chauffe : TAV et acidité volatile connus (CG-11). */
  wines: { name: string; abv: number | null; volatileAcidity: number | null }[];
  /** Fractions sorties : le cœur de la bonne chauffe est contrôlé (CG-14). */
  fractions: { kind: string; abv: number }[];
  /** Volume de têtes et secondes recyclées venues d'un autre cru que la charge (CG-15). */
  otherCruRecycledL: number;
}

const fr = (x: number, d = 2) => (Math.round(x * 10 ** d) / 10 ** d).toLocaleString("fr-FR");
const pctOf = (x: number) => `${fr(x * 100, 1)} %`;

/**
 * Constats d'une chauffe : CG-11 (vin à distiller), CG-12 (date limite),
 * CG-13 (alambic charentais), CG-14 (titre de l'eau-de-vie), CG-15
 * (changement de cru). Avertissements seulement (V9).
 */
export function evaluateDistillation(i: DistillationAppellationInput): ControlFinding[] {
  const out: ControlFinding[] = [];
  const day = parisDay(i.at);
  for (const rules of new Set(i.appellations)) {
    const d = rules.distillation;
    if (i.procedure === "first_heating") {
      for (const w of i.wines) {
        if (w.abv !== null && (w.abv < d.wine.minAbv || w.abv > d.wine.maxAbv))
          out.push(f(rules, "CG-11", "warning", `vin à distiller (${w.name}) à ${fr(w.abv)} % vol : de ${d.wine.minAbv} à ${d.wine.maxAbv} % vol.`, d.wine.source, { value: w.abv }));
        if (w.volatileAcidity !== null && w.volatileAcidity > d.wine.maxVolatileAcidityMeq)
          out.push(
            f(rules, "CG-11", "warning", `acidité volatile du vin (${w.name}) de ${fr(w.volatileAcidity)} meq/l : au plus ${fr(d.wine.maxVolatileAcidityMeq)} meq/l.`, d.wine.source, {
              value: w.volatileAcidity,
              threshold: d.wine.maxVolatileAcidityMeq,
            }),
          );
      }
    }
    if (i.vintage !== null) {
      const deadline = `${i.vintage + 1}-${d.deadline.monthDay}`;
      if (day > deadline) out.push(f(rules, "CG-12", "warning", `chauffe du ${day} : la distillation du millésime ${i.vintage} doit être terminée le ${deadline}.`, d.deadline.source));
    }
    for (const s of i.stills) {
      const lim = s.firstHeatingOnly ? d.still.firstHeatingOnly : d.still;
      const chargeHl = i.chargeL / 100;
      if (s.boilerHl > lim.maxBoilerHl) out.push(f(rules, "CG-13", "warning", `chaudière de ${fr(s.boilerHl)} hl (${s.name}) : au plus ${lim.maxBoilerHl} hl.`, d.still.source, { value: s.boilerHl, threshold: lim.maxBoilerHl }));
      if (chargeHl > lim.maxChargeHl * (1 + d.still.chargeTolerance))
        out.push(
          f(rules, "CG-13", "warning", `charge de ${fr(chargeHl)} hl (${s.name}) : au plus ${lim.maxChargeHl} hl par chauffe, ${pctOf(d.still.chargeTolerance)} de tolérance.`, d.still.source, {
            value: chargeHl,
            threshold: lim.maxChargeHl,
          }),
        );
      if (s.firstHeatingOnly && i.procedure === "second_heating") out.push(f(rules, "CG-13", "warning", `${s.name} ne sert qu'à la première chauffe.`, d.still.source));
    }
    if (i.procedure === "second_heating") {
      for (const x of i.fractions.filter((x) => x.kind === "hearts" && x.abv > d.spirit.maxAbv)) {
        out.push(f(rules, "CG-14", "warning", `eau-de-vie à ${fr(x.abv, 1)} % vol : au plus ${fr(d.spirit.maxAbv, 1)} % vol à la fin de la double distillation.`, d.spirit.source, { value: x.abv, threshold: d.spirit.maxAbv }));
      }
    }
    if (i.chargeL > 0 && i.otherCruRecycledL / i.chargeL > d.cruChange.maxRecycledShare + 1e-9) {
      const share = i.otherCruRecycledL / i.chargeL;
      out.push(
        f(rules, "CG-15", "warning", `têtes et secondes d'un autre cru : ${pctOf(share)} de la charge, au plus ${pctOf(d.cruChange.maxRecycledShare)}.`, d.cruChange.source, {
          value: share,
          threshold: d.cruChange.maxRecycledShare,
        }),
      );
    }
  }
  return out;
}

/** Ce que CG-16 lit d'un entonnage : contenants reçus, millésime de l'eau-de-vie. */
export interface AgeingAppellationInput {
  procedure: string;
  at: string;
  appellations: AppellationRules[];
  vintage: number | null;
  destinations: { name: string; material: string | null }[];
}

/** CG-16 : vieillissement en chêne, commencé au plus tard un mois après la fin de la campagne. */
export function evaluateAgeing(i: AgeingAppellationInput): ControlFinding[] {
  const out: ControlFinding[] = [];
  const day = parisDay(i.at);
  for (const rules of new Set(i.appellations)) {
    const a = rules.distillation.ageing;
    if (!a.procedures.includes(i.procedure)) continue;
    const bad = i.destinations.filter((c) => !c.material || !a.materials.includes(c.material));
    if (bad.length) out.push(f(rules, "CG-16", "warning", `vieillissement en chêne : ${bad.map((c) => c.name).join(", ")} ${bad.length > 1 ? "ne sont pas" : "n'est pas"} en chêne (matériau à renseigner sur le contenant).`, a.source));
    if (i.vintage !== null) {
      const [m, dd] = rules.distillation.deadline.monthDay.split("-").map(Number) as [number, number];
      const limit = new Date(Date.UTC(i.vintage + 1, m - 1 + a.monthsAfterDeadline, dd)).toISOString().slice(0, 10);
      if (day > limit) out.push(f(rules, "CG-16", "warning", `entonnage du ${day} : le vieillissement du millésime ${i.vintage} commence au plus tard le ${limit}.`, a.source));
    }
  }
  return out;
}
