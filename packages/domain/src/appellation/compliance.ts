import type { AppellationComplianceRule, AppellationDeadline, AppellationRuleState, ControlFinding } from "@fourmy/contracts";
import { cite, type AppellationRules, type RefSource } from "@fourmy/certification-refs";
import { evaluateMissingPlants, evaluatePlantings, evaluatePruning, type AppellationPlanting } from "./evaluate.js";

/**
 * Tableau de conformité d'une appellation sur une campagne viticole (lot
 * VI12, claudedocs/besoins_vigne.md §4.11) : l'état de chaque règle CG-n,
 * respectée, en avertissement ou non évaluable faute de saisie. Fonction
 * pure ; rien n'y bloque une saisie (V9).
 *
 * - CG-1 et CG-2 se jugent sur les plantations ; CG-3, CG-6 et CG-8 sur la
 *   campagne (taille, comptage des pieds, rendement par cru) ;
 * - les autres reprennent les constats enregistrés à la saisie de chaque
 *   intervention (`appellation_check`), avec le lien vers l'intervention.
 */

/** Intervention réalisée dans la campagne, vue par le tableau. */
export interface ComplianceIntervention {
  id: string;
  procedure: string;
  /** Vendange au vignoble (forme `harvest` de la vigne). */
  harvest: boolean;
  purposes: string[];
  /** Taille : yeux par pied saisis, sinon null. */
  budsPerPlant: number | null;
  /** Constats d'appellation enregistrés à la saisie. */
  findings: ControlFinding[];
}

export interface ComplianceInput {
  rules: AppellationRules;
  campaign: number;
  /** Jour du calcul (AAAA-MM-JJ), pour les échéances. */
  today: string;
  /** Plantations en place à la fin de la campagne (ou à ce jour). */
  plantings: AppellationPlanting[];
  /** Parcelles taillées dans la campagne (CG-3). */
  prunedParcelIds: Set<string>;
  interventions: ComplianceIntervention[];
  /** Dernier comptage des pieds de la campagne, par parcelle : part de pieds morts ou manquants (0 à 1). */
  plantCounts: { landParcelId: string; missingShare: number }[];
  /** Rendement par cru (récapitulatif de vendange) ; vide sans vendange réceptionnée. */
  yields: { cru: string | null; level: "ok" | "warning"; message: string | null; parcelIds: string[] }[];
}

export interface ComplianceResult {
  rules: AppellationComplianceRule[];
  deadlines: AppellationDeadline[];
}

/** Chauffes de distillation (procédures de la forme `distillation`). */
const HEATINGS = ["first_heating", "second_heating"];

/** Saisies qui permettent de juger une règle constatée à la saisie, et l'état sans elles. */
function evidenceOf(rules: AppellationRules): Record<string, { has: (i: ComplianceIntervention) => boolean; none: AppellationRuleState; noneNote: string }> {
  const v = rules.vineyard;
  const c = rules.cellar;
  const d = rules.distillation;
  const heating = (i: ComplianceIntervention) => HEATINGS.includes(i.procedure);
  return {
    "CG-4": { has: (i) => v.pruning.procedures.includes(i.procedure) && i.budsPerPlant !== null, none: "unknown", noneNote: "Aucune taille avec le nombre d'yeux par pied." },
    "CG-5": { has: (i) => i.harvest, none: "unknown", noneNote: "Aucune vendange saisie." },
    "CG-7": {
      has: (i) => v.weeding.chemicalProcedures.includes(i.procedure) || i.purposes.includes("herbicide"),
      none: "ok",
      noneNote: "Aucun désherbage chimique saisi.",
    },
    "CG-9": { has: (i) => [...c.pumps.procedures, ...c.presses.procedures].includes(i.procedure), none: "unknown", noneNote: "Aucune vendange ni pressurage saisi." },
    "CG-10": { has: (i) => [...c.enrichment.procedures, ...c.sulfur.procedures].includes(i.procedure), none: "ok", noneNote: "Aucun ajout d'intrant en cuve saisi." },
    "CG-11": { has: (i) => i.procedure === "first_heating", none: "unknown", noneNote: "Aucune première chauffe dans la campagne." },
    "CG-12": { has: heating, none: "unknown", noneNote: "Aucune chauffe dans la campagne." },
    "CG-13": { has: heating, none: "unknown", noneNote: "Aucune chauffe dans la campagne." },
    "CG-14": { has: (i) => i.procedure === "second_heating", none: "unknown", noneNote: "Aucune bonne chauffe dans la campagne." },
    "CG-15": { has: heating, none: "unknown", noneNote: "Aucune chauffe dans la campagne." },
    "CG-16": { has: (i) => d.ageing.procedures.includes(i.procedure), none: "unknown", noneNote: "Aucun entonnage dans la campagne." },
  };
}

/** Source d'une règle : celle de ses paramètres dans le référentiel. */
function sourceOf(rules: AppellationRules, code: string): RefSource {
  const v = rules.vineyard;
  const c = rules.cellar;
  const d = rules.distillation;
  const own = rules.catalog.find((r) => r.code === code)?.source;
  if (own) return own;
  const byCode: Record<string, RefSource> = {
    "CG-1": v.varieties.source,
    "CG-2": v.conduct.source,
    "CG-3": v.pruning.source,
    "CG-4": v.buds.source,
    "CG-5": rules.youngVines.source,
    "CG-6": v.missingPlants.source,
    "CG-7": v.weeding.source,
    "CG-9": c.pumps.source,
    "CG-10": c.enrichment.source,
    "CG-11": d.wine.source,
    "CG-12": d.deadline.source,
    "CG-13": d.still.source,
    "CG-14": d.spirit.source,
    "CG-15": d.cruChange.source,
    "CG-16": d.ageing.source,
  };
  return byCode[code] ?? rules.source;
}

