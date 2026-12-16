/**
 * Préparation de la bouillie (issue #223) : largeur traitée, débit de
 * chantier, volume total, répartition en cuves, produits par cuve et durée.
 * Calculs purs partagés par le web (saisie, fiche) et l'API (assistant).
 */

/** Rendement de chantier retenu quand la vitesse est connue sans rendement. */
export const DEFAULT_SPRAY_EFFICIENCY_PCT = 70;

/** Caractéristiques d'un pulvérisateur utiles au calcul. */
export interface SprayerSpec {
  tankL?: number | null;
  volumeLPerHa?: number | null;
  fieldRateHaH?: number | null;
  speedKmH?: number | null;
  efficiencyPct?: number | null;
  rowsPerPass?: number | null;
  workingWidthM?: number | null;
}

const positive = (v: number | null | undefined): v is number => typeof v === "number" && Number.isFinite(v) && v > 0;
const round2 = (v: number) => Math.round(v * 100) / 100;

/** Écartement moyen des rangs pondéré par la surface (m) ; les plantations sans écartement sont ignorées. */
export function weightedRowSpacingM(plantings: { areaM2: number; rowSpacingCm: number | null | undefined }[]): number | null {
  let area = 0;
  let sum = 0;
  for (const p of plantings) {
    if (!positive(p.rowSpacingCm) || !positive(p.areaM2)) continue;
    area += p.areaM2;
    sum += p.areaM2 * p.rowSpacingCm;
  }
  return area > 0 ? round2(sum / area / 100) : null;
}

/** Largeur traitée : rangs × écartement si les deux sont connus, sinon largeur de travail. */
export function treatedWidthM(spec: SprayerSpec, rowSpacingM?: number | null): { widthM: number; source: "rows" | "width" } | null {
  if (positive(spec.rowsPerPass) && positive(rowSpacingM)) return { widthM: round2(spec.rowsPerPass * rowSpacingM), source: "rows" };
  if (positive(spec.workingWidthM)) return { widthM: spec.workingWidthM, source: "width" };
  return null;
}

export interface FieldRate {
  haH: number;
  source: "entered" | "computed";
  /** Rendement non saisi : 70 % retenu. */
  defaultEfficiency: boolean;
}

/** Débit de chantier : saisi, sinon largeur (m) × vitesse (km/h) × rendement ÷ 10 ; null si incalculable. */
export function fieldRate(spec: SprayerSpec, widthM: number | null | undefined): FieldRate | null {
  if (positive(spec.fieldRateHaH)) return { haH: spec.fieldRateHaH, source: "entered", defaultEfficiency: false };
  if (!positive(widthM) || !positive(spec.speedKmH)) return null;
  const defaultEfficiency = !positive(spec.efficiencyPct);
  const efficiency = defaultEfficiency ? DEFAULT_SPRAY_EFFICIENCY_PCT : spec.efficiencyPct!;
  return { haH: round2((widthM * spec.speedKmH * efficiency) / 100 / 10), source: "computed", defaultEfficiency };
}

export type SprayTankSplit = "full" | "equal";

/** Produit de la bouillie, dosé à l'hectare ou au total, dans son unité de saisie. */
export interface MixProduct {
  key: string;
  quantity: number;
  per: "hectare" | "total";
  unit: string;
}

export interface SprayTank {
  volumeL: number;
  /** Eau de la cuve : son volume, sans déduire celui des produits. */
  waterL: number;
  products: { key: string; quantity: number; unit: string }[];
}

export interface SprayMix {
  totalL: number;
  /** null : capacité de la cuve inconnue. */
  tanks: SprayTank[] | null;
  /** Durée estimée en minutes, arrondie à 5 ; null sans débit. */
  durationMin: number | null;
}

/** Volumes des cuves : n − 1 cuves pleines et un reste, ou n cuves égales (le reste de la division sur les premières). */
export function tankVolumes(totalL: number, tankL: number, split: SprayTankSplit): number[] {
  if (totalL <= 0 || tankL <= 0) return [];
  const n = Math.ceil(totalL / tankL);
  if (split === "full") return Array.from({ length: n }, (_, k) => (k < n - 1 ? tankL : totalL - tankL * (n - 1)));
  const base = Math.floor(totalL / n);
  const rest = totalL - base * n;
  return Array.from({ length: n }, (_, k) => base + (k < rest ? 1 : 0));
}

export function sprayMix(a: {
  areaHa: number;
  volumeLPerHa: number;
  tankL: number | null | undefined;
  split: SprayTankSplit;
  products: MixProduct[];
  rateHaH: number | null | undefined;
}): SprayMix {
  const valid = positive(a.areaHa) && positive(a.volumeLPerHa);
  const totalL = valid ? Math.round(a.volumeLPerHa * a.areaHa) : 0;
  const durationMin = valid && positive(a.rateHaH) ? Math.round(((a.areaHa / a.rateHaH) * 60) / 5) * 5 : null;
  if (!positive(a.tankL)) return { totalL, tanks: null, durationMin };
  const tanks = tankVolumes(totalL, Math.round(a.tankL), a.split).map((volumeL) => ({
    volumeL,
    waterL: volumeL,
    products: a.products.map((p) => ({
      key: p.key,
      unit: p.unit,
      quantity: round2(p.per === "hectare" ? (p.quantity * volumeL) / a.volumeLPerHa : totalL > 0 ? (p.quantity * volumeL) / totalL : 0),
    })),
  }));
  return { totalL, tanks, durationMin };
}
