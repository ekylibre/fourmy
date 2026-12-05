import { DomainError } from "../time.js";
import { withdraw, type ContentLot } from "./contents.js";

/**
 * Opérations de chai (lot VI10, claudedocs/conception_vigne.md §3.4) :
 * fonctions pures. Chacune reçoit le contenu des contenants à l'instant de
 * l'opération et renvoie les mouvements à écrire (en litres, avec l'alcool
 * pur), les lots enfants et leur filiation. Le volume se conserve : prélevé
 * = destinations + pertes, à 0,5 % près.
 */

/** Tolérance de conservation du volume (0,5 %). */
export const VOLUME_TOLERANCE = 0.005;

export type CellarCause = "transfer" | "loss" | "sale" | "adjustment";

export interface CellarMovement {
  /** Lot existant, ou `new:<n>` pour le n-ième lot enfant (pressurage). */
  lotId: string;
  containerId: string;
  quantityL: number;
  pureAlcoholL: number | null;
  cause: CellarCause;
}

export interface ChildLot {
  key: string;
  containerId: string;
  volumeL: number;
  /** Filiation : part de chaque lot parent dans le lot enfant (somme 1). */
  parents: { lotId: string; share: number }[];
}

export interface CellarResult {
  movements: CellarMovement[];
  children: ChildLot[];
  /** Volume prélevé dans les sources, en litres. */
  withdrawnL: number;
  lossL: number;
}

export interface SourceContents {
  containerId: string;
  lots: ContentLot[];
  /** Volume à prélever ; sans volume, tout le contenu. */
  volumeL?: number | null;
}

const round = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;
const fmt = (l: number) => `${round(l, 1).toLocaleString("fr-FR")} l`;

interface Pool {
  lots: Map<
    string,
    { volumeL: number; pureAlcoholL: number; apKnown: boolean }
  >;
  withdrawnL: number;
  /** Prélèvements par source, lot par lot (quantités négatives). */
  draws: {
    containerId: string;
    lotId: string;
    quantityL: number;
    pureAlcoholL: number | null;
  }[];
}

/** Prélève dans chaque source (au prorata des lots) et réunit le prélevé. */
function draw(sources: SourceContents[]): Pool {
  if (!sources.length)
    throw new DomainError("Choisissez au moins un contenant source.");
  const seen = new Set<string>();
  const pool: Pool = { lots: new Map(), withdrawnL: 0, draws: [] };
  for (const s of sources) {
    if (seen.has(s.containerId))
      throw new DomainError(
        "Un même contenant est choisi deux fois comme source.",
      );
    seen.add(s.containerId);
    const total = s.lots.reduce((a, l) => a + l.volumeL, 0);
    if (total <= 0)
      throw new DomainError(
        "Un contenant source est vide à la date de l'opération.",
      );
    const take = s.volumeL ?? total;
    for (const w of withdraw(s.lots, take)) {
      pool.draws.push({ containerId: s.containerId, ...w });
      const p = pool.lots.get(w.lotId) ?? {
        volumeL: 0,
        pureAlcoholL: 0,
        apKnown: true,
      };
      p.volumeL -= w.quantityL;
      if (w.pureAlcoholL === null) p.apKnown = false;
      else p.pureAlcoholL -= w.pureAlcoholL;
      pool.lots.set(w.lotId, p);
    }
    pool.withdrawnL += take;
  }
  pool.withdrawnL = round(pool.withdrawnL);
  return pool;
}

/** Pertes : saisies (contrôlées) ou déduites ; destinations au plus le prélevé (+ 0,5 %). */
function lossOf(
  withdrawnL: number,
  destinationsL: number,
  lossL: number | undefined | null,
): number {
  const tol = withdrawnL * VOLUME_TOLERANCE + 1e-6;
  if (destinationsL > withdrawnL + tol) {
    throw new DomainError(
      `Les destinations reçoivent ${fmt(destinationsL)}, plus que les ${fmt(withdrawnL)} prélevés.`,
    );
  }
  const deduced = Math.max(0, withdrawnL - destinationsL);
  if (
    lossL !== undefined &&
    lossL !== null &&
    Math.abs(deduced - lossL) > tol
  ) {
    throw new DomainError(
      `Volumes : ${fmt(withdrawnL)} prélevés, ${fmt(destinationsL)} en destination et ${fmt(lossL)} de pertes ; l'écart dépasse 0,5 %.`,
    );
  }
  return round(deduced);
}

