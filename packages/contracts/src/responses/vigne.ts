import { z } from "zod";
import { vineParcelLayer, vineParcelSheet, vinePlanting } from "../vine.js";
import { cellarAnalysis, containerComposition, distillationCampaign, harvestReceptionRow, harvestSummary, spiritStock } from "../cellar.js";
import { appellationCompliance } from "../certification.js";

/**
 * Réponses des routes ouvertes de la vigne et du chai (lot VI13, OpenAPI).
 * La vigne est rangée dans le module Parcellaire, le chai dans le module
 * Stocks, la conformité de l'appellation dans le module Certifications. Les
 * schémas reprennent ceux des écrans ; le test de conformité vérifie chaque
 * réponse réelle.
 */

/** Plantations à une date : `GET /vine/plantings`. */
export const vinePlantingsResponse = z.object({ items: z.array(vinePlanting) });

/** Versions d'une plantation : `GET /vine/plantings/:id/history`. */
export const vinePlantingsHistoryResponse = z.object({ items: z.array(vinePlanting) });

/** Parcelles viticoles (cépage dominant, âge moyen, produit) : `GET /vine/parcels`. */
export const vineParcelsResponse = z.object({ items: z.array(vineParcelLayer) });

/** Résumé viticole d'une parcelle et ses trois surfaces : `GET /vine/parcels/:id/summary`. */
export const vineParcelsSummaryResponse = vineParcelSheet;

/** Récapitulatif de vendange par parcelle et par cru : `GET /vine/harvest-summary`. */
export const vineHarvestSummaryResponse = harvestSummary;

/** Registre de réception de vendange : `GET /harvest-receptions`. */
export const harvestReceptionsResponse = z.object({ campaign: z.number().int(), items: z.array(harvestReceptionRow) });

/** Analyses et contrôles de maturité : `GET /cellar/analyses`. */
export const cellarAnalysesResponse = z.object({ items: z.array(cellarAnalysis) });

/** Stock d'eau-de-vie en alcool pur : `GET /cellar/stock`. */
export const cellarStockResponse = spiritStock;

/** Campagne de distillation : `GET /cellar/distillation`. */
export const cellarDistillationResponse = distillationCampaign;

/** Composition d'un contenu par cépage, cru, millésime et parcelle : `GET /containers/:id/composition`. */
export const containersCompositionResponse = containerComposition;

/** Tableau de conformité de l'appellation : `GET /vine/compliance`. */
export const vineComplianceResponse = appellationCompliance;
