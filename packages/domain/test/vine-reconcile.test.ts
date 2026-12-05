import { describe, expect, it } from "vitest";
import { areaGap, matchCadastral, productGroupOf, proposeParcelNames } from "../src/vine/reconcile.js";

/** Parcelle cadastrale de 10 000 m², plantée sur `cvi` m². */
const cad = (cvi: number, overlaps: [string, number][], shapeAreaM2: number | null = 10_000) => ({
  idu: "17999000ZB0045",
  shapeAreaM2,
  cviAreaM2: cvi,
  overlaps: overlaps.map(([landParcelId, overlapM2]) => ({ landParcelId, overlapM2 })),
});

describe("rattachement d'une parcelle cadastrale", () => {
  it("sûr : une parcelle la couvre à 80 % ou plus", () => {
    expect(matchCadastral(cad(10_000, [["A", 9_000], ["B", 300]]))).toMatchObject({ status: "sure", proposed: "A" });
  });
  it("sûr : la surface plantée tient dans la surface commune (10 % près)", () => {
    expect(matchCadastral(cad(4_000, [["A", 3_800]]))).toMatchObject({ status: "sure", proposed: "A" });
  });
  it("sûr même si une autre parcelle en couvre une part, quand la vigne tient dans la première", () => {
    expect(matchCadastral(cad(4_000, [["A", 4_500], ["B", 4_000]]))).toMatchObject({ status: "sure", proposed: "A" });
  });
  it("ambigu : deux parcelles en couvrent chacune une part et la vigne ne tient dans aucune ; la plus grande est proposée", () => {
    const m = matchCadastral(cad(9_000, [["B", 3_000], ["A", 5_000]]));
    expect(m).toMatchObject({ status: "ambiguous", proposed: "A" });
    expect(m.candidates.map((c) => [c.landParcelId, c.coverage])).toEqual([["A", 0.5], ["B", 0.3]]);
  });
  it("ambigu : une seule parcelle, qui ne couvre qu'une partie de la vigne", () => {
    expect(matchCadastral(cad(9_000, [["A", 5_000]]))).toMatchObject({ status: "ambiguous", proposed: "A" });
  });
  it("orpheline : rien, ou des recouvrements négligeables", () => {
    expect(matchCadastral(cad(5_000, []))).toMatchObject({ status: "orphan", proposed: null });
    expect(matchCadastral(cad(5_000, [["A", 500]]))).toMatchObject({ status: "orphan", proposed: null, candidates: [] });
  });
  it("inconnue : le cadastre n'a pas la référence", () => {
    expect(matchCadastral(cad(5_000, [["A", 5_000]], null))).toMatchObject({ status: "unknown", proposed: null });
  });
  it("seuils réglables", () => {
    expect(matchCadastral(cad(10_000, [["A", 7_000]]), { sureCoverage: 0.6, cviFitTolerance: 0.1, candidateCoverage: 0.2, areaGapWarn: 0.1 }).status).toBe("sure");
  });
});

describe("surfaces, noms, groupes", () => {
  it("écart relatif à la plus grande surface", () => {
    expect(areaGap(9_000, 10_000)).toBeCloseTo(0.1);
    expect(areaGap(null, 10_000)).toBe(0);
  });
  it("noms : lieu-dit, puis cépage, puis numéro ; noms déjà pris évités", () => {
    const names = proposeParcelNames(
      [
        { key: "a", locality: "LES GRANDS CHAMPS", variety: "UGNI BLANC B", fallback: "ZB 45" },
        { key: "b", locality: "LES GRANDS CHAMPS", variety: "COLOMBARD B", fallback: "ZB 46" },
        { key: "c", locality: "LES GRANDS CHAMPS", variety: "COLOMBARD B", fallback: "ZB 47" },
        { key: "d", locality: "CHEZ FICTIF", variety: null, fallback: "AB 7" },
        { key: "e", locality: null, variety: null, fallback: "AB 8" },
      ],
      ["chez fictif"],
    );
    expect(Object.fromEntries(names)).toEqual({
      a: "Les Grands Champs",
      b: "Les Grands Champs – Colombard",
      c: "Les Grands Champs 2",
      d: "Chez Fictif 2",
      e: "AB 8",
    });
  });
  it("groupe de produit : Cognac, Pineau, vin", () => {
    expect(productGroupOf("Vin destiné à l'élaboration de Cognac ou EDV de Cognac")).toBe("cognac");
    expect(productGroupOf("Pineau des Charentes blanc")).toBe("pineau");
    expect(productGroupOf("CHARENTAIS ROUGE")).toBe("wine");
    expect(productGroupOf(null)).toBe("wine");
  });
});
