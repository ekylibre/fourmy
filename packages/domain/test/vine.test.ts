import { describe, it, expect } from "vitest";
import {
  cviDiff,
  firstProductionCampaign,
  isProductive,
  normalizeCadastralRef,
  parcelSummary,
  parseFrenchDecimal,
  parsePlantedOn,
  parsePlantingCampaign,
  parseSpacingCm,
  plantingDensity,
  theoreticalPlants,
  vineCampaignOf,
  seasonBounds,
  type SummaryPlanting,
} from "../src/index.js";

/** Vigne, lot VI1 (claudedocs/conception_vigne.md §3.1, §3.2). Valeurs inventées. */

const COGNAC = "Vin destiné à l'élaboration de Cognac Petite Champagne ou Petite Fine Champagne";
const PINEAU = "Pineau des Charentes blanc";

describe("référence cadastrale du CVI", () => {
  it("section sur une lettre, INSEE sur 6 caractères", () => {
    const { ref, warning } = normalizeCadastralRef("170999    A0123", "17999");
    expect(ref).toEqual({ insee: "17999", prefix: "000", section: "0A", number: "0123", key: "17999-000-0A-0123", idu: "17999000" + "0A0123" });
    expect(warning).toBeNull();
  });

  it("section sur deux lettres", () => {
    expect(normalizeCadastralRef("170999   ZB0045").ref?.key).toBe("17999-000-ZB-0045");
  });

  it("préfixe d'une commune absorbée, numéro court", () => {
    expect(normalizeCadastralRef("160888 012 AB 45").ref?.key).toBe("16888-012-AB-0045");
  });

  it("Corse", () => {
    expect(normalizeCadastralRef("2A0004    C0010").ref?.insee).toBe("2A004");
  });

  it("INSEE de la colonne différent : avertissement", () => {
    expect(normalizeCadastralRef("170999    A0123", "17998").warning).toMatch(/17998/);
  });

  it("illisible ou sans section : rien, avec un avertissement", () => {
    expect(normalizeCadastralRef("n'importe quoi").ref).toBeNull();
    expect(normalizeCadastralRef("170999    0123").warning).toMatch(/Section|illisible/);
  });
});

describe("valeurs du CVI", () => {
  it("nombres à virgule", () => {
    expect(parseFrenchDecimal("0,4545")).toBe(0.4545);
    expect(parseFrenchDecimal(" 1 397,5 ")).toBe(1397.5);
    expect(parseFrenchDecimal("")).toBeNull();
    expect(parseFrenchDecimal("abc")).toBeNull();
  });

  it("campagne 9999 : inconnue, et la date l'est aussi", () => {
    expect(parsePlantingCampaign("9999-9999")).toBeNull();
    expect(parsePlantingCampaign("2006-2007")).toBe("2006-2007");
    expect(parsePlantedOn("01/03/1963", null)).toBeNull();
    expect(parsePlantedOn("15/05/2007", "2006-2007")).toBe("2007-05-15");
    expect(parsePlantedOn("31/02/2007", "2006-2007")).toBeNull();
  });

  it("écartements", () => {
    expect(parseSpacingCm("110")).toBe(110);
    expect(parseSpacingCm("")).toBeNull();
    expect(parseSpacingCm("0")).toBeNull();
  });
});

describe("réimport d'un CVI", () => {
  const p = (cadastralRef: string, orderNo: string, areaM2: number, varietyLabel = "UGNI BLANC B") => ({ cadastralRef, orderNo, areaM2, varietyLabel });
  it("ajoutées, disparues, modifiées, inchangées", () => {
    const before = [p("17999-000-0A-0001", "00001", 2000), p("17999-000-0A-0001", "00002", 1500), p("17999-000-0B-0002", "00001", 3000)];
    const after = [p("17999-000-0A-0001", "00001", 2000), p("17999-000-0A-0001", "00002", 1500, "COLOMBARD B"), p("17999-000-0C-0003", "00001", 800)];
    const d = cviDiff(before, after, ["areaM2", "varietyLabel"]);
    expect(d.unchanged).toHaveLength(1);
    expect(d.updated).toEqual([{ before: before[1], after: after[1], fields: ["varietyLabel"] }]);
    expect(d.added.map((x) => x.cadastralRef)).toEqual(["17999-000-0C-0003"]);
    expect(d.missing.map((x) => x.cadastralRef)).toEqual(["17999-000-0B-0002"]);
  });
});

describe("densité et pieds", () => {
  it("110 × 300 cm", () => {
    expect(plantingDensity(300, 110)).toBeCloseTo(3030.3, 1);
    expect(theoreticalPlants(plantingDensity(300, 110), 2476)).toBe(750);
    expect(plantingDensity(null, 110)).toBeNull();
  });
});

