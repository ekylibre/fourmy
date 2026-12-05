import { describe, expect, it } from "vitest";
import type { StockMovement } from "@fourmy/contracts";
import { containerContents, withdraw } from "../src/index.js";

/** Chai, lot VI8 : contenu en volume et en alcool pur, soutirage. */
const mv = (p: Partial<StockMovement>): StockMovement => ({
  id: "m",
  farmId: "f",
  lotId: "lot",
  placeId: null,
  containerId: "c",
  quantity: 0,
  unit: "liter",
  occurredAt: "2026-01-01T00:00:00.000Z",
  cause: "intervention",
  interventionId: null,
  createdAt: "2026-01-01T00:00:00.000Z",
  ...p,
});
const AT = "2026-12-31T00:00:00.000Z";

describe("contenu d'un contenant", () => {
  it("hl et l convertis ; les kg sont ignorés et comptés, jamais additionnés", () => {
    const c = containerContents("c", [mv({ quantity: 12, unit: "hl" }), mv({ quantity: 300, unit: "Litre" }), mv({ quantity: 5000, unit: "kilogram" })], AT);
    expect(c.volumeL).toBe(1500);
    expect(c.ignoredMovements).toBe(1);
    expect(c.pureAlcoholL).toBeNull();
    expect(c.abv).toBeNull();
  });

  it("assemblage de deux eaux-de-vie : alcool pur additionné, TAV recalculé", () => {
    const c = containerContents(
      "c",
      [mv({ lotId: "a", quantity: 400, pureAlcoholL: 280 }), mv({ lotId: "b", quantity: 600, pureAlcoholL: 360 })],
      AT,
    );
    expect(c).toMatchObject({ volumeL: 1000, pureAlcoholL: 640, abv: 64 });
    expect(c.composition.map((p) => [p.lotId, p.share])).toEqual([["a", 0.4], ["b", 0.6]]);
  });

  it("réduction (eau) puis évaporation : le TAV suit sans calcul spécial", () => {
    const c = containerContents(
      "c",
      [
        mv({ lotId: "a", quantity: 1000, pureAlcoholL: 700 }),
        mv({ lotId: "a", quantity: 100, pureAlcoholL: 0, occurredAt: "2026-02-01T00:00:00.000Z" }),
        mv({ lotId: "a", quantity: -20, pureAlcoholL: -14, cause: "loss", occurredAt: "2026-06-01T00:00:00.000Z" }),
      ],
      AT,
    );
    expect(c.volumeL).toBe(1080);
    expect(c.pureAlcoholL).toBe(686);
    expect(c.abv).toBeCloseTo(63.52, 2);
    expect(c.lastMovements[0]).toMatchObject({ quantityL: -20, cause: "loss" });
  });

  it("un lot sans alcool pur connu rend l'alcool pur du contenu inconnu", () => {
    const c = containerContents("c", [mv({ lotId: "a", quantity: 100, pureAlcoholL: 70 }), mv({ lotId: "b", quantity: 100 })], AT);
    expect(c.pureAlcoholL).toBeNull();
    expect(c.composition.find((p) => p.lotId === "a")?.pureAlcoholL).toBe(70);
  });
});

describe("soutirage", () => {
  const lots = containerContents("c", [mv({ lotId: "a", quantity: 300, pureAlcoholL: 36 }), mv({ lotId: "b", quantity: 700, pureAlcoholL: 84 })], AT).lots;

  it("au prorata des volumes, TAV inchangé, somme juste", () => {
    const out = withdraw(lots, 333.333);
    expect(out.reduce((s, w) => s + w.quantityL, 0)).toBeCloseTo(-333.333, 6);
    expect(out[0]).toEqual({ lotId: "a", quantityL: -100, pureAlcoholL: -12 });
    expect(out[1]!.pureAlcoholL! / out[1]!.quantityL).toBeCloseTo(0.12, 4);
  });

  it("plus que le contenu : refusé", () => {
    expect(() => withdraw(lots, 1200)).toThrow(/n'en contient que 1000/);
    expect(() => withdraw(lots, 0)).toThrow();
  });
});
