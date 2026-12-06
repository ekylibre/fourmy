import { z } from "zod";
import { PROCEDURE_LABELS } from "./procedure-labels.js";
import { procedureIcon } from "./procedure-icons.js";

/**
 * Catalogue des procédures (docs/interventions.md §3). Une procédure est une
 * DONNÉE : code (celui d'Ekylibre, conservé pour la migration), libellé
 * officiel, forme, natures d'articles acceptées. Pas de grammaire de filtres,
 * pas de formules : les règles sont celles de la forme (domaine).
 */

export const procedureShape = z.enum([
  "work",
  "treatment",
  "fertilization",
  "sowing",
  "harvest",
  "maintenance",
  "cellar",
  "distillation",
]);
export type ProcedureShape = z.infer<typeof procedureShape>;

export const procedureCategory = z.enum([
  "crops",
  "vine",
  "cellar",
  "equipment",
  "general",
]);
export type ProcedureCategory = z.infer<typeof procedureCategory>;

export const articleKind = z.enum([
  "phyto",
  "fertilizer",
  "seed",
  "harvest",
  "wine",
  "must",
  "spirit",
  "byproduct",
  "part",
  "fluid",
  "other",
]);
export type ArticleKind = z.infer<typeof articleKind>;

/** Option métier d'une procédure (R-INT-2) : mode de taille, zone désherbée… */
export const procedureOption = z.object({
  value: z.string(),
  label: z.string(),
});
export type ProcedureOption = z.infer<typeof procedureOption>;

export const procedureDefinition = z.object({
  code: z.string(),
  label: z.string(),
  shape: procedureShape,
  category: procedureCategory,
  /** Natures d'articles acceptées en intrant (vide = aucun intrant). */
  inputKinds: z.array(articleKind),
  /** Natures d'articles acceptées en sortie (vide = aucune sortie). */
  outputKinds: z.array(articleKind),
  /** Procédure hors catalogue (reprise d'Ekylibre) : forme « travail » par défaut. */
  legacy: z.boolean().default(false),
  /** Icône Agric (procedure-icons.ts) ; à défaut, celle de la forme. */
  icon: z.string(),
  /** Options métier (choix multiple, facultatif), gardées dans `interventions.options`. */
  options: z.array(procedureOption).default([]),
  /** Intitulé du choix des options. */
  optionsLabel: z.string().nullable().default(null),
  /** Options proposées seulement avec ce motif de traitement (zone d'un herbicide). */
  optionsWhenPurpose: z.string().nullable().default(null),
});
export type ProcedureDefinition = z.infer<typeof procedureDefinition>;

/** Motifs de traitement : liste fermée, facultative (rien de coché par défaut). */
export const treatmentPurpose = z.enum([
  "herbicide",
  "fungicide",
  "insecticide",
  "acaricide",
  "molluscicide",
  "nematicide",
  "growth_regulator",
  "biostimulant",
  "desiccation",
  "other",
]);
export type TreatmentPurpose = z.infer<typeof treatmentPurpose>;

export const TREATMENT_PURPOSE_LABELS: Record<TreatmentPurpose, string> = {
  herbicide: "Herbicide",
  fungicide: "Fongicide",
  insecticide: "Insecticide",
  acaricide: "Acaricide",
  molluscicide: "Molluscicide",
  nematicide: "Nématicide",
  growth_regulator: "Régulateur de croissance",
  biostimulant: "Biostimulant",
  desiccation: "Défanage / dessiccation",
  other: "Autre",
};

/** Libellés des formes, pour les écrans. */
export const SHAPE_LABELS: Record<ProcedureShape, string> = {
  work: "Travail",
  treatment: "Traitement",
  fertilization: "Fertilisation",
  sowing: "Semis, plantation",
  harvest: "Récolte",
  maintenance: "Entretien",
  cellar: "Chai",
  distillation: "Distillation",
};

/** Formes du chai : la cible est un contenant, le bloc `cellar` porte l'opération. */
export const isCellarShape = (shape: ProcedureShape): boolean =>
  shape === "cellar" || shape === "distillation";

type Def = [
  code: string,
  shape: ProcedureShape,
  category: ProcedureCategory,
  inputKinds?: ArticleKind[],
  outputKinds?: ArticleKind[],
];

const WORK_SUPPLIES: ArticleKind[] = ["other"];
// Entretien : pièces et fluides (huiles, graisses, AdBlue), plus les fournitures.
const MAINTENANCE_SUPPLIES: ArticleKind[] = ["part", "fluid", "other"];

