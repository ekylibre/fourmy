import { describe, expect, it } from "vitest";
import type { VinePlanting } from "@fourmy/contracts";
import { clampFilters, filterPlantings, NO_FILTERS, plantingBounds, readFilters, writeFilters } from "../src/features/vine/plantingFilters";

/** Filtres des plantations (#255, conception D4) ; données inventées. */
const p = (id: string, variety: string, plantedOn: string | null, density: number | null, over: Partial<VinePlanting> = {}) =>
  ({
    id,
    cadastralRef: "17999-000-0A-0001",
    orderNo: "00001",
    landParcelId: "parcel",
    areaM2: 1000,
    varietyLabel: variety,
    rootstockLabel: null,
    productLabel: null,
    plantedOn,
    densityPerHa: density,
    firstProductionCampaign: 2009,
    status: "planted",
    ...over,
  }) as VinePlanting;

const all = [
  p("a", "UGNI BLANC B", "2001-04-01", 3333.3),
  p("b", "UGNI BLANC B", "2010-04-01", 2777.8),
  p("c", "COLOMBARD B", "2024-04-01", 3333.3, { firstProductionCampaign: 2027, landParcelId: null }),
  p("d", "FOLLE BLANCHE B", null, null),
];
const ctx = { campaign: 2026, parcelName: () => null };
const ids = (r: { rows: VinePlanting[] }) => r.rows.map((x) => x.id);

describe("filtres des plantations", () => {
  it("bornes : cépages triés avec leur nombre, années, densités à la centaine", () => {
    const b = plantingBounds(all);
    expect(b.varieties).toEqual([
      { label: "COLOMBARD B", count: 1 },
      { label: "FOLLE BLANCHE B", count: 1 },
      { label: "UGNI BLANC B", count: 2 },
    ]);
    expect(b.years).toEqual([2001, 2024]);
    expect(b.density).toEqual([2700, 3400]);
  });

  it("plage complète : rien n'est exclu, sans date comprise ; resserrée : les inconnues sortent et sont comptées", () => {
    expect(ids(filterPlantings(all, NO_FILTERS, ctx))).toEqual(["a", "b", "c", "d"]);
    const r = filterPlantings(all, { ...NO_FILTERS, years: [2005, 2024] }, ctx);
    expect(ids(r)).toEqual(["b", "c"]);
    expect(r.unknownYears).toBe(1);
    const d = filterPlantings(all, { ...NO_FILTERS, density: [3000, 3400] }, ctx);
    expect(ids(d)).toEqual(["a", "c"]);
    expect(d.unknownDensity).toBe(1);
  });

  it("cépages, recherche et vue se combinent ; ignoreView pour les tuiles", () => {
    expect(ids(filterPlantings(all, { ...NO_FILTERS, varieties: ["UGNI BLANC B"] }, ctx))).toEqual(["a", "b"]);
    expect(ids(filterPlantings(all, { ...NO_FILTERS, q: "colomb" }, ctx))).toEqual(["c"]);
    const young = { ...NO_FILTERS, view: "young" as const };
    expect(ids(filterPlantings(all, young, ctx))).toEqual(["c"]);
    expect(ids(filterPlantings(all, young, ctx, { ignoreView: true }))).toEqual(["a", "b", "c", "d"]);
    expect(ids(filterPlantings(all, { ...NO_FILTERS, view: "detached" }, ctx))).toEqual(["c"]);
  });

  it("adresse : lecture, écriture sans toucher aux autres paramètres, filtres ramenés aux bornes", () => {
    const url = new URLSearchParams("at=2026-06-10&tri=-surface&cepage=UGNI+BLANC+B&cepage=MERLOT+N&annee=1990-2030&densite=3000-3400&vue=jeunes");
    const f = readFilters(url);
    expect(f).toMatchObject({ view: "young", varieties: ["UGNI BLANC B", "MERLOT N"], years: [1990, 2030], density: [3000, 3400] });
    const b = plantingBounds(all);
    const c = clampFilters(f, b);
    expect(c.varieties).toEqual(["UGNI BLANC B"]); // cépage absent retiré
    expect(c.years).toBeNull(); // couvre toute la plage
    expect(c.density).toEqual([3000, 3400]);
    const out = writeFilters(url, NO_FILTERS);
    expect(out.toString()).toBe("at=2026-06-10&tri=-surface");
    expect(writeFilters(out, c).get("densite")).toBe("3000-3400");
  });
});
