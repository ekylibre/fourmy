import { z } from "zod";

/**
 * Noms des cultures et des plantations (issue #221,
 * claudedocs/conception_renommage_parcelles.md). Le rendu des modèles est
 * fait par la base (fonction `fourmy_naming_render`) ; ce module décrit les
 * modèles, leurs variables et les échanges de l'API de renommage.
 */

/** Filières qui ont leur convention : grandes cultures (et toute famille autre que la vigne), vigne. */
export const NAMING_SECTORS = ["fieldCrops", "vine"] as const;
export type NamingSector = (typeof NAMING_SECTORS)[number];

/** Ce que nomme un modèle. */
export const NAMING_KINDS = ["production", "planting"] as const;
export type NamingKind = (typeof NAMING_KINDS)[number];

/** Variables d'un modèle, par ce qu'il nomme (clé technique → libellé à l'écran). */
export const NAMING_VARIABLES: Record<NamingKind, Record<string, string>> = {
  production: {
    parcel: "parcelle",
    activity: "activité",
    campaign: "campagne",
    sowingDate: "date de semis",
  },
  planting: {
    production: "culture",
    parcel: "parcelle",
    activity: "activité",
    variety: "cépage",
    plantingYear: "année de plantation",
    rootstock: "porte-greffe",
    product: "produit",
  },
};

export const NAMING_TEMPLATE_MAX = 200;

/** Erreur d'un modèle, ou null s'il est valide (besoins F31). */
export function namingTemplateError(template: string, kind: NamingKind): string | null {
  const t = template.trim();
  if (!t) return "Le modèle est vide.";
  if (t.length > NAMING_TEMPLATE_MAX) return `Le modèle dépasse ${NAMING_TEMPLATE_MAX} caractères.`;
  const keys = [...t.matchAll(/\{([^{}]*)\}/g)].map((m) => m[1]!);
  if (!keys.length) return "Le modèle doit contenir au moins une variable, par exemple {parcel}.";
  const allowed = NAMING_VARIABLES[kind];
  const unknown = keys.filter((k) => !(k in allowed));
  if (unknown.length) return `Variable inconnue : ${unknown.map((k) => `{${k}}`).join(", ")}.`;
  if (/[{}]/.test(t.replace(/\{[A-Za-z]+\}/g, ""))) return "Accolade sans variable.";
  return null;
}

const template = (kind: NamingKind) =>
  z.string().superRefine((t, ctx) => {
    const error = namingTemplateError(t, kind);
    if (error) ctx.addIssue({ code: z.ZodIssueCode.custom, message: error });
  });

/** Convention de nommage de la ferme ; une clé absente vaut le modèle par défaut. */
export const namingSettings = z.object({
  fieldCrops: z.object({ production: template("production") }),
  vine: z.object({ production: template("production"), planting: template("planting") }),
});
export type NamingSettings = z.infer<typeof namingSettings>;

export const nameMode = z.enum(["default", "manual"]);
export type NameMode = z.infer<typeof nameMode>;

/** Nom saisi à la main (culture, plantation, parcelle). */
export const nameInput = z.string().trim().min(1, "Le nom est vide.").max(200);

// --- Renommage (lot RN2) ---------------------------------------------------------

/** Ligne d'un aperçu : nom actuel, nom proposé, cochée par défaut ou non. */
const previewLine = z.object({
  id: z.string().uuid(),
  from: z.string().nullable(),
  to: z.string().nullable(),
  mode: nameMode,
  /** Cochée par défaut : nom par défaut, campagne en cours ou suivante (besoins F13). */
  checked: z.boolean(),
});

export const renamePreviewProduction = previewLine.extend({
  activity: z.string().nullable(),
  /** Même nom proposé qu'une autre culture de la parcelle et de la campagne (pas de date de semis). */
  duplicate: z.boolean(),
});
export type RenamePreviewProduction = z.infer<typeof renamePreviewProduction>;

export const renamePreviewPlanting = previewLine.extend({
  /** Culture de vigne sous laquelle la plantation se range, ou null. */
  productionId: z.string().uuid().nullable(),
  variety: z.string(),
});
export type RenamePreviewPlanting = z.infer<typeof renamePreviewPlanting>;

export const renamePreview = z.object({
  /** Parcelle renommée, ou null pour le renommage d'une culture seule. */
  parcel: z.object({ id: z.string().uuid(), from: z.string(), to: z.string() }).nullable(),
  campaigns: z.array(
    z.object({ year: z.number().int(), current: z.boolean(), productions: z.array(renamePreviewProduction) }),
  ),
  plantings: z.array(renamePreviewPlanting),
});
export type RenamePreview = z.infer<typeof renamePreview>;

/** Renommer une parcelle, et en cascade les cultures et plantations cochées. */
export const parcelRename = z.object({
  name: nameInput,
  productions: z.array(z.string().uuid()).max(2000).default([]),
  plantings: z.array(z.string().uuid()).max(2000).default([]),
});
export type ParcelRename = z.input<typeof parcelRename>;

/** Renommer une culture (null : retour au nom par défaut), et en cascade ses plantations cochées. */
export const productionRename = z.object({
  name: nameInput.nullable(),
  plantings: z.array(z.string().uuid()).max(2000).default([]),
});
export type ProductionRename = z.input<typeof productionRename>;

/** Renommer une plantation (null : retour au nom par défaut). */
export const plantingRename = z.object({ name: nameInput.nullable() });
export type PlantingRename = z.infer<typeof plantingRename>;

/** Résultat d'un renommage : noms changés. */
export const renameResult = z.object({ renamed: z.number().int() });
export type RenameResult = z.infer<typeof renameResult>;

// --- Convention de nommage (lot RN6) ---------------------------------------------

/** Modèles à essayer pour une filière (aperçu) ; absent : celui de la ferme. */
export const namingPreviewQuery = z.object({
  sector: z.enum(NAMING_SECTORS),
  production: template("production").optional(),
  planting: template("planting").optional(),
});
export type NamingPreviewQuery = z.infer<typeof namingPreviewQuery>;

/**
 * Aperçu d'un changement de convention (besoins F27, F32) : exemples, puis
 * les noms par défaut qui changeraient, groupés par parcelle. Cochés : la
 * campagne en cours et les suivantes ; les campagnes passées ne le sont pas.
 */
export const namingPreview = z.object({
  sector: z.enum(NAMING_SECTORS),
  examples: z.array(z.object({ from: z.string().nullable(), to: z.string() })),
  parcels: z.array(
    z.object({
      id: z.string().uuid(),
      name: z.string(),
      campaigns: renamePreview.shape.campaigns,
      plantings: z.array(renamePreviewPlanting),
    }),
  ),
  total: z.number().int(),
});
export type NamingPreview = z.infer<typeof namingPreview>;

/** Appliquer la convention enregistrée aux cultures et plantations cochées. */
export const namingApply = z.object({
  productions: z.array(z.string().uuid()).max(20000).default([]),
  plantings: z.array(z.string().uuid()).max(20000).default([]),
});
export type NamingApply = z.input<typeof namingApply>;
