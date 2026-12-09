import type { RefSource } from "../source.js";

/**
 * Alertes graphiques et seuils de la déclaration du registre parcellaire
 * graphique (RPG), campagne PAC 2026 : notice telepac « RPG, modalités de
 * déclaration », pages 33 à 48, et notice « Éléments de biodiversité » pour
 * les dimensions des éléments du paysage. Synthèse et vérifications à
 * l'image : docs/pac/notices-2026-declaration.md §3.
 *
 * Un contrôle de Fourmy qui reproduit une alerte rend un ControlFinding de
 * `ruleId` « pac.<code> » (claudedocs/conception_pac.md, principe P5).
 */
export const RPG_2026_SOURCE: RefSource = {
  text: "Dossier PAC 2026, notice telepac « RPG, modalités de déclaration »",
  version: "campagne PAC 2026",
  at: "telepac, Formulaires et notices 2026",
};

export const rpgAt = (at: string): RefSource => ({ ...RPG_2026_SOURCE, at });

/**
 * - `blocking` : « nécessitant une modification » ; empêche le calcul des
 *   surfaces admissibles et des valeurs IAE (p. 33) ;
 * - `info` : « informative », à vérifier.
 */
export type RpgAlertLevel = "blocking" | "info";

/** Objet sur lequel porte l'alerte. */
export type RpgAlertTarget = "ilot" | "parcelle" | "sna" | "zdh";

export interface RpgAlert {
  /** Code telepac (« IP03 ») ; « 610 » pour l'alerte sans code. */
  code: string;
  /** Numéro de l'alerte dans telepac. */
  number: number;
  label: string;
  level: RpgAlertLevel;
  target: RpgAlertTarget;
  /** Correction proposée par la notice. */
  fix: string;
  /** Page de la notice RPG. */
  page: number;
  /** Seuil chiffré de l'alerte, en m² sauf mention. */
  thresholdM2?: number;
}

/** Les alertes documentées dans les tableaux des pages 34 à 48. */
export const RPG_ALERTS_2026: readonly RpgAlert[] = [
  // Alertes nécessitant une modification (p. 34-41)
  { code: "IP03", number: 654, label: "Îlots en chevauchement", level: "blocking", target: "ilot", fix: "Modifier le dessin des îlots", page: 34, thresholdM2: 50 },
  { code: "IP16", number: 820, label: "Filiation îlot / îlot de référence différente de celle établie par telepac", level: "blocking", target: "ilot", fix: "Choisir une filiation proposée dans la fiche îlot", page: 34 },
  { code: "IP16b", number: 822, label: "Filiation évidente non renseignée", level: "blocking", target: "ilot", fix: "Confirmer la filiation proposée", page: 34 },
  { code: "610", number: 610, label: "Le code culture doit être renseigné", level: "blocking", target: "parcelle", fix: "Renseigner la culture principale", page: 35 },
  { code: "IP10", number: 645, label: "Bordure ne bordant pas la parcelle indiquée", level: "blocking", target: "parcelle", fix: "Indiquer en précision le numéro de la parcelle que la bordure touche", page: 35 },
  { code: "IP14", number: 655, label: "Parcelles en chevauchement", level: "blocking", target: "parcelle", fix: "Outil « Supprimer chevauchements »", page: 36, thresholdM2: 50 },
  { code: "IP04", number: 642, label: "Îlot non totalement couvert par des parcelles", level: "blocking", target: "ilot", fix: "Créer ou étendre des parcelles, ou réduire l'îlot", page: 36, thresholdM2: 50 },
  { code: "IP15", number: 821, label: "Parcelle non entièrement incluse dans son îlot", level: "blocking", target: "parcelle", fix: "Outil « Rogner selon les limites de l'îlot »", page: 37 },
  { code: "PP02", number: 652, label: "Zone de densité manquante ou à étendre", level: "blocking", target: "zdh", fix: "Outil « Créer ZDH sur surface non couverte »", page: 37 },
  { code: "SN22", number: 650, label: "Superposition de surfaces non agricoles non autorisée", level: "blocking", target: "sna", fix: "Corriger les dessins ou supprimer une SNA", page: 38 },
  { code: "SN17", number: 735, label: "Largeur de la haie non renseignée", level: "blocking", target: "sna", fix: "Saisir la largeur de la haie", page: 39 },
  { code: "SN19", number: 736, label: "Densité d'arbres présumée supérieure à 100 arbres/ha", level: "blocking", target: "sna", fix: "Localiser les arbres isolés, compter les arbres alignés", page: 40 },
  { code: "SN06", number: 738, label: "Bosquet de plus de 50 ares", level: "blocking", target: "sna", fix: "Rectifier ou requalifier en forêt", page: 41, thresholdM2: 5000 },
  { code: "SN06", number: 740, label: "Haie de plus de 20 m de largeur", level: "blocking", target: "sna", fix: "Requalifier en bosquet (moins de 50 ares) ou en forêt", page: 41 },
  { code: "SN06", number: 816, label: "SNA avec attribut aberrant : mare de plus de 50 ares", level: "blocking", target: "sna", fix: "Requalifier en surface en eau", page: 41, thresholdM2: 5000 },
  // Alertes informatives (p. 42-48)
  { code: "IP08", number: 644, label: "Îlots contigus", level: "info", target: "ilot", fix: "Corriger les contours si un élément les sépare, sinon fusionner", page: 42 },
  { code: "RP02", number: 656, label: "Îlot de surface inférieure à un are", level: "info", target: "ilot", fix: "Supprimer l'îlot ou le rattacher à un îlot contigu", page: 42, thresholdM2: 100 },
  { code: "IP07", number: 643, label: "Parcelles contiguës de mêmes caractéristiques", level: "info", target: "parcelle", fix: "Justifié si un élément les sépare ou en cas d'échange annuel, sinon fusionner", page: 43 },
  { code: "RP03", number: 737, label: "Parcelle de moins de 50 m², comptée 0,00 ha", level: "info", target: "parcelle", fix: "Vérifier le dessin", page: 44, thresholdM2: 50 },
  { code: "ZC01", number: 804, label: "Surface en herbe depuis au moins 5 ans déclarée en PT ou en jachère non IAE", level: "info", target: "parcelle", fix: "Passer en PPH, ou en JAC déclarée IAE", page: 45 },
  { code: "ZC03", number: 805, label: "PT ou jachère sur une surface en PP au moins depuis l'an passé", level: "info", target: "parcelle", fix: "Passer en PPH", page: 45 },
  { code: "ZC03b", number: 806, label: "PT ou jachère sur une PP de compensation ou à réimplanter", level: "info", target: "parcelle", fix: "Passer en PPH", page: 46 },
  { code: "ZC05", number: 807, label: "PT déclarée sur une jachère IAE de l'an passé, en herbe depuis plus de 5 ans", level: "info", target: "parcelle", fix: "PPH ou JAC IAE", page: 46 },
  { code: "ZC07", number: 808, label: "PP déclarée sur une surface en herbe ou en jachère depuis moins de 5 ans révolus", level: "info", target: "parcelle", fix: "PTR ou JAC", page: 47 },
  { code: "SN18", number: 648, label: "SNA contiguës de même type", level: "info", target: "sna", fix: "Corriger ou fusionner", page: 47 },
  { code: "SN06", number: 739, label: "Forêt de moins de 50 ares", level: "info", target: "sna", fix: "Laisser si coupée par une route ou une rivière, sinon requalifier en bosquet", page: 48, thresholdM2: 5000 },
  { code: "PP09", number: 653, label: "Zones de densité en chevauchement", level: "info", target: "zdh", fix: "Vérifier la densité et corriger les dessins", page: 48 },
];

