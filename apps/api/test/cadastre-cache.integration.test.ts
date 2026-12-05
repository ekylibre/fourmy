import { readFileSync } from "node:fs";
import { join } from "node:path";
import { afterAll, describe, expect, it } from "vitest";
import { sql } from "drizzle-orm";
import { db } from "../src/db.js";
import { lookupCadastralParcels, type CadastralRefInput } from "../src/repos/cadastre-cache.js";

/**
 * Cache cadastral (lot VI2) contre une API Carto simulée, servie depuis le
 * cadastre inventé des fixtures (packages/importers/test/fixtures/
 * gen-vine-fixtures.mjs) : aucune donnée réelle, aucun appel réseau.
 */
const url = process.env.DATABASE_URL;
const cadastre = JSON.parse(
  readFileSync(join(import.meta.dirname, "..", "..", "..", "packages", "importers", "test", "fixtures", "cadastre-synthetique.json"), "utf8"),
) as Record<string, { properties: Record<string, string> }>;

function apiCarto() {
  const calls: string[] = [];
  let inFlight = 0;
  let maxInFlight = 0;
  const impl = (async (u: string | URL | Request) => {
    const q = new URL(String(u)).searchParams;
    calls.push(q.toString());
    inFlight++;
    maxInFlight = Math.max(maxInFlight, inFlight);
    await new Promise((r) => setTimeout(r, 5));
    inFlight--;
    const idu = `${q.get("code_insee")}${q.get("com_abs") ?? "000"}${q.get("section")}${q.get("numero")}`;
    return Response.json({ type: "FeatureCollection", features: cadastre[idu] ? [cadastre[idu]] : [] });
  }) as typeof fetch;
  return { impl, calls, max: () => maxInFlight };
}

const ref = (idu: string): CadastralRefInput => ({ idu, insee: idu.slice(0, 5), prefix: idu.slice(5, 8), section: idu.slice(8, 10), number: idu.slice(10) });
const known = Object.keys(cadastre).map(ref);
const unknown = ref("179990000E0010");
const all = [...known, unknown];

describe.skipIf(!url)("cache cadastral", () => {
  afterAll(async () => {
    await db().execute(sql`DELETE FROM cadastral_parcels_cache WHERE idu = ANY(${`{${all.map((r) => r.idu).join(",")}}`}::text[])`);
  });

  it("interroge l'IGN une fois, puis répond depuis le cache", async () => {
    await db().execute(sql`DELETE FROM cadastral_parcels_cache WHERE idu = ANY(${`{${all.map((r) => r.idu).join(",")}}`}::text[])`);
    const now = new Date("2026-12-05T10:00:00Z");
    const ign = apiCarto();
    const first = await lookupCadastralParcels(db(), [...all, known[0]!], { fetchImpl: ign.impl, now });
    expect(ign.calls).toHaveLength(all.length);
    expect(first.get("16999012AB0007")).toMatchObject({ found: true, contenanceM2: 20000, from: "ign" });
    expect(first.get("16999012AB0007")!.shape?.type).toBe("MultiPolygon");
    expect(first.get(unknown.idu)).toMatchObject({ found: false, shape: null });
    expect(ign.calls.some((c) => c.includes("com_abs=012"))).toBe(true);

    const again = apiCarto();
    const second = await lookupCadastralParcels(db(), all, { fetchImpl: again.impl, now: new Date("2026-12-06T10:00:00Z") });
    expect(again.calls).toHaveLength(0);
    expect([...second.values()].every((l) => l.from === "cache")).toBe(true);
    expect(second.get("17999000ZB0045")).toMatchObject({ found: true, contenanceM2: 9000 });
  });

  it("redemande une référence introuvable après 7 jours, une parcelle trouvée après 180", async () => {
    const ign = apiCarto();
    await lookupCadastralParcels(db(), all, { fetchImpl: ign.impl, now: new Date("2026-12-13T10:00:00Z") });
    expect(ign.calls).toHaveLength(1);
    const later = apiCarto();
    await lookupCadastralParcels(db(), all, { fetchImpl: later.impl, now: new Date("2027-06-10T10:00:00Z") });
    expect(later.calls).toHaveLength(all.length);
  });

  it("5 appels simultanés au plus ; une erreur de l'IGN n'est pas mise en cache", async () => {
    await db().execute(sql`DELETE FROM cadastral_parcels_cache WHERE idu = ANY(${`{${all.map((r) => r.idu).join(",")}}`}::text[])`);
    const ign = apiCarto();
    await lookupCadastralParcels(db(), all, { fetchImpl: ign.impl });
    expect(ign.max()).toBeLessThanOrEqual(5);
    expect(ign.max()).toBeGreaterThan(1);

    await db().execute(sql`DELETE FROM cadastral_parcels_cache WHERE idu = ${unknown.idu}`);
    const down = (async () => new Response("", { status: 503 })) as unknown as typeof fetch;
    const failed = await lookupCadastralParcels(db(), [unknown], { fetchImpl: down });
    expect(failed.get(unknown.idu)).toMatchObject({ found: false, error: expect.stringContaining("503") });
    const [{ n }] = (await db().execute(sql`SELECT count(*)::int AS n FROM cadastral_parcels_cache WHERE idu = ${unknown.idu}`)) as unknown as { n: number }[];
    expect(n).toBe(0);
  });
});
