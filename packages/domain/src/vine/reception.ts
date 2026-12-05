import type { HarvestOrigin, HarvestSummary, HarvestSummaryRow } from "@fourmy/contracts";
import { DomainError } from "../time.js";

/**
 * Réception de vendange (lot VI9, claudedocs/conception_vigne.md §5.3,
 * R-REC-1 à 7). Fonctions pures.
 */

const round = (x: number, d = 4) => Math.round(x * 10 ** d) / 10 ** d;

/** Répartit 1 au prorata de poids positifs ; le dernier absorbe l'arrondi. */
function prorata(weights: number[]): number[] {
  const total = weights.reduce((s, w) => s + Math.max(w, 0), 0);
  if (!weights.length) return [];
  if (total <= 0) return weights.map((_, i) => (i === weights.length - 1 ? round(1 - round(1 / weights.length) * (weights.length - 1)) : round(1 / weights.length)));
  const out = weights.map((w) => round(Math.max(w, 0) / total));
  out[out.length - 1] = round(1 - out.slice(0, -1).reduce((s, x) => s + x, 0));
  return out;
}

/** Parts proposées (R-REC-2) : au prorata des surfaces travaillées. */
export function proposeShares(items: { id: string; areaM2: number | null }[]): Record<string, number> {
  const shares = prorata(items.map((i) => i.areaM2 ?? 0));
  return Object.fromEntries(items.map((i, k) => [i.id, shares[k]!]));
}

/** La somme des parts doit valoir 1 (à un millième près). */
export function checkShares(shares: number[]): void {
  const sum = shares.reduce((s, x) => s + x, 0);
  if (Math.abs(sum - 1) > 0.001) throw new DomainError(`La somme des parts des parcelles vaut ${round(sum * 100, 1)} % : elle doit valoir 100 %.`);
}

export interface ReceptionQuantities {
  massKg: number | null;
  volumeHl: number | null;
  /** Grandeur calculée par le taux, ou null. */
  estimated: "mass" | "volume" | null;
  rateKgPerHl: number | null;
}

/**
 * Poids et volume du ticket (V8, R-REC-5). Sans volume saisi, la somme des
 * cuves en tient lieu (volume mesuré). Une grandeur manquante est estimée par
 * le taux kg/hl ; sans taux, elle reste inconnue. Les deux mesurés, le taux
 * retenu est le taux réel. Si le volume et les cuves
 * sont tous deux donnés, ils doivent concorder (à 1 % près).
 */
export function receptionQuantities(input: { massKg?: number; volumeHl?: number; destinationsHl: number[]; rateKgPerHl: number | null }): ReceptionQuantities {
  const dest = input.destinationsHl.reduce((s, x) => s + x, 0);
  if (input.volumeHl !== undefined && input.destinationsHl.length && Math.abs(dest - input.volumeHl) > Math.max(0.01 * input.volumeHl, 0.05)) {
    throw new DomainError(`Les cuves reçoivent ${round(dest, 2)} hl pour un ticket de ${round(input.volumeHl, 2)} hl : les quantités doivent concorder.`);
  }
  const volume = input.volumeHl ?? (input.destinationsHl.length ? round(dest, 4) : undefined);
  const rate = input.rateKgPerHl;
  if (input.massKg !== undefined && volume !== undefined) {
    // Les deux mesurés : le taux retenu est le taux réel du ticket (R-REC-5).
    return { massKg: input.massKg, volumeHl: volume, estimated: null, rateKgPerHl: round(input.massKg / volume, 2) };
  }
  if (input.massKg !== undefined) {
    return rate ? { massKg: input.massKg, volumeHl: round(input.massKg / rate), estimated: "volume", rateKgPerHl: rate } : { massKg: input.massKg, volumeHl: null, estimated: null, rateKgPerHl: null };
  }
  if (volume !== undefined) {
    return rate ? { massKg: round(volume * rate, 1), volumeHl: volume, estimated: "mass", rateKgPerHl: rate } : { massKg: null, volumeHl: volume, estimated: null, rateKgPerHl: null };
  }
  throw new DomainError("Poids ou volume : au moins l'un des deux.");
}

