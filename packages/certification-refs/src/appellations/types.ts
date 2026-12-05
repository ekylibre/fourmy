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
}
