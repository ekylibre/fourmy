import { describe, expect, it } from "vitest";
import type { ComboboxItem } from "@mantine/core";
import { parcelMatcher, parcelOptionsFilter } from "../src/features/parcels/parcelSearch";
import { normalize } from "../src/features/interventions/search";

/**
 * Recherche de parcelles par alias (issue #221, récit R10) : nom de la
 * parcelle, de ses cultures et de ses plantations ; accents, casse, tous les
 * mots. Sert au choix des cibles d'une intervention et à la carte.
 */
const index = new Map([
  ["a", normalize(["Grande pièce", "Grande pièce - Vigne", "Grande pièce - Vigne - Merlot 2024"].join(" \u0001 "))],
  ["b", normalize("Les Ormes")],
]);

describe("recherche de parcelles par alias", () => {
  it("« merlot » trouve « Grande pièce » ; accents et plusieurs mots", () => {
    const m = parcelMatcher(index, "merlot")!;
    expect(["a", "b"].filter((id) => m(id))).toEqual(["a"]);
    expect(parcelMatcher(index, "grande piece vigne")!("a")).toBe(true);
    expect(parcelMatcher(index, "ormes merlot")!("b")).toBe(false);
    expect(parcelMatcher(index, "  ")).toBeNull();
  });

  it("filtre des listes déroulantes : valeur = identifiant, libellé cherché aussi", () => {
    const options: ComboboxItem[] = [
      { value: "a", label: "Grande pièce (1 ha)" },
      { value: "b", label: "Les Ormes (2 ha) — Blé tendre - 2026" },
    ];
    const filter = parcelOptionsFilter(index);
    expect((filter({ options, search: "Merlot", limit: 100 }) as ComboboxItem[]).map((o) => o.value)).toEqual(["a"]);
    expect((filter({ options, search: "blé", limit: 100 }) as ComboboxItem[]).map((o) => o.value)).toEqual(["b"]);
    expect(filter({ options, search: "", limit: 100 })).toHaveLength(2);
  });
});