/** Catalogue v1 : procédures utilisées par les fermes pilotes + procédures courantes. */
const DEFINITIONS: Def[] = [
  // --- Cultures : travail du sol et entretien des cultures ---
  ["plowing", "work", "crops"],
  ["superficial_plowing", "work", "crops"],
  ["seedbed_preparing", "work", "crops"],
  ["raking", "work", "crops"],
  ["hoeing", "work", "crops"],
  ["inter_row_hoeing", "work", "crops"],
  ["rolling", "work", "crops"],
  ["crop_residues_grinding", "work", "crops"],
  ["plant_grinding", "work", "crops"],
  ["plant_mowing", "work", "crops"],
  ["hand_weeding", "work", "crops"],
  ["plant_watering", "work", "crops", ["other"]],
  ["watering", "work", "crops"],
  // --- Cultures : traitements, fertilisation, semis, récolte ---
  ["spraying", "treatment", "crops", ["phyto"]],
  ["generic_spraying", "treatment", "crops", ["phyto"]],
  ["spraying_on_cultivation", "treatment", "crops", ["phyto"]],
  ["spraying_on_land_parcel", "treatment", "crops", ["phyto"]],
  ["fertilizing", "fertilization", "crops", ["fertilizer"]],
  ["generic_fertilizing", "fertilization", "crops", ["fertilizer"]],
  ["mineral_fertilizing", "fertilization", "crops", ["fertilizer"]],
  ["organic_fertilizing", "fertilization", "crops", ["fertilizer"]],
  ["sowing", "sowing", "crops", ["seed"]],
  ["all_in_one_sowing", "sowing", "crops", ["seed", "fertilizer", "phyto"]],
  ["sowing_with_spraying", "sowing", "crops", ["seed", "phyto"]],
  ["plant_cover_sowing", "sowing", "crops", ["seed"]],
  ["implanting", "sowing", "crops", ["seed", "other"]],
  ["harvesting", "harvest", "crops", [], ["harvest"]],
  ["grains_harvest", "harvest", "crops", [], ["harvest"]],
  ["generic_harvesting", "harvest", "crops", [], ["harvest"]],
  // --- Vigne ---
  ["vine_pruning", "work", "vine"],
  ["vine_trunk_cleaning_debudding", "work", "vine"],
  ["vine_shearing", "work", "vine"],
  ["vine_folding", "work", "vine"],
  ["vine_lifting", "work", "vine"],
  ["vine_shoot_extracting", "work", "vine"],
  ["vine_trimming", "work", "vine"],
  ["vine_wire_lifting_dropping", "work", "vine"],
  ["vine_raking", "work", "vine"],
  ["vine_plowing", "work", "vine"],
  ["intervine_maintenance", "work", "vine"],
  ["intervine_hilling", "work", "vine"],
  ["intervine_hill_removing", "work", "vine"],
  ["vine_inter_row_grinding", "work", "vine"],
  ["vine_shoot_grinding", "work", "vine"],
  ["vine_grubbing", "work", "vine"],
  ["vine_trellising_construction", "work", "vine", WORK_SUPPLIES],
  ["vine_stakes_replacing", "work", "vine", WORK_SUPPLIES],
  ["vine_spraying_without_fertilizing", "treatment", "vine", ["phyto"]],
  [
    "vine_spraying_with_fertilizing",
    "treatment",
    "vine",
    ["phyto", "fertilizer"],
  ],
  ["vine_soil_fertilizing", "fertilization", "vine", ["fertilizer"]],
  ["vine_inter_row_sowing", "sowing", "vine", ["seed"]],
  ["vine_planting", "sowing", "vine", ["seed", "other"]],
  ["vine_complanting", "sowing", "vine", ["seed", "other"]],
  ["manual_vine_harvest", "harvest", "vine", [], ["harvest"]],
  ["mecanical_vine_harvest", "harvest", "vine", [], ["harvest"]], // orthographe d'Ekylibre conservée
  // --- Vigne : compléments (lot VI7, claudedocs/conception_vigne.md §5.1) ---
  ["vine_pre_pruning", "work", "vine"],
  ["vine_leaves_removing", "work", "vine"],
  ["vine_grapes_removing", "work", "vine"],
  ["vine_pulling", "work", "vine"],
  ["vine_layering", "work", "vine"],
  ["vine_uncompacting", "work", "vine"],
  ["vine_trellising_maintenance", "work", "vine", WORK_SUPPLIES],
  ["vine_wire_tension", "work", "vine"],
  ["vine_trellising_destruction", "work", "vine"],
  ["vine_sleeves_net_protecting", "work", "vine", WORK_SUPPLIES],
  ["vine_frost_protecting", "work", "vine", WORK_SUPPLIES],
  ["earth_work", "work", "vine"],
  ["vine_chemical_weeding", "treatment", "vine", ["phyto"]],
  ["vine_capsuls_dispersing", "treatment", "vine", ["phyto"]],
  ["vine_leaves_fertilizing", "fertilization", "vine", ["fertilizer", "phyto"]],
  ["vine_grafting", "sowing", "vine", ["other"]],
  ["vine_watering", "work", "vine"],
  ["vine_watering_with_fertilizing", "fertilization", "vine", ["fertilizer"]],
  ["vine_watering_installation", "work", "vine", WORK_SUPPLIES],
  // --- Chai : vinification (lot VI10, claudedocs/conception_vigne.md §5.1, §5.4) ---
  ["grape_pressing", "cellar", "cellar"],
  ["must_settling", "cellar", "cellar", ["other"]],
  ["fermentation", "cellar", "cellar", ["other"]],
  ["partial_wine_transfer", "cellar", "cellar"],
  ["complete_wine_transfer", "cellar", "cellar"],
  ["wine_blending", "cellar", "cellar"],
  ["enological_addition", "cellar", "cellar", ["other"]],
  ["cellar_inventory", "cellar", "cellar"],
  ["bulk_delivery", "cellar", "cellar"],
  // --- Chai : eaux-de-vie et distillation (lot VI11, §5.1, §5.4) ---
  ["spirit_casking", "cellar", "cellar"],
  ["spirit_reduction", "cellar", "cellar"],
  ["first_heating", "distillation", "cellar"],
  ["second_heating", "distillation", "cellar"],
  // --- Matériel et bâtiments ---
  ["equipment_maintenance", "maintenance", "equipment", MAINTENANCE_SUPPLIES],
  [
    "installation_maintenance",
    "maintenance",
    "equipment",
    MAINTENANCE_SUPPLIES,
  ],
  // Nettoyage d'un matériel à usage mixte avant une parcelle AB (contrôle AB, R27) : matériels choisis comme outils.
  ["equipment_cleaning", "work", "equipment", ["other"]],
];

