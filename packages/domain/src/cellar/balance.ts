import type { FractionKind } from "./distillation.js";

/**
 * Bilan d'une campagne de distillation (lot VI11, R-DIS-1) : charges et
 * alcool pur des premières et bonnes chauffes, brouillis et cœur produits,
 * rendement en eau-de-vie (alcool pur du cœur / alcool pur des premières
 * chauffes). Les fractions recyclées sont comptées dans la charge qui les
 * reprend : le rendement reste juste sur une campagne entière.
 */

export interface HeatingRecord {
  procedure: string;
  stillKey: string | null;
  chargeL: number;
  chargePureAlcoholL: number;
  fractions: { kind: FractionKind; volumeL: number; pureAlcoholL: number }[];
}

const round = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

export function distillationBalance(heatings: HeatingRecord[]) {
  const first = heatings.filter((h) => h.procedure === "first_heating");
  const second = heatings.filter((h) => h.procedure === "second_heating");
  const sum = <T>(xs: T[], f: (x: T) => number) =>
    round(xs.reduce((s, x) => s + f(x), 0));
  const fr = (hs: HeatingRecord[], kinds: FractionKind[], k: "volumeL" | "pureAlcoholL") =>
    sum(
      hs.flatMap((h) => h.fractions.filter((f) => kinds.includes(f.kind))),
      (f) => f[k],
    );
  const firstAp = sum(first, (h) => h.chargePureAlcoholL);
  const heartsAp = fr(second, ["hearts"], "pureAlcoholL");
  return {
    firstHeating: {
      heatings: first.length,
      chargeL: sum(first, (h) => h.chargeL),
      chargePureAlcoholL: firstAp,
      brouillisL: fr(first, ["brouillis"], "volumeL"),
      brouillisPureAlcoholL: fr(first, ["brouillis"], "pureAlcoholL"),
    },
    secondHeating: {
      heatings: second.length,
      chargeL: sum(second, (h) => h.chargeL),
      chargePureAlcoholL: sum(second, (h) => h.chargePureAlcoholL),
      heartsL: fr(second, ["hearts"], "volumeL"),
      heartsPureAlcoholL: heartsAp,
    },
    byproductPureAlcoholL: fr(heatings, ["heads", "seconds", "tails"], "pureAlcoholL"),
    yield: firstAp > 0 ? round(heartsAp / firstAp, 4) : null,
  };
}
