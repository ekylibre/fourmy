import type { FixtureFile } from "./fixtures.js";

/**
 * Démo unifiée (ekylibre/demo-data, conception P-3, P-4) : le dépôt est daté
 * pour son année de référence ; au chargement, toutes les dates avancent de
 * `delta = année du jour à Paris − année de référence` (un 29 février devient
 * le 28 quand l'année d'arrivée n'est pas bissextile), l'heure et le décalage
 * horaire écrits restent les mêmes. Ce qui tombe après l'instant du
 * chargement devient prévu : intervention `planned`, sans mouvement de stock
 * ni position GPS.
 *
 * Même règle que `demodata/dates.py` (référence), vérifiée par les cas
 * communs `ref/date-shift-cases.json` (test/demo-date-shift-cases.json).
 */
export const DEMO_TIME_ZONE = "Europe/Paris";

/** Format `fourmy-fixture/1` : la fixture ordinaire et ce que le chargeur de démo en lit. */
export type DemoFixture = FixtureFile & {
  meta: FixtureFile["meta"] & {
    format: string;
    farmId: string;
    referenceYear: number;
    dateColumns: Record<string, string[]>;
    yearColumns: Record<string, string[]>;
    positionsFile: string;
    /** Tables de `upserts` : clé de rapprochement et nombre de lignes attendues. */
    upserts?: Record<string, { key: string[]; count: number }>;
  };
  /**
   * Lignes qui complètent ou remplacent celles d'une clé autre que `id` (siège
   * posé par le déclencheur de la ferme, fiche sol par parcelle) : le chargeur
   * générique, qui insère par `id`, ne sait pas les prendre.
   */
  upserts?: Record<string, Record<string, unknown>[]>;
};

/** Une ligne de `positions.csv`. */
export type DemoPosition = {
  binding_id: string;
  time: string;
  lon: number;
  lat: number;
  speed: number | null;
  heading: number | null;
  working: boolean;
};

export type ShiftedDemo = {
  fixture: DemoFixture;
  positions: DemoPosition[];
  today: string;
  delta: number;
  planned: number;
  dropped: { stock_movements: number; positions: number };
};

const DAY = /(\d{4})-(\d{2})-(\d{2})/g;
const isLeap = (y: number) => (y % 4 === 0 && y % 100 !== 0) || y % 400 === 0;

/** Date du jour à Paris (AAAA-MM-JJ). */
export function parisDate(now: Date): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: DEMO_TIME_ZONE, year: "numeric", month: "2-digit", day: "2-digit" }).format(now);
}

export function demoDelta(today: string, referenceYear: number): number {
  return Number(today.slice(0, 4)) - referenceYear;
}

/** Décale une date AAAA-MM-JJ de `delta` années. */
export function shiftDate(day: string, delta: number): string {
  const [y, m, d] = day.split("-").map(Number) as [number, number, number];
  const year = y + delta;
  const dd = m === 2 && d === 29 && !isLeap(year) ? 28 : d;
  return `${String(year).padStart(4, "0")}-${String(m).padStart(2, "0")}-${String(dd).padStart(2, "0")}`;
}

/** Décale chaque date d'un texte (date, horodatage ISO, intervalle `tstzrange`) ; heures et décalages inchangés. */
export function shiftText(value: string, delta: number): string {
  if (delta === 0) return value;
  return value.replace(DAY, (day) => shiftDate(day, delta));
}

/** Après décalage : strictement après l'instant du chargement (comparaison au jour pour une date seule). */
export function isFuture(value: string, now: Date): boolean {
  if (/^\d{4}-\d{2}-\d{2}$/.test(value)) return value > parisDate(now);
  return new Date(value.replace(" ", "T")).getTime() > now.getTime();
}

/**
 * Applique la règle de la démo à une fixture et à ses positions, sans les
 * modifier : dates et années décalées, futur rendu prévu, comptes attendus
 * mis à jour (`meta.expected.counts`).
 */
export function shiftDemo(fixture: DemoFixture, positions: DemoPosition[], now: Date): ShiftedDemo {
  const today = parisDate(now);
  const delta = demoDelta(today, fixture.meta.referenceYear);
  const { dateColumns, yearColumns } = fixture.meta;
  const shiftRows = (table: string, rows: Record<string, unknown>[]) => {
    const dates = dateColumns[table] ?? [];
    const years = yearColumns[table] ?? [];
    return rows.map((row) => {
      const out = { ...row };
      for (const c of dates) if (typeof out[c] === "string") out[c] = shiftText(out[c] as string, delta);
      for (const c of years) if (typeof out[c] === "number") out[c] = (out[c] as number) + delta;
      return out;
    });
  };
  const tables: DemoFixture["tables"] = {};
  for (const [table, rows] of Object.entries(fixture.tables)) tables[table] = shiftRows(table, rows);
  const upserts = fixture.upserts && Object.fromEntries(Object.entries(fixture.upserts).map(([t, rows]) => [t, shiftRows(t, rows)]));

  const planned = new Set<string>();
  tables.interventions = (tables.interventions ?? []).map((i) => {
    if (typeof i.started_at === "string" && isFuture(i.started_at, now)) {
      planned.add(i.id as string);
      return { ...i, status: "planned" };
    }
    return i;
  });
  const movements = tables.stock_movements ?? [];
  tables.stock_movements = movements.filter(
    (m) => !planned.has(m.intervention_id as string) && !isFuture(m.occurred_at as string, now),
  );
  const shifted = positions
    .map((p) => ({ ...p, time: shiftText(p.time, delta) }))
    .filter((p) => !isFuture(p.time, now));

  // Comptes attendus : seulement diminués de ce qui est écarté (le reste doit arriver en base tel qu'annoncé).
  const dropped = { stock_movements: movements.length - tables.stock_movements.length, positions: positions.length - shifted.length };
  const counts = { ...fixture.meta.expected.counts };
  for (const [table, n] of Object.entries(dropped)) if (table in counts) counts[table] = counts[table]! - n;
  return {
    fixture: { ...fixture, meta: { ...fixture.meta, expected: { ...fixture.meta.expected, counts } }, tables, ...(upserts ? { upserts } : {}) },
    positions: shifted,
    today,
    delta,
    planned: planned.size,
    dropped,
  };
}
