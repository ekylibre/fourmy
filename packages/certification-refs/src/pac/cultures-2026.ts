import type { RefSource } from "../source.js";

/**
 * Liste des codes cultures et des précisions, campagne PAC 2026 (notice
 * telepac « Cultures et précisions », 20 pages) : les 143 codes de la
 * partie 1, avec leurs précisions, leur catégorie de surface agricole et
 * leur catégorie écorégime ; la partie 2 (variétés de chanvre, espèces de
 * taillis à courte rotation).
 *
 * Recopié à la main depuis le PDF. Le texte extrait perd les lignes qui
 * portent une apostrophe typographique (« d'hiver », « d'Ente »…) : ces
 * libellés ont été relus sur l'OCR à 300 dpi et sur l'image des pages.
 * Les trous de numérotation des précisions (AAR sans 003 ni 004, AME sans
 * 003) sont ceux de la notice. Synthèse : docs/pac/notices-2026-declaration.md §5.
 */
export const CULTURES_2026_SOURCE: RefSource = {
  text: "Dossier PAC 2026, notice « Liste des cultures et précisions »",
  version: "campagne PAC 2026",
  at: "telepac, Formulaires et notices 2026",
};

export const culturesAt = (at: string): RefSource => ({ ...CULTURES_2026_SOURCE, at });

/**
 * Catégorie de surface agricole (4e colonne de la notice).
 * - `CP-TA` : « CP gérée comme une TA » ;
 * - `selon-cultures` : cultures en inter-rangs (TA, CP ou PP selon les cultures présentes) ;
 * - `selon-parcelle` : bordures, catégorie de la parcelle à laquelle elles se rattachent.
 */
export type CapLandCategory = "TA" | "CP" | "CP-TA" | "PP" | "NA" | "SB" | "selon-cultures" | "selon-parcelle";

/** Catégorie écorégime (5e colonne), pour la diversification de la voie des pratiques. */
export type CapEcoCategory =
  | "cereales-hiver"
  | "cereales-printemps"
  | "oleagineux-hiver"
  | "oleagineux-printemps"
  | "proteagineux-legumineuses"
  | "plantes-sarclees"
  | "prairies-jacheres"
  | "autres-cultures"
  | "CP"
  | "PP"
  | "sans-objet"
  | "non-prise-en-compte"
  | "selon-cultures"
  | "selon-parcelle";

export const CAP_ECO_CATEGORY_LABELS: Readonly<Record<CapEcoCategory, string>> = {
  "cereales-hiver": "TA - Céréales d'hiver",
  "cereales-printemps": "TA - Céréales de printemps",
  "oleagineux-hiver": "TA - Oléagineux d'hiver",
  "oleagineux-printemps": "TA - Oléagineux de printemps",
  "proteagineux-legumineuses": "TA - Protéagineux et légumineuses fourragères",
  "plantes-sarclees": "TA - Plantes sarclées",
  "prairies-jacheres": "TA - Prairies temporaires et jachères",
  "autres-cultures": "TA - Autres cultures",
  CP: "CP",
  PP: "PP",
  "sans-objet": "Sans objet",
  "non-prise-en-compte": "Non prise en compte",
  "selon-cultures": "Selon les cultures présentes",
  "selon-parcelle": "Selon la catégorie de la parcelle associée",
};

/** Liste de la partie 1 de la notice. */
export type CapCropList =
  | "1.1" | "1.2" | "1.3" | "1.4" | "1.5" | "1.6" | "1.7" | "1.8" | "1.9" | "1.10" | "1.11" | "1.12";

export const CAP_CROP_LIST_LABELS: Readonly<Record<CapCropList, string>> = {
  "1.1": "Céréales et pseudo-céréales",
  "1.2": "Oléagineux",
  "1.3": "Légumineuses à graines et fourragères",
  "1.4": "Cultures associées",
  "1.5": "Surfaces herbacées temporaires et mélanges avec graminées",
  "1.6": "Prairies ou pâturages permanents",
  "1.7": "Cultures industrielles et plantes sarclées",
  "1.8": "Légumes et fruits",
  "1.9": "Arboriculture fruitière, viticulture, PPAM arbustives et arborées",
  "1.10": "PPAM et plantes ornementales non arbustives",
  "1.11": "Autres surfaces admissibles spécifiques",
  "1.12": "Surfaces non admissibles aux aides du 1er pilier",
};

/**
 * Forme de la précision attendue (3e colonne).
 * - `list` : un code à 3 chiffres parmi `precisions` ;
 * - `inter-row` : « Culture 1 / Culture 2 (/ Culture 3) », les codes des cultures en bandes ;
 * - `hemp-variety` : code de variété de la liste 2.1 ;
 * - `tcr-species` : code d'espèce de la liste 2.2 ;
 * - `attached-parcel` : numéro de la parcelle à laquelle la bordure se rattache ;
 * - `none` : pas de précision.
 */
export type CapPrecisionKind = "list" | "inter-row" | "hemp-variety" | "tcr-species" | "attached-parcel" | "none";

export interface CapPrecision {
  code: string;
  label: string;
  /** Jachère IAE : surface équivalente pour 1 m² (notice éléments de biodiversité). */
  iaeCoefficient?: number;
}

