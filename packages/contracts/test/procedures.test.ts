import { describe, expect, it } from "vitest";
import { FOURMY_LABELS, IRRIGATION_PROCEDURES, PROCEDURE_LABELS, PROCEDURES, getProcedure, isPruning } from "../src/index.js";

/** Catalogue des procédures (lot VI7, claudedocs/conception_vigne.md §5.1). */
describe("catalogue des procédures", () => {
  it("aucun code en double, chaque procédure a son libellé officiel", () => {
    const codes = PROCEDURES.map((p) => p.code);
    expect(codes.filter((c, i) => codes.indexOf(c) !== i)).toEqual([]);
    // Libellé officiel d'Ekylibre, ou propre à Fourmy (surgreffage) : jamais le code « humanisé ».
    // Procédures propres à Fourmy (surgreffage, chai) : libellé Fourmy.
    for (const p of PROCEDURES) expect(PROCEDURE_LABELS[p.code] ?? FOURMY_LABELS[p.code], p.code).toBeDefined();
    expect(getProcedure("vine_grafting").label).toBe("Surgreffage");
  });

  it("procédures vigne du lot VI7, irrigation comprise", () => {
    for (const code of ["vine_pre_pruning", "vine_leaves_removing", "vine_chemical_weeding", "vine_grafting", "vine_frost_protecting", "earth_work", "vine_watering", "vine_watering_installation"]) {
      expect(getProcedure(code), code).toMatchObject({ legacy: false, category: "vine" });
    }
    for (const code of IRRIGATION_PROCEDURES) expect(getProcedure(code).legacy, code).toBe(false);
    expect(getProcedure("vine_chemical_weeding").shape).toBe("treatment");
  });

  it("options : valeurs uniques, intitulé présent ; zone d'herbicide sur les pulvérisations", () => {
    for (const p of PROCEDURES.filter((x) => x.options.length)) {
      const values = p.options.map((o) => o.value);
      expect(new Set(values).size, p.code).toBe(values.length);
      expect(p.optionsLabel, p.code).toBeTruthy();
    }
    expect(getProcedure("vine_pruning").options.map((o) => o.value)).toContain("guyot_double");
    expect(getProcedure("vine_spraying_without_fertilizing")).toMatchObject({ optionsLabel: "Zone désherbée", optionsWhenPurpose: "herbicide" });
    expect(getProcedure("grape_pressing").options).toEqual([]);
    expect(isPruning("vine_pruning")).toBe(true);
    expect(isPruning("plowing")).toBe(false);
  });
});
