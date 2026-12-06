import { describe, expect, it } from "vitest";
import { COGNAC_2022 } from "@fourmy/certification-refs";
import {
  appellationCheck,
  evaluateAgeing,
  evaluateCellarIntervention,
  evaluateDistillation,
  evaluateMissingPlants,
  evaluatePlantings,
  evaluatePruning,
  evaluateVineIntervention,
  maxMissingShare,
  normalizeVariety,
  type AppellationIntervention,
  type CellarAppellationInput,
  type AppellationPlanting,
  type DistillationAppellationInput,
} from "../src/index.js";

/** Règles Cognac au vignoble (lot VI7) : plantations et parcelles inventées. */
const COGNAC = "Vin destiné à l'élaboration de Cognac Fins Bois";
const p = (over: Partial<AppellationPlanting>): AppellationPlanting => ({
  id: "p1",
  landParcelId: "A",
  varietyLabel: "UGNI BLANC B",
  areaM2: 10_000,
  densityPerHa: 3333,
  rowSpacingCm: 300,
  plantedOn: "2012-04-10",
  productLabel: COGNAC,
  firstProductionCampaign: 2014,
  ...over,
});
const ids = (fs: { ruleId: string }[]) => fs.map((x) => x.ruleId);

describe("cépages et conduite (CG-1, CG-2)", () => {
  it("normalise les libellés du CVI", () => {
    expect(normalizeVariety("Sémillon B")).toBe("SEMILLON");
    expect(normalizeVariety("UGNI  BLANC B")).toBe("UGNI BLANC");
    expect(normalizeVariety("Merlot N")).toBe("MERLOT");
  });

  it("cépage non admis et folignan au-delà de 10 %", () => {
    const fs = evaluatePlantings([p({}), p({ id: "p2", varietyLabel: "MERLOT N", areaM2: 1000 }), p({ id: "p3", varietyLabel: "FOLIGNAN B", areaM2: 2000 })], 2026);
    expect(ids(fs)).toEqual(["cognac.CG-1", "cognac.CG-1"]);
    expect(fs[0]!.message).toContain("MERLOT N");
    expect(fs[1]!.message).toMatch(/folignan représente 15,4 %/);
    expect(fs.every((x) => x.level === "warning")).toBe(true);
    expect(fs[0]!.source).toContain("NOR AGRT2226500A");
  });

  it("densité et écartement ; mesure transitoire avant le 21/09/2009 jusqu'à la récolte 2040", () => {
    const loose = { densityPerHa: 2000, rowSpacingCm: 360 };
    const [recent] = evaluatePlantings([p({ ...loose, plantedOn: "2015-03-01" })], 2026);
    expect(recent).toMatchObject({ ruleId: "cognac.CG-2", level: "warning" });
    expect(recent!.message).toMatch(/densité de 2000 pieds\/ha.*écartement de 3,6 m/);
    expect(evaluatePlantings([p({ ...loose, plantedOn: "2005-03-01" })], 2026)[0]).toMatchObject({ level: "ok" });
    expect(evaluatePlantings([p({ ...loose, plantedOn: "2005-03-01" })], 2041)[0]).toMatchObject({ level: "warning" });
  });

  it("produits hors appellation : aucune règle", () => {
    expect(evaluatePlantings([p({ productLabel: "Vin de pays", varietyLabel: "MERLOT N", densityPerHa: 1000 })], 2026)).toEqual([]);
  });
});

const work = (over: Partial<AppellationIntervention>): AppellationIntervention => ({
  procedure: "vine_pruning",
  campaign: 2026,
  options: [],
  purposes: [],
  budsPerPlant: null,
  plantings: [p({})],
  harvest: false,
  ...over,
});

