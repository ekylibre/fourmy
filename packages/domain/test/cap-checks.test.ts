import { describe, it, expect } from "vitest";
import { capAttributeFindings, grassStreakBefore, type CapCheckParcel } from "../src/index.js";

/** Contrôles d'attributs de la déclaration PAC (lot PA5). */
const parcel = (over: Partial<CapCheckParcel> = {}): CapCheckParcel => ({
  id: "p",
  isletNumber: 1,
  number: 1,
  cropCode: "BTH",
  precision: "001",
  iae: false,
  noPhyto: false,
  attachedNumber: null,
  history: {},
  previousIae: false,
  reimplant: false,
  ...over,
});
const rules = (p: Partial<CapCheckParcel>) => capAttributeFindings(2027, [parcel(p)]).map((f) => f.ruleId);
const grass = (n: number, code = "PTR", from = 2026) => Object.fromEntries(Array.from({ length: n }, (_, i) => [from - i, code]));

describe("contrôles d'attributs PAC", () => {
  it("parcelle correcte : aucun constat", () => {
    expect(capAttributeFindings(2027, [parcel()])).toEqual([]);
  });

  it("n°610 : culture absente, bloquante, avec la source telepac", () => {
    const [f] = capAttributeFindings(2027, [parcel({ cropCode: null })]);
    expect(f).toMatchObject({ ruleId: "pac.610", level: "danger", refs: { capIds: ["p"] } });
    expect(f!.source).toContain("p. 35 (alerte 610)");
  });

  it("code inconnu, précision absente ou non autorisée", () => {
    expect(rules({ cropCode: "ZZZ" })).toEqual(["pac.crop-unknown"]);
    expect(rules({ precision: null })).toEqual(["pac.precision"]);
    expect(rules({ precision: "009" })).toEqual(["pac.precision"]);
    expect(rules({ cropCode: "PTR", precision: null })).toEqual([]);
  });

  it("bordure : parcelle de rattachement exigée, pas de précision de liste", () => {
    expect(rules({ cropCode: "BOR", precision: null })).toEqual(["pac.border-attached"]);
    expect(rules({ cropCode: "BOR", precision: null, attachedNumber: 2 })).toEqual([]);
  });

  it("jachère IAE sans engagement « sans phyto »", () => {
    expect(rules({ cropCode: "JAC", iae: true })).toEqual(["pac.jac-iae-phyto"]);
    expect(rules({ cropCode: "JAC", iae: true, noPhyto: true })).toEqual([]);
  });

  it("ZC01 : PT ou jachère non IAE en herbe depuis 5 ans", () => {
    expect(rules({ cropCode: "PTR", precision: null, history: grass(5) })).toEqual(["pac.ZC01"]);
    expect(rules({ cropCode: "PTR", precision: null, history: grass(4) })).toEqual([]);
    expect(rules({ cropCode: "JAC", iae: true, noPhyto: true, history: grass(5, "JAC") })).toEqual([]);
  });

  it("ZC03 et ZC03b : PT sur une prairie permanente, ou à réimplanter", () => {
    expect(rules({ cropCode: "PTR", precision: null, history: { 2026: "PPH" } })).toEqual(["pac.ZC03"]);
    expect(rules({ cropCode: "JAC", reimplant: true })).toEqual(["pac.ZC03b"]);
  });

  it("ZC05 : PT sur une jachère IAE de l'an passé en herbe depuis plus de 5 ans", () => {
    const history = { ...grass(5, "PTR", 2025), 2026: "JAC" };
    expect(rules({ cropCode: "PTR", precision: null, history, previousIae: true })).toEqual(expect.arrayContaining(["pac.ZC05"]));
    expect(rules({ cropCode: "PTR", precision: null, history, previousIae: false })).not.toContain("pac.ZC05");
  });

  it("ZC07 : PP sur une surface en herbe depuis moins de 5 ans (début connu)", () => {
    expect(rules({ cropCode: "PPH", precision: "001", history: { ...grass(3), 2023: "BTH" } })).toEqual(["pac.ZC07"]);
    expect(rules({ cropCode: "PPH", precision: "001", history: grass(3) })).toEqual([]);
    expect(rules({ cropCode: "PPH", precision: "001", history: { ...grass(5), 2021: "MIS" } })).toEqual([]);
    expect(grassStreakBefore(2027, { 2026: "PTR", 2025: null })).toEqual({ years: 1, knownStart: false });
  });
});

describe("récapitulatif de la déclaration PAC", () => {
  it("surfaces par code et précision, blocs dans l'ordre de telepac, sans culture à part", async () => {
    const { capSummary, capSummaryCsv } = await import("../src/index.js");
    const s = capSummary([
      { cropCode: "PPH", precision: "001", areaM2: 20_000 },
      { cropCode: "BTH", precision: "001", areaM2: 12_345 },
      { cropCode: "BTH", precision: "001", areaM2: 10_000 },
      { cropCode: "BTH", precision: "002", areaM2: 5_000 },
      { cropCode: "JAC", precision: "001", areaM2: 3_000, iae: true },
      { cropCode: null, precision: null, areaM2: 1_000 },
    ]);
    expect(s.blocks.map((b) => b.block)).toEqual(["TA", "PP"]);
    expect(s.blocks[0]!.rows.map((r) => [r.code, r.precision, r.parcels, r.areaHa])).toEqual([
      ["BTH", "001", 2, 2.23],
      ["BTH", "002", 1, 0.5],
      ["JAC", "001", 1, 0.3],
    ]);
    expect(s.blocks[0]!.rows[0]!.label).toMatch(/blé tendre/i);
    expect(s).toMatchObject({ missing: { parcels: 1, areaHa: 0.1 }, totalHa: 5.13, iaeFallowHa: 0.3 });
    const csv = capSummaryCsv(s).split("\r\n");
    expect(csv[0]).toBe("Bloc;Code;Culture;Précision;Libellé de la précision;Parcelles;Surface (ha)");
    expect(csv[1]).toMatch(/^Terres arables;BTH;.*;001;.*;2;2,23$/);
    expect(csv.at(-2)).toBe("Total;;;;;;5,13");
  });
});
