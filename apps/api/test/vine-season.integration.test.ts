import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { withFarm } from "@fourmy/db";
import { createApp } from "../src/app.js";
import { db } from "../src/db.js";
import { pendingImports } from "../src/routes/imports.js";
import { ensureVineProductions, ensureVineSeasonAllFarms } from "../src/repos/vine-season.js";
import { setupFarm, teardown } from "./helpers.js";

/**
 * Vigne, lot VI3 : un dossier PAC avec de la vigne donne des productions
 * viticoles aux dates de la saison (1er novembre N-1 → 31 octobre N),
 * reconduites d'une campagne à l'autre. Dossier PAC de test
 * (telepac-pilote.xml, anonymisé) dont les 5 parcelles de maïs (MIS) passent
 * en vigne (VRC, précision et inter-rang) ; les autres restent des grandes
 * cultures.
 */
const url = process.env.DATABASE_URL;
const app = createApp();
const fixture = readFileSync(join(import.meta.dirname, "..", "..", "..", "packages", "importers", "test", "fixtures", "telepac-pilote.xml"), "utf8");
const withVine = (xml: string) =>
  xml.replace(
    /(<culture-principale[^>]*)>(\s*)<code-culture>MIS<\/code-culture>\s*<precision>\d+<\/precision>/g,
    '$1 inter-rang="004">$2<code-culture>VRC</code-culture><precision>001</precision>',
  );
const pac2026 = withVine(fixture);
// 2027 : la première parcelle de vigne est arrachée et passe en betterave (BTA).
const pac2027 = pac2026
  .replaceAll("export-2026-V1", "export-2027-V1")
  .replace("<code-culture>VRC</code-culture><precision>001</precision>", "<code-culture>BTA</code-culture>");

/** Pas d'API Carto : réponses vides. */
const noCarto = (async () => Response.json({ type: "FeatureCollection", features: [] })) as unknown as typeof fetch;

