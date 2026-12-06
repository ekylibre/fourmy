import type { RefSource } from "../source.js";
import type { AppellationRules } from "./types.js";

/**
 * Cahier des charges de l'AOC « Cognac », « Eau-de-vie de Cognac » ou
 * « Eau-de-vie des Charentes » (claudedocs/besoins_vigne.md §4.11). Lot VI1 :
 * entrée en production des jeunes vignes (CG-5). Lot VI7 : conduite du
 * vignoble (CG-1 à CG-4, CG-6, CG-7). Lot VI10b : chai (CG-9, CG-10).
 * Lot VI11 : distillation et vieillissement (CG-11 à CG-16), compte d'âge.
 * Lot VI12 : catalogue des règles et échéances déclaratives.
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
  catalog: [
    { code: "CG-1", label: "Cépages admis ; folignan limité à 10 % de l'encépagement", where: "Import du CVI, fiche de la parcelle" },
    { code: "CG-2", label: "Densité d'au moins 2 200 pieds/ha ; écartement d'au plus 3,50 m", where: "Import du CVI, plantation" },
    { code: "CG-3", label: "Taille obligatoire chaque année", where: "Parcelle sans taille dans la campagne" },
    { code: "CG-4", label: "Au plus 80 000 yeux francs par hectare", where: "Taille, avec les yeux par pied" },
    { code: "CG-5", label: "Entrée en production des jeunes vignes", where: "Vendange d'une plantation pas encore en production" },
    { code: "CG-6", label: "Pieds morts ou manquants limités selon la densité", where: "Comptage des pieds (contrôle de maturité)" },
    { code: "CG-7", label: "Désherbage chimique du rang seulement", where: "Traitement herbicide, désherbage chimique" },
    { code: "CG-8", label: "Rendement annuel maximal, calculé par cru", where: "Récapitulatif de vendange", source: { ...CDC, at: "Partie I, chapitre VIII, Rendements" } },
    { code: "CG-9", label: "Ni pompe centrifuge à palettes pour la vendange, ni presse continue", where: "Vendange, pressurage (type du matériel)" },
    { code: "CG-10", label: "Aucun enrichissement ; pas de SO₂ pendant les fermentations", where: "Ajout d'intrants en cuve" },
    { code: "CG-11", label: "Vin à distiller de 7 à 12 % vol, acidité volatile limitée", where: "Première chauffe (analyse de la cuve)" },
    { code: "CG-12", label: "Distillation terminée le 31 mars qui suit la vendange", where: "Chauffe" },
    { code: "CG-13", label: "Alambic charentais : chaudière et charge limitées", where: "Chauffe (fiche de l'alambic)" },
    { code: "CG-14", label: "Eau-de-vie à 73,7 % vol au plus", where: "Bonne chauffe" },
    { code: "CG-15", label: "Têtes et secondes d'un autre cru : 8 % de la charge au plus", where: "Chauffe qui recycle un autre cru" },
    { code: "CG-16", label: "Vieillissement en chêne, commencé à temps", where: "Entonnage" },
  ],
  deadlines: [
    {
      id: "reserve_release",
      label: "Libération de la réserve climatique individuelle",
      monthDay: "04-23",
      source: { ...CDC, at: "Partie II, I. Obligations déclaratives" },
    },
    {
      id: "claim",
      label: "Déclaration de revendication de la récolte {N-1}, en volume d'alcool pur",
      monthDay: "05-01",
      source: { ...CDC, at: "Partie II, I. Obligations déclaratives" },
    },
    {
      id: "assignment",
      label: "Déclaration d'affectation des parcelles, pour la récolte suivante",
      monthDay: "07-01",
      source: { ...CDC, at: "Partie II, I. Obligations déclaratives" },
    },
  ],
};

/** Appellations connues, dans l'ordre où l'on cherche le libellé produit. */
export const APPELLATIONS: AppellationRules[] = [COGNAC_2022];

/** Appellation d'un libellé produit du CVI, ou null. */
export function appellationOfProduct(productLabel: string | null | undefined): AppellationRules | null {
  if (!productLabel) return null;
  return APPELLATIONS.find((a) => new RegExp(a.productPattern, "i").test(productLabel)) ?? null;
}
