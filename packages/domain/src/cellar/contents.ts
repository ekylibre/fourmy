import type { ContainerContents, StockMovement } from "@fourmy/contracts";
import { unitScale } from "../fertilization/units.js";
import { DomainError } from "../time.js";

/**
 * Contenu d'un contenant du chai (lot VI8, claudedocs/conception_vigne.md
 * §3.4, R-CHAI-4). Le volume, la masse et l'alcool pur sont trois grandeurs
 * séparées :
 * - seules les quantités **en volume** comptent (l, hl, m³ convertis en
 *   litres) ; un mouvement dans une autre unité (kg de vendange, unité
 *   inconnue) est ignoré et compté, jamais additionné à des litres ;
 * - l'alcool pur (`pureAlcoholL`) se somme à part ; le TAV vaut alcool pur /
 *   volume, donc un assemblage, une réduction ou une évaporation donnent le
 *   bon titre sans calcul spécial.
 * Fonctions pures.
 */

/** Litres d'un mouvement, ou null s'il n'est pas exprimé en volume. */
export function movementLiters(
  m: Pick<StockMovement, "quantity" | "unit">,
): number | null {
  const s = unitScale(m.unit);
  return s?.dim === "volume" ? m.quantity * s.factor : null;
}

/** Part d'un lot dans un contenu. */
export interface ContentLot {
  lotId: string;
  volumeL: number;
  /** Null : au moins un mouvement du lot ne renseigne pas l'alcool pur. */
  pureAlcoholL: number | null;
}

const EPSILON_L = 1e-6;
const round = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

/** Contenu d'un contenant à la date `at` : volume, alcool pur, TAV et lots. */
export function containerContents(
  containerId: string,
  movements: StockMovement[],
  at: string,
): ContainerContents & { lots: ContentLot[] } {
  const inContainer = movements
    .filter((m) => m.containerId === containerId && m.occurredAt <= at)
    .sort((a, b) => a.occurredAt.localeCompare(b.occurredAt));

  let ignored = 0;
  const byLot = new Map<
    string,
    { volumeL: number; pureAlcoholL: number; apKnown: boolean }
  >();
  const counted: { occurredAt: string; quantityL: number; cause: string }[] =
    [];
  for (const m of inContainer) {
    const liters = movementLiters(m);
    if (liters === null) {
      ignored++;
      continue;
    }
    const lot = byLot.get(m.lotId) ?? {
      volumeL: 0,
      pureAlcoholL: 0,
      apKnown: true,
    };
    lot.volumeL += liters;
    if (m.pureAlcoholL === null || m.pureAlcoholL === undefined)
      lot.apKnown = false;
    else lot.pureAlcoholL += m.pureAlcoholL;
    byLot.set(m.lotId, lot);
    counted.push({
      occurredAt: m.occurredAt,
      quantityL: liters,
      cause: m.cause,
    });
  }

  const lots: ContentLot[] = [...byLot.entries()]
    .filter(([, l]) => l.volumeL > EPSILON_L)
    .map(([lotId, l]) => ({
      lotId,
      volumeL: round(l.volumeL),
      pureAlcoholL: l.apKnown ? round(l.pureAlcoholL) : null,
    }));
  const volumeL = round(lots.reduce((s, l) => s + l.volumeL, 0));
  const pureAlcoholL =
    lots.length && lots.every((l) => l.pureAlcoholL !== null)
      ? round(lots.reduce((s, l) => s + l.pureAlcoholL!, 0))
      : null;
  const abv =
    pureAlcoholL !== null && volumeL > 0
      ? round((pureAlcoholL / volumeL) * 100, 2)
      : null;

  return {
    containerId,
    at,
    volumeL,
    pureAlcoholL,
    abv,
    ignoredMovements: ignored,
    composition: lots.map((l) => ({
      lotId: l.lotId,
      lotCode: l.lotId,
      share: volumeL > 0 ? l.volumeL / volumeL : 0,
      volumeL: l.volumeL,
      pureAlcoholL: l.pureAlcoholL,
      attrs: undefined,
    })),
    lastMovements: counted.slice(-5).reverse(),
    lots,
  };
}

/** Sortie d'un lot lors d'un soutirage : quantités négatives, en litres. */
export interface Withdrawal {
  lotId: string;
  quantityL: number;
  pureAlcoholL: number | null;
}

/**
 * Soutirage de `volumeL` litres d'un contenu homogène : chaque lot sort au
 * prorata de son volume, avec son alcool pur au prorata (le TAV du contenu
 * est inchangé). Le dernier lot absorbe l'arrondi pour que la somme tombe
 * juste. Plus que le contenu : refusé.
 */
export function withdraw(lots: ContentLot[], volumeL: number): Withdrawal[] {
  if (!(volumeL > 0))
    throw new DomainError("Volume à soutirer : un nombre de litres positif.");
  const total = lots.reduce((s, l) => s + l.volumeL, 0);
  if (volumeL > total + 1e-3)
    throw new DomainError(
      `Soutirage de ${round(volumeL)} l : le contenant n'en contient que ${round(total)}.`,
    );
  const take = Math.min(volumeL, total);
  const out: Withdrawal[] = [];
  let left = take;
  lots.forEach((l, i) => {
    const last = i === lots.length - 1;
    const q = last ? left : round((take * l.volumeL) / total);
    left = round(left - q);
    const ratio = l.volumeL > 0 ? q / l.volumeL : 0;
    out.push({
      lotId: l.lotId,
      quantityL: -q,
      pureAlcoholL:
        l.pureAlcoholL === null ? null : -round(l.pureAlcoholL * ratio),
    });
  });
  return out.filter((w) => w.quantityL !== 0);
}