describe.skipIf(!url)("vigne : saison viticole et TelePAC (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let farm: { farmId: string; userId: string; headers: Record<string, string> };
  let plain: { farmId: string; userId: string; headers: Record<string, string> };

  beforeAll(async () => {
    farm = await setupFarm(sql, "Ferme test vigne PAC");
    plain = await setupFarm(sql, "Ferme test sans vigne");
  });
  afterAll(async () => {
    for (const f of [farm, plain]) {
      await sql`DELETE FROM import_runs WHERE farm_id = ${f.farmId}`;
      await teardown(sql, f.farmId, [f.userId]);
    }
    await sql.end();
  });

  const importXml = async (xml: string, name: string) => {
    vi.stubGlobal("fetch", noCarto);
    try {
      const form = new FormData();
      form.set("file", new File([xml], name));
      const run = await (
        await app.request(`/api/v1/farms/${farm.farmId}/imports/files`, { method: "POST", headers: { authorization: farm.headers.authorization! }, body: form })
      ).json();
      const res = await app.request(`/api/v1/farms/${farm.farmId}/imports/${run.id}/apply`, { method: "POST", headers: farm.headers });
      expect(res.status, await res.clone().text()).toBe(202);
      await Promise.all([...pendingImports]);
      return (await (await app.request(`/api/v1/farms/${farm.farmId}/imports/${run.id}`, { headers: farm.headers })).json()) as {
        status: string;
        report: { counts: { parcels: { created: number; linked: number }; productions: { created: number; linked: number } } };
      };
    } finally {
      vi.unstubAllGlobals();
    }
  };

  const vineProductions = (year: number) => sql`
    SELECT p.id, p.land_parcel_id, p.started_on::text, p.stopped_on::text, p.cycle, p.attrs
    FROM productions p JOIN campaigns c ON c.id = p.campaign_id
    WHERE p.farm_id = ${farm.farmId} AND c.year = ${year} AND p.nature = 'vine' AND NOT p.declared ORDER BY p.land_parcel_id`;

  it("PAC 2026 : une activité Vigne (saison au 1er novembre) et une production par parcelle de vigne, aux dates de la saison", { timeout: 120_000 }, async () => {
    const done = await importXml(pac2026, "Dossier-PAC-2026.xml");
    expect(done.status, JSON.stringify(done.report)).toBe("completed");
    expect(done.report.counts.parcels.created).toBe(16);

    const acts = await sql`SELECT name, family, season_start, cultivation FROM activities WHERE farm_id = ${farm.farmId} ORDER BY family, name`;
    const vine = acts.filter((a) => a.family === "vine_farming");
    expect(vine).toEqual([{ name: "Vigne", family: "vine_farming", season_start: "11-01", cultivation: "vitis" }]);
    expect(acts.filter((a) => a.family === "plant_farming").length).toBeGreaterThan(0);

    const v2026 = await vineProductions(2026);
    expect(v2026).toHaveLength(5);
    for (const p of v2026) {
      expect(p).toMatchObject({ started_on: "2025-11-01", stopped_on: "2026-10-31", cycle: "perennial" });
      expect(p.attrs).toMatchObject({ capCode: "VRC", capPrecision: "001", interRow: "004", carriedTo: 2027 });
    }
    // Les grandes cultures gardent leur saison (aucune date d'un dossier PAC).
    const [{ n }] = await sql`
      SELECT count(*)::int AS n FROM productions p JOIN campaigns c ON c.id = p.campaign_id
      WHERE p.farm_id = ${farm.farmId} AND c.year = 2026 AND p.nature <> 'vine' AND p.started_on IS NOT NULL`;
    expect(n).toBe(0);
  });

  it("la production viticole de la campagne 2027 existe (reconduite) et c'est elle qui est en place le 15 décembre 2026", async () => {
    const v2026 = await vineProductions(2026);
    const v2027 = await vineProductions(2027);
    expect(v2027).toHaveLength(5);
    expect(v2027[0]).toMatchObject({ started_on: "2026-11-01", stopped_on: "2027-10-31", cycle: "perennial" });
    expect(v2027.map((p) => p.attrs.carriedFrom).sort()).toEqual(v2026.map((p) => p.id).sort());
    // L'import a rattaché les productions reconduites : une annulation les retire.
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM import_links WHERE farm_id = ${farm.farmId} AND namespace = 'vine.carried' AND created`;
    expect(n).toBe(5);

    const parcel = v2026[0]!.land_parcel_id;
    const [at] = await sql`
      SELECT c.year FROM productions p JOIN campaigns c ON c.id = p.campaign_id
      WHERE p.id = fourmy_production_at(${parcel}::uuid, '2026-12-15'::date)`;
    expect(at!.year).toBe(2027);
    const [before] = await sql`
      SELECT c.year FROM productions p JOIN campaigns c ON c.id = p.campaign_id
      WHERE p.id = fourmy_production_at(${parcel}::uuid, '2026-10-15'::date)`;
    expect(before!.year).toBe(2026);
  });

  it("PAC 2027 : ni parcelle ni production en double ; la vigne reconduite cède la place à la culture déclarée", { timeout: 120_000 }, async () => {
    const carried = await vineProductions(2027);
    const done = await importXml(pac2027, "Dossier-PAC-2027.xml");
    expect(done.status, JSON.stringify(done.report)).toBe("completed");
    expect(done.report.counts.parcels.created).toBe(0);
    const v2027 = await vineProductions(2027);
    expect(v2027).toHaveLength(4);
    const replaced = carried.find((p) => !v2027.some((q) => q.id === p.id))!;
    const [crop] = await sql`
      SELECT p.nature, p.attrs->>'capCode' AS cap FROM productions p JOIN campaigns c ON c.id = p.campaign_id
      WHERE p.land_parcel_id = ${replaced.land_parcel_id} AND c.year = 2027 AND NOT p.declared`;
    expect(crop).toEqual({ nature: "field_crop", cap: "BTA" });
    // Ni la vigne reconduite de 2027, ni celles reconduites d'elle ensuite, ne restent.
    const [{ n: left }] = await sql`SELECT count(*)::int AS n FROM productions WHERE attrs->>'carriedFrom' = ${replaced.id}::text OR id = ${replaced.id}`;
    expect(left).toBe(0);
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM land_parcels WHERE farm_id = ${farm.farmId}`;
    expect(n).toBe(16);
    const dup = await sql`
      SELECT p.land_parcel_id, c.year, count(*)::int AS n FROM productions p JOIN campaigns c ON c.id = p.campaign_id
      WHERE p.farm_id = ${farm.farmId} AND NOT p.declared GROUP BY 1, 2 HAVING count(*) > 1`;
    expect(dup).toEqual([]);
  });

  it("reconduction une seule fois : une production supprimée ne revient pas ; une vigne arrachée n'est pas reconduite", async () => {
    // Indépendant de la date du jour : on repart de la campagne 2027, sans rien de reconduit au-delà.
    await sql`DELETE FROM productions p USING campaigns c WHERE c.id = p.campaign_id AND p.farm_id = ${farm.farmId} AND c.year >= 2028`;
    await sql`UPDATE productions SET attrs = attrs - 'carriedTo' WHERE farm_id = ${farm.farmId} AND attrs ? 'carriedTo' AND (attrs->>'carriedTo')::int >= 2028`;
    const [kept, removed] = await vineProductions(2027);
    // Vigne arrachée sur la parcelle `kept` avant la saison 2028.
    const planting = crypto.randomUUID();
    await sql`INSERT INTO vine_plantings (id, farm_id, cadastral_ref, order_no, source) VALUES (${planting}, ${farm.farmId}, '17999-000-ZB-0045', '00001', 'manual')`;
    await sql`
      INSERT INTO vine_planting_versions (id, planting_id, farm_id, land_parcel_id, area_m2, variety_label, status, valid)
      VALUES (${crypto.randomUUID()}, ${planting}, ${farm.farmId}, ${kept!.land_parcel_id}, 1000, 'UGNI BLANC B', 'planted', tstzrange('2000-01-01', '2027-03-01')),
             (${crypto.randomUUID()}, ${planting}, ${farm.farmId}, ${kept!.land_parcel_id}, 1000, 'UGNI BLANC B', 'grubbed', tstzrange('2027-03-01', NULL))`;
    // La production 2028 de `removed` est créée puis supprimée par l'utilisateur.
    const first = await withFarm(db(), farm.farmId, (tx) => ensureVineProductions(tx, farm.farmId, 2028));
    expect(first).toBe(3);
    await sql`
      DELETE FROM productions p USING campaigns c
      WHERE c.id = p.campaign_id AND c.year = 2028 AND p.land_parcel_id = ${removed!.land_parcel_id}`;
    expect(await withFarm(db(), farm.farmId, (tx) => ensureVineProductions(tx, farm.farmId, 2028))).toBe(0);
    const v2028 = await vineProductions(2028);
    expect(v2028).toHaveLength(2);
    expect(v2028.some((p) => p.land_parcel_id === kept!.land_parcel_id)).toBe(false);
  });

  it("le worker ne touche pas aux fermes sans vigne", async () => {
    const before = await sql`SELECT year FROM campaigns WHERE farm_id = ${plain.farmId} ORDER BY year`;
    const r = await ensureVineSeasonAllFarms(db(), new Date("2026-12-15T10:00:00Z"));
    expect(r.farms).toBeGreaterThanOrEqual(1);
    expect(await withFarm(db(), plain.farmId, (tx) => ensureVineProductions(tx, plain.farmId, 2027))).toBe(0);
    expect(await sql`SELECT year FROM campaigns WHERE farm_id = ${plain.farmId} ORDER BY year`).toEqual(before);
  });
});