export interface CapCrop {
  code: string;
  label: string;
  list: CapCropList;
  landCategory: CapLandCategory;
  ecoCategory: CapEcoCategory;
  precisionKind: CapPrecisionKind;
  /** Précisions autorisées, pour `precisionKind` = `list`. */
  precisions: readonly CapPrecision[];
  /** Page de la notice. */
  page: number;
  /** Renvoi « * non admissible sauf MAEC spécifique » (liste 1.12). */
  maecOnly?: true;
  /** Code réservé à certains territoires (DOM, Corse et Causses, départements des SPL). */
  restricted?: string;
}

type P = readonly (readonly [string, string])[];
const p = (pairs: P): CapPrecision[] => pairs.map(([code, label]) => ({ code, label }));

const GRAIN: P = [["001", "Récolte en grains"], ["002", "Récolte plante entière"]];
const ORCHARD: P = [["001", "Verger de plus de 5 ans"], ["002", "Verger de 5 ans ou moins"]];
const TENURE: P = [
  ["001", "Fermage"],
  ["002", "Propriété ou faire valoir direct"],
  ["003", "Indivision"],
  ["004", "Réforme foncière"],
  ["005", "Autre"],
];
const fruitForProcessing = (variety: string, other: string): P => [
  ["001", `${variety} pour transformation - verger de plus de 5 ans`],
  ["002", `${variety} pour transformation - plantation de 5 ans ou moins`],
  ["003", `${other} - verger de plus de 5 ans`],
  ["004", `${other} - plantation de 5 ans ou moins`],
];

type Row = [
  code: string,
  label: string,
  land: CapLandCategory,
  eco: CapEcoCategory,
  page: number,
  precisions?: P | Exclude<CapPrecisionKind, "list" | "none">,
  extra?: Partial<Pick<CapCrop, "maecOnly" | "restricted">>,
];

const DOM = "DOM";
const CORSE_CAUSSES = "Corse et petite région des Causses cévenols et méridionaux";

