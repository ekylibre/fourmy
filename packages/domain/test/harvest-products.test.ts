import { describe, expect, it } from "vitest";
import {
  articleNameKey,
  defaultHarvestUnit,
  harvestProductName,
  harvestProductSuggestions,
  matchingHarvestArticle,
} from "../src/harvest-products.js";

const wheat = { name: "Blé 2026", family: "plant_farming", referenceLabel: "Blé tendre d'hiver", cultivationLabel: "Blé tendre" };
const vine = { name: "Vigne rouge", family: "vine_farming", referenceLabel: "Vigne", cultivationLabel: null };
const custom = { name: "Mélange fourrager", family: "plant_farming", referenceLabel: null, cultivationLabel: null };

describe("produits récoltés (issue #225)", () => {
  it("nomme le produit d'après la production de référence, la culture, puis l'activité", () => {
    expect(harvestProductName(wheat)).toBe("Blé tendre d'hiver");
    expect(harvestProductName({ ...wheat, referenceLabel: null })).toBe("Blé tendre");
    expect(harvestProductName(custom)).toBe("Mélange fourrager");
  });

  it("propose la tonne, et le kilo pour la vigne", () => {
    expect(defaultHarvestUnit("plant_farming")).toBe("ton");
    expect(defaultHarvestUnit("vine_farming")).toBe("kilogram");
  });

  it("propose un produit par activité, sans doublon de nom", () => {
    const twin = { ...wheat, name: "Blé bio", referenceLabel: "BLÉ TENDRE  D’HIVER" };
    expect(harvestProductSuggestions([wheat, twin, vine])).toEqual([
      { name: "Blé tendre d'hiver", kind: "harvest", unit: "ton", activityName: "Blé 2026" },
      { name: "Vigne", kind: "harvest", unit: "kilogram", activityName: "Vigne rouge" },
    ]);
    expect(harvestProductSuggestions([])).toEqual([]);
  });

  it("compare les noms sans casse, accents ni espaces superflus", () => {
    expect(articleNameKey("  Blé  tendre d’hiver ")).toBe(articleNameKey("ble tendre d'hiver"));
  });

  it("retrouve un article de récolte existant, jamais un intrant homonyme", () => {
    const articles = [
      { id: "s", name: "Blé tendre d'hiver", kind: "seed" },
      { id: "h", name: "blé tendre d'hiver", kind: "harvest" },
      { id: "p", name: "Paille", kind: "byproduct" },
    ];
    expect(matchingHarvestArticle("Blé tendre d'hiver", articles)?.id).toBe("h");
    expect(matchingHarvestArticle("paille", articles)?.id).toBe("p");
    expect(matchingHarvestArticle("Orge", articles)).toBeUndefined();
    expect(matchingHarvestArticle("Blé tendre d'hiver", [articles[0]!])).toBeUndefined();
  });
});
