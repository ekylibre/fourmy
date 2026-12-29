import { describe, expect, it } from "vitest";
import { nextSort, parseSort, sortRows, type SortDef } from "../src/app/sort";

/** Tri par colonne (#255, conception D1) : ordre français, nombres, inconnues en fin, valeurs composées. */
type Row = { id: string; name: string | null; n: number | null; ref: (string | number)[] };
const rows: Row[] = [
  { id: "a", name: "Élodie", n: 3, ref: ["A", 10] },
  { id: "b", name: null, n: null, ref: ["A", 2] },
  { id: "c", name: "colombard", n: 1, ref: ["B", 1] },
  { id: "d", name: "Ugni", n: 3, ref: ["A", 1] },
];
const defs: SortDef<Row>[] = [
  { key: "name", value: (r) => r.name },
  { key: "n", value: (r) => r.n },
  { key: "ref", value: (r) => r.ref },
];
const ids = (key: string, dir: "asc" | "desc") => sortRows(rows, defs, { key, dir }).map((r) => r.id);

describe("tri par colonne", () => {
  it("texte dans l'ordre français, sans tenir compte des accents ni de la casse ; inconnue en fin dans les deux sens", () => {
    expect(ids("name", "asc")).toEqual(["c", "a", "d", "b"]);
    expect(ids("name", "desc")).toEqual(["d", "a", "c", "b"]);
  });

  it("nombres, tri stable sur les égalités, inconnue en fin", () => {
    expect(ids("n", "asc")).toEqual(["c", "a", "d", "b"]);
    expect(ids("n", "desc")).toEqual(["a", "d", "c", "b"]);
  });

  it("valeur composée dans l'ordre naturel : A 1, A 2, A 10, B 1", () => {
    expect(ids("ref", "asc")).toEqual(["d", "b", "a", "c"]);
  });

  it("sans tri ou clé inconnue : ordre d'origine", () => {
    expect(sortRows(rows, defs, null)).toBe(rows);
    expect(sortRows(rows, defs, { key: "zz", dir: "asc" })).toBe(rows);
  });

  it("cycle croissant → décroissant → aucun ; lecture de l'adresse", () => {
    expect(nextSort(null, "n")).toEqual({ key: "n", dir: "asc" });
    expect(nextSort({ key: "n", dir: "asc" }, "n")).toEqual({ key: "n", dir: "desc" });
    expect(nextSort({ key: "n", dir: "desc" }, "n")).toBeNull();
    expect(nextSort({ key: "n", dir: "desc" }, "name")).toEqual({ key: "name", dir: "asc" });
    expect(parseSort("-surface")).toEqual({ key: "surface", dir: "desc" });
    expect(parseSort("annee")).toEqual({ key: "annee", dir: "asc" });
    expect(parseSort("<x>")).toBeNull();
  });
});