const LISTS: Readonly<Record<CapCropList, readonly Row[]>> = {
  "1.1": [
    ["AVH", "Avoine d'hiver", "TA", "cereales-hiver", 2, GRAIN],
    ["AVP", "Avoine de printemps", "TA", "cereales-printemps", 2, GRAIN],
    ["BDH", "Blé dur d'hiver", "TA", "cereales-hiver", 2, GRAIN],
    ["BDP", "Blé dur de printemps", "TA", "cereales-printemps", 2, GRAIN],
    ["BTH", "Blé tendre d'hiver", "TA", "cereales-hiver", 2, GRAIN],
    ["BTP", "Blé tendre de printemps", "TA", "cereales-printemps", 2, GRAIN],
    ["EPE", "Épeautre (petit épeautre ou engrain et grand épeautre)", "TA", "cereales-hiver", 3, GRAIN],
    ["MIS", "Maïs (hors maïs doux)", "TA", "cereales-printemps", 3, [["001", "Récolte en grains"], ["002", "Récolte ensilage"], ["003", "Récolte en vert"]]],
    ["MID", "Maïs doux", "TA", "autres-cultures", 3],
    ["MLT", "Millet", "TA", "autres-cultures", 3, GRAIN],
    ["MOH", "Moha", "TA", "autres-cultures", 3, GRAIN],
    ["ORH", "Orge d'hiver", "TA", "cereales-hiver", 3, GRAIN],
    ["ORP", "Orge de printemps", "TA", "cereales-printemps", 3, GRAIN],
    ["RIZ", "Riz", "TA", "autres-cultures", 3, GRAIN],
    ["SRS", "Sarrasin", "TA", "autres-cultures", 3, GRAIN],
    ["SGH", "Seigle d'hiver", "TA", "cereales-hiver", 3, GRAIN],
    ["SGP", "Seigle de printemps", "TA", "cereales-printemps", 3, GRAIN],
    ["SOG", "Sorgho", "TA", "cereales-printemps", 3, GRAIN],
    ["TTH", "Triticale d'hiver", "TA", "cereales-hiver", 3, GRAIN],
    ["TTP", "Triticale de printemps", "TA", "cereales-printemps", 3, GRAIN],
    ["CAG", "Autre céréale ou pseudo-céréale secondaire de printemps (alpiste, quinoa, chia…)", "TA", "cereales-printemps", 3, GRAIN],
    ["CAH", "Autre céréale ou pseudo-céréale secondaire d'hiver", "TA", "cereales-hiver", 3, GRAIN],
    ["MCS", "Mélange de céréales ou pseudo-céréales de printemps entre elles", "TA", "cereales-printemps", 3, GRAIN],
    ["MCR", "Mélange de céréales ou pseudo-céréales d'hiver entre elles", "TA", "cereales-hiver", 3, GRAIN],
  ],
  "1.2": [
    ["CML", "Cameline", "TA", "oleagineux-printemps", 4, GRAIN],
    ["CZH", "Colza d'hiver", "TA", "oleagineux-hiver", 4, GRAIN],
    ["CZP", "Colza de printemps", "TA", "oleagineux-printemps", 4, GRAIN],
    ["LIH", "Lin non textile d'hiver", "TA", "autres-cultures", 4, GRAIN],
    ["LIP", "Lin non textile de printemps", "TA", "autres-cultures", 4, GRAIN],
    ["MOT", "Moutarde d'hiver", "TA", "oleagineux-hiver", 4, GRAIN],
    ["OEI", "Œillette (pavot)", "TA", "autres-cultures", 4, GRAIN],
    ["TRN", "Tournesol", "TA", "oleagineux-printemps", 4, GRAIN],
    ["OAG", "Autres oléagineux ou mélange d'oléagineux de printemps (dont moutarde ou navette d'été, sésame et nyger)", "TA", "oleagineux-printemps", 4, GRAIN],
    ["OHR", "Autres oléagineux ou mélange d'oléagineux d'hiver (dont navette d'hiver)", "TA", "oleagineux-hiver", 4, GRAIN],
  ],
  "1.3": [
    ["ARA", "Arachide", "TA", "proteagineux-legumineuses", 4, GRAIN],
    ["FEV", "Fève", "TA", "proteagineux-legumineuses", 5, GRAIN],
    ["FNU", "Fenugrec", "TA", "proteagineux-legumineuses", 5, GRAIN],
    ["FVL", "Féverole d'hiver", "TA", "proteagineux-legumineuses", 5, GRAIN],
    ["FVP", "Féverole de printemps", "TA", "proteagineux-legumineuses", 5, GRAIN],
    ["GES", "Cornille, dolique (y/c lablab), gesse", "TA", "proteagineux-legumineuses", 5, GRAIN],
    ["LEC", "Lentille", "TA", "proteagineux-legumineuses", 5, GRAIN],
    ["LDH", "Lupin doux d'hiver", "TA", "proteagineux-legumineuses", 5, GRAIN],
    ["LDP", "Lupin doux de printemps", "TA", "proteagineux-legumineuses", 5, GRAIN],
    ["LOT", "Lotier, minette", "TA", "proteagineux-legumineuses", 5, GRAIN],
    ["PCH", "Pois chiche", "TA", "proteagineux-legumineuses", 5, GRAIN],
    ["PHI", "Pois protéagineux d'hiver (alimentation animale)", "TA", "proteagineux-legumineuses", 5, GRAIN],
    ["PPR", "Pois protéagineux de printemps (alimentation animale)", "TA", "proteagineux-legumineuses", 6, GRAIN],
    ["PHS", "Pois et haricot secs (alimentation humaine)", "TA", "proteagineux-legumineuses", 6, [["001", "Haricot sec et demi-sec (flageolet, coco, lingot…)"], ["002", "Pois cassé (pois sec)"]]],
    ["PHF", "Pois et haricot frais (alimentation humaine)", "TA", "proteagineux-legumineuses", 6, [["001", "Haricot frais (vert, beurre, mange-tout…)"], ["002", "Petit pois (frais ou semences)"], ["003", "Pois gourmand ou mange-tout (pois frais)"]]],
    ["LUZ", "Luzerne", "TA", "proteagineux-legumineuses", 6, [["001", "Variété à gazon Greenmed"], ["002", "Autre variété"]]],
    ["SAI", "Sainfoin", "TA", "proteagineux-legumineuses", 6, GRAIN],
    ["SOJ", "Soja", "TA", "proteagineux-legumineuses", 6, GRAIN],
    ["TRE", "Trèfle", "TA", "proteagineux-legumineuses", 6, GRAIN],
    ["VES", "Vesce, mélilot, jarosse, serradelle", "TA", "proteagineux-legumineuses", 6, GRAIN],
    ["PAG", "Autre légumineuse à graines ou fourragères", "TA", "proteagineux-legumineuses", 6, GRAIN],
    ["MLF", "Mélange de légumineuses à graines ou fourragères pures", "TA", "proteagineux-legumineuses", 6, GRAIN],
  ],
  "1.4": [
    ["MPC", "Mélange multi-espèces avec légumineuses à graines prépondérantes sans graminées prairiales", "TA", "proteagineux-legumineuses", 7, [["001", "Légumineuses à graines et céréales"], ["002", "Autre mélange de légumineuse à graines et céréales et/ou oléagineux"]]],
    ["MLC", "Mélange multi-espèces avec légumineuses fourragères prépondérantes sans graminées prairiales", "TA", "proteagineux-legumineuses", 7, [["001", "Légumineuses fourragères et céréales et/ou oléagineux uniquement"], ["002", "Autre mélange de légumineuses fourragères prépondérantes avec d'autres espèces sans graminées"]]],
    ["CPL", "Mélange multi-espèces (céréales, oléagineux…) sans graminées prairiales et sans prédominance de légumineuses", "TA", "autres-cultures", 7, GRAIN],
    ["CID", "Cultures conduites en inter-rangs (bandes de cultures différentes) : 2 cultures représentant chacune plus de 25 %", "selon-cultures", "selon-cultures", 7, "inter-row"],
    ["CIT", "Cultures conduites en inter-rangs (bandes de cultures différentes) : 3 cultures représentant chacune plus de 25 %", "selon-cultures", "selon-cultures", 7, "inter-row"],
    ["MDI", "Maraîchage diversifié (plusieurs espèces de fruits et légumes majoritairement non pérennes)", "TA", "autres-cultures", 8, [["001", "Légumes frais et fruits (éligibles aide au maraîchage)"], ["002", "Légumes et/ou fruits et/ou PPAM (non éligible aide au maraîchage)"], ["003", "Légumes et/ou fruits conduits sous abattis"]]],
    ["SHD", "Surfaces hautement diversifiées (DOM)", "CP", "sans-objet", 8, undefined, { restricted: DOM }],
  ],
  "1.5": [
    ["MLG", "Mélange de légumineuses prépondérantes et de graminées fourragères de 5 ans ou moins", "TA", "proteagineux-legumineuses", 8, [["001", "Mélange implanté pour l'année de la demande"], ["002", "Mélange déjà en place lors de la précédente déclaration PAC"]]],
    ["PTR", "Prairie temporaire de 5 ans ou moins et autre mélange avec graminées", "TA", "prairies-jacheres", 8],
    ["GRA", "Graminée pure exclusivement pour gazon ou pour production de semences certifiées", "TA", "prairies-jacheres", 8],
    ["JAC", "Jachère (terre arable)", "TA", "prairies-jacheres", 8, [
      ["001", "Couvert herbacé"],
      ["002", "Jachère mellifère - liste nationale d'espèces pour l'écorégime"],
      ["003", "Autre jachère fleurie/mellifère/apicole (respectant un cahier des charges)"],
      ["004", "Jachère faunistique - mélange d'espèces ni herbacé ni mellifère (respectant un cahier des charges)"],
      ["005", "Repousses de cultures couvrantes"],
    ]],
  ],
  "1.6": [
    ["PPH", "Prairie de 6 ans et plus (couvert herbacé)", "PP", "PP", 10, [
      ["001", "Prairie essentiellement de fauche"],
      ["002", "Prairie essentiellement pâturée"],
      ["003", "Prairie avec engagement MAEC souscrit avant 2023 et anciennement déclarée PRL"],
      ["004", "Prairie fauchée et pâturée"],
    ]],
    ["SPH", "Prairie avec herbe prédominante et ressources fourragères ligneuses présentes", "PP", "PP", 10],
    ["SPL", "Surface pastorale - ressources fourragères ligneuses prédominantes", "PP", "PP", 10, undefined, { restricted: "admissible au 1er pilier dans 38 départements, ailleurs seulement avec une MAEC visant ce couvert" }],
    ["CAE", "Châtaigneraie entretenue par des porcins ou des petits ruminants", "PP", "PP", 10, [["001", "Futaie (< 100 châtaigniers/ha)"], ["002", "Taillis sous futaie de châtaigniers"], ["003", "Taillis dense de châtaigniers"]], { restricted: CORSE_CAUSSES }],
    ["CEE", "Chênaie entretenue par des porcins ou des petits ruminants", "PP", "PP", 10, [["001", "Futaie (< 100 chênes/ha)"], ["002", "Taillis sous futaie de chênes"], ["003", "Taillis dense de chênes"]], { restricted: CORSE_CAUSSES }],
  ],
  "1.7": [
    ["BTN", "Betterave", "TA", "plantes-sarclees", 11, [["001", "Betterave à sucre"], ["002", "Betterave fourragère"], ["003", "Betterave potagère"], ["004", "Autre betterave"]]],
    ["CHV", "Chanvre", "TA", "autres-cultures", 11, "hemp-variety"],
    ["CSA", "Canne à sucre", "CP", "sans-objet", 11, TENURE, { restricted: DOM }],
    ["HBL", "Houblon", "CP-TA", "autres-cultures", 11],
    ["LIF", "Lin fibres", "TA", "autres-cultures", 11],
    ["PTC", "Pomme de terre", "TA", "plantes-sarclees", 11, [["001", "Pomme de terre de consommation"], ["002", "Pomme de terre féculière"]]],
    ["TAB", "Tabac", "TA", "autres-cultures", 11],
  ],
  "1.8": [
    ["AIL", "Ail", "TA", "autres-cultures", 11],
    ["ANA", "Ananas", "TA", "sans-objet", 11, undefined, { restricted: DOM }],
    ["ART", "Artichaut", "TA", "autres-cultures", 11],
    ["BEF", "Banane (export)", "CP", "sans-objet", 11, TENURE, { restricted: DOM }],
    ["BCA", "Banane (hors export)", "CP", "sans-objet", 12, TENURE, { restricted: DOM }],
    ["CAR", "Carotte", "TA", "autres-cultures", 12, [["001", "Carotte potagère"], ["002", "Carotte fourragère"], ["003", "Carotte Terrapur"]]],
    ["CEL", "Céleri", "TA", "autres-cultures", 12],
    ["CHU", "Chou", "TA", "autres-cultures", 12, [["001", "Chou potager"], ["002", "Chou fourrager"]]],
    ["CCN", "Concombre, cornichon et courgette", "TA", "autres-cultures", 12, [["001", "Concombre, cornichon"], ["002", "Courgette"]]],
    ["EPI", "Épinard, oseille et bette", "TA", "autres-cultures", 12, [["001", "Épinard"], ["002", "Oseille"], ["003", "Bette"]]],
    ["FRA", "Fraise (en pleine terre)", "TA", "autres-cultures", 12],
    ["LBF", "Laitue, endive et autres salades", "TA", "autres-cultures", 12, [["001", "Endive"], ["002", "Laitue"], ["003", "Mâche"], ["004", "Autres salades"]]],
    ["MLO", "Melon et pastèque", "TA", "autres-cultures", 12, [["001", "Melon"], ["002", "Pastèque"]]],
    ["NVT", "Navet, rutabaga et autres légumes racines (hors carotte, radis, betterave)", "TA", "autres-cultures", 12, [
      ["001", "Navet potager"],
      ["002", "Navet fourrager, rutabaga, chou navet"],
      ["003", "Salsifis"],
      ["004", "Panais"],
      ["005", "Topinambour"],
      ["006", "Autre légume racine annuel"],
    ]],
    ["OIG", "Oignon et échalote", "TA", "autres-cultures", 12, [["001", "Oignon"], ["002", "Échalote"]]],
    ["RDI", "Radis", "TA", "autres-cultures", 12, [["001", "Radis potager"], ["002", "Radis fourrager"]]],
    ["POR", "Poireau", "TA", "autres-cultures", 12],
    ["PVP", "Poivron, piment et aubergine", "TA", "autres-cultures", 12, [["001", "Poivron"], ["002", "Piment"], ["003", "Aubergine"]]],
    ["POT", "Potiron, citrouille et autres courges", "TA", "autres-cultures", 12, [["001", "Potiron"], ["002", "Citrouille"], ["003", "Autres courges"]]],
    ["TOM", "Tomate (en pleine terre)", "TA", "autres-cultures", 13, [["001", "Tomate pour transformation"], ["002", "Autre production de tomate en pleine terre"]]],
    ["TBT", "Tubercule tropical", "TA", "autres-cultures", 13, [["001", "Igname"], ["002", "Curcuma"], ["003", "Gingembre"], ["004", "Autres tubercules (taro/dachine, patate douce, arrow-root…)"]]],
    ["FLA", "Autre légume ou fruit annuel", "TA", "autres-cultures", 13, [["001", "Autre fruit"], ["002", "Autre légume frais"], ["003", "Champignon (culture de plein champ)"]]],
    ["FLP", "Autre légume ou fruit pérenne (hors petits fruits à baie)", "CP-TA", "autres-cultures", 13, [["001", "Asperge"], ["002", "Rhubarbe"], ["003", "Autre fruit pérenne"], ["004", "Autre légume pérenne"]]],
  ],
  "1.9": [
    ["AGR", "Agrume", "CP", "CP", 13, ORCHARD],
    ["CAC", "Café et cacao", "CP", "CP", 13, [["001", "Café"], ["002", "Cacao"]], { restricted: DOM }],
    ["CBT", "Cerise", "CP", "CP", 13, fruitForProcessing("Cerise bigarreau", "Autre cerise")],
    ["CTG", "Châtaigne", "CP", "CP", 13, ORCHARD],
    ["NOS", "Noisette", "CP", "CP", 13, ORCHARD],
    ["NOX", "Noix (y compris noix de coco)", "CP", "CP", 13, ORCHARD],
    ["OLI", "Oliveraie", "CP", "CP", 14, ORCHARD],
    ["PVT", "Pêche (y/c nectarine, brugnon)", "CP", "CP", 14, fruitForProcessing("Pêche Pavie", "Autre pêche")],
    ["PWT", "Poire", "CP", "CP", 14, fruitForProcessing("Poire Williams", "Autre poire")],
    ["PRU", "Prune (y compris mirabelle, quetsche, reine-claude)", "CP", "CP", 14, fruitForProcessing("Prune d'Ente", "Autre prune")],
    ["VRG", "Autre verger (y compris verger DOM)", "CP", "CP", 14, [["001", "Abricot"], ["002", "Amande"], ["003", "Pomme"], ["004", "Autre verger (avocat, caroube, mangue, palmiste, pistache…)"]]],
    ["PFR", "Petit fruit à baie (hors fraise)", "CP", "CP", 14, [
      ["001", "Myrtille, mûre"],
      ["002", "Framboise"],
      ["003", "Groseille, canneberge"],
      ["004", "Argousier"],
      ["005", "Baie de goji"],
      ["006", "Cassis fruit"],
      ["007", "Cassis feuille"],
    ]],
    ["PPP", "Plantes médicinales pérennes (arbres ou arbustes) sauf cassis", "CP", "CP", 15, [
      ["001", "Ginkgo biloba"],
      ["002", "Hamamélis"],
      ["003", "Sureau"],
      ["004", "Tilleul"],
      ["005", "Vigne rouge"],
      ["006", "Lingue café, fleurs jaunes, cannelle, bois de rose"],
      ["007", "Autre plante médicinale pérenne arbustive ou arborée"],
    ]],
    ["VRC", "Vigne (sauf vigne rouge)", "CP", "CP", 15, [["001", "Raisin de cuve"], ["002", "Raisin de table"], ["003", "Vigne sans production"]]],
  ],
  "1.10": [
    ["ARP", "Plante aromatique pérenne non arbustive ou arborée autre que la vanille", "CP-TA", "autres-cultures", 15, [
      ["001", "Estragon"],
      ["002", "Origan, marjolaine"],
      ["003", "Romarin"],
      ["004", "Sarriette des montagnes"],
      ["005", "Thym"],
      ["006", "Autre plante aromatique pérenne non arbustive ou arborée (> 5 ans)"],
    ]],
    ["VNL", "Vanille", "CP", "sans-objet", 15, undefined, { restricted: DOM }],
    ["AAR", "Plantes aromatiques herbacées non pérennes (< 5 ans) autres que persil", "TA", "autres-cultures", 15, [
      ["001", "Aneth, anis vert"],
      ["002", "Basilic"],
      ["005", "Fenouil"],
      ["006", "Menthe douce et poivrée"],
      ["007", "Safran"],
      ["008", "Sarriette des jardins"],
      ["009", "Autre plante aromatique herbacée"],
      ["010", "Cerfeuil, ciboulette"],
      ["011", "Carvi"],
      ["012", "Coriandre"],
      ["013", "Cumin"],
    ]],
    ["PSL", "Persil", "TA", "autres-cultures", 15],
    ["PRF", "Plantes à parfum pérennes autres que lavande et lavandin", "CP-TA", "autres-cultures", 16, [
      ["001", "Géranium"],
      ["002", "Hélichryse"],
      ["003", "Vétiver"],
      ["004", "Violette"],
      ["005", "Ylang-ylang"],
      ["006", "Autre plante à parfum pérenne (5 ans et plus)"],
    ]],
    ["LAV", "Lavande et lavandin", "CP-TA", "autres-cultures", 16, [["001", "Lavande"], ["002", "Lavandin"]]],
    ["AME", "Plantes médicinales et à parfum non pérennes (< 5 ans)", "TA", "autres-cultures", 16, [
      ["001", "Angélique"],
      ["002", "Bardane, bleuet"],
      ["004", "Livèche"],
      ["005", "Marguerite, mauve, millepertuis"],
      ["006", "Ortie"],
      ["007", "Pâquerette, pensée, primevère"],
      ["008", "Plantain psyllium, psyllium noir de Provence"],
      ["009", "Valériane"],
      ["010", "Autres plantes médicinales ou à parfum non pérennes (< 5 ans)"],
      ["011", "Camomille"],
      ["012", "Chardon-Marie"],
    ]],
    ["PME", "Plantes médicinales pérennes (autres que arbres)", "CP-TA", "autres-cultures", 16, [
      ["001", "Gentiane"],
      ["002", "Hysope"],
      ["003", "Mélisse"],
      ["004", "Sauge sclarée et officinale"],
      ["005", "Verveine"],
      ["006", "Autre plante médicinale pérenne (5 ans et plus)"],
      ["007", "Cassis bourgeon"],
    ]],
    ["HPC", "Horticulture ornementale", "TA", "autres-cultures", 16],
  ],
  "1.11": [
    ["AFG", "Autre plante fourragère annuelle (ni légumineuse, ni graminée, ni céréale, ni oléagineux)", "TA", "autres-cultures", 16],
    ["JNO", "Jachère sanitaire imposée par l'administration", "TA", "non-prise-en-compte", 17],
    ["MSW", "Culture pérenne à forte biomasse (miscanthus, switchgrass, silphie, canne fourragère…)", "CP-TA", "autres-cultures", 17, [
      ["001", "Miscanthus"],
      ["002", "Switchgrass"],
      ["003", "Canne fourragère"],
      ["004", "Silphie perfoliée"],
      ["005", "Autre culture à forte biomasse hors bambou"],
    ]],
    ["ACP", "Autre culture pérenne et jachère dans les bananeraies", "CP-TA", "autres-cultures", 17, [["001", "Bambou"], ["002", "Jachère entre deux plantations de bananes"]]],
    ["PEP", "Pépinière (plants laissés en terre plus d'un an)", "CP", "CP", 17],
    ["PEV", "Pépinière (plants laissés en terre moins d'un an)", "CP-TA", "autres-cultures", 17],
    ["TRU", "Truffières (chênaie de plants mycorhizés)", "CP", "CP", 17],
    ["TCR", "Taillis à courte rotation", "CP", "CP", 17, "tcr-species"],
    ["SBO", "Boisement aidé d'une surface agricole", "SB", "sans-objet", 17],
    ["BOR", "Bordure de champ", "selon-parcelle", "selon-parcelle", 17, "attached-parcel"],
    ["BTA", "Bande tampon", "selon-parcelle", "selon-parcelle", 17, "attached-parcel"],
    ["BFS", "Bordure le long des forêts sans production", "selon-parcelle", "selon-parcelle", 17, "attached-parcel"],
  ],
  "1.12": [
    ["CSS", "Cultures sous serre hors sol", "NA", "sans-objet", 18],
    ["MRS", "Marais salants", "NA", "sans-objet", 18, undefined, { maecOnly: true }],
    ["SAG", "Roselière (récolte de sagnes)", "NA", "sans-objet", 18, undefined, { maecOnly: true }],
    ["SNU", "Parc d'élevage de monogastriques avec couvert dégradé, voire sol nu", "NA", "sans-objet", 18, undefined, { maecOnly: true }],
    ["SNE", "Surface agricole temporairement non admissible, autre que surface pâturable", "NA", "sans-objet", 18, [
      ["001", "Dépôt temporaire (fumier, stockage de fourrage…)"],
      ["002", "Sol nu (pas de culture implantée, repousses ne respectant pas les conditions des jachères…)"],
      ["003", "Utilisation temporairement non agricole (travaux, parking temporaire longue durée…)"],
      ["004", "Culture de sapins de Noël"],
      ["005", "Autre"],
    ]],
    ["SIN", "Surface pastorale ou parcours non utilisé l'année en cours", "NA", "sans-objet", 18],
  ],
};

