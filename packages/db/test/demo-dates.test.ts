import { describe, expect, it } from "vitest";
import { readFileSync } from "node:fs";
import { demoDelta, isFuture, parisDate, shiftDemo, shiftText, type DemoFixture } from "../src/demo-dates.js";

/**
 * Décalage des dates de la démo unifiée : mêmes cas que la référence Python
 * (copie de ekylibre/demo-data ref/date-shift-cases.json, à reprendre si le dépôt les change).
 */
type Case = { name: string; today: string; source: string; delta: number; expected: string; future?: boolean };
const cases = JSON.parse(readFileSync(new URL("./demo-date-shift-cases.json", import.meta.url), "utf8")) as Case[];
const REFERENCE_YEAR = 2026;

describe("décalage des dates (cas communs aux trois outils)", () => {
  for (const c of cases) {
    it(c.name, () => {
      expect(demoDelta(c.today, REFERENCE_YEAR)).toBe(c.delta);
      expect(shiftText(c.source, c.delta)).toBe(c.expected);
      if (c.future !== undefined) expect(isFuture(c.expected, new Date(`${c.today}T12:00:00Z`))).toBe(c.future);
    });
  }

  it("jour à Paris, pas en UTC", () => {
    expect(parisDate(new Date("2026-12-31T23:30:00Z"))).toBe("2027-01-01");
  });

  it("intervalle tstzrange : les deux bornes avancent", () => {
    expect(shiftText('["2022-12-31 23:00:00+00","2024-02-29 08:00:00+00")', 1)).toBe('["2023-12-31 23:00:00+00","2025-02-28 08:00:00+00")');
  });
});

describe("shiftDemo", () => {
  const fixture: DemoFixture = {
    meta: {
      label: "t", description: "t", exportedAt: "2026-01-01T00:00:00+01:00", format: "fourmy-fixture/1",
      farmId: "f", referenceYear: 2026, positionsFile: "positions.csv",
      dateColumns: { campaigns: ["starts_on"], interventions: ["started_at"], stock_movements: ["occurred_at"] },
      yearColumns: { campaigns: ["year"] },
      expected: { counts: { campaigns: 1, interventions: 2, stock_movements: 3, positions: 2 }, phytoRowsByYear: {} },
    },
    tables: {
      campaigns: [{ id: "c", year: 2026, starts_on: "2026-01-01" }],
      interventions: [
        { id: "passee", status: "done", started_at: "2026-05-01T08:00:00+02:00" },
        { id: "future", status: "done", started_at: "2026-11-02T08:00:00+01:00" },
      ],
      stock_movements: [
        { id: "m1", intervention_id: "passee", occurred_at: "2026-05-01T08:00:00+02:00" },
        { id: "m2", intervention_id: "future", occurred_at: "2026-11-02T08:00:00+01:00" },
        { id: "achat", intervention_id: null, occurred_at: "2026-10-30T08:00:00+01:00" },
      ],
    },
  };
  const positions = [
    { binding_id: "b", time: "2026-05-01T08:00:00+02:00", lon: 0, lat: 45, speed: 1, heading: 0, working: true },
    { binding_id: "b", time: "2026-11-02T08:00:00+01:00", lon: 0, lat: 45, speed: 1, heading: 0, working: true },
  ];

  it("un an plus tard, le 1er octobre : décalé, futur prévu, sans stock ni position", () => {
    const r = shiftDemo(fixture, positions, new Date("2027-10-01T10:00:00+02:00"));
    expect(r.delta).toBe(1);
    expect(r.fixture.tables.campaigns![0]).toMatchObject({ year: 2027, starts_on: "2027-01-01" });
    expect(r.fixture.tables.interventions!.map((i) => [i.id, i.status, i.started_at])).toEqual([
      ["passee", "done", "2027-05-01T08:00:00+02:00"],
      ["future", "planned", "2027-11-02T08:00:00+01:00"],
    ]);
    expect(r.fixture.tables.stock_movements!.map((m) => m.id)).toEqual(["m1"]);
    expect(r.positions.map((p) => p.time)).toEqual(["2027-05-01T08:00:00+02:00"]);
    expect(r.fixture.meta.expected.counts).toMatchObject({ stock_movements: 1, positions: 1, interventions: 2 });
    expect(r.planned).toBe(1);
    expect(fixture.tables.interventions![1]!.status).toBe("done"); // l'original n'est pas modifié
  });
});
