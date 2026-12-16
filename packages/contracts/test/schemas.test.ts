import { describe, it, expect } from "vitest";
import { landParcelWrite, stockMovement, cloudEvent, snapshot, equipmentSpraying, sprayingBlock, interventionPlanWrite } from "../src/index.js";

describe("contracts", () => {
  it("valide une écriture de parcelle minimale", () => {
    const r = landParcelWrite.safeParse({
      name: "Les Rouffiats",
      shape: { type: "MultiPolygon", coordinates: [] },
    });
    expect(r.success).toBe(true);
  });

  it("refuse un mouvement de stock sans unité", () => {
    const r = stockMovement.safeParse({
      id: crypto.randomUUID(),
      farmId: crypto.randomUUID(),
      lotId: crypto.randomUUID(),
      placeId: null,
      containerId: null,
      quantity: -5,
      occurredAt: new Date().toISOString(),
      cause: "intervention",
      interventionId: null,
      createdAt: new Date().toISOString(),
    });
    expect(r.success).toBe(false);
  });

  it("applique les valeurs par défaut CloudEvents", () => {
    const r = cloudEvent.parse({
      id: crypto.randomUUID(),
      type: "stock.moved",
      source: "fourmy/api",
      time: new Date().toISOString(),
      farmid: crypto.randomUUID(),
      data: {},
    });
    expect(r.specversion).toBe("1.0");
  });

  it("type un snapshot vide", () => {
    const r = snapshot.safeParse({
      at: new Date().toISOString(),
      landParcels: [],
      productions: [],
      places: [],
      containers: [],
      equipments: [],
    });
    expect(r.success).toBe(true);
  });
});

describe("reliquat d'azote (lot AF)", () => {
  it("nitrates sur toute la profondeur, ammonium sur 0-40 cm", async () => {
    const { rshTotal } = await import("../src/index.js");
    // 20 + 15 + 10 de nitrates ; ammonium : 9 (0-30) + 6 × 1/3 (30-40) ; rien sous 40 cm.
    expect(rshTotal([{ fromCm: 0, toCm: 30, no3KgHa: 20, nh4KgHa: 9 }, { fromCm: 30, toCm: 60, no3KgHa: 15, nh4KgHa: 6 }, { fromCm: 60, toCm: 90, no3KgHa: 10, nh4KgHa: 3 }])).toBe(56);
  });
});

describe("pulvérisation : caractéristiques et bouillie (#223)", () => {
  it("la réduction de dérive seule reste valide", () => {
    expect(equipmentSpraying.safeParse({ driftReductionPct: 75 }).success).toBe(true);
  });

  it("les caractéristiques respectent leurs bornes", () => {
    const ok = { driftReductionPct: null, tankL: 1000, volumeLPerHa: 150, fieldRateHaH: 6, speedKmH: 6, efficiencyPct: 70, rowsPerPass: 4 };
    expect(equipmentSpraying.safeParse(ok).success).toBe(true);
    for (const bad of [{ tankL: 5 }, { tankL: 20_000 }, { volumeLPerHa: 5 }, { volumeLPerHa: 2500 }, { speedKmH: 40 }, { efficiencyPct: 20 }, { fieldRateHaH: 60 }, { rowsPerPass: 21 }, { tankL: 10.5 }]) {
      expect(equipmentSpraying.safeParse({ ...ok, ...bad }).success, JSON.stringify(bad)).toBe(false);
    }
  });

  it("le bloc d'intervention : répartition par défaut en cuves pleines, null accepté", () => {
    expect(sprayingBlock.parse({ volumeLPerHa: 150 })).toEqual({ volumeLPerHa: 150, split: "full" });
    expect(sprayingBlock.safeParse({ volumeLPerHa: 5 }).success).toBe(false);
    expect(interventionPlanWrite.parse({ procedure: "spraying", spraying: null }).spraying).toBeNull();
    expect(interventionPlanWrite.parse({ procedure: "spraying" }).spraying).toBeUndefined();
  });
});
