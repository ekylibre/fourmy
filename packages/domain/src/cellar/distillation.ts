import { DomainError } from "../time.js";
import { withdraw, type ContentLot } from "./contents.js";
import type { CellarMovement, ChildLot, SourceContents } from "./operations.js";

/**
 * Distillation et réduction (lot VI11, claudedocs/conception_vigne.md §3.4,
 * R-DIS-1, R-DIS-3) : fonctions pures.
 *
 * - Une chauffe vide la charge (vin, brouillis, fractions recyclées) et crée
 *   un lot enfant par fraction gardée en contenant. La filiation suit
 *   l'**alcool pur** apporté par chaque lot de la charge, pas son volume :
 *   une secondes recyclée à 30 % vol pèse moins qu'un brouillis à 28 % du
 *   même volume si elle en porte moins d'alcool.
 * - Le volume ne se conserve pas (la vinasse reste dans la chaudière) ; on
 *   contrôle l'alcool pur : sorti ≤ entré, sinon avertissement.
 * - Une réduction ajoute de l'eau : le volume monte, l'alcool pur ne bouge
 *   pas, le TAV baisse.
 */

export type FractionKind =
  | "brouillis"
  | "heads"
  | "hearts"
  | "seconds"
  | "tails";

export interface HeatingFraction {
  kind: FractionKind;
  volumeL: number;
  abv: number;
  /** Contenant qui la reçoit ; null : fraction écartée. */
  containerId: string | null;
}

/** Source d'une chauffe : son TAV saisi donne l'alcool pur quand celui du contenu manque. */
export interface DistillSource extends SourceContents {
  abv?: number | null;
}

export interface DistillResult {
  movements: CellarMovement[];
  /** Un lot enfant par fraction gardée (`new:<indice de la fraction>`). */
  children: (ChildLot & { fraction: FractionKind; pureAlcoholL: number })[];
  chargeL: number;
  chargePureAlcoholL: number;
  outputPureAlcoholL: number;
  /** Alcool pur sorti / entré. */
  yield: number;
  warnings: string[];
}

const round = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;
const fmtL = (l: number) => `${round(l, 1).toLocaleString("fr-FR")} l`;
const pct = (x: number) =>
  `${round(x * 100, 1).toLocaleString("fr-FR")} %`;

/** Alcool pur d'un volume à un TAV (% vol). */
export const pureAlcohol = (volumeL: number, abv: number) =>
  round((volumeL * abv) / 100);

/** Fractions admises par chauffe. */
const ALLOWED: Record<string, FractionKind[]> = {
  first_heating: ["brouillis", "heads", "tails"],
  second_heating: ["heads", "hearts", "seconds", "tails"],
};

/** Tolérance sur le rendement en alcool (mesures de TAV arrondies). */
export const YIELD_TOLERANCE = 0.01;

/**
 * Chauffe : la charge sort des sources (cause `transfer`), chaque fraction
 * gardée entre dans son contenant comme un lot enfant, avec son alcool pur.
 */