const plural = (n: number, one: string, many: string) => `${n} ${n > 1 ? many : one}`;
const isAlert = (f: ControlFinding) => f.level === "warning" || f.level === "danger";

/** Jours entre deux dates AAAA-MM-JJ (b - a). */
const daysBetween = (a: string, b: string) => Math.round((Date.parse(`${b}T00:00:00Z`) - Date.parse(`${a}T00:00:00Z`)) / 86_400_000);

export function appellationCompliance(input: ComplianceInput): ComplianceResult {
  const { rules, campaign } = input;
  const prefix = `${rules.id}.`;
  const own = (f: ControlFinding) => f.ruleId.startsWith(prefix);
  const codeOf = (f: ControlFinding) => f.ruleId.slice(prefix.length);
  const plantings = input.plantings;
  const productive = plantings.filter((p) => p.landParcelId && (p.firstProductionCampaign === null || p.firstProductionCampaign <= campaign));

  const computed = new Map<string, { state: AppellationRuleState; note: string | null; findings: ControlFinding[] }>();
  const set = (code: string, findings: ControlFinding[], okNote: string | null, unknownNote: string | null) => {
    const alerts = findings.filter(isAlert);
    computed.set(code, {
      state: alerts.length ? "warning" : unknownNote !== null ? "unknown" : "ok",
      note: alerts.length ? null : (unknownNote ?? okNote),
      findings,
    });
  };

  // CG-1 et CG-2 : plantations de la ferme.
  const onPlantings = evaluatePlantings(plantings, campaign).filter(own);
  const noPlanting = plantings.length ? null : "Aucune plantation de l'appellation.";
  for (const code of ["CG-1", "CG-2"]) {
    set(code, onPlantings.filter((f) => codeOf(f) === code), plural(plantings.length, "plantation contrôlée", "plantations contrôlées") + ".", noPlanting);
  }

  // CG-3 : taille de chaque parcelle en production.
  const productiveParcels = new Set(productive.map((p) => p.landParcelId!));
  // Une plantation en production sans parcelle ne peut pas être jugée : on le dit.
  const unattached = plantings.filter((p) => !p.landParcelId && (p.firstProductionCampaign === null || p.firstProductionCampaign <= campaign)).length;
  const unattachedNote = unattached ? ` ${plural(unattached, "plantation en production n'est rattachée à aucune parcelle", "plantations en production ne sont rattachées à aucune parcelle")} : rattachez-les pour juger la taille.` : "";
  set(
    "CG-3",
    evaluatePruning(plantings, campaign, input.prunedParcelIds).filter(own),
    `${plural(productiveParcels.size, "parcelle en production taillée", "parcelles en production taillées")}.${unattachedNote}`,
    productiveParcels.size ? null : `Aucune parcelle en production dans la campagne.${unattachedNote}`,
  );

  // CG-6 : dernier comptage des pieds de chaque parcelle, contre le seuil de la densité de chaque plantation.
  const counted = input.plantCounts.filter((c) => plantings.some((p) => p.landParcelId === c.landParcelId));
  const missing = counted.flatMap((c) => plantings.filter((p) => p.landParcelId === c.landParcelId).flatMap((p) => evaluateMissingPlants(p, c.missingShare))).filter(own);
  set("CG-6", missing.filter(isAlert), `${plural(counted.length, "parcelle comptée", "parcelles comptées")}.`, counted.length ? null : "Aucun comptage des pieds dans la campagne.");

  // CG-8 : rendement par cru.
  const yieldSource = cite(sourceOf(rules, "CG-8"));
  set(
    "CG-8",
    input.yields
      .filter((y) => y.level === "warning")
      .map((y) => ({ ruleId: `${prefix}CG-8`, level: "warning" as const, message: y.message ?? `${rules.label} : rendement au-delà du maximum.`, refs: { parcelIds: y.parcelIds }, source: yieldSource })),
    `Rendement sous le maximum (${plural(input.yields.length, "cru", "crus")}).`,
    input.yields.length ? null : "Aucune vendange réceptionnée dans la campagne.",
  );

  // Règles constatées à la saisie : constats enregistrés, avec le lien vers l'intervention.
  for (const [code, e] of Object.entries(evidenceOf(rules))) {
    const seen = input.interventions.filter(e.has);
    const findings = input.interventions.flatMap((i) =>
      i.findings.filter((f) => own(f) && codeOf(f) === code && isAlert(f)).map((f) => ({ ...f, refs: { ...f.refs, interventionIds: [...new Set([...(f.refs.interventionIds ?? []), i.id])] } })),
    );
    if (findings.length || seen.length) set(code, findings, `${plural(seen.length, "saisie contrôlée", "saisies contrôlées")}.`, null);
    else computed.set(code, { state: e.none, note: e.noneNote, findings: [] });
  }

  const out: AppellationComplianceRule[] = rules.catalog.map((r) => {
    const c = computed.get(r.code) ?? { state: "unknown" as const, note: "Règle non évaluée.", findings: [] };
    return { code: r.code, label: r.label, where: r.where, ...c, source: cite(sourceOf(rules, r.code)) };
  });

  const deadlines: AppellationDeadline[] = rules.deadlines.map((d) => {
    const due = `${campaign}-${d.monthDay}`;
    return { id: d.id, label: d.label.replace("{N-1}", String(campaign - 1)), due, daysLeft: daysBetween(input.today, due), source: cite(d.source) };
  });

  return { rules: out, deadlines };
}