/** Alerte par numéro telepac (le code SN06 en couvre quatre). */
export function rpgAlert(number: number): RpgAlert | undefined {
  return RPG_ALERTS_2026.find((a) => a.number === number);
}

/** Seuils et constantes géométriques (synthèse §3.4). */
export const RPG_2026 = {
  /** IP03, IP14, IP04 : chevauchement ou défaut de couverture toléré jusqu'à 50 m². */
  overlapToleranceM2: 50,
  /** RP03 : une parcelle de moins de 50 m² compte 0,00 ha. */
  parcelZeroUnderM2: 50,
  /** RP02 : îlot signalé sous un are ; moins de 0,5 are s'arrondit à zéro. */
  isletWarnUnderM2: 100,
  isletZeroUnderM2: 50,
  /** Surfaces affichées en hectares, à 2 décimales. */
  areaDecimalsHa: 2,
  /** SN19 : densité d'arbres au-delà de laquelle la parcelle est revue. */
  maxTreesPerHa: 100,
  /** SNA naturelles sur PP : numérisation obligatoire au-delà de 10 ares. */
  snaMandatoryOverM2: 1000,
  landscape: {
    /** Haie : largeur maximale en tout point ; discontinuité qui ne la coupe pas. */
    hedgeMaxWidthM: 20,
    hedgeGapMaxM: 5,
    /** Alignement d'arbres : écart entre couronnes strictement inférieur. */
    treeRowGapUnderM: 5,
    /** Bosquet : au moins 3 arbres, au plus 50 ares. */
    groveMinTrees: 3,
    groveMaxM2: 5000,
    /** Mare : au plus 50 ares, végétation ripicole de 10 m comprise. */
    pondMaxM2: 5000,
    pondRiparianMaxM: 10,
    /** Forêt : plus de 50 ares. */
    forestMinM2: 5000,
    /** Fossé non maçonné : largeur maximale. */
    ditchMaxWidthM: 10,
    /** Bordure non productive IAE : largeur minimale (1 m le long d'une forêt, 5 m sinon). */
    borderMinWidthM: { forest: 1, other: 5 },
  },
} as const;

/** Pages de la notice RPG pour chaque groupe de règles. */
export const RPG_2026_AT = {
  alerts: "« Alertes graphiques », p. 33-48",
  blocking: "alertes nécessitant une modification, p. 34-41",
  info: "alertes informatives, p. 42-48",
  drawing: "dessin des îlots et des parcelles, p. 14-18",
  landscape: "notice « Éléments de biodiversité », p. 5-7",
} as const;