/**
 * Coefficients IAE des jachères (surface équivalente pour 1 m², notice
 * éléments de biodiversité) : 1,5 pour la jachère mellifère.
 */
const JAC_IAE: Readonly<Record<string, number>> = { "001": 1, "002": 1.5, "003": 1, "004": 1, "005": 1 };

function build(list: CapCropList, [code, label, landCategory, ecoCategory, page, precisions, extra]: Row): CapCrop {
  const precisionKind: CapPrecisionKind =
    precisions === undefined ? "none" : typeof precisions === "string" ? precisions : "list";
  const listed = typeof precisions === "object" ? p(precisions) : [];
  const withIae = code === "JAC" ? listed.map((x) => ({ ...x, iaeCoefficient: JAC_IAE[x.code] })) : listed;
  return { code, label, list, landCategory, ecoCategory, precisionKind, precisions: withIae, page, ...extra };
}

/** Les 143 codes cultures 2026, dans l'ordre de la notice. */
export const CAP_CROPS_2026: readonly CapCrop[] = (Object.keys(LISTS) as CapCropList[]).flatMap((list) =>
  LISTS[list].map((row) => build(list, row)),
);

const BY_CODE = new Map(CAP_CROPS_2026.map((c) => [c.code, c]));

/** Code culture 2026, ou undefined. */
export function capCrop(code: string): CapCrop | undefined {
  return BY_CODE.get(code.trim().toUpperCase());
}

