import { z } from "zod";
import { isoDate, uuid } from "./primitives.js";
import { placeKind, placeUsage } from "./entities/batiments.js";

/**
 * Créer et gérer les bâtiments, locaux et lieux de stockage (issue #230,
 * claudedocs/conception_batiments.md §4).
 */

/** Contour d'un lieu : un polygone simple, au plus 2 000 sommets (§6). */
const ring = z.array(z.tuple([z.number().min(-180).max(180), z.number().min(-90).max(90)])).min(4);
export const placeFootprint = z
  .object({ type: z.literal("Polygon"), coordinates: z.array(ring).min(1) })
  .refine((p) => p.coordinates.reduce((n, r) => n + r.length, 0) <= 2000, "Contour trop détaillé (2 000 sommets au plus).");
export type PlaceFootprint = z.infer<typeof placeFootprint>;

export const placeCreate = z.object({
  name: z.string().trim().min(1).max(120),
  kind: placeKind,
  /** Bâtiment qui contient le local ou le lieu de stockage. */
  parentId: uuid.nullish(),
  /** Mise en service ; par défaut aujourd'hui. */
  since: isoDate.optional(),
  footprint: placeFootprint.nullish(),
  heightM: z.number().positive().max(100).nullish(),
  /** Bâtiment BD TOPO choisi au clic : la source devient « ign ». */
  ignId: z.string().max(64).nullish(),
  /** Usage (ZNT bâtiments, #222). */
  usage: placeUsage.nullish(),
});
export type PlaceCreate = z.infer<typeof placeCreate>;

export const placeRename = z.object({ name: z.string().trim().min(1).max(120) });
export type PlaceRename = z.infer<typeof placeRename>;

/**
 * Nouvelle version d'un lieu à une date d'effet. Si `on` est le début de la
 * version courante, elle est corrigée en place. `null` efface un champ.
 */
export const placeVersionWrite = z.object({
  on: isoDate,
  kind: placeKind.optional(),
  parentId: uuid.nullish(),
  footprint: placeFootprint.nullish(),
  heightM: z.number().positive().max(100).nullish(),
  usage: placeUsage.nullish(),
});
export type PlaceVersionWrite = z.infer<typeof placeVersionWrite>;

/** Bâtiments sous un clic : propositions IGN et lieux déjà connus. */
export const placeIdentify = z.object({
  ign: z.array(
    z.object({
      ignId: z.string(),
      footprint: placeFootprint,
      heightM: z.number().nullable(),
      areaM2: z.number(),
      /** Lieu de la ferme qui reprend déjà ce bâtiment. */
      knownPlaceId: uuid.nullable(),
      /** Bâtiment IGN en plusieurs morceaux : seul le plus grand est proposé. */
      partial: z.boolean(),
    }),
  ),
  places: z.array(z.object({ id: uuid, name: z.string(), kind: placeKind })),
  ignUnavailable: z.boolean(),
});
export type PlaceIdentify = z.infer<typeof placeIdentify>;

/** Ce que contient un lieu à une date (Ma ferme, panneau de la carte). */
export const placeSummary = z.object({
  id: uuid,
  at: z.string(),
  containers: z.array(z.object({ id: uuid, name: z.string(), volumeL: z.number(), capacityL: z.number() })),
  stock: z.array(z.object({ lotId: uuid, lotCode: z.string().nullable(), articleName: z.string(), quantity: z.number(), unit: z.string() })),
  children: z.array(z.object({ id: uuid, name: z.string(), kind: placeKind })),
  /** Personne ne cite ce lieu : il peut être supprimé définitivement. */
  deletable: z.boolean(),
});
export type PlaceSummary = z.infer<typeof placeSummary>;

/** Déplacer un contenant vers un autre lieu à une date (D8). */
export const containerMove = z.object({ placeId: uuid, on: isoDate });
export type ContainerMove = z.infer<typeof containerMove>;

/**
 * Aperçu du retrait d'un lieu à une date (D7, F15 à F17) : ce qu'il faut
 * déplacer d'abord, et ce qui empêche le retrait.
 */
export const placeRetireBlocker = z.enum(["later_movement", "later_intervention", "later_version", "fallback"]);
export const placeRetirePreview = z.object({
  on: isoDate,
  containers: z.array(z.object({ id: uuid, name: z.string(), volumeL: z.number(), suggestedPlaceId: uuid.nullable() })),
  stock: z.array(z.object({ lotId: uuid, lotCode: z.string().nullable(), articleName: z.string(), quantity: z.number(), unit: z.string() })),
  /** Lieu proposé pour le stock rangé au lieu. */
  suggestedStockPlaceId: uuid.nullable(),
  children: z.array(z.object({ id: uuid, name: z.string(), kind: placeKind, suggestedParentId: uuid.nullable() })),
  blockers: z.array(z.object({ kind: placeRetireBlocker, label: z.string() })),
});
export type PlaceRetirePreview = z.infer<typeof placeRetirePreview>;

/** Retirer un lieu : une destination par contenant, pour le stock et pour chaque local. */
export const placeRetire = z.object({
  on: isoDate,
  containers: z.array(z.object({ id: uuid, to: z.union([z.object({ placeId: uuid }), z.object({ retire: z.literal(true) })]) })).max(2000),
  stock: z.object({ placeId: uuid }).nullable(),
  children: z.array(z.object({ id: uuid, to: z.union([z.object({ parentId: uuid.nullable() }), z.object({ retire: z.literal(true) })]) })).max(500),
});
export type PlaceRetire = z.infer<typeof placeRetire>;

export const placeRetireResult = z.object({ moved: z.number(), retired: z.number(), transferred: z.number(), children: z.number() });
export type PlaceRetireResult = z.infer<typeof placeRetireResult>;
