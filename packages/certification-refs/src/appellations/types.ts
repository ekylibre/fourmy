import type { RefSource } from "../source.js";

/**
 * Règles d'une appellation viticole (claudedocs/conception_vigne.md §3.5) :
 * données recopiées du cahier des charges, chacune avec sa source. Elles
 * n'avertissent que (V9) : aucune ne bloque une saisie.
 */

/**
 * Entrée en production d'une jeune vigne (V11) : elle produit à partir de la
 * `years`-ième année qui suit l'année de plantation, si la plantation est faite
 * au plus tard le `plantedBy` (MM-JJ) ; plantée après, elle compte comme
 * plantée l'année suivante.
 */
export interface YoungVineRule {
  years: number;
  plantedBy: string;
  source: RefSource;
}

/** Seuil daté d'une règle, avec sa source. */
interface Sourced {
  source: RefSource;
}

/**
 * Conduite du vignoble (lot VI7) : encépagement (CG-1), densité et
 * écartement (CG-2), taille annuelle (CG-3), charge en yeux (CG-4), pieds
 * morts ou manquants (CG-6), désherbage (CG-7).
 */
export interface VineyardRules {
  /** Cépages admis (libellés du CVI, sans couleur ni accent, en majuscules). */
  varieties: Sourced & { allowed: string[]; limited: { variety: string; maxShare: number }[] };
  /**
   * Densité minimale et écartement maximal ; les vignes plantées avant
   * `transitional.plantedBefore` y échappent jusqu'à la récolte
   * `transitional.untilHarvest` incluse.
   */
  conduct: Sourced & { minDensityPerHa: number; maxRowSpacingCm: number; transitional: Sourced & { plantedBefore: string; untilHarvest: number } };
  /** Taille obligatoire chaque année ; procédures qui la constatent. */
  pruning: Sourced & { procedures: string[] };
  /** Yeux francs par hectare, au plus. */
  buds: Sourced & { maxPerHa: number };
  /** Part de pieds morts ou manquants admise, par tranche de densité (`upToDensity` null : au-delà). */
  missingPlants: Sourced & { bands: { upToDensity: number | null; maxShare: number }[] };
  /**
   * Désherbage chimique : interdit en plein, sur les inter-rangs et sur les
   * tournières ; seul le rang (cavaillon) peut l'être.
   */
  weeding: Sourced & { chemicalProcedures: string[]; allowedZones: string[] };
}

/**
 * Chai (lot VI10b) : matériel interdit pour la vendange (CG-9) et pratiques
 * œnologiques interdites (CG-10). Les types de matériel sont ceux de la
 * fiche chai d'un matériel ; les natures d'ajout, les options de la
 * procédure `enological_addition`.
 */
export interface CellarRules {
  /** CG-9 : pompes interdites pour transférer la vendange (type de pompe). */
  pumps: Sourced & { forbiddenKinds: string[]; procedures: string[] };
  /** CG-9 : pressoirs interdits (type de pressoir). */
  presses: Sourced & { forbiddenKinds: string[]; procedures: string[] };
  /** CG-10 : enrichissement interdit (option de l'ajout, ou intrant reconnu à son nom). */
  enrichment: Sourced & { procedures: string[]; options: string[]; inputPattern: string };
  /** CG-10 : SO₂ interdit pendant les fermentations (contenu encore au stade moût). */
  sulfur: Sourced & { procedures: string[]; options: string[]; inputPattern: string };
}

/**
 * Distillation et vieillissement (lot VI11) : vin à distiller (CG-11), date
 * limite (CG-12), alambic (CG-13), titre de l'eau-de-vie (CG-14),
 * changement de cru (CG-15), vieillissement en chêne (CG-16), compte d'âge.
 * Dates en « MM-JJ » de l'année qui suit la vendange.
 */
export interface DistillationRules {
  /** CG-11 : TAV du vin distillé et acidité volatile au plus. */
  wine: Sourced & { minAbv: number; maxAbv: number; maxVolatileAcidityMeq: number };
  /** CG-12 : distillation terminée au plus tard ce jour de l'année N+1 (« 03-31 »). */
  deadline: Sourced & { monthDay: string };
  /**
   * CG-13 : alambic charentais. Chaudière et charge par chauffe au plus (hl),
   * avec une tolérance sur la charge ; limites plus hautes si la chaudière
   * ne sert qu'à la première chauffe.
   */
  still: Sourced & {
    maxBoilerHl: number;
    maxChargeHl: number;
    chargeTolerance: number;
    firstHeatingOnly: { maxBoilerHl: number; maxChargeHl: number };
  };
  /** CG-14 : titre de l'eau-de-vie au plus à la fin de la double distillation (% vol à 20 °C). */
  spirit: Sourced & { maxAbv: number };
  /** CG-15 : têtes et secondes d'un autre cru réincorporées, part de la charge au plus. */
  cruChange: Sourced & { maxRecycledShare: number };
  /**
   * CG-16 : vieillissement en chêne, commencé au plus tard `monthsAfterDeadline`
   * mois après la fin de la campagne de distillation (la date limite).
   */
  ageing: Sourced & { materials: string[]; monthsAfterDeadline: number; procedures: string[] };
  /**
   * Compte d'âge : 00 jusqu'à la veille de `changeOn` de l'année N+1, puis 0,
   * et un compte de plus chaque `changeOn`. Règle à valider avec la ferme (Q2).
   */
  ageAccount: Sourced & { changeOn: string };
}

/** Une règle du cahier des charges, telle que le tableau de conformité la présente (lot VI12). */
export interface AppellationRuleInfo {
  /** « CG-1 ». */
  code: string;
  label: string;
  /** Où l'avertissement apparaît. */
  where: string;
  /** Source propre, pour une règle sans paramètres dans ce référentiel (CG-8). */
  source?: RefSource;
}

/**
 * Échéance déclarative rappelée par le tableau de conformité (lot VI12) : jour
 * « MM-JJ » de l'année N de la campagne viticole N. Dans le libellé, `{N-1}`
 * devient l'année de la récolte précédente.
 */
export interface AppellationDeadlineRule {
  id: string;
  label: string;
  monthDay: string;
  source: RefSource;
}

export interface AppellationRules {
  /** Identifiant stable (« cognac »). */
  id: string;
  label: string;
  source: RefSource;
  /**
   * Motif (insensible à la casse) reconnu dans le libellé produit du CVI.
   * Le code produit des Douanes n'est pas publié en table ouverte : le
   * libellé est la seule clé fiable.
   */
  productPattern: string;
  youngVines: YoungVineRule;
  vineyard: VineyardRules;
  cellar: CellarRules;
  distillation: DistillationRules;
  /** Règles dans l'ordre du cahier des charges (CG-1 à CG-16). */
  catalog: AppellationRuleInfo[];
  deadlines: AppellationDeadlineRule[];
}