/** Liste 1.3 : légumineuses à graines et fourragères (22 codes). */
export const CAP_LEGUMES_LIST_2026: readonly string[] = LISTS["1.3"].map(([code]) => code);

/** Bordures : la précision est le numéro de la parcelle de rattachement ; IAE possible. */
export const CAP_BORDER_CODES: readonly string[] = ["BOR", "BTA", "BFS"];

/** Codes qui peuvent être déclarés IAE dans la fiche parcelle (jachères et bordures). */
export const CAP_IAE_CODES: readonly string[] = ["JAC", ...CAP_BORDER_CODES];

/** Culture secondaire : même liste, plus « A00 - Sans objet » (notice RPG p. 23). */
export const CAP_SECONDARY_NONE = "A00";

/**
 * Précision proposée par défaut : « 001 - Récolte en grains » quand le code
 * l'offre, sinon aucune (le choix revient à l'utilisateur).
 */
export function defaultCapPrecision(code: string): string | undefined {
  const first = capCrop(code)?.precisions[0];
  return first?.label.startsWith("Récolte en grains") ? first.code : undefined;
}

/**
 * Une précision est-elle autorisée pour ce code ? Listes : le code à 3
 * chiffres doit y figurer ; chanvre et taillis : un code des listes 2.1 et
 * 2.2 ; inter-rangs et bordures : non vide (le contenu est vérifié par les
 * contrôles de la déclaration) ; sans précision : vide.
 */
