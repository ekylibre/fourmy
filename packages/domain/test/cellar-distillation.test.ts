import { describe, expect, it } from "vitest";
import {
  ageAccount,
  contentAgeAccount,
  distill,
  distillationBalance,
  distillationVintageOf,
  lotAgeAccount,
  reduce,
  type CellarMovement,
  type ContentLot,
  type HeatingFraction,
} from "../src/cellar/index.js";

/** Distillation, réduction, compte d'âge (lot VI11). Données inventées. */

const r3 = (x: number) => Math.round(x * 1000) / 1000;

/** Petit chai en mémoire : contenu par contenant, filiation des lots créés. */
class Cellar {
  contents = new Map<string, Map<string, { volumeL: number; ap: number | null }>>();
  lineage = new Map<string, { lotId: string; share: number }[]>();
  private n = 0;

  put(containerId: string, lotId: string, volumeL: number, ap: number | null) {
    this.apply([{ lotId, containerId, quantityL: volumeL, pureAlcoholL: ap, cause: "transfer" }]);
  }
  lots(containerId: string): ContentLot[] {
    return [...(this.contents.get(containerId) ?? new Map())]
      .filter(([, l]) => l.volumeL > 1e-6)
      .map(([lotId, l]) => ({ lotId, volumeL: r3(l.volumeL), pureAlcoholL: l.ap === null ? null : r3(l.ap) }));
  }
  ap(containerId: string) {
    return r3(this.lots(containerId).reduce((s, l) => s + (l.pureAlcoholL ?? 0), 0));
  }
  apply(ms: CellarMovement[]) {
    for (const m of ms) {
      const c = this.contents.get(m.containerId) ?? new Map();
      const l = c.get(m.lotId) ?? { volumeL: 0, ap: 0 };
      l.volumeL += m.quantityL;
      l.ap = l.ap === null || m.pureAlcoholL === null ? null : l.ap + m.pureAlcoholL;
      c.set(m.lotId, l);
      this.contents.set(m.containerId, c);
    }
  }
  /** Joue une chauffe : lots enfants nommés, filiation gardée. */
  heat(procedure: string, sources: { containerId: string; volumeL?: number; abv?: number }[], fractions: HeatingFraction[]) {
    const r = distill(
      procedure,
      sources.map((s) => ({ ...s, lots: this.lots(s.containerId) })),
      fractions,
    );
    const keys = new Map(r.children.map((c) => [c.key, `lot${++this.n}`]));
    for (const c of r.children) this.lineage.set(keys.get(c.key)!, c.parents);
    this.apply(r.movements.map((m) => ({ ...m, lotId: keys.get(m.lotId) ?? m.lotId })));
    return { ...r, lotOf: (i: number) => keys.get(`new:${i}`) };
  }
  /** Part de chaque lot racine (sans parent) dans un lot, par l'alcool pur. */
  roots(lotId: string, share = 1, out = new Map<string, number>()) {
    const parents = this.lineage.get(lotId);
    if (!parents) out.set(lotId, (out.get(lotId) ?? 0) + share);
    else for (const p of parents) this.roots(p.lotId, share * p.share, out);
    return out;
  }
}

