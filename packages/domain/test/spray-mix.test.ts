import { describe, expect, it } from "vitest";
import { fieldRate, sprayMix, tankVolumes, treatedWidthM, weightedRowSpacingM, type MixProduct } from "../src/spray-mix.js";

/** Récits C1 à C7 de claudedocs/besoins_cuves_pulverisation.md (issue #223). */
const sprayer = { tankL: 1000, volumeLPerHa: 150, speedKmH: 6, efficiencyPct: 70, workingWidthM: 18 };
const products: MixProduct[] = [
  { key: "fongicide", quantity: 2, per: "hectare", unit: "l" },
  { key: "mouillant", quantity: 0.1, per: "hectare", unit: "l" },
];

describe("débit de chantier", () => {
  it("C1 : calculé par largeur × vitesse × rendement, puis saisi", () => {
    expect(fieldRate(sprayer, 18)).toEqual({ haH: 7.56, source: "computed", defaultEfficiency: false });
    expect(fieldRate({ ...sprayer, fieldRateHaH: 6 }, 18)).toEqual({ haH: 6, source: "entered", defaultEfficiency: false });
  });

  it("rendement de 70 % par défaut, signalé", () => {
    expect(fieldRate({ speedKmH: 6 }, 18)).toEqual({ haH: 7.56, source: "computed", defaultEfficiency: true });
  });

  it("sans largeur ou sans vitesse : incalculable", () => {
    expect(fieldRate({ speedKmH: 6 }, null)).toBeNull();
    expect(fieldRate({ efficiencyPct: 70 }, 18)).toBeNull();
  });
});

describe("largeur traitée", () => {
  it("C2 : 4 rangs × 2,50 m = 10 m", () => {
    expect(treatedWidthM({ rowsPerPass: 4, workingWidthM: 18 }, 2.5)).toEqual({ widthM: 10, source: "rows" });
  });

  it("sans écartement connu : largeur de travail", () => {
    expect(treatedWidthM({ rowsPerPass: 4, workingWidthM: 18 }, null)).toEqual({ widthM: 18, source: "width" });
    expect(treatedWidthM({ rowsPerPass: 4 }, null)).toBeNull();
  });

  it("écartement moyen pondéré par la surface, plantations sans écartement ignorées", () => {
    expect(
      weightedRowSpacingM([
        { areaM2: 30_000, rowSpacingCm: 250 },
        { areaM2: 10_000, rowSpacingCm: 200 },
        { areaM2: 50_000, rowSpacingCm: null },
      ]),
    ).toBe(2.38);
    expect(weightedRowSpacingM([{ areaM2: 10_000, rowSpacingCm: null }])).toBeNull();
  });
});

describe("préparation de la bouillie", () => {
  it("C3 : cuves pleines, 1 086 l en 1 000 + 86 l, 55 min", () => {
    const mix = sprayMix({ areaHa: 7.24, volumeLPerHa: 150, tankL: 1000, split: "full", products, rateHaH: 7.56 });
    expect(mix.totalL).toBe(1086);
    expect(mix.durationMin).toBe(55);
    expect(mix.tanks).toEqual([
      { volumeL: 1000, waterL: 1000, products: [{ key: "fongicide", unit: "l", quantity: 13.33 }, { key: "mouillant", unit: "l", quantity: 0.67 }] },
      { volumeL: 86, waterL: 86, products: [{ key: "fongicide", unit: "l", quantity: 1.15 }, { key: "mouillant", unit: "l", quantity: 0.06 }] },
    ]);
  });

  it("C4 : cuves égales, 2 × 543 l", () => {
    const mix = sprayMix({ areaHa: 7.24, volumeLPerHa: 150, tankL: 1000, split: "equal", products, rateHaH: null });
    expect(mix.tanks?.map((t) => t.volumeL)).toEqual([543, 543]);
    expect(mix.tanks?.[0]!.products.map((p) => p.quantity)).toEqual([7.24, 0.36]);
    expect(mix.durationMin).toBeNull();
  });

  it("C5 : 200 l/ha, 1 448 l en 2 cuves", () => {
    const mix = sprayMix({ areaHa: 7.24, volumeLPerHa: 200, tankL: 1000, split: "full", products, rateHaH: 7.56 });
    expect(mix.totalL).toBe(1448);
    expect(mix.tanks?.map((t) => t.volumeL)).toEqual([1000, 448]);
  });

  it("C7 : capacité inconnue, total seul", () => {
    expect(sprayMix({ areaHa: 7.24, volumeLPerHa: 150, tankL: null, split: "full", products, rateHaH: null })).toEqual({ totalL: 1086, tanks: null, durationMin: null });
  });

  it("produit dosé au total : au prorata du volume de la cuve ; produit en kg dans son unité", () => {
    const mix = sprayMix({
      areaHa: 10,
      volumeLPerHa: 150,
      tankL: 1000,
      split: "full",
      products: [
        { key: "total", quantity: 30, per: "total", unit: "l" },
        { key: "poudre", quantity: 1.5, per: "hectare", unit: "kg" },
      ],
      rateHaH: null,
    });
    expect(mix.tanks?.map((t) => t.volumeL)).toEqual([1000, 500]);
    expect(mix.tanks?.[0]!.products).toEqual([
      { key: "total", unit: "l", quantity: 20 },
      { key: "poudre", unit: "kg", quantity: 10 },
    ]);
    expect(mix.tanks?.[1]!.products.map((p) => p.quantity)).toEqual([10, 5]);
  });

  it("cuves égales : le reste de la division va sur les premières, la somme fait le total", () => {
    expect(tankVolumes(1087, 1000, "equal")).toEqual([544, 543]);
    expect(tankVolumes(2002, 1000, "equal")).toEqual([668, 667, 667]);
    expect(tankVolumes(1000, 1000, "full")).toEqual([1000]);
  });

  it("surface nulle : rien à préparer", () => {
    expect(sprayMix({ areaHa: 0, volumeLPerHa: 150, tankL: 1000, split: "full", products, rateHaH: 7.56 })).toEqual({ totalL: 0, tanks: [], durationMin: null });
  });
});
