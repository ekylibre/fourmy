import type { RefSource } from "../source.js";
import type { AppellationRules } from "./types.js";

/**
 * Cahier des charges de l'AOC « Cognac », « Eau-de-vie de Cognac » ou
 * « Eau-de-vie des Charentes » (claudedocs/besoins_vigne.md §4.11). Lot VI1 :
 * entrée en production des jeunes vignes (CG-5). Lot VI7 : conduite du
 * vignoble (CG-1 à CG-4, CG-6, CG-7). Lot VI10b : chai (CG-9, CG-10).
 * Lot VI11 : distillation et vieillissement (CG-11 à CG-16), compte d'âge.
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
  vineyard: {
    varieties: {
      allowed: ["COLOMBARD", "FOLLE BLANCHE", "MONTILS", "SEMILLON", "UGNI BLANC", "FOLIGNAN"],
      limited: [{ variety: "FOLIGNAN", maxShare: 0.1 }],
      source: { ...CDC, at: "Partie I, chapitre D, 1° Encépagement" },
    },
    conduct: {
      minDensityPerHa: 2200,
      maxRowSpacingCm: 350,
      source: { ...CDC, at: "Partie I, chapitre D, 2° a) Densité de plantation et b) Écartement" },
      transitional: {
        plantedBefore: "2009-09-21",
        untilHarvest: 2040,
        source: { ...CDC, at: "Partie I, chapitre D, 11° a) Mesures transitoires, mode de conduite du vignoble" },
      },
    },
    pruning: {
      procedures: ["vine_pruning", "vine_pre_pruning"],
      source: { ...CDC, at: "Partie I, chapitre D, 2° c) Type de taille" },
    },
    buds: { maxPerHa: 80_000, source: { ...CDC, at: "Partie I, chapitre D, 2° d) Nombre d'yeux par hectare" } },
    missingPlants: {
      bands: [
        { upToDensity: 2500, maxShare: 0.2 },
        { upToDensity: 2900, maxShare: 0.25 },
        { upToDensity: null, maxShare: 0.35 },
      ],
      source: { ...CDC, at: "Partie I, chapitre D, 2° f) Pieds morts ou manquants" },
    },
    weeding: {
      chemicalProcedures: ["vine_chemical_weeding"],
      allowedZones: ["under_row"],
      source: { ...CDC, at: "Partie I, chapitre D, 2° g) Mesures agro-environnementales" },
    },
  },
  cellar: {
    pumps: {
      forbiddenKinds: ["centrifugal_vane"],
      // Transfert de la vendange : réception (vendange) et pressurage.
      procedures: ["grape_pressing", "manual_vine_harvest", "mecanical_vine_harvest"],
      source: { ...CDC, at: "Partie I, chapitre IX, 1° a) Réception et pressurage" },
    },
    presses: {
      forbiddenKinds: ["continuous"],
      procedures: ["grape_pressing"],
      source: { ...CDC, at: "Partie I, chapitre IX, 1° a) Réception et pressurage" },
    },
    enrichment: {
      procedures: ["enological_addition"],
      options: ["enrichment"],
      inputPattern: "sucre|saccharose|chaptal|\\bmcr\\b|mo[uû]t concentr",
      source: { ...CDC, at: "Partie I, chapitre IX, 1° b) Pratiques œnologiques" },
    },
    sulfur: {
      procedures: ["enological_addition"],
      options: ["sulfiting"],
      inputPattern: "so2|so₂|sulfit|sulfureux|bisulfite",
      source: { ...CDC, at: "Partie I, chapitre IX, 1° b) Pratiques œnologiques" },
    },
  },
  distillation: {
    wine: { minAbv: 7, maxAbv: 12, maxVolatileAcidityMeq: 12.25, source: { ...CDC, at: "Partie I, chapitre IX, 1° b) Pratiques œnologiques, vins mis en œuvre" } },
    deadline: { monthDay: "03-31", source: { ...CDC, at: "Partie I, chapitre IX, 2° a) Distillation" } },
    still: {
      maxBoilerHl: 30,
      maxChargeHl: 25,
      chargeTolerance: 0.05,
      firstHeatingOnly: { maxBoilerHl: 140, maxChargeHl: 120 },
      source: { ...CDC, at: "Partie I, chapitre IX, 2° a) Distillation, alambic charentais" },
    },
    spirit: { maxAbv: 73.7, source: { ...CDC, at: "Partie I, chapitre IX, 2° a) Distillation" } },
    cruChange: { maxRecycledShare: 0.08, source: { ...CDC, at: "Partie I, chapitre IX, 2° a) Distillation, changement de cru" } },
    ageing: {
      materials: ["oak"],
      monthsAfterDeadline: 1,
      procedures: ["spirit_casking"],
      source: { ...CDC, at: "Partie I, chapitre IX, 2° b) Élevage" },
    },
    ageAccount: { changeOn: "04-01", source: { ...CDC, at: "Partie I, chapitre IX, 2° b) Élevage, comptes d'âge" } },
  },
};

/** Appellations connues, dans l'ordre où l'on cherche le libellé produit. */
export const APPELLATIONS: AppellationRules[] = [COGNAC_2022];

/** Appellation d'un libellé produit du CVI, ou null. */
export function appellationOfProduct(productLabel: string | null | undefined): AppellationRules | null {
  if (!productLabel) return null;
  return APPELLATIONS.find((a) => new RegExp(a.productPattern, "i").test(productLabel)) ?? null;
}
