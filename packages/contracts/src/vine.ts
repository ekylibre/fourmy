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
