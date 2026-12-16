import { z } from "zod";
import {
  uuid,
  farmId,
  validRange,
  geoJsonGeometry,
  shape3d,
  auditFields,
} from "../primitives.js";

/** Bâtiment, local ou lieu de stockage. */
export const place = z
  .object({ id: uuid, farmId, name: z.string().min(1) })
  .merge(auditFields);
export type Place = z.infer<typeof place>;

/** Version d'un lieu : emprise, hauteur, provenance de la géométrie. */
export const placeVersion = z.object({
  id: uuid,
  placeId: uuid,
  kind: z.enum(["building", "room", "storage"]),
  footprint: geoJsonGeometry.optional(), // Polygon EPSG:4326
  heightM: z.number().positive().optional(),
  source: z.enum(["ign", "ekylibre", "manual"]),
  valid: validRange,
  /** Bâtiment qui contient un local ou un lieu de stockage (#230). */
  parentId: uuid.nullish(),
  /** Bâtiment BD TOPO d'origine, quand le contour vient de l'IGN. */
  ignId: z.string().nullish(),
  /** Usage d'un bâtiment (ZNT bâtiments, #222) ; absent : non renseigné, sans ZNT. */
  usage: z.enum(["dwelling", "livestock", "storage", "cellar", "workshop", "other"]).nullish(),
});
export type PlaceVersion = z.infer<typeof placeVersion>;

/** Usage d'un bâtiment : l'habitation et l'élevage portent une ZNT (#222). */
export const placeUsage = z.enum(["dwelling", "livestock", "storage", "cellar", "workshop", "other"]);
export type PlaceUsage = z.infer<typeof placeUsage>;
export const PLACE_USAGE_LABELS: Record<PlaceUsage, string> = {
  dwelling: "Habitation",
  livestock: "Élevage",
  storage: "Stockage",
  cellar: "Chai",
  workshop: "Atelier",
  other: "Autre",
};

export const placeKind = z.enum(["building", "room", "storage"]);
export type PlaceKind = z.infer<typeof placeKind>;
export const PLACE_KIND_LABELS: Record<PlaceKind, string> = {
  building: "Bâtiment",
  room: "Local",
  storage: "Lieu de stockage",
};

/** Lieu avec sa version valide à la date demandée (GET /places?at=). */
export const placeAt = z.object({
  id: uuid,
  name: z.string(),
  version: placeVersion,
  /** « fallback » : lieu de repli créé par Fourmy (« Stock non localisé »). */
  role: z.enum(["fallback"]).nullish(),
  retiredOn: z.string().nullish(),
});
export type PlaceAt = z.infer<typeof placeAt>;

/**
 * Nature d'un contenant. `vat` : foudre ; `cask` : fût. `barrel` est l'ancien
 * nom du fût (reprise Ekylibre) : lisible, mais on n'en crée plus (lot VI8).
 */
export const containerKind = z.enum(["tank", "vat", "cask", "silo", "barrel"]);
export type ContainerKind = z.infer<typeof containerKind>;
/** Natures proposées à la création. */
export const containerKindWrite = z.enum(["tank", "vat", "cask", "silo"]);
export const CONTAINER_KIND_LABELS: Record<ContainerKind, string> = {
  tank: "Cuve",
  vat: "Foudre",
  cask: "Fût",
  silo: "Silo",
  barrel: "Fût",
};

/** Matériau d'un contenant. */
export const containerMaterial = z.enum(["stainless", "concrete", "fiberglass", "enamelled_steel", "oak", "other"]);
export type ContainerMaterial = z.infer<typeof containerMaterial>;
export const CONTAINER_MATERIAL_LABELS: Record<ContainerMaterial, string> = {
  stainless: "Inox",
  concrete: "Béton",
  fiberglass: "Fibre de verre",
  enamelled_steel: "Acier émaillé",
  oak: "Chêne",
  other: "Autre",
};

/** Attributs d'un fût ou d'un foudre : origine du bois, chauffe, année, état. */
export const caskAttrs = z.object({
  woodOrigin: z.string().trim().max(60).optional(),
  toast: z.enum(["light", "medium", "medium_plus", "heavy"]).optional(),
  year: z.number().int().min(1900).max(2100).optional(),
  state: z.enum(["new", "red", "old"]).optional(),
});
export type CaskAttrs = z.infer<typeof caskAttrs>;
export const CASK_TOAST_LABELS = { light: "Chauffe légère", medium: "Chauffe moyenne", medium_plus: "Chauffe moyenne plus", heavy: "Chauffe forte" } as const;
export const CASK_STATE_LABELS = { new: "Neuf", red: "Roux", old: "Vieux" } as const;

/** Contenant : cuve, foudre, fût, silo. */
export const container = z
  .object({
    id: uuid,
    farmId,
    placeId: uuid,
    name: z.string().min(1),
    /** Numéro peint sur le contenant, unique dans la ferme. */
    code: z.string().nullable().optional(),
    /** Date de réforme : le contenant n'existe plus après. */
    retiredOn: z.string().nullable().optional(),
  })
  .merge(auditFields);
export type Container = z.infer<typeof container>;

/** Version d'un contenant : capacité et position 3D locale (ADR-10). */
export const containerVersion = z.object({
  id: uuid,
  containerId: uuid,
  kind: containerKind,
  capacityL: z.number().positive(),
  shape3d: shape3d.nullable(),
  placement: z.enum(["auto", "manual"]),
  material: containerMaterial.nullable().optional(),
  attrs: caskAttrs.nullable().optional(),
  valid: validRange,
});
export type ContainerVersion = z.infer<typeof containerVersion>;