export function isCapPrecisionAllowed(code: string, precision: string | null | undefined): boolean {
  const crop = capCrop(code);
  if (!crop) return false;
  const value = (precision ?? "").trim();
  switch (crop.precisionKind) {
    case "none":
      return value === "";
    case "list":
      return crop.precisions.some((x) => x.code === value);
    case "hemp-variety":
      return CAP_HEMP_VARIETIES_2026.has(value);
    case "tcr-species":
      return CAP_TCR_SPECIES_2026.has(value);
    case "inter-row":
    case "attached-parcel":
      return value !== "";
  }
}

/**
 * Liste 2.1 : variétés de chanvre admissibles (THC ≤ 0,3 %), pages 19-20.
 * 122 variétés nommées, codes 001 à 129 (numérotation non continue), plus
 * « 000 - Autre », qui ramène la surface admissible à zéro.
 */
export const CAP_HEMP_VARIETIES_2026: ReadonlyMap<string, string> = new Map<string, string>([
  ["000", "Autre"],
  ["001", "Armanca"],
  ["002", "Beniko"],
  ["003", "Bialobrzeskie"],
  ["004", "CS"],
  ["005", "Cannakomp"],
  ["006", "Carma"],
  ["007", "Carmagnola"],
  ["008", "Chamaleon"],
  ["009", "Codimono"],
  ["010", "Dacia Secuieni"],
  ["011", "Delta-405"],
  ["012", "Delta-Ilosa"],
  ["015", "Dioicia 88"],
  ["016", "Epsilon 68"],
  ["017", "Fedora 17"],
  ["018", "Felina 32"],
  ["020", "Fibranova"],
  ["021", "Fibrol"],
  ["022", "Finola"],
  ["023", "Futura 75"],
  ["024", "Férimon"],
  ["025", "Ivory"],
  ["026", "KC Dora"],
  ["027", "KC Virtus"],
  ["028", "KC Zuzana"],
  ["029", "Kompolti"],
  ["030", "Kompolti hibrid TC"],
  ["031", "Lipko"],
  ["032", "Lovrin 110"],
  ["033", "Marcello"],
  ["034", "Markant"],
  ["035", "Monoica"],
  ["036", "Rajan"],
  ["037", "Santhica 23"],
  ["038", "Santhica 27"],
  ["039", "Santhica 70"],
  ["040", "Secuieni Jubileu"],
  ["041", "Silvana"],
  ["043", "Tiborszallasi"],
  ["044", "Tisza"],
  ["045", "Tygra"],
  ["046", "Uniko B"],
  ["047", "Uso-31"],
  ["048", "Wielkopolskie"],
  ["049", "Wojko"],
  ["050", "Zenit"],
  ["052", "Asso"],
  ["053", "Camaleonte"],
  ["054", "Eletta Campana"],
  ["055", "KC Bonusz"],
  ["056", "Ratza"],
  ["057", "Adzelviesi"],
  ["058", "Fibrante"],
  ["059", "Fibror 79"],
  ["060", "Glyana"],
  ["061", "Henola"],
  ["062", "Succesiv"],
  ["063", "Villanova"],
  ["064", "Austa SK"],
  ["065", "Earlina 8 FC"],
  ["066", "Glecia"],
  ["067", "Gliana"],
  ["068", "KCA Borana"],
  ["069", "Balaton"],
  ["071", "Futura 83"],
  ["072", "Orion 33"],
  ["074", "Teodora"],
  ["075", "MGC 1013"],
  ["076", "Helena"],
  ["077", "Marina"],
  ["078", "Matrix"],
  ["079", "Mietko"],
  ["080", "Olivia"],
  ["081", "Purini"],
  ["082", "Sofia"],
  ["083", "Muka 76"],
  ["084", "Alive SK"],
  ["085", "Estica"],
  ["086", "Fiona"],
  ["087", "Loja"],
  ["088", "Mara 21"],
  ["089", "AMX"],
  ["090", "CFX-2"],
  ["091", "CRS-1"],
  ["092", "Djumbo 20"],
  ["093", "Enectarol"],
  ["094", "Fukal"],
  ["095", "Midwest"],
  ["096", "Nashinoïde 15"],
  ["097", "Northwest"],
  ["098", "OGK"],
  ["099", "Ostara 9"],
  ["100", "Pain killer"],
  ["101", "Stara Preksmurka"],
  ["102", "Strawberry H"],
  ["103", "Strawberry K"],
  ["104", "Arizona dream"],
  ["105", "Auto Power 1"],
  ["106", "Morning glory"],
  ["107", "Troyanka I"],
  ["108", "Western Cherry"],
  ["109", "Rodnik"],
  ["110", "Enectaliana"],
  ["111", "Nordria 3"],
  ["112", "Felice"],
  ["113", "Finola2"],
  ["114", "Mona 16"],
  ["115", "Marideea"],
  ["116", "Felsinea"],
  ["117", "CBD HEAVEN"],
  ["118", "XTAZ"],
  ["119", "Anka"],
  ["120", "Vega"],
  ["121", "Agrovalus"],
  ["122", "Fia"],
  ["123", "Fortuna"],
  ["124", "Katani"],
  ["125", "Rak"],
  ["126", "Saaroinen"],
  ["127", "Sanziana"],
  ["128", "Altair"],
  ["129", "Carmanova"],
]);