/** Mouvements de sortie des sources : part transférée (ou vendue) et part perdue. */
function sourceMovements(
  pool: Pool,
  lossL: number,
  cause: CellarCause,
): CellarMovement[] {
  const lossRatio = pool.withdrawnL > 0 ? lossL / pool.withdrawnL : 0;
  const out: CellarMovement[] = [];
  for (const d of pool.draws) {
    const lost = round(d.quantityL * lossRatio);
    const lostAp =
      d.pureAlcoholL === null ? null : round(d.pureAlcoholL * lossRatio);
    const moved = round(d.quantityL - lost);
    if (moved !== 0)
      out.push({
        lotId: d.lotId,
        containerId: d.containerId,
        quantityL: moved,
        pureAlcoholL:
          d.pureAlcoholL === null ? null : round(d.pureAlcoholL - lostAp!),
        cause,
      });
    if (lost !== 0)
      out.push({
        lotId: d.lotId,
        containerId: d.containerId,
        quantityL: lost,
        pureAlcoholL: lostAp,
        cause: "loss",
      });
  }
  return out;
}

function checkDestinations(
  sources: SourceContents[],
  destinations: { containerId: string; volumeL: number }[],
) {
  const from = new Set(sources.map((s) => s.containerId));
  const seen = new Set<string>();
  for (const d of destinations) {
    if (from.has(d.containerId))
      throw new DomainError(
        "Un contenant ne peut pas être à la fois source et destination.",
      );
    if (seen.has(d.containerId))
      throw new DomainError(
        "Un même contenant est choisi deux fois comme destination.",
      );
    seen.add(d.containerId);
  }
}

/**
 * Transfert (soutirage partiel ou complet, débourbage, assemblage) : chaque
 * destination reçoit le mélange prélevé, lot par lot au prorata ; les lots ne
 * changent pas. Les pertes sortent des sources avec la cause `loss`.
 */
export function transfer(
  sources: SourceContents[],
  destinations: { containerId: string; volumeL: number }[],
  lossL?: number | null,
): CellarResult {
  if (!destinations.length)
    throw new DomainError("Choisissez au moins un contenant de destination.");
  checkDestinations(sources, destinations);
  const pool = draw(sources);
  const destL = destinations.reduce((s, d) => s + d.volumeL, 0);
  const loss = lossOf(pool.withdrawnL, destL, lossL);
  const movements = sourceMovements(pool, loss, "transfer");
  for (const d of destinations) {
    for (const [lotId, p] of pool.lots) {
      const share = p.volumeL / pool.withdrawnL;
      movements.push({
        lotId,
        containerId: d.containerId,
        quantityL: round(d.volumeL * share),
        pureAlcoholL: p.apKnown
          ? round((d.volumeL * p.pureAlcoholL) / pool.withdrawnL)
          : null,
        cause: "transfer",
      });
    }
  }
  return {
    movements: movements.filter((m) => m.quantityL !== 0),
    children: [],
    withdrawnL: pool.withdrawnL,
    lossL: loss,
  };
}

/**
 * Pressurage : la vendange sort des sources ; chaque destination reçoit un
 * lot de moût enfant, dont la filiation reprend la part de chaque lot de
 * vendange pressé. L'écart (bourbes, marc humide) est une perte.
 */