describe("interventions (CG-4, CG-5, CG-7)", () => {
  it("CG-4 : plus de 80 000 yeux francs par hectare", () => {
    expect(evaluateVineIntervention(work({ budsPerPlant: 20 }))).toEqual([]); // 66 660 yeux/ha
    const [f] = evaluateVineIntervention(work({ budsPerPlant: 25 }));
    expect(f).toMatchObject({ ruleId: "cognac.CG-4", level: "warning", value: 83_325, threshold: 80_000 });
  });

  it("CG-5 : vendange d'une jeune vigne", () => {
    const fs = evaluateVineIntervention(work({ procedure: "manual_vine_harvest", harvest: true, plantings: [p({}), p({ id: "y", landParcelId: "B", areaM2: 2000, firstProductionCampaign: 2027 })] }));
    expect(fs).toHaveLength(1);
    expect(fs[0]).toMatchObject({ ruleId: "cognac.CG-5", refs: { parcelIds: ["B"] } });
  });

  it("CG-7 : désherbage chimique sur le rang seulement", () => {
    const weed = (options: string[]) => evaluateVineIntervention(work({ procedure: "vine_chemical_weeding", options }));
    expect(weed(["under_row"])).toEqual([]);
    expect(weed(["under_row", "headland"])[0]!.message).toMatch(/des tournières interdit/);
    expect(weed([])[0]!.message).toMatch(/précisez la zone/);
    // Pulvérisation à motif herbicide : même règle.
    expect(ids(evaluateVineIntervention(work({ procedure: "vine_spraying_without_fertilizing", purposes: ["herbicide"], options: ["total"] })))).toEqual(["cognac.CG-7"]);
    expect(evaluateVineIntervention(work({ procedure: "vine_spraying_without_fertilizing", purposes: ["fungicide"] }))).toEqual([]);
  });

  it("le constat avertit sans bloquer", () => {
    const check = appellationCheck(evaluateVineIntervention(work({ procedure: "vine_chemical_weeding", options: ["total"] })), "2026-05-01T08:00:00Z");
    expect(check?.level).toBe("warning");
    expect(appellationCheck([], "2026-05-01T08:00:00Z")).toBeNull();
  });
});

describe("campagne (CG-3, CG-6)", () => {
  it("CG-3 : parcelle en production sans taille ; jeune vigne non comptée", () => {
    const plantings = [p({}), p({ id: "q", landParcelId: "B" }), p({ id: "y", landParcelId: "C", firstProductionCampaign: 2028 })];
    const [f] = evaluatePruning(plantings, 2026, new Set(["A"]));
    expect(f).toMatchObject({ ruleId: "cognac.CG-3", refs: { parcelIds: ["B"] } });
    expect(evaluatePruning(plantings, 2026, new Set(["A", "B"]))).toEqual([]);
  });

  it("CG-6 : seuil selon la densité", () => {
    expect(maxMissingShare(COGNAC_2022, 2500)).toBe(0.2);
    expect(maxMissingShare(COGNAC_2022, 2501)).toBe(0.25);
    expect(maxMissingShare(COGNAC_2022, 3333)).toBe(0.35);
    expect(evaluateMissingPlants(p({ densityPerHa: 2400 }), 0.22)[0]).toMatchObject({ level: "warning", threshold: 0.2 });
    expect(evaluateMissingPlants(p({}), 0.3)[0]).toMatchObject({ level: "ok" });
  });
});

describe("règles du chai (CG-9, CG-10, lot VI10b)", () => {
  const base = (over: Partial<CellarAppellationInput>): CellarAppellationInput => ({
    procedure: "grape_pressing",
    appellations: [COGNAC_2022],
    tools: [],
    options: [],
    inputNames: [],
    fermenting: false,
    ...over,
  });
  const pump = { name: "Pompe 1", pumpKind: "centrifugal_vane", pressKind: null };
  const press = { name: "Pressoir A", pumpKind: null, pressKind: "continuous" };

  it("CG-9 : pompe centrifuge à palettes et pressoir continu au pressurage ; pompe à la vendange ; rien hors appellation", () => {
    expect(ids(evaluateCellarIntervention(base({ tools: [pump, press] })))).toEqual(["cognac.CG-9", "cognac.CG-9"]);
    expect(ids(evaluateCellarIntervention(base({ tools: [{ ...pump, pumpKind: "impeller" }, { ...press, pressKind: "pneumatic" }] })))).toEqual([]);
    expect(ids(evaluateCellarIntervention(base({ procedure: "manual_vine_harvest", tools: [pump, press] })))).toEqual(["cognac.CG-9"]);
    expect(evaluateCellarIntervention(base({ tools: [pump], appellations: [] }))).toEqual([]);
  });

  it("CG-10 : enrichissement toujours ; SO₂ seulement pendant les fermentations ; nature lue sur l'option ou le nom de l'intrant", () => {
    const add = (over: Partial<CellarAppellationInput>) => ids(evaluateCellarIntervention(base({ procedure: "enological_addition", ...over })));
    expect(add({ options: ["enrichment"] })).toEqual(["cognac.CG-10"]);
    expect(add({ inputNames: ["Sucre de betterave"] })).toEqual(["cognac.CG-10"]);
    expect(add({ options: ["sulfiting"] })).toEqual([]);
    expect(add({ options: ["sulfiting"], fermenting: true })).toEqual(["cognac.CG-10"]);
    const [x] = evaluateCellarIntervention(base({ procedure: "enological_addition", inputNames: ["Métabisulfite de potassium"], fermenting: true }));
    expect(x).toMatchObject({ level: "warning", message: expect.stringContaining("Métabisulfite") });
    expect(add({ options: ["yeasting"], inputNames: ["Levures sèches"], fermenting: true })).toEqual([]);
  });
});

