import { z } from "zod";
import { geoJsonGeometry, isoDateTime, uuid } from "./primitives.js";
import { controlFinding } from "./certification.js";

/**
 * Déclaration PAC (lot PA2, claudedocs/conception_pac.md §3) : la
 * déclaration d'une campagne, ses îlots, ses parcelles PAC et ses éléments
 * du paysage. Géométries GeoJSON WGS 84 ; surfaces en m².
 */

/**
 * - `filed` : déposée, venue d'un dossier telepac importé ;
 * - `draft` : brouillon préparé dans Fourmy ;
 * - `archived` : brouillon gardé après le réimport du dossier déposé.
 */
export const capDeclarationStatus = z.enum(["draft", "filed", "archived"]);
export type CapDeclarationStatus = z.infer<typeof capDeclarationStatus>;

/** Filiation de l'îlot avec l'îlot de référence de telepac. */
export const capIsletFiliation = z.enum(["reference", "modified", "new"]);
export type CapIsletFiliation = z.infer<typeof capIsletFiliation>;

/** Origine d'une parcelle PAC : fichier importé, tirée de l'assolement, dessinée. */
export const capParcelOrigin = z.enum(["import", "derived", "manual"]);
export type CapParcelOrigin = z.infer<typeof capParcelOrigin>;

/** Point à vérifier laissé par la préparation (lot PA4). */
export const capToCheck = z.object({
  code: z.enum(["precision", "crop-changed", "no-crop", "cover-code", "new-islet"]),
  message: z.string(),
});
export type CapToCheck = z.infer<typeof capToCheck>;

export const capParcel = z.object({
  id: uuid,
  number: z.number().int().positive(),
  cropCode: z.string().nullable(),
  precision: z.string().nullable(),
  secondaryCode: z.string().nullable(),
  seedProduction: z.boolean(),
  iae: z.boolean(),
  noPhyto: z.boolean(),
  /** Bordure : numéro de la parcelle de rattachement. */
  attachedNumber: z.number().int().nullable(),
  variety: z.string().nullable(),
  interRow: z.string().nullable(),
  /** Surface admissible du fichier déposé. */
  declaredAreaM2: z.number().nullable(),
  /** Surface graphique, calculée en Lambert 93. */
  areaM2: z.number(),
  landParcelId: uuid.nullable(),
  productionId: uuid.nullable(),
  origin: capParcelOrigin,
  /** Années consécutives en herbe jusqu'à la campagne (préparation) ; null hors herbe ou inconnu. */
  grassAge: z.number().int().nullable(),
  toCheck: z.array(capToCheck),
  geometry: geoJsonGeometry,
});
export type CapParcel = z.infer<typeof capParcel>;

export const capIslet = z.object({
  id: uuid,
  number: z.number().int().positive(),
  /** Numéro de l'îlot de référence (12 chiffres) ; null pour un nouvel îlot. */
  reference: z.string().nullable(),
  filiation: capIsletFiliation,
  changeReason: z.string().nullable(),
  toCheck: z.array(capToCheck),
  communeInsee: z.string().nullable(),
  areaM2: z.number(),
  geometry: geoJsonGeometry,
  parcels: z.array(capParcel),
});
export type CapIslet = z.infer<typeof capIslet>;

export const capLandscapeItem = z.object({
  id: uuid,
  kind: z.enum(["sna", "zdh"]),
  ref: z.string().nullable(),
  creationRef: z.string().nullable(),
  category: z.string().nullable(),
  /** Type de SNA (« V4 »…). */
  type: z.string().nullable(),
  widthM: z.number().nullable(),
  /** Densité de végétation (ZDH). */
  density: z.string().nullable(),
  featureId: uuid.nullable(),
  geometry: geoJsonGeometry,
});
export type CapLandscapeItem = z.infer<typeof capLandscapeItem>;

/**
 * Écart entre le brouillon et la déclaration déposée (lot PA7) : îlots et
 * parcelles (« îlot.parcelle ») ajoutés ou retirés, cultures changées,
 * surfaces à plus de 1 %.
 */
export const capFilingDiff = z.object({
  islets: z.object({ added: z.array(z.number().int()), removed: z.array(z.number().int()) }),
  parcels: z.object({
    added: z.array(z.string()),
    removed: z.array(z.string()),
    cropChanged: z.array(z.object({ ref: z.string(), from: z.string(), to: z.string() })),
    areaChanged: z.array(z.object({ ref: z.string(), fromM2: z.number(), toM2: z.number(), gapPct: z.number() })),
  }),
  empty: z.boolean(),
});
export type CapFilingDiff = z.infer<typeof capFilingDiff>;

const declarationFields = {
  id: uuid,
  year: z.number().int(),
  status: capDeclarationStatus,
  revision: z.number().int(),
  pacage: z.string().nullable(),
  xsd: z.string().nullable(),
  sourceImportId: uuid.nullable(),
  /** Reprise d'un import antérieur à PA2 : sans attributs bruts, à réimporter pour l'aller-retour. */
  backfilled: z.boolean(),
  /** Brouillon : déclaration de départ et version de l'assolement (lot PA4). */
  preparedFrom: z
    .object({
      declarationId: uuid.nullable(),
      cropPlan: z.object({ id: uuid, version: z.number().int().nullable(), status: z.string() }).nullable(),
      at: isoDateTime,
    })
    .nullable(),
  /** Brouillon archivé : écart avec la déclaration déposée, calculé au réimport (lot PA7). */
  archived: z.object({ at: isoDateTime, diff: capFilingDiff }).nullable(),
  updatedAt: isoDateTime,
};

