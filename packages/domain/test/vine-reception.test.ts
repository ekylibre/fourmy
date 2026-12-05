import { describe, expect, it } from "vitest";
import { checkShares, destinationMasses, harvestSummary, proposeShares, receptionOrigins, receptionQuantities, ticketNumber } from "../src/index.js";

/** Réception de vendange, lot VI9. Données inventées. */
describe("réception de vendange", () => {
  it("parts proposées au prorata des surfaces ; somme ≠ 100 % refusée", () => {
    expect(proposeShares([{ id: "a", areaM2: 6000 }, { id: "b", areaM2: 4000 }])).toEqual({ a: 0.6, b: 0.4 });
    expect(proposeShares([{ id: "a", areaM2: 1 }, { id: "b", areaM2: 1 }, { id: "c", areaM2: 1 }])).toEqual({ a: 0.3333, b: 0.3333, c: 0.3334 });
    expect(() => checkShares([0.6, 0.3])).toThrow(/90 %/);
    expect(() => checkShares([0.6, 0.4])).not.toThrow();
  });

  it("poids seul : volume estimé par le taux ; sans taux, inconnu", () => {
    expect(receptionQuantities({ massKg: 12_000, destinationsHl: [], rateKgPerHl: 130 })).toEqual({ massKg: 12_000, volumeHl: 92.3077, estimated: "volume", rateKgPerHl: 130 });
    expect(receptionQuantities({ massKg: 12_000, destinationsHl: [], rateKgPerHl: null })).toMatchObject({ volumeHl: null, estimated: null });
  });

  it("volume seul (somme des cuves) : masse estimée ; les deux : rien d'estimé, taux réel", () => {
    expect(receptionQuantities({ destinationsHl: [50, 42], rateKgPerHl: 130 })).toEqual({ massKg: 11_960, volumeHl: 92, estimated: "mass", rateKgPerHl: 130 });
    expect(receptionQuantities({ massKg: 12_000, volumeHl: 92, destinationsHl: [92], rateKgPerHl: 125 })).toEqual({ massKg: 12_000, volumeHl: 92, estimated: null, rateKgPerHl: 130.43 });
  });

  it("cuves et volume du ticket qui ne concordent pas : refusé", () => {
    expect(() => receptionQuantities({ volumeHl: 92, destinationsHl: [50, 30], rateKgPerHl: 130 })).toThrow(/80 hl pour un ticket de 92 hl/);
  });

  it("origines : part de la parcelle répartie entre ses plantations ; masse ventilée par cuve", () => {
    const o = receptionOrigins([
      { landParcelId: "A", share: 0.5, plantings: [{ id: "p1", areaM2: 3000 }, { id: "p2", areaM2: 1000 }] },
      { landParcelId: "B", share: 0.5, plantings: [] },
    ]);
    expect(o).toEqual([
      { landParcelId: "A", plantingId: "p1", share: 0.375 },
      { landParcelId: "A", plantingId: "p2", share: 0.125 },
      { landParcelId: "B", plantingId: null, share: 0.5 },
    ]);
    expect(destinationMasses(12_000, [60, 40])).toEqual([7200, 4800]);
    expect(ticketNumber(2026, 42)).toBe("R2026-0042");
  });

  it("récapitulatif : hl à 10 % vol, alcool pur, rendement par cru et dépassement (CG-8)", () => {
    const plantings = new Map([
      ["p1", { id: "p1", areaM2: 10_000, variety: "UGNI BLANC B", product: "Cognac", cru: "Fins Bois", inProduction: true }],
      ["p2", { id: "p2", areaM2: 5_000, variety: "UGNI BLANC B", product: "Cognac", cru: "Fins Bois", inProduction: false }],
    ]);
    const s = harvestSummary({
      campaign: 2026,
      receptions: [
        { massKg: 20_000, volumeHl: 150, estimated: "mass", potentialAbv: 10, origins: [{ landParcelId: "A", plantingId: "p1", share: 1 }] },
        { massKg: 2_600, volumeHl: 20, estimated: null, potentialAbv: 9, origins: [{ landParcelId: "A", plantingId: "p2", share: 1 }] },
      ],
      plantings,
      parcelNames: new Map([["A", "Chez Fictif"]]),
      maxYield: { hlPerHa: 140 },
    });
    expect(s.rows).toHaveLength(1);
    // Jeune vigne (p2) : vendange comptée, surface exclue.
    expect(s.rows[0]).toMatchObject({ areaHa: 1, volumeHl: 170, massEstimatedKg: 20_000, hl10: 168, hlPureAlcohol: 16.8, yieldHl10PerHa: 168 });
    expect(s.byCru[0]).toMatchObject({ cru: "Fins Bois", yieldHl10PerHa: 168, maxHlPerHa: 140, level: "warning" });
    expect(s.byCru[0]!.message).toMatch(/au-delà du rendement de la campagne \(140 hl\/ha\)/);
    expect(s.totals).toEqual({ receptions: 2, massKg: 22_600, volumeHl: 170, hl10: 168, hlPureAlcohol: 16.8 });
  });
});