describe("règles Cognac de la distillation (lot VI11)", () => {
  const ids = (fs: { ruleId: string }[]) => fs.map((x) => x.ruleId);
  const heating = (over: Partial<DistillationAppellationInput>): DistillationAppellationInput => ({
    procedure: "first_heating",
    at: "2026-01-15T08:00:00Z",
    appellations: [COGNAC_2022],
    vintage: 2025,
    stills: [{ name: "Alambic 1", boilerHl: 25, chargeHl: 23, firstHeatingOnly: false }],
    chargeL: 2300,
    wines: [{ name: "Cuve 1", abv: 9.5, volatileAcidity: 8 }],
    fractions: [{ kind: "brouillis", abv: 28 }],
    otherCruRecycledL: 0,
    ...over,
  });

  it("une chauffe dans les règles ne donne aucun constat ; sans appellation, rien", () => {
    expect(evaluateDistillation(heating({}))).toEqual([]);
    expect(evaluateDistillation(heating({ appellations: [], wines: [{ name: "Cuve 1", abv: 14, volatileAcidity: 20 }] }))).toEqual([]);
  });

  it("CG-11 vin hors titre ou trop d'acidité volatile ; CG-12 après le 31 mars (heure de Paris)", () => {
    expect(ids(evaluateDistillation(heating({ wines: [{ name: "Cuve 1", abv: 6.5, volatileAcidity: 13 }] })))).toEqual(["cognac.CG-11", "cognac.CG-11"]);
    // Le vin n'est contrôlé qu'à la première chauffe.
    expect(evaluateDistillation(heating({ procedure: "second_heating", wines: [{ name: "Cuve 1", abv: 6.5, volatileAcidity: null }], fractions: [] }))).toEqual([]);
    expect(evaluateDistillation(heating({ at: "2026-03-31T21:00:00Z" }))).toEqual([]);
    const [late] = evaluateDistillation(heating({ at: "2026-03-31T22:30:00Z" }));
    expect(late).toMatchObject({ ruleId: "cognac.CG-12", level: "warning", message: expect.stringContaining("2026-03-31") });
  });

  it("CG-13 alambic : chaudière, charge (5 % de tolérance), alambic de première chauffe seulement", () => {
    expect(evaluateDistillation(heating({ chargeL: 2620 }))).toEqual([]);
    expect(ids(evaluateDistillation(heating({ chargeL: 2700 })))).toEqual(["cognac.CG-13"]);
    expect(ids(evaluateDistillation(heating({ stills: [{ name: "Grand", boilerHl: 35, chargeHl: 30, firstHeatingOnly: false }] })))).toEqual(["cognac.CG-13"]);
    const big = { name: "Grand", boilerHl: 130, chargeHl: 110, firstHeatingOnly: true };
    expect(evaluateDistillation(heating({ stills: [big], chargeL: 11_000 }))).toEqual([]);
    expect(ids(evaluateDistillation(heating({ procedure: "second_heating", stills: [big], chargeL: 2000, fractions: [] })))).toEqual(["cognac.CG-13"]);
  });

  it("CG-14 cœur au-delà de 73,7 % vol ; CG-15 plus de 8 % de têtes et secondes d'un autre cru", () => {
    const second = (over: Partial<DistillationAppellationInput>) => heating({ procedure: "second_heating", ...over });
    expect(evaluateDistillation(second({ fractions: [{ kind: "hearts", abv: 72 }] }))).toEqual([]);
    expect(ids(evaluateDistillation(second({ fractions: [{ kind: "hearts", abv: 74 }, { kind: "heads", abv: 80 }] })))).toEqual(["cognac.CG-14"]);
    expect(evaluateDistillation(second({ otherCruRecycledL: 184 }))).toEqual([]);
    expect(ids(evaluateDistillation(second({ otherCruRecycledL: 200 })))).toEqual(["cognac.CG-15"]);
  });

  it("CG-16 entonnage : fût en chêne, au plus un mois après la fin de la campagne", () => {
    const cask = { procedure: "spirit_casking", at: "2026-04-20T08:00:00Z", appellations: [COGNAC_2022], vintage: 2025, destinations: [{ name: "Fût 001", material: "oak" }] };
    expect(evaluateAgeing(cask)).toEqual([]);
    expect(ids(evaluateAgeing({ ...cask, destinations: [{ name: "Cuve inox", material: "stainless" }, { name: "Fût 002", material: null }] }))).toEqual(["cognac.CG-16"]);
    expect(ids(evaluateAgeing({ ...cask, at: "2026-05-02T08:00:00Z" }))).toEqual(["cognac.CG-16"]);
    expect(evaluateAgeing({ ...cask, procedure: "partial_wine_transfer", destinations: [{ name: "Cuve inox", material: "stainless" }] })).toEqual([]);
  });
});