/**
 * Origines d'une vendange (R-REC-6) : la part de chaque parcelle se répartit
 * entre ses plantations au prorata de leur surface ; une parcelle sans
 * plantation connue garde une origine sans plantation.
 */
export function receptionOrigins(targets: { landParcelId: string; share: number; plantings: { id: string; areaM2: number }[] }[]): HarvestOrigin[] {
  const out: HarvestOrigin[] = [];
  for (const t of targets) {
    if (!t.plantings.length) {
      out.push({ landParcelId: t.landParcelId, plantingId: null, share: round(t.share) });
      continue;
    }
    const parts = prorata(t.plantings.map((p) => p.areaM2));
    t.plantings.forEach((p, k) => out.push({ landParcelId: t.landParcelId, plantingId: p.id, share: round(t.share * parts[k]!, 6) }));
  }
  return out.filter((o) => o.share > 0);
}

/** Masse de chaque cuve, au prorata de son volume. */
export function destinationMasses(massKg: number | null, volumesHl: number[]): (number | null)[] {
  if (massKg === null) return volumesHl.map(() => null);
  const shares = prorata(volumesHl);
  return shares.map((s) => round(massKg * s, 1));
}

/** Numéro de ticket par défaut : « R2026-0042 ». */
export const ticketNumber = (campaign: number, seq: number) => `R${campaign}-${String(seq).padStart(4, "0")}`;

/** Butoir du cahier des charges Cognac : 160 hl/ha à 10 % vol. */
export const HARVEST_YIELD_CEILING_HL_PER_HA = 160;

export interface HarvestSummaryReception {
  massKg: number | null;
  volumeHl: number | null;
  estimated: "mass" | "volume" | null;
  potentialAbv: number | null;
  origins: HarvestOrigin[];
}
export interface HarvestPlanting {
  id: string;
  areaM2: number;
  variety: string | null;
  product: string | null;
  cru: string | null;
  /** En production pour la campagne (jeune vigne exclue de la surface). */
  inProduction: boolean;
}

/**
 * Récapitulatif de vendange (R-REC-7, CG-8) : par parcelle, cépage, produit
 * et cru ; volume ramené à 10 % vol et hl d'alcool pur ; rendement sur la
 * surface en production, comparé par cru au maximum de la campagne et au
 * butoir de 160 hl/ha.
 */
