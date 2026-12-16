import type {
  ArticleKind,
  InterventionCompleteWrite,
  InterventionPlanWrite,
  ProcedureDefinition,
  TargetKind,
} from "@fourmy/contracts";
import { isCellarShape, isIrrigation } from "@fourmy/contracts";

/**
 * Règles de forme d'une intervention (docs/interventions.md §4.3). Fonction
 * pure, partagée par l'API, le web et le mobile : ce que le mobile accepte
 * hors ligne, le serveur l'acceptera. Renvoie la liste des problèmes
 * (vide = valide). À la planification, seules les incompatibilités sont
 * vérifiées ; les minimums (au moins un phyto, une période…) le sont à la
 * réalisation.
 */
export interface RuleContext {
  /** Nature de chaque article référencé (intrants, sorties). */
  articleKind: (articleId: string) => ArticleKind | undefined;
  /**
   * Historique importé d'un autre logiciel : la destination d'une récolte
   * n'y est pas connue (FR-EVO-5) ; elle n'est alors pas exigée.
   */
  allowMissingDestination?: boolean;
}

type Body = Pick<InterventionCompleteWrite, "periods" | "targets" | "inputs" | "outputs" | "purposes"> &
  Partial<Pick<InterventionPlanWrite, "procedure" | "maintenance" | "tools" | "irrigation" | "sowing" | "spraying" | "reception" | "cellar">>;

const MIN_INPUT_KIND: Partial<Record<ProcedureDefinition["shape"], ArticleKind>> = {
  treatment: "phyto",
  fertilization: "fertilizer",
  sowing: "seed",
};

/** Intrant exigé à la réalisation, dit en français correct (genre, article). */
const MIN_INPUT_MESSAGES: Partial<Record<ProcedureDefinition["shape"], string>> = {
  treatment: "Un traitement demande au moins un produit phytosanitaire.",
  fertilization: "Une fertilisation demande au moins un fertilisant.",
  sowing: "Un semis ou une plantation demande au moins une semence ou un plant.",
};

const KIND_LABELS: Record<ArticleKind, string> = {
  phyto: "produit phytosanitaire",
  fertilizer: "fertilisant",
  seed: "semence ou plant",
  harvest: "récolte",
  wine: "vin",
  must: "moût",
  spirit: "eau-de-vie",
  byproduct: "sous-produit (marc, lies…)",
  part: "pièce",
  fluid: "fluide (huile, graisse…)",
  other: "fourniture",
};

export function validateIntervention(
  procedure: ProcedureDefinition,
  body: Body,
  mode: "plan" | "complete",
  ctx: RuleContext,
): string[] {
  const errors: string[] = [];

  // Cibles : parcelles, ou matériel / bâtiment pour un entretien.
  // Chai (lot VI10) : les cibles sont les contenants de l'opération.
  const cellar = isCellarShape(procedure.shape);
  const allowedTargets: TargetKind[] = procedure.shape === "maintenance" ? ["equipment", "place", "container"] : cellar ? ["container"] : ["land_parcel"];
  for (const t of body.targets) {
    if (!allowedTargets.includes(t.kind)) {
      errors.push(
        procedure.shape === "maintenance"
          ? "Un entretien porte sur un matériel ou un bâtiment, pas sur une parcelle."
          : cellar
            ? `« ${procedure.label} » porte sur des contenants du chai.`
            : `« ${procedure.label} » porte sur des parcelles.`,
      );
      break;
    }
  }
  if (mode === "complete" && body.targets.length === 0) {
    errors.push(
      procedure.shape === "maintenance" ? "Choisissez le matériel ou le bâtiment entretenu." : cellar ? "Choisissez au moins un contenant." : "Choisissez au moins une parcelle.",
    );
  }
  if (body.cellar && !cellar) errors.push("Le bloc chai ne concerne que les opérations de chai.");

  // Intrants : natures acceptées par la procédure.
  const inputKinds = body.inputs.map((i) => ctx.articleKind(i.articleId));
  inputKinds.forEach((k, idx) => {
    if (!k) errors.push(`Intrant n° ${idx + 1} : article inconnu.`);
    else if (!procedure.inputKinds.includes(k)) errors.push(`« ${procedure.label} » n'accepte pas de ${KIND_LABELS[k]} en intrant.`);
  });
  const required = MIN_INPUT_KIND[procedure.shape];
  if (mode === "complete" && required && !inputKinds.includes(required)) {
    errors.push(MIN_INPUT_MESSAGES[procedure.shape] ?? `« ${procedure.label} » demande au moins un ${KIND_LABELS[required]}.`);
  }

  // Sorties : natures acceptées, destination à la réalisation.
  body.outputs.forEach((o, idx) => {
    const k = ctx.articleKind(o.articleId);
    if (!k) errors.push(`Sortie n° ${idx + 1} : article inconnu.`);
    else if (!procedure.outputKinds.includes(k)) errors.push(`« ${procedure.label} » ne produit pas de ${KIND_LABELS[k]}.`);
    if (mode === "complete" && !ctx.allowMissingDestination && !o.to?.placeId && !o.to?.containerId) {
      errors.push(`Sortie n° ${idx + 1} : précisez où elle est rangée (lieu ou cuve).`);
    }
  });
  // Vendange avec ticket de réception (lot VI9) : les cuves de destination tiennent lieu de sorties.
  if (mode === "complete" && procedure.shape === "harvest" && body.outputs.length === 0 && !body.reception?.destinations?.length) {
    errors.push("Une récolte demande au moins un produit récolté.");
  }

  errors.push(...validateMaintenance(procedure.shape, body, mode));

  // Irrigation : la dose d'eau nourrit le bilan hydrique du modèle de croissance.
  if (isIrrigation(procedure.code)) {
    if (mode === "complete" && !body.irrigation) errors.push("Indiquez la dose d'eau apportée (mm).");
  } else if (body.irrigation) {
    errors.push("La dose d'eau ne concerne que les irrigations.");
  }

  // Technique de semis : réservée aux semis.
  if (body.sowing && procedure.shape !== "sowing") errors.push("La technique de semis ne concerne que les semis.");
  // Volume de bouillie (#223) : réservé aux pulvérisations.
  if (body.spraying && procedure.shape !== "treatment") errors.push("Le volume de bouillie ne concerne que les pulvérisations.");

  // Motifs : réservés aux traitements.
  if (body.purposes.length > 0 && procedure.shape !== "treatment") {
    errors.push("Les motifs (herbicide, fongicide…) ne concernent que les traitements.");
  }

  // Périodes : ordonnées, sans chevauchement ; au moins une à la réalisation.
  if (mode === "complete" && body.periods.length === 0) errors.push("Au moins une période de travail.");
  const sorted = [...body.periods].sort((a, b) => a.startedAt.localeCompare(b.startedAt));
  sorted.forEach((p, idx) => {
    if (Date.parse(p.stoppedAt) <= Date.parse(p.startedAt)) errors.push(`Période n° ${idx + 1} : la fin doit suivre le début.`);
    const next = sorted[idx + 1];
    if (next && Date.parse(next.startedAt) < Date.parse(p.stoppedAt)) errors.push("Deux périodes de travail se chevauchent.");
  });

  return [...new Set(errors)];
}