/** Zones d'un désherbage chimique (CG-7 : seul le rang est admis en Cognac). */
const WEEDING_ZONES: ProcedureOption[] = [
  { value: "under_row", label: "Rang (cavaillon)" },
  { value: "inter_row", label: "Inter-rangs" },
  { value: "headland", label: "Tournières" },
  { value: "total", label: "En plein" },
];

/** Options métier par procédure (R-INT-2) : intitulé, valeurs, motif requis. */
const OPTIONS: Record<
  string,
  { label: string; values: ProcedureOption[]; whenPurpose?: string }
> = {
  vine_pruning: {
    label: "Mode de taille",
    values: [
      { value: "guyot_simple", label: "Guyot simple" },
      { value: "guyot_double", label: "Guyot double" },
      { value: "cordon", label: "Cordon de Royat" },
      { value: "gobelet", label: "Gobelet" },
      { value: "formation", label: "Taille de formation" },
      { value: "finishing", label: "Finition" },
    ],
  },
  vine_leaves_removing: {
    label: "Faces",
    values: [
      { value: "one_side", label: "Une face" },
      { value: "both_sides", label: "Deux faces" },
    ],
  },
  vine_trimming: {
    label: "Travail",
    values: [
      { value: "topping", label: "Écimage" },
      { value: "sides", label: "Rognage des faces" },
    ],
  },
  vine_frost_protecting: {
    label: "Moyen",
    values: [
      { value: "candles", label: "Bougies" },
      { value: "wind_machine", label: "Tour antigel" },
      { value: "sprinkling", label: "Aspersion" },
      { value: "heaters", label: "Chaufferettes" },
    ],
  },
  vine_chemical_weeding: { label: "Zone désherbée", values: WEEDING_ZONES },
  // Nature de l'ajout (lot VI10b) : l'enrichissement et le SO₂ sont lus par la règle CG-10.
  enological_addition: {
    label: "Nature de l'ajout",
    values: [
      { value: "enrichment", label: "Enrichissement (sucre, MCR)" },
      { value: "sulfiting", label: "Sulfitage (SO₂)" },
      { value: "yeasting", label: "Levurage" },
      { value: "acidification", label: "Acidification" },
      { value: "fining", label: "Collage" },
      { value: "other", label: "Autre" },
    ],
  },
  vine_spraying_without_fertilizing: {
    label: "Zone désherbée",
    values: WEEDING_ZONES,
    whenPurpose: "herbicide",
  },
  vine_spraying_with_fertilizing: {
    label: "Zone désherbée",
    values: WEEDING_ZONES,
    whenPurpose: "herbicide",
  },
};

