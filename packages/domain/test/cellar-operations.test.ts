import { describe, expect, it } from "vitest";
import {
  composition,
  deliver,
  inventory,
  press,
  transfer,
  type CellarMovement,
} from "../src/cellar/index.js";

/** Opérations de chai et composition (lot VI10). Données inventées. */
const sum = (
  ms: CellarMovement[],
  f: (m: CellarMovement) => boolean,
  k: "quantityL" | "pureAlcoholL" = "quantityL",
) =>
  Math.round(ms.filter(f).reduce((s, m) => s + (m[k] ?? 0), 0) * 1000) / 1000;

describe("opérations de chai", () => {
  it("soutirage partiel d'une cuve à deux lots : prélèvement au prorata, pertes à part, alcool pur conservé", () => {
    const src = {
      containerId: "c1",
      lots: [
        { lotId: "A", volumeL: 6000, pureAlcoholL: 600 },
        { lotId: "B", volumeL: 4000, pureAlcoholL: 320 },
      ],
      volumeL: 5000,
    };
    const r = transfer([src], [{ containerId: "c2", volumeL: 4950 }]);
    expect(r).toMatchObject({ withdrawnL: 5000, lossL: 50 });
    expect(sum(r.movements, (m) => m.containerId === "c1")).toBe(-5000);
    expect(sum(r.movements, (m) => m.cause === "loss")).toBe(-50);
    expect(r.movements.filter((m) => m.containerId === "c2")).toEqual([
      {
        lotId: "A",
        containerId: "c2",
        quantityL: 2970,
        pureAlcoholL: 297,
        cause: "transfer",
      },
      {
        lotId: "B",
        containerId: "c2",
        quantityL: 1980,
        pureAlcoholL: 158.4,
        cause: "transfer",
      },
    ]);
    // Alcool pur : sorti = entré + perdu.
    expect(sum(r.movements, () => true, "pureAlcoholL")).toBeCloseTo(-4.6, 3);
  });

  it("assemblage de deux cuves (tout leur contenu) ; refus si les destinations dépassent le prélevé ou si les pertes ne collent pas", () => {
    const a = {
      containerId: "c1",
      lots: [{ lotId: "A", volumeL: 3000, pureAlcoholL: null }],
    };
    const b = {
      containerId: "c2",
      lots: [{ lotId: "B", volumeL: 1000, pureAlcoholL: null }],
    };
    const r = transfer([a, b], [{ containerId: "c3", volumeL: 4000 }]);
    expect(r.lossL).toBe(0);
    expect(
      r.movements
        .filter((m) => m.containerId === "c3")
        .map((m) => [m.lotId, m.quantityL]),
    ).toEqual([
      ["A", 3000],
      ["B", 1000],
    ]);
    expect(() =>
      transfer([a, b], [{ containerId: "c3", volumeL: 4100 }]),
    ).toThrow(/plus que les 4\s000 l prélevés/);
    expect(() =>
      transfer([a, b], [{ containerId: "c3", volumeL: 3900 }], 10),
    ).toThrow(/l'écart dépasse 0,5 %/);
    expect(() => transfer([a], [{ containerId: "c1", volumeL: 10 }])).toThrow(
      /à la fois source et destination/,
    );
    expect(() =>
      transfer([{ ...a, volumeL: 5000 }], [{ containerId: "c3", volumeL: 10 }]),
    ).toThrow(/n'en contient que/);
  });

  it("pressurage : un lot de moût par cuve, filiation selon la part de chaque lot de vendange", () => {
    const harvest = {
      containerId: "q",
      lots: [
        { lotId: "H1", volumeL: 7500, pureAlcoholL: null },
        { lotId: "H2", volumeL: 2500, pureAlcoholL: null },
      ],
    };
    const r = press(
      [harvest],
      [
        { containerId: "m1", volumeL: 6000 },
        { containerId: "m2", volumeL: 3800 },
      ],
    );
    expect(r.lossL).toBe(200);
    expect(r.children).toEqual([
      {
        key: "new:0",
        containerId: "m1",
        volumeL: 6000,
        parents: [
          { lotId: "H1", share: 0.75 },
          { lotId: "H2", share: 0.25 },
        ],
      },
      {
        key: "new:1",
        containerId: "m2",
        volumeL: 3800,
        parents: [
          { lotId: "H1", share: 0.75 },
          { lotId: "H2", share: 0.25 },
        ],
      },
    ]);
    expect(sum(r.movements, (m) => m.containerId === "q")).toBe(-10_000);
    expect(sum(r.movements, (m) => m.lotId.startsWith("new:"))).toBe(9800);
  });

  it("livraison en vrac et inventaire (évaporation, TAV recalé)", () => {
    const wine = {
      containerId: "c",
      lots: [{ lotId: "W", volumeL: 1000, pureAlcoholL: 100 }],
    };
    expect(deliver([{ ...wine, volumeL: 400 }]).movements).toEqual([
      {
        lotId: "W",
        containerId: "c",
        quantityL: -400,
        pureAlcoholL: -40,
        cause: "sale",
      },
    ]);
    const inv = inventory(wine, { volumeL: 980, abv: 9.8 });
    expect(inv.movements).toEqual([
      {
        lotId: "W",
        containerId: "c",
        quantityL: -20,
        pureAlcoholL: -3.96,
        cause: "loss",
      },
    ]);
    expect(() =>
      inventory({ containerId: "e", lots: [] }, { volumeL: 5 }),
    ).toThrow(/Contenant vide/);
  });
});

describe("composition d'un contenu", () => {
  it("remonte la filiation jusqu'aux plantations : cépage, cru, millésime, parcelle ; origine inconnue à part", () => {
    const r = composition({
      lots: [
        { lotId: "M", volumeL: 800 },
        { lotId: "X", volumeL: 200 },
      ],
      lineage: [
        { id: "l1", childLotId: "M", parentLotId: "H1", share: 0.75 },
        { id: "l2", childLotId: "M", parentLotId: "H2", share: 0.25 },
      ],
      roots: new Map([
        [
          "H1",
          {
            vintage: 2026,
            origins: [
              { landParcelId: "P1", plantingId: "u", share: 0.5 },
              { landParcelId: "P2", plantingId: "c", share: 0.5 },
            ],
          },
        ],
        [
          "H2",
          {
            vintage: 2026,
            origins: [{ landParcelId: "P2", plantingId: "c", share: 1 }],
          },
        ],
        ["X", { vintage: 2025, origins: null }],
      ]),
      plantings: new Map([
        [
          "u",
          { variety: "UGNI BLANC B", cru: "Fins Bois", landParcelId: "P1" },
        ],
        ["c", { variety: "COLOMBARD B", cru: "Bons Bois", landParcelId: "P2" }],
      ]),
      parcelNames: new Map([
        ["P1", "Chez Fictif"],
        ["P2", "Le Puits"],
      ]),
    });
    // M : 800 l = H1 600 l (300 Ugni, 300 Colombard) + H2 200 l (Colombard).
    expect(r.byVariety).toEqual([
      { key: "COLOMBARD B", label: "COLOMBARD B", share: 0.5, volumeL: 500 },
      { key: "UGNI BLANC B", label: "UGNI BLANC B", share: 0.3, volumeL: 300 },
      { key: "", label: "Origine inconnue", share: 0.2, volumeL: 200 },
    ]);
    expect(r.byVintage.map((p) => [p.label, p.share])).toEqual([
      ["2026", 0.8],
      ["2025", 0.2],
    ]);
    expect(r.byParcel.map((p) => p.label)).toEqual([
      "Le Puits",
      "Chez Fictif",
      "Origine inconnue",
    ]);
    expect(r.unknownShare).toBe(0.2);
  });
});