export function distill(
  procedure: string,
  sources: DistillSource[],
  fractions: HeatingFraction[],
): DistillResult {
  if (!sources.length)
    throw new DomainError("Choisissez au moins un contenant pour la charge.");
  if (!fractions.length)
    throw new DomainError("Indiquez au moins une fraction sortie de la chauffe.");
  const allowed = ALLOWED[procedure];
  if (!allowed) throw new DomainError(`${procedure} n'est pas une chauffe.`);
  for (const f of fractions) {
    if (!allowed.includes(f.kind))
      throw new DomainError(
        procedure === "first_heating"
          ? "Première chauffe : brouillis, têtes ou queues."
          : "Bonne chauffe : têtes, cœur, secondes ou queues.",
      );
  }
  const seen = new Set<string>();
  const sourceIds = new Set(sources.map((s) => s.containerId));
  for (const f of fractions) {
    if (!f.containerId) continue;
    if (sourceIds.has(f.containerId))
      throw new DomainError(
        "Une fraction ne peut pas retourner dans un contenant de la charge.",
      );
    if (seen.has(f.containerId))
      throw new DomainError(
        "Deux fractions vont dans le même contenant : un contenant par fraction.",
      );
    seen.add(f.containerId);
  }

  const movements: CellarMovement[] = [];
  const apByLot = new Map<string, number>();
  let chargeL = 0;
  const seenSources = new Set<string>();
  for (const s of sources) {
    if (seenSources.has(s.containerId))
      throw new DomainError(
        "Un même contenant est choisi deux fois dans la charge.",
      );
    seenSources.add(s.containerId);
    const total = s.lots.reduce((a, l) => a + l.volumeL, 0);
    if (total <= 0)
      throw new DomainError(
        "Un contenant de la charge est vide à la date de la chauffe.",
      );
    const take = s.volumeL ?? total;
    const abv = s.abv ?? null;
    for (const w of withdraw(s.lots, take)) {
      // TAV saisi : il fait foi (mesure à la charge) ; sinon l'alcool pur du contenu.
      const ap =
        abv !== null ? pureAlcohol(w.quantityL, abv) : w.pureAlcoholL;
      if (ap === null)
        throw new DomainError(
          "Alcool pur de la charge inconnu : indiquez le TAV de chaque contenant chargé.",
        );
      movements.push({
        lotId: w.lotId,
        containerId: s.containerId,
        quantityL: w.quantityL,
        pureAlcoholL: ap,
        cause: "transfer",
      });
      apByLot.set(w.lotId, (apByLot.get(w.lotId) ?? 0) - ap);
    }
    chargeL += take;
  }
  chargeL = round(chargeL);
  const chargeAp = round([...apByLot.values()].reduce((a, v) => a + v, 0));
  if (!(chargeAp > 0))
    throw new DomainError("La charge ne contient pas d'alcool pur.");

  const outL = fractions.reduce((a, f) => a + f.volumeL, 0);
  if (outL > chargeL * 1.005)
    throw new DomainError(
      `Les fractions totalisent ${fmtL(outL)}, plus que la charge (${fmtL(chargeL)}).`,
    );
  const outAp = round(
    fractions.reduce((a, f) => a + pureAlcohol(f.volumeL, f.abv), 0),
  );
  const parents = [...apByLot].map(([lotId, ap]) => ({
    lotId,
    share: round(ap / chargeAp, 6),
  }));
  const children: DistillResult["children"] = [];
  fractions.forEach((f, i) => {
    if (!f.containerId) return;
    const ap = pureAlcohol(f.volumeL, f.abv);
    const key = `new:${i}`;
    children.push({
      key,
      containerId: f.containerId,
      volumeL: f.volumeL,
      parents,
      fraction: f.kind,
      pureAlcoholL: ap,
    });
    movements.push({
      lotId: key,
      containerId: f.containerId,
      quantityL: round(f.volumeL),
      pureAlcoholL: ap,
      cause: "transfer",
    });
  });
  const yieldRatio = outAp / chargeAp;
  const warnings: string[] = [];
  if (yieldRatio > 1 + YIELD_TOLERANCE)
    warnings.push(
      `Rendement en alcool de ${pct(yieldRatio)} : les fractions portent plus d'alcool pur que la charge (${round(outAp, 1)} l contre ${round(chargeAp, 1)} l). Vérifiez volumes et TAV.`,
    );
  return {
    movements,
    children,
    chargeL,
    chargePureAlcoholL: chargeAp,
    outputPureAlcoholL: outAp,
    yield: round(yieldRatio, 4),
    warnings,
  };
}

/**
 * Réduction : `waterL` litres d'eau ajoutés, ou l'eau qui amène le contenu
 * au TAV visé. Le volume entre sur chaque lot au prorata, sans alcool pur.
 */
export function reduce(
  container: { containerId: string; lots: ContentLot[] },
  wanted: { waterL?: number | null; targetAbv?: number | null },
): {
  movements: CellarMovement[];
  waterL: number;
  abvBefore: number | null;
  abvAfter: number | null;
} {
  const { containerId, lots } = container;
  const volume = lots.reduce((s, l) => s + l.volumeL, 0);
  if (volume <= 0)
    throw new DomainError("Contenant vide à la date de la réduction.");
  const apKnown = lots.every((l) => l.pureAlcoholL !== null);
  const ap = apKnown ? lots.reduce((s, l) => s + l.pureAlcoholL!, 0) : null;
  const abvBefore = ap === null ? null : (ap / volume) * 100;
  let water: number;
  if (wanted.waterL) water = wanted.waterL;
  else if (wanted.targetAbv) {
    if (abvBefore === null)
      throw new DomainError(
        "TAV du contenu inconnu : indiquez le volume d'eau ajouté.",
      );
    if (wanted.targetAbv >= abvBefore)
      throw new DomainError(
        `Le contenu titre déjà ${round(abvBefore, 1).toLocaleString("fr-FR")} % vol : une réduction ne fait que baisser le TAV.`,
      );
    water = (ap! * 100) / wanted.targetAbv - volume;
  } else
    throw new DomainError("Réduction : volume d'eau ou TAV visé.");
  water = round(water);
  const movements: CellarMovement[] = [];
  let left = water;
  lots.forEach((l, i) => {
    const q =
      i === lots.length - 1 ? left : round((water * l.volumeL) / volume);
    left = round(left - q);
    if (q !== 0)
      movements.push({
        lotId: l.lotId,
        containerId,
        quantityL: q,
        pureAlcoholL: l.pureAlcoholL === null ? null : 0,
        cause: "adjustment",
      });
  });
  return {
    movements,
    waterL: water,
    abvBefore: abvBefore === null ? null : round(abvBefore, 2),
    abvAfter: ap === null ? null : round((ap / (volume + water)) * 100, 2),
  };
}
