import type { StockMovement, LotLineage } from "@fourmy/contracts";

/**
 * Stocks et contenu des cuves (architecture §4.4).
 * Le stock est la **somme des mouvements** jusqu'à une date ; une correction
 * se fait par contre-passation, jamais par mutation. Fonctions pures.
 */

type Loc = { placeId: string | null; containerId: string | null };

function locKey(m: Loc): string {
  return `${m.placeId ?? ""}|${m.containerId ?? ""}`;
}

export interface StockLine {
  lotId: string;
  placeId: string | null;
  containerId: string | null;
  quantity: number;
  unit: string;
}

/** Stock par (lot, lieu) à la date `at` : somme des mouvements ≤ at. */
export function computeStock(
  movements: StockMovement[],
  at: string,
): StockLine[] {
  const acc = new Map<string, StockLine>();
  for (const m of movements) {
    if (m.occurredAt > at) continue;
    const key = `${m.lotId}|${locKey(m)}|${m.unit}`;
    const line = acc.get(key);
    if (line) {
      line.quantity += m.quantity;
    } else {
      acc.set(key, {
        lotId: m.lotId,
        placeId: m.placeId,
        containerId: m.containerId,
        quantity: m.quantity,
        unit: m.unit,
      });
    }
  }
  return [...acc.values()].filter((l) => l.quantity !== 0);
}

/**
 * Déplie la filiation des lots (assemblages viticoles) en parts d'origine.
 * Ex. un lot assemblé 60/40 remonte vers ses lots parents récursivement.
 */
export function resolveComposition(
  lotId: string,
  lineage: LotLineage[],
): Record<string, number> {
  const parents = lineage.filter((l) => l.childLotId === lotId);
  if (parents.length === 0) return { [lotId]: 1 };
  const out: Record<string, number> = {};
  for (const p of parents) {
    const sub = resolveComposition(p.parentLotId, lineage);
    for (const [root, share] of Object.entries(sub)) {
      out[root] = (out[root] ?? 0) + share * p.share;
    }
  }
  return out;
}