/** Liste 2.2 : espèces retenues pour les taillis à courte rotation, page 20. */
export const CAP_TCR_SPECIES_2026: ReadonlyMap<string, string> = new Map<string, string>([
  ["001", "Aulne glutineux"],
  ["002", "Bouleau verruqueux"],
  ["003", "Charme"],
  ["004", "Châtaignier"],
  ["005", "Érable sycomore"],
  ["006", "Espèce du genre Peuplier"],
  ["007", "Espèce du genre Saule"],
  ["008", "Eucalyptus"],
  ["009", "Frêne commun"],
  ["010", "Merisier"],
  ["011", "Robinier faux-acacia"],
]);

/**
 * Règles de la page 2 de la notice : culture principale présente au moins
 * en partie entre le 1er mars et le 15 juillet ; culture secondaire présente
 * au moins du 15 novembre (ou juste après la récolte) au 15 février ;
 * culture d'hiver si elle est implantée avant le 31 décembre.
 */
export const CAP_CROP_RULES_2026 = {
  mainCropWindow: { from: "03-01", to: "07-15" },
  secondaryCropWindow: { from: "11-15", to: "02-15" },
  winterSownBefore: "12-31",
  /** CID et CIT : chaque culture représente plus de 25 % de la parcelle (p. 7). */
  interRowMinShare: 0.25,
} as const;
