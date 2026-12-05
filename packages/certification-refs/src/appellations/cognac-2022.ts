import type { RefSource } from "../source.js";
import type { AppellationRules } from "./types.js";

/**
 * Cahier des charges de l'AOC « Cognac », « Eau-de-vie de Cognac » ou
 * « Eau-de-vie des Charentes » (claudedocs/besoins_vigne.md §4.11). Lot VI1 :
 * entrée en production des jeunes vignes (CG-5) ; les autres règles arrivent
 * avec les lots VI7 et VI12.
 */
const CDC: RefSource = {
  text: "Cahier des charges de l'AOC « Cognac » ou « Eau-de-vie de Cognac » ou « Eau-de-vie des Charentes »",
  version: "homologué par l'arrêté du 10 octobre 2022, JORF du 16 octobre 2022 (NOR AGRT2226500A)",
  at: "",
};

export const COGNAC_2022: AppellationRules = {
  id: "cognac",
  label: "Cognac",
  source: CDC,
  // « Vin destiné à l'élaboration de Cognac… », « … EDV de Cognac ou EDV des
  // Charentes » ; pas « Pineau des Charentes », qui a son propre cahier des charges.
  productPattern: "cognac|\\bedv\\b|eaux?-de-vie",
  youngVines: {
    years: 2,
    plantedBy: "07-31",
    source: { ...CDC, at: "Partie I, chapitre D, 2° e) Entrée en production des jeunes vignes" },
  },
};

/** Appellations connues, dans l'ordre où l'on cherche le libellé produit. */
export const APPELLATIONS: AppellationRules[] = [COGNAC_2022];

/** Appellation d'un libellé produit du CVI, ou null. */
export function appellationOfProduct(productLabel: string | null | undefined): AppellationRules | null {
  if (!productLabel) return null;
  return APPELLATIONS.find((a) => new RegExp(a.productPattern, "i").test(productLabel)) ?? null;
}