/** Résumé d'une déclaration (liste). */
export const capDeclarationSummary = z.object({
  ...declarationFields,
  isletCount: z.number().int(),
  parcelCount: z.number().int(),
});
export type CapDeclarationSummary = z.infer<typeof capDeclarationSummary>;

/** `GET /cap/declarations`. */
export const capDeclarationList = z.object({ declarations: z.array(capDeclarationSummary) });
export type CapDeclarationList = z.infer<typeof capDeclarationList>;

/** `GET /cap/declarations/:year` : la déclaration de la campagne (`?status=`, déposée par défaut). */
export const capDeclaration = z.object({
  ...declarationFields,
  islets: z.array(capIslet),
  landscape: z.array(capLandscapeItem),
});
export type CapDeclaration = z.infer<typeof capDeclaration>;

/** `POST /cap/declarations/:year/prepare` : brouillon tiré de l'assolement (lot PA4). */
export const capPrepareRequest = z.object({
  /** create : nouveau brouillon ; update : recalcul des parcelles tirées de l'assolement. */
  mode: z.enum(["create", "update"]).default("create"),
});
export type CapPrepareRequest = z.infer<typeof capPrepareRequest>;

/** Haie de la BD TOPO sans SNA à moins de 5 m : proposée, pas ajoutée. */
export const capHedgeProposal = z.object({
  id: z.string(),
  lengthM: z.number(),
  geometry: geoJsonGeometry,
});
export type CapHedgeProposal = z.infer<typeof capHedgeProposal>;

export const capPrepareResult = z.object({
  declaration: capDeclaration,
  report: z.object({
    mode: z.enum(["create", "update"]),
    /** Déclaration déposée de départ (campagne). */
    fromYear: z.number().int().nullable(),
    islets: z.number().int(),
    newIslets: z.number().int(),
    parcels: z.number().int(),
    copied: z.number().int(),
    kept: z.number().int(),
    replaced: z.number().int(),
    toCheck: z.number().int(),
    landscape: z.number().int(),
    hedges: z.array(capHedgeProposal),
    /** BD TOPO injoignable : pas de proposition de haies. */
    hedgesUnavailable: z.string().nullable(),
  }),
});
export type CapPrepareResult = z.infer<typeof capPrepareResult>;

/*
 * Écritures sur le brouillon (lot PA5) : chaque écriture porte la révision
 * lue (`If-Match`), l'incrémente et rend les contrôles recalculés dans la
 * même transaction.
 */
const capCode = z.string().regex(/^[A-Z0-9]{3}$/);
const capPrecision = z.string().regex(/^\d{3}$/);
const surface = geoJsonGeometry.refine((g) => g.type === "Polygon" || g.type === "MultiPolygon", "Polygone attendu.");

export const capIsletWrite = z.object({
  number: z.number().int().positive().optional(),
  communeInsee: z.string().regex(/^[0-9AB]{5}$/).nullable().optional(),
  geometry: surface.optional(),
  /** Motif du changement de contour : exigé quand la géométrie change. */
  changeReason: z.string().trim().min(3).max(500).optional(),
});
export type CapIsletWrite = z.infer<typeof capIsletWrite>;

export const capParcelWrite = z.object({
  isletId: uuid.optional(),
  number: z.number().int().positive().optional(),
  cropCode: capCode.nullable().optional(),
  precision: capPrecision.nullable().optional(),
  secondaryCode: capCode.nullable().optional(),
  seedProduction: z.boolean().optional(),
  iae: z.boolean().optional(),
  noPhyto: z.boolean().optional(),
  attachedNumber: z.number().int().positive().nullable().optional(),
  geometry: surface.optional(),
});
export type CapParcelWrite = z.infer<typeof capParcelWrite>;

export const capLandscapeWrite = z.object({
  kind: z.enum(["sna", "zdh"]).optional(),
  type: z.string().regex(/^[A-Z][0-9]$/).nullable().optional(),
  widthM: z.number().positive().max(1000).nullable().optional(),
  geometry: geoJsonGeometry.optional(),
  changeReason: z.string().trim().max(500).nullable().optional(),
});
export type CapLandscapeWrite = z.infer<typeof capLandscapeWrite>;

/** `POST …/fixes` : corrections proposées pour IP15 (rogner), IP04 (créer une parcelle), IP14 (retirer la partie commune). */
export const capFixRequest = z.discriminatedUnion("rule", [
  z.object({ rule: z.literal("IP15"), parcelId: uuid }),
  z.object({ rule: z.literal("IP04"), isletId: uuid }),
  /** La partie commune est retirée de `trimId`, `keepId` reste entière. */
  z.object({ rule: z.literal("IP14"), keepId: uuid, trimId: uuid }),
]);
export type CapFixRequest = z.infer<typeof capFixRequest>;

export const capWriteResult = z.object({
  revision: z.number().int(),
  /** Objet créé ou modifié, s'il en reste un. */
  id: uuid.nullable(),
  blocking: z.number().int(),
  findings: z.array(controlFinding),
});
export type CapWriteResult = z.infer<typeof capWriteResult>;