describe("distillation", () => {
  it("10 chauffes avec recyclage des têtes et des secondes : alcool pur conservé, filiation pondérée par l'alcool pur", () => {
    const cellar = new Cellar();
    // Deux vins de crus différents, alcool pur inconnu (sortis de fermentation) : le TAV de la charge le donne.
    cellar.put("WA", "WINE_A", 20_000, null);
    cellar.put("WB", "WINE_B", 20_000, null);
    let chargedWineAp = 0;
    let discardedAp = 0;
    let lostAp = 0;
    const casks: string[] = [];
    let lastHearts = "";
    // Têtes et secondes alternent entre deux cuves (une fraction ne revient pas dans une cuve de la charge).
    const heads = ["H1", "H2"];
    const seconds = ["S1", "S2"];
    for (let cycle = 0; cycle < 5; cycle++) {
      const wine = cycle % 2 === 0 ? "WA" : "WB";
      const h = { from: heads[cycle % 2]!, to: heads[(cycle + 1) % 2]! };
      const s = { from: seconds[cycle % 2]!, to: seconds[(cycle + 1) % 2]! };
      // Première chauffe : 24 hl de vin à 9 % vol (+ les têtes recyclées).
      const charge1 = [{ containerId: wine, volumeL: 2400, abv: 9 }, ...(cellar.lots(h.from).length ? [{ containerId: h.from }] : [])];
      chargedWineAp += 216;
      const headsAp = cellar.ap(h.from);
      const first = cellar.heat("first_heating", charge1, [
        { kind: "brouillis", volumeL: 780, abv: 27, containerId: `B${cycle}` },
        { kind: "tails", volumeL: 60, abv: 3, containerId: null },
      ]);
      expect(first.chargePureAlcoholL).toBeCloseTo(216 + headsAp, 3);
      discardedAp += 1.8;
      lostAp += first.chargePureAlcoholL - first.outputPureAlcoholL;
      // Bonne chauffe : le brouillis et les secondes de la chauffe précédente.
      const charge2 = [{ containerId: `B${cycle}` }, ...(cellar.lots(s.from).length ? [{ containerId: s.from }] : [])];
      const second = cellar.heat("second_heating", charge2, [
        { kind: "heads", volumeL: 8, abv: 75, containerId: h.to },
        { kind: "hearts", volumeL: 240, abv: 70, containerId: `K${cycle}` },
        { kind: "seconds", volumeL: 150, abv: 30, containerId: s.to },
        { kind: "tails", volumeL: 40, abv: 5, containerId: null },
      ]);
      discardedAp += 2;
      lostAp += second.chargePureAlcoholL - second.outputPureAlcoholL;
      // La filiation d'une chauffe suit l'alcool pur : parts = alcool pur de chaque lot / alcool pur de la charge.
      const hearts = second.lotOf(1)!;
      const parents = cellar.lineage.get(hearts)!;
      expect(r3(parents.reduce((a, p) => a + p.share, 0))).toBeCloseTo(1, 5);
      expect(parents.find((p) => p.lotId === first.lotOf(0))!.share).toBeCloseTo(210.6 / second.chargePureAlcoholL, 5);
      expect(cellar.ap(`K${cycle}`)).toBe(168);
      casks.push(`K${cycle}`);
      lastHearts = hearts;
    }
    // Alcool pur conservé : vin chargé = eau-de-vie + fractions en cuve + fractions écartées + écart des chauffes.
    const kept = [...casks, ...heads, ...seconds].reduce((a, c) => a + cellar.ap(c), 0);
    expect(r3(kept + discardedAp + lostAp)).toBeCloseTo(chargedWineAp, 2);
    // Les vins sont vidés de 5 charges, à 9 % vol : 12 000 l chacun moins ce qui reste.
    expect(cellar.lots("WA")[0]!.volumeL).toBe(20_000 - 3 * 2400);
    // Filiation de la dernière eau-de-vie (cycle A) : les deux vins, par les secondes recyclées du cycle B.
    const roots = cellar.roots(lastHearts);
    expect([...roots.keys()].sort()).toEqual(["WINE_A", "WINE_B"]);
    expect(r3([...roots.values()].reduce((a, v) => a + v, 0))).toBeCloseTo(1, 4);
    expect(roots.get("WINE_A")!).toBeGreaterThan(roots.get("WINE_B")!);
  });

  it("refus et avertissements : fraction inattendue, alcool pur inconnu, fractions plus grosses que la charge, rendement au-delà de 100 %", () => {
    const wine = { containerId: "W", lots: [{ lotId: "V", volumeL: 2500, pureAlcoholL: null }] };
    expect(() => distill("first_heating", [{ ...wine, abv: 9 }], [{ kind: "hearts", volumeL: 700, abv: 70, containerId: "K" }])).toThrow(/Première chauffe/);
    expect(() => distill("first_heating", [wine], [{ kind: "brouillis", volumeL: 800, abv: 28, containerId: "B" }])).toThrow(/TAV de chaque contenant/);
    expect(() => distill("first_heating", [{ ...wine, abv: 9 }], [{ kind: "brouillis", volumeL: 2600, abv: 8, containerId: "B" }])).toThrow(/plus que la charge/);
    expect(() => distill("first_heating", [{ ...wine, abv: 9 }], [{ kind: "brouillis", volumeL: 800, abv: 28, containerId: "W" }])).toThrow(/contenant de la charge/);
    const r = distill("first_heating", [{ ...wine, abv: 9 }], [{ kind: "brouillis", volumeL: 800, abv: 30, containerId: "B" }]);
    expect(r).toMatchObject({ chargeL: 2500, chargePureAlcoholL: 225, outputPureAlcoholL: 240 });
    expect(r.warnings[0]).toMatch(/Rendement en alcool de 106,7 %/);
    // La charge sort avec son alcool pur, calculé au TAV saisi.
    expect(r.movements[0]).toEqual({ lotId: "V", containerId: "W", quantityL: -2500, pureAlcoholL: -225, cause: "transfer" });
  });

  it("bilan de campagne : charges, brouillis, cœur et rendement", () => {
    const b = distillationBalance([
      { procedure: "first_heating", stillKey: "A", chargeL: 2400, chargePureAlcoholL: 216, fractions: [{ kind: "brouillis", volumeL: 780, pureAlcoholL: 210.6 }, { kind: "tails", volumeL: 60, pureAlcoholL: 1.8 }] },
      { procedure: "first_heating", stillKey: "A", chargeL: 2400, chargePureAlcoholL: 216, fractions: [{ kind: "brouillis", volumeL: 780, pureAlcoholL: 210.6 }] },
      { procedure: "second_heating", stillKey: "A", chargeL: 1560, chargePureAlcoholL: 421.2, fractions: [{ kind: "hearts", volumeL: 480, pureAlcoholL: 336 }, { kind: "seconds", volumeL: 250, pureAlcoholL: 75 }] },
    ]);
    expect(b).toMatchObject({
      firstHeating: { heatings: 2, chargeL: 4800, chargePureAlcoholL: 432, brouillisL: 1560, brouillisPureAlcoholL: 421.2 },
      secondHeating: { heatings: 1, heartsL: 480, heartsPureAlcoholL: 336 },
      byproductPureAlcoholL: 76.8,
      yield: 0.7778,
    });
  });
});

