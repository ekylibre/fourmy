import { z } from "zod";
import { isoDateTime } from "./primitives.js";

/**
 * ZNT bâtiments (#222, claudedocs/conception_znt_batiments.md) : bâtiments et
 * lieux sensibles autour des parcelles, saisies et corrections de l'exploitant.
 */

export const receptorCategory = z.enum(["dwelling", "vulnerable", "livestock", "other"]);
export type ReceptorCategory = z.infer<typeof receptorCategory>;

export const RECEPTOR_CATEGORY_LABELS: Record<ReceptorCategory, string> = {
  dwelling: "Habitation",
  vulnerable: "Lieu accueillant des personnes vulnérables",
  livestock: "Bâtiment d'élevage",
  other: "Autre bâtiment",
};

const position = z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)]);
const ring = z.array(position).min(4).max(2000);

/** Lieu saisi par l'exploitant : un point (école pointée) ou un contour. */
export const zntReceptorWrite = z.object({
  category: receptorCategory,
  /** Libellé libre : un établissement, jamais le nom d'une personne. */
  name: z.string().trim().min(1).max(120).nullish(),
  geometry: z.discriminatedUnion("type", [
    z.object({ type: z.literal("Point"), coordinates: position }),
    z.object({ type: z.literal("Polygon"), coordinates: z.array(ring).min(1).max(20) }),
  ]),
});
export type ZntReceptorWrite = z.infer<typeof zntReceptorWrite>;

/** Correction d'un objet IGN : nouvelle catégorie, ou null pour l'ignorer. */
export const zntOverrideWrite = z.object({
  category: receptorCategory.nullable(),
  note: z.string().trim().max(500).nullish(),
});
export type ZntOverrideWrite = z.infer<typeof zntOverrideWrite>;

export const zntReceptorSource = z.enum(["ign_building", "ign_activity", "manual", "place"]);

export const zntReceptorProperties = z.object({
  id: z.string(),
  source: zntReceptorSource,
  category: receptorCategory,
  /** Catégorie IGN d'origine quand l'exploitant l'a corrigée. */
  ignCategory: receptorCategory.nullable(),
  /** Objet IGN que l'exploitant a choisi d'ignorer (montré grisé, sans ZNT). */
  ignored: z.boolean(),
  ignUsage: z.string().nullable(),
  name: z.string().nullable(),
  note: z.string().nullable(),
});
export type ZntReceptorProperties = z.infer<typeof zntReceptorProperties>;

export const zntReceptors = z.object({
  type: z.literal("FeatureCollection"),
  features: z.array(z.object({ type: z.literal("Feature"), geometry: z.unknown(), properties: zntReceptorProperties })),
  sync: z
    .object({ syncedAt: isoDateTime, items: z.number().int(), lastError: z.string().nullable() })
    .nullable(),
});
export type ZntReceptors = z.infer<typeof zntReceptors>;

const meters = z.number().min(0).max(200);

/** Réglage ZNT bâtiments de la ferme (GET/PUT /settings/znt). */
export const farmZntSettings = z.object({
  charter: z.object({ department: z.string().trim().min(1).max(80), approvedOn: z.string().date().nullable() }).nullable(),
  farmDwelling: z.union([z.literal("rule"), meters]),
  livestockM: meters,
  vulnerableM: meters,
  otherM: meters,
  products: z
    .record(
      z.string().max(16),
      z.object({ authorizationM: meters.nullish(), endocrine: z.boolean().optional(), extraM: meters.nullish() }),
    )
    .refine((r) => Object.keys(r).length <= 500, "500 produits au plus."),
  highCropActivities: z.record(z.string().uuid(), z.boolean()).default({}),
});
export type FarmZntSettingsDto = z.infer<typeof farmZntSettings>;
export interface FarmZntSettingsResponse {
  settings: FarmZntSettingsDto;
  isDefault: boolean;
  /** Texte appliqué par les règles. */
  rulesVersion: string;
}

const zntWidth = z.object({ category: z.enum(["dwelling", "farm_dwelling", "vulnerable", "livestock", "other"]), distanceM: z.number().min(0).max(200) });

/** Zone travaillée réduite (POST /phyto/znt/reduce) : parcelles d'une saisie, largeurs retenues par le contrôle. */
export const zntReduceRequest = z.object({
  at: isoDateTime,
  targets: z.array(z.object({ kind: z.string(), id: z.string().uuid(), workingZone: z.unknown().optional() })).min(1).max(500),
  zntWaterM: z.number().positive().max(500).nullable(),
  receptorZnt: z.array(zntWidth).max(10).default([]),
});
export type ZntReduceRequest = z.infer<typeof zntReduceRequest>;

export interface ZntReduceResult {
  targets: {
    parcelId: string;
    /** Zone réduite (MultiPolygon) ; null quand rien n'est à retirer. */
    zone: unknown;
    areaM2: number;
    removedM2: number;
    fromM2: number;
  }[];
}

/** Bande bâtiments d'une intervention : partie des zones traitées dans une ZNT bâtiments, et les bâtiments en cause. */
export interface ZntBuildingsMap {
  band: unknown;
  receptors: { type: "FeatureCollection"; features: unknown[] };
}