export function press(
  sources: SourceContents[],
  destinations: { containerId: string; volumeL: number }[],
  lossL?: number | null,
): CellarResult {
  if (!destinations.length)
    throw new DomainError("Choisissez au moins une cuve qui reçoit le moût.");
  checkDestinations(sources, destinations);
  const pool = draw(sources);
  const destL = destinations.reduce((s, d) => s + d.volumeL, 0);
  const loss = lossOf(pool.withdrawnL, destL, lossL);
  const movements = sourceMovements(pool, loss, "transfer");
  const parents = [...pool.lots].map(([lotId, p]) => ({
    lotId,
    share: round(p.volumeL / pool.withdrawnL, 6),
  }));
  const children = destinations.map((d, i) => ({
    key: `new:${i}`,
    containerId: d.containerId,
    volumeL: d.volumeL,
    parents,
  }));
  for (const c of children)
    movements.push({
      lotId: c.key,
      containerId: c.containerId,
      quantityL: round(c.volumeL),
      pureAlcoholL: null,
      cause: "transfer",
    });
  return { movements, children, withdrawnL: pool.withdrawnL, lossL: loss };
}

/** Livraison en vrac : le volume sort du chai (cause `sale`), sans destination. */
export function deliver(
  sources: SourceContents[],
  lossL?: number | null,
): CellarResult {
  const pool = draw(sources);
  const loss = lossL ? Math.min(round(lossL), pool.withdrawnL) : 0;
  return {
    movements: sourceMovements(pool, loss, "sale"),
    children: [],
    withdrawnL: pool.withdrawnL,
    lossL: loss,
  };
}

/**
 * Inventaire : l'écart entre le volume mesuré et le contenu sort en perte
 * (évaporation) ou entre en ajustement, lot par lot au prorata. Avec un TAV
 * mesuré, l'alcool pur est recalé de même.
 */
export function inventory(
  container: { containerId: string; lots: ContentLot[] },
  measured: { volumeL: number; abv?: number | null },
): { movements: CellarMovement[]; warnings: string[] } {
  const { containerId, lots } = container;
  const total = round(lots.reduce((s, l) => s + l.volumeL, 0));
  const warnings: string[] = [];
  if (total <= 0) {
    if (measured.volumeL > 0)
      throw new DomainError(
        "Contenant vide à la date de l'inventaire : un volume mesuré ne peut être rattaché à aucun lot.",
      );
    return { movements: [], warnings };
  }
  const diff = round(measured.volumeL - total);
  const apKnown = lots.every((l) => l.pureAlcoholL !== null);
  const ap = apKnown ? lots.reduce((s, l) => s + l.pureAlcoholL!, 0) : null;
  const targetAp =
    measured.abv !== undefined && measured.abv !== null
      ? (measured.volumeL * measured.abv) / 100
      : null;
  if (targetAp !== null && !apKnown)
    warnings.push(
      "TAV mesuré non reporté : l'alcool pur des lots de ce contenant n'est pas connu.",
    );
  // Alcool pur après l'écart de volume (au prorata), puis recalage au TAV mesuré.
  const apAfterVolume = ap === null ? null : ap * (measured.volumeL / total);
  const apDelta =
    targetAp !== null && apAfterVolume !== null ? targetAp - apAfterVolume : 0;
  const movements: CellarMovement[] = [];
  for (const l of lots) {
    const share = l.volumeL / total;
    const q = round(diff * share);
    const apQ =
      l.pureAlcoholL === null
        ? null
        : round(l.pureAlcoholL * (diff / total) + apDelta * share);
    if (q === 0 && (apQ === null || apQ === 0)) continue;
    movements.push({
      lotId: l.lotId,
      containerId,
      quantityL: q,
      pureAlcoholL: apQ,
      cause: diff < 0 || (diff === 0 && (apQ ?? 0) < 0) ? "loss" : "adjustment",
    });
  }
  return { movements, warnings };
}

/** Avertissement de capacité : contenu après l'opération au-delà de la capacité du contenant. */
export function capacityWarnings(
  after: { name: string; volumeL: number; capacityL: number | null }[],
): string[] {
  return after
    .filter(
      (c) =>
        c.capacityL !== null &&
        c.capacityL > 0 &&
        c.volumeL > c.capacityL * (1 + 1e-6),
    )
    .map(
      (c) =>
        `${c.name} : ${fmt(c.volumeL)} après l'opération, au-delà de sa capacité (${fmt(c.capacityL!)}).`,
    );
}
