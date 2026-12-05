import { appellationOfProduct, type YoungVineRule } from "@fourmy/certification-refs";
import { parisDay } from "../meter.js";

/**
 * Calculs d'une plantation de vigne (claudedocs/conception_vigne.md §3.2) :
 * densité, pieds théoriques, entrée en production (V11) et résumé viticole
 * d'une parcelle (R-PLT-1). Fonctions pures.
 */

/** Pieds par hectare : 10 000 / (inter-rang × inter-pied, en mètres). */
export function plantingDensity(rowSpacingCm: number | null, plantSpacingCm: number | null): number | null {
  if (!rowSpacingCm || !plantSpacingCm || rowSpacingCm <= 0 || plantSpacingCm <= 0) return null;
  return 10_000 / ((rowSpacingCm / 100) * (plantSpacingCm / 100));
}

/** Pieds théoriques d'une surface plantée. */
export function theoreticalPlants(densityPerHa: number | null, areaM2: number): number | null {
  return densityPerHa === null ? null : Math.round((densityPerHa * areaM2) / 10_000);
}

/** Règle d'entrée en production de la ferme, pour un produit sans appellation connue. */
export const DEFAULT_YOUNG_VINE_RULE: Pick<YoungVineRule, "years" | "plantedBy"> = { years: 2, plantedBy: "07-31" };

export interface ProductionStartInput {
  plantedOn: string | null;
  productLabel: string | null;
  productionStartOverride: number | null;
}

export interface ProductionStart {
  /** Première campagne (année de vendange) en production ; null si la date est inconnue. */
  campaign: number | null;
  rule: "override" | "appellation" | "farm" | "unknown_date";
  /** Appellation reconnue dans le libellé produit (« cognac »), ou null. */
  appellation: string | null;
}

/**
 * Première campagne de production (V11). Dans l'ordre : la valeur saisie ;
 * la règle de l'appellation du produit (Cognac : 2ᵉ année qui suit la
 * plantation, faite au plus tard le 31 juillet) ; la règle de la ferme. Une
 * date de plantation inconnue rend la plantation productive (vieille vigne du
 * CVI) : c'est signalé par `unknown_date`.
 */
export function firstProductionCampaign(p: ProductionStartInput, farmRule: Pick<YoungVineRule, "years" | "plantedBy"> = DEFAULT_YOUNG_VINE_RULE): ProductionStart {
  const appellation = appellationOfProduct(p.productLabel);
  const id = appellation?.id ?? null;
  if (p.productionStartOverride !== null) return { campaign: p.productionStartOverride, rule: "override", appellation: id };
  if (!p.plantedOn) return { campaign: null, rule: "unknown_date", appellation: id };
  const rule = appellation?.youngVines ?? farmRule;
  const year = Number(p.plantedOn.slice(0, 4));
  const late = p.plantedOn.slice(5) > rule.plantedBy;
  return { campaign: year + (late ? 1 : 0) + rule.years, rule: appellation ? "appellation" : "farm", appellation: id };
}

/**
 * Campagne viticole d'un instant (V10) : la campagne N va du début de saison
 * (`seasonStart`, MM-JJ, 1ᵉʳ novembre par défaut) de N-1 à la veille de ce
 * jour en N. Jour pris à l'heure de Paris.
 */
export function vineCampaignOf(at: string, seasonStart = "11-01"): number {
  const day = parisDay(at);
  const year = Number(day.slice(0, 4));
  // Saison civile (1er janvier) : la campagne est l'année même.
  return seasonStart !== "01-01" && day.slice(5) >= seasonStart ? year + 1 : year;
}

/**
 * Bornes de la campagne `year` pour un début de saison (« MM-JJ ») : début en
 * N-1 sauf saison civile, fin la veille du début suivant. Miroir de
 * `fourmy_season_bounds` (migration 0092).
 */
export function seasonBounds(year: number, seasonStart: string | null = "11-01"): { startsOn: string; stopsOn: string } {
  const s = seasonStart ?? "01-01";
  const startYear = s === "01-01" ? year : year - 1;
  const start = new Date(`${startYear}-${s}T00:00:00Z`);
  const stop = new Date(Date.UTC(start.getUTCFullYear() + 1, start.getUTCMonth(), start.getUTCDate() - 1));
  return { startsOn: start.toISOString().slice(0, 10), stopsOn: stop.toISOString().slice(0, 10) };
}

/** Une plantation produit-elle à la campagne (année de vendange) donnée ? */
export function isProductive(start: ProductionStart, campaign: number): boolean {
  return start.campaign === null || campaign >= start.campaign;
}

export interface SummaryPlanting {
  areaM2: number;
  varietyLabel: string;
  plantedOn: string | null;
  rowSpacingCm: number | null;
  plantSpacingCm: number | null;
  status: "planted" | "grubbed";
  start: ProductionStart;
}

export interface ParcelVineSummary {
  plantingCount: number;
  areaM2: number;
  productiveAreaM2: number;
  youngAreaM2: number;
  dominantVariety: { label: string; share: number } | null;
  varieties: { label: string; areaM2: number }[];
  meanAgeYears: number | null;
  meanDensityPerHa: number | null;
  theoreticalPlants: number | null;
}

/**
 * Résumé viticole d'une parcelle à une campagne : plantations en place
 * seulement (les arrachées sont exclues). L'âge compte en années de vendange
 * (une vigne plantée en 2020 a 6 ans à la campagne 2026).
 */
export function parcelSummary(plantings: SummaryPlanting[], campaign: number): ParcelVineSummary {
  const live = plantings.filter((p) => p.status === "planted");
  const area = live.reduce((s, p) => s + p.areaM2, 0);
  const productive = live.filter((p) => isProductive(p.start, campaign)).reduce((s, p) => s + p.areaM2, 0);
  const byVariety = new Map<string, number>();
  for (const p of live) byVariety.set(p.varietyLabel, (byVariety.get(p.varietyLabel) ?? 0) + p.areaM2);
  const varieties = [...byVariety].map(([label, areaM2]) => ({ label, areaM2 })).sort((a, b) => b.areaM2 - a.areaM2 || a.label.localeCompare(b.label));
  const top = varieties[0];
  const dated = live.filter((p) => p.plantedOn);
  const datedArea = dated.reduce((s, p) => s + p.areaM2, 0);
  const meanAge = datedArea > 0 ? dated.reduce((s, p) => s + (campaign - Number(p.plantedOn!.slice(0, 4))) * p.areaM2, 0) / datedArea : null;
  const withDensity = live.map((p) => ({ p, d: plantingDensity(p.rowSpacingCm, p.plantSpacingCm) })).filter((x) => x.d !== null);
  const densArea = withDensity.reduce((s, x) => s + x.p.areaM2, 0);
  const meanDensity = densArea > 0 ? withDensity.reduce((s, x) => s + x.d! * x.p.areaM2, 0) / densArea : null;
  const plants = withDensity.length ? withDensity.reduce((s, x) => s + (theoreticalPlants(x.d, x.p.areaM2) ?? 0), 0) : null;
  return {
    plantingCount: live.length,
    areaM2: area,
    productiveAreaM2: productive,
    youngAreaM2: area - productive,
    dominantVariety: top && area > 0 ? { label: top.label, share: top.areaM2 / area } : null,
    varieties,
    meanAgeYears: meanAge,
    meanDensityPerHa: meanDensity,
    theoreticalPlants: plants,
  };
}