export function harvestSummary(input: {
  campaign: number;
  receptions: HarvestSummaryReception[];
  plantings: Map<string, HarvestPlanting>;
  parcelNames: Map<string, string>;
  maxYield: { hlPerHa: number; cru?: string | null } | null;
}): HarvestSummary {
  type Acc = Omit<HarvestSummaryRow, "areaHa" | "yieldHl10PerHa" | "hl10" | "hlPureAlcohol"> & { hl10: number; ap: number; abvKnown: boolean; plantingIds: Set<string> };
  const rows = new Map<string, Acc>();
  let totalMass = 0;
  let totalVolume = 0;
  for (const r of input.receptions) {
    totalMass += r.massKg ?? 0;
    totalVolume += r.volumeHl ?? 0;
    for (const o of r.origins) {
      const p = o.plantingId ? input.plantings.get(o.plantingId) : undefined;
      const key = [o.landParcelId, p?.variety ?? "", p?.product ?? "", p?.cru ?? ""].join("|");
      const row =
        rows.get(key) ??
        ({
          landParcelId: o.landParcelId,
          parcelName: input.parcelNames.get(o.landParcelId) ?? "?",
          variety: p?.variety ?? null,
          product: p?.product ?? null,
          cru: p?.cru ?? null,
          massKg: 0,
          massEstimatedKg: 0,
          volumeHl: 0,
          volumeEstimatedHl: 0,
          hl10: 0,
          ap: 0,
          abvKnown: true,
          plantingIds: new Set<string>(),
        } as Acc);
      const mass = (r.massKg ?? 0) * o.share;
      const volume = (r.volumeHl ?? 0) * o.share;
      row.massKg += mass;
      row.volumeHl += volume;
      if (r.estimated === "mass") row.massEstimatedKg += mass;
      if (r.estimated === "volume") row.volumeEstimatedHl += volume;
      if (r.potentialAbv === null) row.abvKnown = false;
      else {
        row.hl10 += (volume * r.potentialAbv) / 10;
        row.ap += (volume * r.potentialAbv) / 100;
      }
      if (p) row.plantingIds.add(p.id);
      rows.set(key, row);
    }
  }
  const out: HarvestSummaryRow[] = [...rows.values()]
    .map((r) => {
      const areaM2 = [...r.plantingIds].reduce((s, id) => {
        const p = input.plantings.get(id)!;
        return s + (p.inProduction ? p.areaM2 : 0);
      }, 0);
      const areaHa = r.plantingIds.size ? round(areaM2 / 10_000) : null;
      const hl10 = r.abvKnown ? round(r.hl10, 2) : null;
      return {
        landParcelId: r.landParcelId,
        parcelName: r.parcelName,
        variety: r.variety,
        product: r.product,
        cru: r.cru,
        areaHa,
        massKg: round(r.massKg, 1),
        massEstimatedKg: round(r.massEstimatedKg, 1),
        volumeHl: round(r.volumeHl, 2),
        volumeEstimatedHl: round(r.volumeEstimatedHl, 2),
        hl10,
        hlPureAlcohol: r.abvKnown ? round(r.ap, 3) : null,
        yieldHl10PerHa: hl10 !== null && areaHa ? round(hl10 / areaHa, 1) : null,
      };
    })
    .sort((a, b) => a.parcelName.localeCompare(b.parcelName, "fr") || (a.variety ?? "").localeCompare(b.variety ?? ""));

  const crus = new Map<string, { cru: string | null; areaHa: number; hl10: number; known: boolean }>();
  for (const r of out) {
    const c = crus.get(r.cru ?? "") ?? { cru: r.cru, areaHa: 0, hl10: 0, known: true };
    c.areaHa += r.areaHa ?? 0;
    if (r.hl10 === null) c.known = false;
    else c.hl10 += r.hl10;
    crus.set(r.cru ?? "", c);
  }
  const byCru = [...crus.values()].map((c) => {
    const hl10 = c.known ? round(c.hl10, 2) : null;
    const yieldHa = hl10 !== null && c.areaHa > 0 ? round(hl10 / c.areaHa, 1) : null;
    const max = input.maxYield && (!input.maxYield.cru || input.maxYield.cru === c.cru) ? input.maxYield.hlPerHa : null;
    const limit = Math.min(max ?? Infinity, HARVEST_YIELD_CEILING_HL_PER_HA);
    const over = yieldHa !== null && yieldHa > limit;
    return {
      cru: c.cru,
      areaHa: round(c.areaHa),
      hl10,
      yieldHl10PerHa: yieldHa,
      maxHlPerHa: max,
      ceilingHlPerHa: HARVEST_YIELD_CEILING_HL_PER_HA,
      level: over ? ("warning" as const) : ("ok" as const),
      message: over
        ? `Cognac : ${yieldHa!.toLocaleString("fr-FR")} hl/ha à 10 % vol${c.cru ? ` en ${c.cru}` : ""}, au-delà ${max !== null && max < HARVEST_YIELD_CEILING_HL_PER_HA ? `du rendement de la campagne (${max} hl/ha)` : `du butoir de ${HARVEST_YIELD_CEILING_HL_PER_HA} hl/ha`}.`
        : null,
    };
  });
  const hl10Total = out.every((r) => r.hl10 !== null) ? round(out.reduce((s, r) => s + (r.hl10 ?? 0), 0), 2) : null;
  const apTotal = out.every((r) => r.hlPureAlcohol !== null) ? round(out.reduce((s, r) => s + (r.hlPureAlcohol ?? 0), 0), 3) : null;
  return {
    campaign: input.campaign,
    rows: out,
    byCru,
    totals: { receptions: input.receptions.length, massKg: round(totalMass, 1), volumeHl: round(totalVolume, 2), hl10: out.length ? hl10Total : null, hlPureAlcohol: out.length ? apTotal : null },
  };
}