describe("entrée en production (V11)", () => {
  const base = { productLabel: COGNAC, productionStartOverride: null };
  it("Cognac : plantée au plus tard le 31 juillet, 2ᵉ année qui suit", () => {
    expect(firstProductionCampaign({ ...base, plantedOn: "2024-05-15" })).toEqual({ campaign: 2026, rule: "appellation", appellation: "cognac" });
    expect(firstProductionCampaign({ ...base, plantedOn: "2024-07-31" }).campaign).toBe(2026);
  });

  it("Cognac : plantée après le 31 juillet, une année de plus", () => {
    expect(firstProductionCampaign({ ...base, plantedOn: "2024-08-01" }).campaign).toBe(2027);
  });

  it("produit sans appellation connue : règle de la ferme", () => {
    expect(firstProductionCampaign({ plantedOn: "2024-05-15", productLabel: PINEAU, productionStartOverride: null })).toEqual({ campaign: 2026, rule: "farm", appellation: null });
    expect(firstProductionCampaign({ plantedOn: "2024-05-15", productLabel: PINEAU, productionStartOverride: null }, { years: 3, plantedBy: "07-31" }).campaign).toBe(2027);
  });

  it("valeur saisie, puis date inconnue", () => {
    expect(firstProductionCampaign({ ...base, plantedOn: "2024-05-15", productionStartOverride: 2028 })).toMatchObject({ campaign: 2028, rule: "override" });
    const unknown = firstProductionCampaign({ ...base, plantedOn: null });
    expect(unknown).toMatchObject({ campaign: null, rule: "unknown_date" });
    expect(isProductive(unknown, 2026)).toBe(true);
  });

  it("productive à partir de sa première campagne", () => {
    const s = firstProductionCampaign({ ...base, plantedOn: "2024-05-15" });
    expect(isProductive(s, 2025)).toBe(false);
    expect(isProductive(s, 2026)).toBe(true);
  });
});

describe("campagne viticole (V10)", () => {
  it("du 1ᵉʳ novembre N-1 au 31 octobre N, heure de Paris", () => {
    expect(vineCampaignOf("2026-10-31T21:00:00Z")).toBe(2026);
    expect(vineCampaignOf("2026-10-31T23:30:00Z")).toBe(2027); // 1ᵉʳ novembre, 0 h 30 à Paris
    expect(vineCampaignOf("2026-12-15T10:00:00Z")).toBe(2027);
    expect(vineCampaignOf("2026-03-01T10:00:00Z")).toBe(2026);
  });
  it("saison civile : la campagne est l'année même", () => {
    expect(vineCampaignOf("2026-12-15T10:00:00Z", "01-01")).toBe(2026);
    expect(vineCampaignOf("2026-01-01T10:00:00Z", "01-01")).toBe(2026);
  });
  it("bornes d'une campagne", () => {
    expect(seasonBounds(2026)).toEqual({ startsOn: "2025-11-01", stopsOn: "2026-10-31" });
    expect(seasonBounds(2026, null)).toEqual({ startsOn: "2026-01-01", stopsOn: "2026-12-31" });
    expect(seasonBounds(2024, "03-01")).toEqual({ startsOn: "2023-03-01", stopsOn: "2024-02-29" });
  });
});

describe("résumé d'une parcelle", () => {
  const start = (plantedOn: string | null) => firstProductionCampaign({ plantedOn, productLabel: COGNAC, productionStartOverride: null });
  const pl = (areaM2: number, varietyLabel: string, plantedOn: string | null, status: "planted" | "grubbed" = "planted"): SummaryPlanting => ({
    areaM2,
    varietyLabel,
    plantedOn,
    rowSpacingCm: 300,
    plantSpacingCm: 110,
    status,
    start: start(plantedOn),
  });

  it("cépage dominant, jeunes vignes, âge moyen, arrachées exclues", () => {
    const s = parcelSummary(
      [pl(6000, "UGNI BLANC B", "2006-05-01"), pl(3000, "UGNI BLANC B", "2025-04-01"), pl(1000, "COLOMBARD B", null), pl(5000, "MERLOT N", "1990-01-01", "grubbed")],
      2026,
    );
    expect(s.plantingCount).toBe(3);
    expect(s.areaM2).toBe(10000);
    expect(s.youngAreaM2).toBe(3000);
    expect(s.productiveAreaM2).toBe(7000);
    expect(s.dominantVariety).toEqual({ label: "UGNI BLANC B", share: 0.9 });
    expect(s.meanAgeYears).toBeCloseTo((20 * 6000 + 1 * 3000) / 9000, 6);
    expect(s.meanDensityPerHa).toBeCloseTo(3030.3, 1);
    expect(s.theoreticalPlants).toBe(1818 + 909 + 303);
  });

  it("parcelle sans plantation", () => {
    expect(parcelSummary([], 2026)).toMatchObject({ plantingCount: 0, areaM2: 0, dominantVariety: null, meanAgeYears: null });
  });
});
