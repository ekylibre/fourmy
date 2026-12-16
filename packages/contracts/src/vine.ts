import { z } from "zod";
import { isoDate } from "./primitives.js";

/**
 * Vigne (claudedocs/conception_vigne.md) : plantations du CVI sous la
 * parcelle viticole, datées (lot VI1), et résumé viticole d'une parcelle.
 */

/** Référence cadastrale normalisée : INSEE (5) - préfixe (3) - section (2) - numéro (4). */
export const cadastralRef = z.string().regex(/^[0-9][0-9AB][0-9]{3}-[0-9]{3}-[0-9A-Z]{2}-[0-9]{4}$/);

export const vinePlantingSource = z.enum(["cvi", "manual"]);
export type VinePlantingSource = z.infer<typeof vinePlantingSource>;

export const vinePlantingStatus = z.enum(["planted", "grubbed"]);
export type VinePlantingStatus = z.infer<typeof vinePlantingStatus>;

export const VINE_PLANTING_STATUS_LABELS: Record<VinePlantingStatus, string> = {
  planted: "Plantée",
  grubbed: "Arrachée",
};

const code = z.string().min(1).max(20);
const spacingCm = z.number().int().positive().lt(1000);

/** Attributs datés d'une plantation (une version). */
export const vinePlantingAttributes = z.object({
  landParcelId: z.string().uuid().nullable(),
  areaM2: z.number().positive(),
  varietyCode: code.nullable(),
  varietyLabel: z.string().min(1).max(120),
  color: z.string().max(20).nullable(),
  rootstockCode: code.nullable(),
  rootstockLabel: z.string().max(120).nullable(),
  productCode: code.nullable(),
  productLabel: z.string().max(250).nullable(),
  cru: z.string().max(60).nullable(),
  /** null : date inconnue (campagne 9999 du CVI). */
  plantedOn: isoDate.nullable(),
  /** « 2006-2007 ». */
  plantingCampaign: z.string().regex(/^\d{4}-\d{4}$/).nullable(),
  plantSpacingCm: spacingCm.nullable(),
  rowSpacingCm: spacingCm.nullable(),
  motive: z.string().max(120).nullable(),
  /** Première campagne de production saisie à la main (V11). */
  productionStartOverride: z.number().int().min(1900).max(2200).nullable(),
  status: vinePlantingStatus,
});
export type VinePlantingAttributes = z.infer<typeof vinePlantingAttributes>;

/** Une plantation à une date, avec ses valeurs calculées. */
export const vinePlanting = vinePlantingAttributes.extend({
  id: z.string().uuid(),
  versionId: z.string().uuid(),
  cadastralRef,
  orderNo: z.string().min(1).max(10),
  source: vinePlantingSource,
  /** Nom (issue #221) : null tant que la plantation n'est rattachée à aucune parcelle. */
  name: z.string().nullable(),
  nameMode: z.enum(["default", "manual"]),
  validFrom: z.string(),
  validTo: z.string().nullable(),
  /** Pieds par hectare, d'après les écartements. */
  densityPerHa: z.number().nullable(),
  /** Première campagne de production : saisie, sinon calculée par la règle du produit. */
  firstProductionCampaign: z.number().int().nullable(),
  /** D'où vient la règle d'entrée en production. */
  productionRule: z.enum(["override", "appellation", "farm", "unknown_date"]),
  /** Identifiant de l'appellation reconnue dans le libellé produit (« cognac »), ou null. */
  appellation: z.string().nullable(),
});
export type VinePlanting = z.infer<typeof vinePlanting>;

/** Création d'une plantation (import du CVI ou saisie). */
export const vinePlantingCreate = vinePlantingAttributes.extend({
  cadastralRef,
  orderNo: z.string().min(1).max(10),
  source: vinePlantingSource,
  validFrom: z.string().optional(),
});
export type VinePlantingCreate = z.infer<typeof vinePlantingCreate>;

/** Correction ou événement daté : seuls les champs fournis changent. */
export const vinePlantingPatch = vinePlantingAttributes.partial().extend({
  /** Date d'effet ; par défaut, maintenant. */
  at: z.string().optional(),
});
export type VinePlantingPatch = z.infer<typeof vinePlantingPatch>;

