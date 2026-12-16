import { describe, expect, it } from "vitest";
import { labelPoint, mapLabelElement } from "../src/carto/map-label";

/** Étiquettes des cartes (bâtiments, riverains proches ; recette du 16/12). */
describe("étiquettes de carte", () => {
  it("s'ancrent au centre de l'emprise du contour extérieur, ou sur le point", () => {
    const withHole = {
      type: "Polygon" as const,
      coordinates: [
        [[0, 0], [4, 0], [4, 2], [0, 2], [0, 0]],
        [[3, 1], [3.5, 1], [3.5, 1.5], [3, 1]],
      ],
    };
    expect(labelPoint(withHole)).toEqual([2, 1]);
    expect(labelPoint({ type: "MultiPolygon", coordinates: [[[[0, 0], [1, 0], [1, 1], [0, 0]]], [[[3, 3], [4, 3], [4, 4], [3, 3]]]] })).toEqual([2, 2]);
    expect(labelPoint({ type: "Point", coordinates: [0.5, 44.8] })).toEqual([0.5, 44.8]);
    expect(labelPoint({ type: "Polygon", coordinates: [] })).toBeNull();
  });

  it("affichent le texte sans capter les clics de la carte", () => {
    const el = mapLabelElement("Stabulation");
    expect(el.textContent).toBe("Stabulation");
    expect(el.style.pointerEvents).toBe("none");
  });
});
