import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";
import type { VinePlanting } from "@fourmy/contracts";
import { plantingYear } from "./plantingColumns";
import { cadastralLabel, productShort } from "./PlantingsTable";

/**
 * Filtres de Vigne › Plantations (#255, conception D4) : recherche, vue,
 * cépages, plages d'années et de densités. Une plage `null` couvre tout,
 * plantations sans valeur comprises ; resserrée, elle les exclut et les
 * compte (décision Q2). Les filtres vivent dans l'adresse (Q4).
 */
export type PlantingView = "all" | "young" | "detached";
export type Range = [number, number];

export interface PlantingFilters {
  q: string;
  view: PlantingView;
  /** Vide : tous les cépages. */
  varieties: string[];
  years: Range | null;
  density: Range | null;
}

export interface Bounds {
  varieties: { label: string; count: number }[];
  years: Range | null;
  density: Range | null;
}

export interface FilterContext {
  campaign: number;
  parcelName: (id: string) => string | null;
}

export const NO_FILTERS: PlantingFilters = { q: "", view: "all", varieties: [], years: null, density: null };

const DENSITY_STEP = 100;
const collator = new Intl.Collator("fr", { sensitivity: "base", numeric: true });

function span(values: number[]): Range | null {
  return values.length ? [Math.min(...values), Math.max(...values)] : null;
}

export function plantingBounds(all: VinePlanting[]): Bounds {
  const counts = new Map<string, number>();
  for (const p of all) counts.set(p.varietyLabel, (counts.get(p.varietyLabel) ?? 0) + 1);
  const years = span(all.map(plantingYear).filter((y): y is number => y !== null));
  const density = span(all.map((p) => p.densityPerHa).filter((d): d is number => d !== null && d > 0));
  return {
    varieties: [...counts].map(([label, count]) => ({ label, count })).sort((a, b) => collator.compare(a.label, b.label)),
    years,
    density: density && [Math.floor(density[0] / DENSITY_STEP) * DENSITY_STEP, Math.ceil(density[1] / DENSITY_STEP) * DENSITY_STEP],
  };
}

/** Plage ramenée dans les bornes ; couvrant tout (ou sans bornes), elle devient null. */
function clampRange(r: Range | null, b: Range | null): Range | null {
  if (!r || !b) return null;
  const lo = Math.max(b[0], Math.min(r[0], r[1]));
  const hi = Math.min(b[1], Math.max(r[0], r[1]));
  if (lo > hi) return null;
  return lo <= b[0] && hi >= b[1] ? null : [lo, hi];
}

/** Filtre lu dans l'adresse, ramené aux bornes du jour (F7) : sans erreur ni valeur fantôme. */
export function clampFilters(f: PlantingFilters, b: Bounds): PlantingFilters {
  const known = new Set(b.varieties.map((v) => v.label));
  return { ...f, varieties: f.varieties.filter((v) => known.has(v)), years: clampRange(f.years, b.years), density: clampRange(f.density, b.density) };
}

export const filtersActive = (f: PlantingFilters) => !!f.q.trim() || f.varieties.length > 0 || f.years !== null || f.density !== null;

const inRange = (v: number, r: Range) => v >= r[0] && v <= r[1];

/**
 * Plantations retenues ; `ignoreView` pour les tuiles (F5). Les comptes
 * d'exclues ne portent que sur les plantations qui passent les autres filtres.
 */
export function filterPlantings(
  all: VinePlanting[],
  f: PlantingFilters,
  ctx: FilterContext,
  opts: { ignoreView?: boolean } = {},
): { rows: VinePlanting[]; unknownYears: number; unknownDensity: number } {
  const q = f.q.trim().toLowerCase();
  const varieties = new Set(f.varieties);
  let unknownYears = 0;
  let unknownDensity = 0;
  const rows = all.filter((p) => {
    if (!opts.ignoreView) {
      if (f.view === "young" && !(p.firstProductionCampaign !== null && p.firstProductionCampaign > ctx.campaign)) return false;
      if (f.view === "detached" && p.landParcelId) return false;
    }
    if (varieties.size && !varieties.has(p.varietyLabel)) return false;
    if (q) {
      const parcel = p.landParcelId ? (ctx.parcelName(p.landParcelId) ?? "") : "";
      const hay = [p.varietyLabel, p.rootstockLabel ?? "", productShort(p.productLabel), cadastralLabel(p.cadastralRef), parcel];
      if (!hay.some((x) => x.toLowerCase().includes(q))) return false;
    }
    const year = plantingYear(p);
    const density = p.densityPerHa && p.densityPerHa > 0 ? p.densityPerHa : null;
    if (f.years && year !== null && !inRange(year, f.years)) return false;
    if (f.density && density !== null && !inRange(density, f.density)) return false;
    const noYear = !!f.years && year === null;
    const noDensity = !!f.density && density === null;
    if (noYear) unknownYears++;
    if (noDensity) unknownDensity++;
    return !noYear && !noDensity;
  });
  return { rows, unknownYears, unknownDensity };
}

const VIEW_PARAM: Record<PlantingView, string | null> = { all: null, young: "jeunes", detached: "sans-parcelle" };

function parseRange(raw: string | null): Range | null {
  const m = raw?.match(/^(\d{1,5})-(\d{1,5})$/);
  return m ? [Number(m[1]), Number(m[2])] : null;
}

export function readFilters(p: URLSearchParams): PlantingFilters {
  const vue = p.get("vue");
  return {
    q: p.get("q") ?? "",
    view: vue === "jeunes" ? "young" : vue === "sans-parcelle" ? "detached" : "all",
    varieties: p.getAll("cepage"),
    years: parseRange(p.get("annee")),
    density: parseRange(p.get("densite")),
  };
}

/** Écrit les filtres dans l'adresse ; `at`, `tri` et les autres paramètres restent. */
export function writeFilters(p: URLSearchParams, f: PlantingFilters): URLSearchParams {
  const n = new URLSearchParams(p);
  for (const k of ["q", "vue", "cepage", "annee", "densite"]) n.delete(k);
  if (f.q) n.set("q", f.q);
  const vue = VIEW_PARAM[f.view];
  if (vue) n.set("vue", vue);
  for (const v of f.varieties) n.append("cepage", v);
  if (f.years) n.set("annee", `${f.years[0]}-${f.years[1]}`);
  if (f.density) n.set("densite", `${f.density[0]}-${f.density[1]}`);
  return n;
}

export function usePlantingFilters(bounds: Bounds) {
  const [params, setParams] = useSearchParams();
  const key = params.toString();
  // eslint-disable-next-line react-hooks/exhaustive-deps -- `key` résume les paramètres
  const filters = useMemo(() => clampFilters(readFilters(params), bounds), [key, bounds]);
  const set = useCallback(
    (patch: Partial<PlantingFilters>) =>
      setParams((p) => writeFilters(p, clampFilters({ ...clampFilters(readFilters(p), bounds), ...patch }, bounds)), { replace: true }),
    [setParams, bounds],
  );
  const clear = useCallback(() => setParams((p) => writeFilters(p, NO_FILTERS), { replace: true }), [setParams]);
  return { filters, set, clear };
}