/** Repositionnement 3D d'une cuve (PATCH /containers/:id/placement). */
export const containerPlacementWrite = z.object({ shape3d });
export type ContainerPlacementWrite = z.infer<typeof containerPlacementWrite>;

/**
 * Contenu d'un contenant à une date (US-9). Lot VI8 : seuls les mouvements en
 * volume comptent (l, hl, m³ convertis) ; l'alcool pur se suit à part et le
 * TAV vaut alcool pur / volume. Les mouvements dans une autre unité sont
 * ignorés et comptés (`ignoredMovements`).
 */
export const containerContents = z.object({
  containerId: uuid,
  at: z.string().datetime({ offset: true }),
  volumeL: z.number().nonnegative(),
  /** Litres d'alcool pur ; null si aucun mouvement ne le renseigne. */
  pureAlcoholL: z.number().nullable().optional(),
  /** Titre alcoométrique volumique (% vol) ; null sans alcool pur connu. */
  abv: z.number().nullable().optional(),
  ignoredMovements: z.number().int().nonnegative().optional(),
  composition: z.array(
    z.object({
      lotId: uuid,
      lotCode: z.string(),
      share: z.number().min(0).max(1),
      volumeL: z.number().optional(),
      pureAlcoholL: z.number().nullable().optional(),
      attrs: z.record(z.string(), z.unknown()).optional(), // millésime, cépages, appellation
    }),
  ),
  lastMovements: z.array(
    z.object({
      occurredAt: z.string().datetime({ offset: true }),
      quantityL: z.number(),
      cause: z.string(),
    }),
  ),
});
export type ContainerContents = z.infer<typeof containerContents>;

/** Matériel. */
export const equipment = z
  .object({
    id: uuid,
    farmId,
    name: z.string().min(1),
    kind: z.string(),
    state: z.string().optional(),
  })
  .merge(auditFields);
export type Equipment = z.infer<typeof equipment>;

/** Rattachement d'un traceur à un matériel dans le temps (Traccar). */
export const trackerBinding = z.object({
  id: uuid,
  farmId,
  equipmentId: uuid,
  source: z.literal("traccar"),
  deviceId: z.string(),
  valid: validRange,
});
export type TrackerBinding = z.infer<typeof trackerBinding>;

/**
 * Correction d'une erreur de saisie sur la version courante d'une cuve
 * (POST /containers/:id/corrections). À distinguer d'un changement physique
 * (nouvelle version datée) : la correction répare aussi l'historique, et elle
 * est tracée dans le journal d'audit avec son motif.
 */
export const containerCorrectionWrite = z
  .object({
    capacityL: z.number().positive().optional(),
    kind: containerKind.optional(),
    reason: z.string().trim().min(3),
  })
  .refine((v) => v.capacityL !== undefined || v.kind !== undefined, {
    message: "Rien à corriger : préciser capacityL ou kind.",
  });
export type ContainerCorrectionWrite = z.infer<typeof containerCorrectionWrite>;

/** Cuve avec sa version valide à la date demandée (GET /containers?at=). */
export const containerAt = z.object({
  id: uuid,
  placeId: uuid,
  name: z.string(),
  code: z.string().nullable().optional(),
  retiredOn: z.string().nullable().optional(),
  version: containerVersion,
});
export type ContainerAt = z.infer<typeof containerAt>;

const isoDay = z.string().regex(/^\d{4}-\d{2}-\d{2}$/, "Date attendue (AAAA-MM-JJ).");

/** Création d'un contenant (POST /containers, lot VI8). */
export const containerCreate = z.object({
  placeId: uuid,
  name: z.string().trim().min(1).max(80),
  code: z.string().trim().min(1).max(30).nullable().optional(),
  kind: containerKindWrite,
  capacityL: z.number().positive().max(1_000_000),
  material: containerMaterial.nullable().optional(),
  attrs: caskAttrs.nullable().optional(),
  /** Mise en service ; par défaut aujourd'hui. */
  since: isoDay.optional(),
});
export type ContainerCreate = z.infer<typeof containerCreate>;

/**
 * Fûts en série (POST /containers/batch) : `prefix` + numéro, de `from` à
 * `to` (500 au plus) ; le nom sert aussi de numéro peint.
 */
export const containerBatch = containerCreate
  .omit({ name: true, code: true })
  .extend({
    prefix: z.string().trim().max(20).default(""),
    from: z.number().int().min(0).max(99_999),
    to: z.number().int().min(0).max(99_999),
    /** Chiffres du numéro (0 : sans zéros devant). */
    digits: z.number().int().min(0).max(5).default(0),
  })
  .refine((b) => b.to >= b.from && b.to - b.from < 500, { message: "De 1 à 500 contenants par série.", path: ["to"] });
export type ContainerBatch = z.input<typeof containerBatch>;

/**
 * Modification d'un contenant (PATCH /containers/:id) : nom, numéro, bâtiment,
 * matériau et attributs. La capacité et la nature se corrigent par
 * `POST /containers/:id/corrections` (tracé avec son motif).
 */
export const containerUpdate = z
  .object({
    name: z.string().trim().min(1).max(80).optional(),
    code: z.string().trim().min(1).max(30).nullable().optional(),
    placeId: uuid.optional(),
    material: containerMaterial.nullable().optional(),
    attrs: caskAttrs.nullable().optional(),
  })
  .refine((v) => Object.keys(v).length > 0, { message: "Rien à modifier." });
export type ContainerUpdate = z.infer<typeof containerUpdate>;

/** Réforme (POST /containers/:id/retire) : refusée tant que le contenant n'est pas vide. */
export const containerRetire = z.object({ retiredOn: isoDay, reason: z.string().trim().max(200).optional() });
export type ContainerRetire = z.infer<typeof containerRetire>;