/**
 * Procédures d'Ekylibre ramenées à une procédure du catalogue lors de la
 * reprise (lot VI10) : le sulfitage et la chaptalisation sont des ajouts
 * œnologiques.
 */
export const PROCEDURE_ALIASES: Readonly<Record<string, string>> = {
  sulfur_addition: "enological_addition",
  chaptalization: "enological_addition",
};
export const procedureAlias = (code: string): string =>
  PROCEDURE_ALIASES[code] ?? code;
/** Options posées par la reprise d'une procédure ramenée (nature de l'ajout, lot VI10b). */
export const PROCEDURE_ALIAS_OPTIONS: Readonly<Record<string, string[]>> = {
  sulfur_addition: ["sulfiting"],
  chaptalization: ["enrichment"],
};

/** Taille : nombre d'yeux francs par pied saisissable (CG-4). */
export const PRUNING_PROCEDURES = ["vine_pruning", "vine_pre_pruning"] as const;
export const isPruning = (code: string): boolean =>
  (PRUNING_PROCEDURES as readonly string[]).includes(code);

/** Procédures propres à Fourmy, absentes d'Ekylibre (procedure-labels.ts est généré). */
export const FOURMY_LABELS: Readonly<Record<string, string>> = {
  vine_grafting: "Surgreffage",
  grape_pressing: "Pressurage",
  must_settling: "Débourbage",
  fermentation: "Fermentation (levurage, suivi)",
  partial_wine_transfer: "Soutirage partiel",
  complete_wine_transfer: "Soutirage complet",
  wine_blending: "Assemblage",
  enological_addition: "Ajout œnologique",
  cellar_inventory: "Inventaire de cuve",
  bulk_delivery: "Livraison en vrac",
  spirit_casking: "Entonnage",
  spirit_reduction: "Réduction",
  first_heating: "Première chauffe",
  second_heating: "Bonne chauffe",
};
const labelOf = (code: string) =>
  FOURMY_LABELS[code] ?? PROCEDURE_LABELS[code] ?? humanize(code);

const humanize = (code: string) =>
  code.replace(/_/g, " ").replace(/^\w/, (c) => c.toUpperCase());

export const PROCEDURES: ProcedureDefinition[] = DEFINITIONS.map(
  ([code, shape, category, inputKinds = [], outputKinds = []]) => ({
    code,
    label: labelOf(code),
    shape,
    category,
    inputKinds,
    outputKinds,
    legacy: false,
    icon: procedureIcon(code, shape),
    options: OPTIONS[code]?.values ?? [],
    optionsLabel: OPTIONS[code]?.label ?? null,
    optionsWhenPurpose: OPTIONS[code]?.whenPurpose ?? null,
  }),
);

const BY_CODE = new Map(PROCEDURES.map((p) => [p.code, p]));

/**
 * Définition d'une procédure. Un code inconnu du catalogue (reprise d'une
 * procédure Ekylibre rare) reste lisible : forme « travail », libellé
 * officiel d'Ekylibre, consommables acceptés.
 */
export function getProcedure(code: string): ProcedureDefinition {
  return (
    BY_CODE.get(code) ?? {
      code,
      label: labelOf(code),
      shape: "work",
      category: "general",
      inputKinds: ["phyto", "fertilizer", "seed", "other"],
      outputKinds: [],
      legacy: true,
      icon: procedureIcon(code, "work"),
      options: [],
      optionsLabel: null,
      optionsWhenPurpose: null,
    }
  );
}

export { PROCEDURE_LABELS };

/**
 * Procédures d'irrigation (docs/modele-croissance.md) : leur dose d'eau
 * (bloc `irrigation` de l'intervention) alimente le bilan hydrique des
 * parcelles ciblées.
 */
export const IRRIGATION_PROCEDURES = [
  "watering",
  "plant_watering",
  "vine_watering",
  "vine_watering_with_fertilizing",
] as const;
export const isIrrigation = (code: string): boolean =>
  (IRRIGATION_PROCEDURES as readonly string[]).includes(code);

/** Réponse de GET /procedures : catalogue + usage et suggestions de la ferme (3 dernières années). */
export type ProcedureCatalogueItem = ProcedureDefinition & {
  /** Nombre d'interventions réalisées avec cette procédure. */
  usage: number;
  /** Identifiants les plus utilisés avec cette procédure, du plus fréquent au moins fréquent. */
  suggestions: { tools: string[]; inputs: string[]; doers: string[] };
};
export type ProcedureCatalogue = {
  shapes: Record<ProcedureShape, string>;
  purposes: Record<TreatmentPurpose, string>;
  items: ProcedureCatalogueItem[];
};