/** Résumé viticole d'une parcelle à une campagne (R-PLT-1). */
export const vineParcelSummary = z.object({
  landParcelId: z.string().uuid(),
  campaign: z.number().int(),
  plantingCount: z.number().int(),
  areaM2: z.number(),
  productiveAreaM2: z.number(),
  youngAreaM2: z.number(),
  /** Cépage dominant par la surface, et sa part (0 à 1). */
  dominantVariety: z.object({ label: z.string(), share: z.number() }).nullable(),
  varieties: z.array(z.object({ label: z.string(), areaM2: z.number() })),
  /** Âge moyen pondéré par la surface, en années à la campagne ; dates inconnues exclues. */
  meanAgeYears: z.number().nullable(),
  /** Densité moyenne pondérée par la surface. */
  meanDensityPerHa: z.number().nullable(),
  theoreticalPlants: z.number().nullable(),
});
export type VineParcelSummary = z.infer<typeof vineParcelSummary>;

/**
 * Les trois surfaces d'une parcelle viticole (R-RAP-3), en m² : la parcelle,
 * la vigne déclarée à la PAC (dernier dossier), la somme des plantations du
 * CVI et les contenances cadastrales ; null quand la source manque.
 */
export const vineParcelAreas = z.object({
  parcelM2: z.number().nullable(),
  pacM2: z.number().nullable(),
  pacYear: z.number().int().nullable(),
  cviM2: z.number(),
  cadastreM2: z.number().nullable(),
});
export type VineParcelAreas = z.infer<typeof vineParcelAreas>;

/** Résumé et trois surfaces d'une parcelle (fiche parcelle, onglet Plantations). */
export const vineParcelSheet = vineParcelSummary.extend({
  areas: vineParcelAreas,
  /**
   * Règles d'appellation des plantations (lot VI7) : cépages (CG-1, encépagement
   * de la ferme), densité et écartement (CG-2). Avertissements seulement.
   */
  appellation: z.array(z.custom<import("./certification.js").ControlFinding>()).default([]),
});
export type VineParcelSheet = z.infer<typeof vineParcelSheet>;

/** Couches de la carte (R-PLT-2) : par parcelle viticole, cépage dominant, âge moyen, produit dominant. */
export const vineParcelLayer = z.object({
  landParcelId: z.string().uuid(),
  areaM2: z.number(),
  dominantVariety: z.string().nullable(),
  meanAgeYears: z.number().nullable(),
  /** Produit dominant par la surface (libellé du CVI) et son appellation reconnue. */
  dominantProduct: z.string().nullable(),
  appellation: z.string().nullable(),
  youngAreaM2: z.number(),
});
export type VineParcelLayer = z.infer<typeof vineParcelLayer>;

/** Déplacement d'une plantation vers une autre parcelle (ou aucune), à une date. */
export const vinePlantingMove = z.object({ landParcelId: z.string().uuid().nullable(), at: z.string().optional() });
export type VinePlantingMove = z.infer<typeof vinePlantingMove>;

/**
 * Réglages viticoles de la ferme (`farm_settings.vine`, conception §2.3) :
 * taux de conversion de la vendange, règle d'entrée en production des
 * produits sans appellation connue, rendements maximaux par campagne.
 */
export const vineSettings = z.object({
  /** Kilos de raisin pour un hectolitre (vendange estimée en volume ou en masse, V8). */
  rateKgPerHl: z.number().positive().max(1000).nullable().default(null),
  /** Années de vendange avant la première récolte, pour une plantation faite au plus tard le `plantedBy`. */
  productionDelayYears: z.number().int().min(0).max(10).default(2),
  plantedBy: z.string().regex(/^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$/).default("07-31"),
  /** Rendement maximal par campagne (année de vendange), en hl/ha, éventuellement par cru. */
  maxYield: z.record(z.string().regex(/^\d{4}$/), z.object({ hlPerHa: z.number().positive().max(1000), cru: z.string().max(60).nullable().optional() })).default({}),
});
export type VineSettings = z.infer<typeof vineSettings>;