describe("réduction", () => {
  const cask = {
    containerId: "K",
    lots: [
      { lotId: "A", volumeL: 300, pureAlcoholL: 210 },
      { lotId: "B", volumeL: 100, pureAlcoholL: 70 },
    ],
  };
  it("au TAV visé : l'eau se déduit, au prorata des lots, sans alcool pur", () => {
    const r = reduce(cask, { targetAbv: 40 });
    expect(r).toMatchObject({ waterL: 300, abvBefore: 70, abvAfter: 40 });
    expect(r.movements).toEqual([
      { lotId: "A", containerId: "K", quantityL: 225, pureAlcoholL: 0, cause: "adjustment" },
      { lotId: "B", containerId: "K", quantityL: 75, pureAlcoholL: 0, cause: "adjustment" },
    ]);
  });
  it("par volume d'eau ; refus d'un TAV visé plus haut ou sur un contenu au TAV inconnu", () => {
    expect(reduce(cask, { waterL: 100 })).toMatchObject({ waterL: 100, abvAfter: 56 });
    expect(() => reduce(cask, { targetAbv: 72 })).toThrow(/ne fait que baisser/);
    expect(() => reduce({ containerId: "K", lots: [{ lotId: "A", volumeL: 300, pureAlcoholL: null }] }, { targetAbv: 40 })).toThrow(/TAV du contenu inconnu/);
  });
});

describe("compte d'âge", () => {
  it("00 jusqu'au 31 mars qui suit la vendange (heure de Paris), 0 au 1er avril, un de plus chaque 1er avril", () => {
    expect(ageAccount(2025, "2025-11-15T10:00:00Z")).toBe(-1);
    expect(ageAccount(2025, "2026-03-31T21:59:00Z")).toBe(-1); // 23 h 59 à Paris
    expect(ageAccount(2025, "2026-03-31T22:00:00Z")).toBe(0); // minuit à Paris, le 1er avril
    expect(ageAccount(2025, "2027-03-31")).toBe(0);
    expect(ageAccount(2025, "2027-04-01")).toBe(1);
    expect(ageAccount(2025, "2031-06-01")).toBe(5);
  });
  it("compte imposé qui vieillit ensuite ; assemblage au compte le plus jeune", () => {
    expect(lotAgeAccount({ vintage: 2025, override: { account: 2, asOf: "2026-05-01" } }, "2027-03-31")).toBe(2);
    expect(lotAgeAccount({ vintage: 2025, override: { account: 2, asOf: "2026-05-01" } }, "2027-04-01")).toBe(3);
    expect(lotAgeAccount({ vintage: null }, "2027-04-01")).toBeNull();
    expect(
      contentAgeAccount([
        { volumeL: 300, account: 3 },
        { volumeL: 50, account: 0 },
        { volumeL: 0, account: -1 },
      ]),
    ).toBe(0);
    expect(contentAgeAccount([{ volumeL: 10, account: null }])).toBeNull();
  });
  it("millésime d'une chauffe : la vendange de l'été qui précède", () => {
    expect(distillationVintageOf("2025-11-20T08:00:00Z")).toBe(2025);
    expect(distillationVintageOf("2026-03-10T08:00:00Z")).toBe(2025);
    expect(distillationVintageOf("2026-08-01")).toBe(2026);
  });
});