/**
 * Nature d'un entretien (FR-MAT-52) : préventif dès qu'une opération du plan
 * est réalisée ou contrôlée, curatif sinon (panne, réparation).
 */
export function deriveNature(operations: readonly { result?: string }[] | undefined): "preventive" | "corrective" {
  return (operations ?? []).length > 0 ? "preventive" : "corrective";
}

/** Règles propres à l'entretien (FR-MAT-50 à 54). */
export function validateMaintenance(shape: ProcedureDefinition["shape"], body: Body, mode: "plan" | "complete"): string[] {
  const errors: string[] = [];
  const m = body.maintenance;
  const equipments = new Set(body.targets.filter((t) => t.kind === "equipment").map((t) => t.id));
  if (shape !== "maintenance") {
    if (m && (m.operations.length > 0 || m.problem || m.workshop)) errors.push("Le bloc entretien ne concerne que les interventions d'entretien.");
    if (body.targets.some((t) => t.meter)) errors.push("Un relevé de compteur se saisit sur un matériel.");
    return errors;
  }
  for (const t of body.targets) if (t.meter && t.kind !== "equipment") errors.push("Un relevé de compteur se saisit sur un matériel.");
  for (const o of m?.operations ?? []) {
    if (!equipments.has(o.equipmentId)) {
      errors.push("Une opération du plan doit viser un matériel entretenu.");
      break;
    }
  }
  for (const i of body.inputs) {
    if (i.equipmentId && !equipments.has(i.equipmentId)) {
      errors.push("Une pièce ou un fluide est rattaché à un matériel qui n'est pas entretenu.");
      break;
    }
  }
  // Sans bloc entretien (mobile d'avant le lot K, migration) : rien de plus exigé.
  const nature = m ? (m.nature ?? deriveNature(m.operations)) : null;
  if (mode === "complete" && nature === "corrective" && !m?.problem?.trim()) {
    errors.push("Une réparation (entretien curatif) demande la description du problème.");
  }
  return errors;
}

/** Début de la première période, fin de la dernière. */
export function periodBounds(periods: { startedAt: string; stoppedAt: string }[]): { startedAt: string | null; stoppedAt: string | null } {
  if (periods.length === 0) return { startedAt: null, stoppedAt: null };
  const starts = periods.map((p) => p.startedAt).sort();
  const stops = periods.map((p) => p.stoppedAt).sort();
  return { startedAt: starts[0]!, stoppedAt: stops.at(-1)! };
}

/**
 * Unité stockée : unité de l'article, suffixée « _per_hectare » pour une dose.
 * Une unité déjà rapportée à la surface (semis en `grain_per_square_meter`,
 * lot SE5) reste telle quelle.
 */
export function storedUnit(articleUnit: string, per: "total" | "hectare"): string {
  if (/_per_square_meter$/.test(articleUnit)) return articleUnit;
  return per === "hectare" ? `${articleUnit}_per_hectare` : articleUnit;
}

/** Inverse de {@link storedUnit} (lecture, migration). */
export function splitUnit(unit: string | null): { unit: string; per: "total" | "hectare" } {
  if (!unit) return { unit: "", per: "total" };
  const m = /^(.+)_per_hectare$/.exec(unit);
  return m ? { unit: m[1]!, per: "hectare" } : { unit, per: "total" };
}
