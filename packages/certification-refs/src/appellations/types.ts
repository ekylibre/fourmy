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
}
