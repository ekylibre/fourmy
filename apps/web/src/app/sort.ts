import { useCallback, useMemo } from "react";
import { useSearchParams } from "react-router";

/**
 * Tri d'une liste par clic sur l'en-tête de colonne (#255, conception D1) :
 * texte dans l'ordre français, nombres, valeurs composées ; les inconnues
 * (null) vont toujours en fin de liste ; tri gardé dans l'adresse.
 */
export type SortDir = "asc" | "desc";
export interface SortState {
  key: string;
  dir: SortDir;
}
export type SortValue = string | number | null;

/** Accesseur de tri d'une colonne ; un tableau se compare élément par élément. */
export interface SortDef<T> {
  key: string;
  value: (row: T) => SortValue | SortValue[];
}

export interface Sort {
  state: SortState | null;
  /** Croissant, puis décroissant, puis ordre d'origine. */
  cycle: (key: string) => void;
}

const collator = new Intl.Collator("fr", { sensitivity: "base", numeric: true });

const isUnknown = (v: SortValue | SortValue[]) => v === null || v === "" || (Array.isArray(v) && v.every((x) => x === null || x === ""));

function compareOne(a: SortValue, b: SortValue): number {
  if (a === b) return 0;
  if (a === null) return 1;
  if (b === null) return -1;
  if (typeof a === "number" && typeof b === "number") return a - b;
  return collator.compare(String(a), String(b));
}

function compareValues(a: SortValue | SortValue[], b: SortValue | SortValue[]): number {
  const xs = Array.isArray(a) ? a : [a];
  const ys = Array.isArray(b) ? b : [b];
  for (let i = 0; i < Math.max(xs.length, ys.length); i++) {
    const c = compareOne(xs[i] ?? null, ys[i] ?? null);
    if (c !== 0) return c;
  }
  return 0;
}

/** Tri stable ; sans état (ou clé inconnue), l'ordre d'origine. */
export function sortRows<T>(rows: T[], defs: SortDef<T>[], state: SortState | null): T[] {
  const def = state && defs.find((d) => d.key === state.key);
  if (!def || !state) return rows;
  const sign = state.dir === "asc" ? 1 : -1;
  return rows
    .map((row, i) => ({ row, i, v: def.value(row) }))
    .sort((a, b) => {
      const ua = isUnknown(a.v);
      const ub = isUnknown(b.v);
      if (ua !== ub) return ua ? 1 : -1; // inconnues en fin, dans les deux sens
      return (ua ? 0 : sign * compareValues(a.v, b.v)) || a.i - b.i;
    })
    .map((x) => x.row);
}

/** Étape suivante du cycle croissant → décroissant → aucun. */
export function nextSort(state: SortState | null, key: string): SortState | null {
  if (!state || state.key !== key) return { key, dir: "asc" };
  return state.dir === "asc" ? { key, dir: "desc" } : null;
}

export function parseSort(raw: string | null): SortState | null {
  if (!raw) return null;
  const desc = raw.startsWith("-");
  const key = desc ? raw.slice(1) : raw;
  return /^[a-z0-9-]+$/i.test(key) ? { key, dir: desc ? "desc" : "asc" } : null;
}

/** Tri dans l'adresse : `?tri=annee`, `?tri=-annee` ; les autres paramètres sont gardés. */
export function useSort(param = "tri"): Sort {
  const [params, setParams] = useSearchParams();
  const raw = params.get(param);
  const state = useMemo(() => parseSort(raw), [raw]);
  const cycle = useCallback(
    (key: string) =>
      setParams(
        (p) => {
          const n = new URLSearchParams(p);
          const next = nextSort(parseSort(p.get(param)), key);
          if (next) n.set(param, `${next.dir === "desc" ? "-" : ""}${next.key}`);
          else n.delete(param);
          return n;
        },
        { replace: true },
      ),
    [param, setParams],
  );
  return { state, cycle };
}
