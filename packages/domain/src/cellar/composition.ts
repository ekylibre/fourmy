import type {
  CompositionPart,
  HarvestOrigin,
  LotLineage,
} from "@fourmy/contracts";
import { resolveComposition } from "../stock.js";

/**
 * Composition d'un contenu (lot VI10, claudedocs/conception_vigne.md §3.4) :
 * chaque lot présent remonte par la filiation (`lot_lineage`) jusqu'à ses
 * lots racines ; un lot de vendange porte ses origines (plantations et
 * parts). Les parts se multiplient le long du chemin. Fonction pure.
 */

export interface RootLot {
  vintage: number | null;
  /** Origines d'un lot de vendange ; absentes pour un lot acheté ou repris. */
  origins: HarvestOrigin[] | null;
}

export interface PlantingInfo {
  variety: string | null;
  cru: string | null;
  landParcelId: string | null;
}

export interface CompositionInput {
  /** Lots présents et leur volume (l). */
  lots: { lotId: string; volumeL: number }[];
  lineage: LotLineage[];
  roots: Map<string, RootLot>;
  plantings: Map<string, PlantingInfo>;
  parcelNames: Map<string, string>;
}

export interface CompositionResult {
  volumeL: number;
  byVariety: CompositionPart[];
  byCru: CompositionPart[];
  byVintage: CompositionPart[];
  byParcel: CompositionPart[];
  unknownShare: number;
}

const round = (x: number, d = 4) => Math.round(x * 10 ** d) / 10 ** d;

export function composition(input: CompositionInput): CompositionResult {
  const volumeL = input.lots.reduce((s, l) => s + l.volumeL, 0);
  const acc = {
    variety: new Map<string, number>(),
    cru: new Map<string, number>(),
    vintage: new Map<string, number>(),
    parcel: new Map<string, number>(),
  };
  const add = (m: Map<string, number>, key: string, v: number) =>
    m.set(key, (m.get(key) ?? 0) + v);
  let unknownL = 0;
  for (const lot of input.lots) {
    for (const [rootId, share] of Object.entries(
      resolveComposition(lot.lotId, input.lineage),
    )) {
      const v = lot.volumeL * share;
      const root = input.roots.get(rootId);
      add(
        acc.vintage,
        root?.vintage !== null && root?.vintage !== undefined
          ? String(root.vintage)
          : "",
        v,
      );
      if (!root?.origins?.length) {
        unknownL += v;
        add(acc.variety, "", v);
        add(acc.cru, "", v);
        add(acc.parcel, "", v);
        continue;
      }
      const total = root.origins.reduce((s, o) => s + o.share, 0) || 1;
      for (const o of root.origins) {
        const part = (v * o.share) / total;
        const p = o.plantingId ? input.plantings.get(o.plantingId) : undefined;
        add(acc.variety, p?.variety ?? "", part);
        add(acc.cru, p?.cru ?? "", part);
        add(acc.parcel, o.landParcelId, part);
      }
    }
  }
  const parts = (
    m: Map<string, number>,
    label: (key: string) => string,
  ): CompositionPart[] =>
    [...m]
      .filter(([, v]) => v > 1e-9)
      .map(([key, v]) => ({
        key,
        label: label(key),
        share: volumeL > 0 ? round(v / volumeL) : 0,
        volumeL: round(v, 3),
      }))
      .sort((a, b) => b.volumeL - a.volumeL || a.label.localeCompare(b.label));
  const unknown = "Origine inconnue";
  return {
    volumeL: round(volumeL, 3),
    byVariety: parts(acc.variety, (k) => k || unknown),
    byCru: parts(acc.cru, (k) => k || unknown),
    byVintage: parts(acc.vintage, (k) => k || "Millésime inconnu"),
    byParcel: parts(acc.parcel, (k) =>
      k ? (input.parcelNames.get(k) ?? "Parcelle") : unknown,
    ),
    unknownShare: volumeL > 0 ? round(unknownL / volumeL) : 0,
  };
}
