import { describe, expect, it } from "vitest";
import { activityZonesUrl, buildingReceptors, fetchReceptors, isVulnerableZone, parseActivityZones, parseBuildings } from "../src/index.js";

const square = { type: "Polygon" as const, coordinates: [[[0, 0], [0, 0.0001], [0.0001, 0.0001], [0, 0]]] };

describe("récepteurs ZNT de la BD TOPO", () => {
  it("garde les usages et l'état des bâtiments", () => {
    const [b] = parseBuildings({ features: [{ geometry: square, properties: { cleabs: "B1", usage_1: "Résidentiel", usage_2: "Annexe", etat_de_l_objet: "En service" } }] });
    expect(b).toMatchObject({ id: "B1", usages: ["Résidentiel", "Annexe"], state: "En service" });
  });

  it("habitation si un usage est résidentiel, bâtiments en ruine ou en projet écartés", () => {
    const list = parseBuildings({
      features: [
        { geometry: square, properties: { cleabs: "H", usage_1: "Annexe", usage_2: "Résidentiel", etat_de_l_objet: "En service" } },
        { geometry: square, properties: { cleabs: "A", usage_1: "Agricole", etat_de_l_objet: "En service" } },
        { geometry: square, properties: { cleabs: "R", usage_1: "Résidentiel", etat_de_l_objet: "En ruine" } },
        { geometry: square, properties: { cleabs: "P", usage_1: "Résidentiel", etat_de_l_objet: "En projet" } },
      ],
    });
    expect(buildingReceptors(list).map((r) => [r.id, r.category, r.ignUsage])).toEqual([
      ["H", "dwelling", "Annexe, Résidentiel"],
      ["A", "other", "Agricole"],
    ]);
  });

  it("zones vulnérables : santé et enseignement hors supérieur", () => {
    expect(isVulnerableZone("Santé", "Maison de retraite")).toBe(true);
    expect(isVulnerableZone("Science et enseignement", "Enseignement primaire")).toBe(true);
    expect(isVulnerableZone("Science et enseignement", "Structure d'accueil pour personnes handicapées")).toBe(true);
    expect(isVulnerableZone("Science et enseignement", "Enseignement supérieur")).toBe(false);
    expect(isVulnerableZone("Sport", "Stade")).toBe(false);
    const zones = parseActivityZones({
      features: [
        { geometry: square, properties: { cleabs: "Z1", categorie: "Science et enseignement", nature: "Collège", toponyme: "Collège des Tilleuls" } },
        { geometry: square, properties: { cleabs: "Z2", categorie: "Religieux", nature: "Culte chrétien" } },
        { geometry: square, properties: { cleabs: "Z3", categorie: "Santé", nature: "Hôpital", fictif: true } },
      ],
    });
    expect(zones).toEqual([{ id: "Z1", source: "ign_activity", category: "vulnerable", ignUsage: "Collège", name: "Collège des Tilleuls", geometry: square }]);
  });

  it("charge bâtiments et zones d'une emprise", async () => {
    const url = new URL(activityZonesUrl({ west: -0.35, south: 45.68, east: -0.31, north: 45.7 }));
    expect(url.searchParams.get("TYPENAMES")).toBe("BDTOPO_V3:zone_d_activite_ou_d_interet");
    const fake = (async (u: string) => {
      const zones = String(u).includes("zone_d_activite");
      const features = zones
        ? [{ geometry: square, properties: { cleabs: "Z", categorie: "Santé", nature: "Clinique" } }]
        : [{ geometry: square, properties: { cleabs: "B", usage_1: "Résidentiel", etat_de_l_objet: "En service" } }];
      return new Response(JSON.stringify({ features }), { status: 200 });
    }) as unknown as typeof fetch;
    const items = await fetchReceptors({ west: 0, south: 0, east: 1, north: 1 }, fake);
    expect(items.map((i) => [i.id, i.category])).toEqual([["B", "dwelling"], ["Z", "vulnerable"]]);
  });
});
