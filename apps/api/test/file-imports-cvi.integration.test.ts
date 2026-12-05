import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { createApp } from "../src/app.js";
import { pendingImports } from "../src/routes/imports.js";
import { setupFarm, teardown } from "./helpers.js";

/**
 * Import du CVI, lots VI2 et VI4 : analyse, rattachement des parcelles
 * cadastrales aux parcelles de la ferme, écriture, puis réimport d'un CVI
 * « N+1 » qui ne fait que des mises à jour, et arrachage confirmé.
 * CVI et cadastre inventés (packages/importers/test/fixtures/gen-vine-fixtures.mjs),
 * API Carto simulée : aucune donnée réelle, aucun appel réseau.
 *
 * Parcelles de la ferme : P1 couvre la parcelle cadastrale A 1 (rattachement
 * sûr) ; P2 et P3 se partagent AB 7 (ambiguë) ; P4 est en vigne sans
 * plantation au CVI. ZB 45, C 102 et D 300 sont orphelines (parcelles créées),
 * E 10 est inconnue du cadastre (plantation sans parcelle).
 */
const url = process.env.DATABASE_URL;
const app = createApp();
const fixtures = join(import.meta.dirname, "..", "..", "..", "packages", "importers", "test", "fixtures");
const cvi = readFileSync(join(fixtures, "cvi-synthetique.csv"), "utf8");
type Feature = { geometry: { type: string; coordinates: number[][][][] }; properties: Record<string, string> };
const cadastre = JSON.parse(readFileSync(join(fixtures, "cadastre-synthetique.json"), "utf8")) as Record<string, Feature>;
const IDUS = [...Object.keys(cadastre), "179990000E0010"];

/** CVI de l'année suivante : A 1 n° 1 surgreffée en Colombard, ZB 45 n° 2 disparue, A 1 n° 4 ajoutée. */
const lines = cvi.trimEnd().split("\r\n");
const regrafted = lines[1]!.replace(";1631;UGNI BLANC B;", ";1640;COLOMBARD B;");
const added = lines[3]!.replace(";00003;", ";00004;").replace(";0,2;", ";0,05;");
const cviNext = [lines[0], regrafted, ...lines.slice(2).filter((l) => !(l.includes("ZB0045") && l.includes(";00002;"))), added].join("\r\n") + "\r\n";

const fakeCarto = (async (input: string | URL | Request) => {
  const u = new URL(input instanceof Request ? input.url : String(input));
  if (!u.pathname.endsWith("/cadastre/parcelle") || !u.searchParams.get("code_insee")) return Response.json({ type: "FeatureCollection", features: [] });
  const q = u.searchParams;
  const idu = `${q.get("code_insee")}${q.get("com_abs") ?? "000"}${q.get("section")}${q.get("numero")}`;
  return Response.json({ type: "FeatureCollection", features: cadastre[idu] ? [{ type: "Feature", ...cadastre[idu] }] : [] });
}) as typeof fetch;

/** Rectangle WGS 84 (MultiPolygon GeoJSON). */
const rect = (w: number, s: number, e: number, n: number) => ({ type: "MultiPolygon", coordinates: [[[[w, s], [e, s], [e, n], [w, n], [w, s]]]] });
const bbox = (f: Feature) => {
  const ring = f.geometry.coordinates[0]![0]!;
  const xs = ring.map((p) => p[0]!);
  const ys = ring.map((p) => p[1]!);
  return [Math.min(...xs), Math.min(...ys), Math.max(...xs), Math.max(...ys)] as const;
};

describe.skipIf(!url)("import CVI : rattachement et écriture (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let farm: { farmId: string; userId: string; headers: Record<string, string> };
  const P = { p1: crypto.randomUUID(), p2: crypto.randomUUID(), p3: crypto.randomUUID(), p4: crypto.randomUUID() };

  beforeAll(async () => {
    farm = await setupFarm(sql, "Ferme test CVI");
    await sql`DELETE FROM cadastral_parcels_cache WHERE idu = ANY(${IDUS})`;
    const [aw, as, ae, an] = bbox(cadastre["179990000A0001"]!);
    const [bw, bs, be, bn] = bbox(cadastre["16999012AB0007"]!);
    const mid = (bw + be) / 2;
    const shapes: [string, string, object][] = [
      [P.p1, "Grande pièce", rect(aw - 0.0001, as - 0.0001, ae + 0.0001, an + 0.0001)],
      [P.p2, "Ouest", rect(bw, bs, mid, bn)],
      [P.p3, "Est", rect(mid, bs, be, bn)],
      [P.p4, "Vigne hors CVI", rect(-3.05, 45.55, -3.049, 45.551)],
    ];
    for (const [id, name, shape] of shapes) {
      await sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${id}, ${farm.farmId}, ${name})`;
      await sql`
        INSERT INTO land_parcel_versions (id, land_parcel_id, shape, area_m2, valid)
        VALUES (${crypto.randomUUID()}, ${id}, ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(shape)}), 4326),
                ST_Area(ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(shape)}), 4326)::geography), tstzrange('2020-01-01', NULL))`;
    }
    // P4 : en vigne cette campagne (activité « Vigne » de la ferme).
    const activity = crypto.randomUUID();
    await sql`INSERT INTO activities (id, farm_id, name, family, reference, cultivation) VALUES (${activity}, ${farm.farmId}, 'Vigne', 'vine_farming', 'vine', 'vitis')`;
    const year = new Date().getMonth() >= 10 ? new Date().getFullYear() + 1 : new Date().getFullYear();
    let [camp] = await sql`SELECT id FROM campaigns WHERE farm_id = ${farm.farmId} AND year = ${year}`;
    if (!camp) {
      camp = { id: crypto.randomUUID() };
      await sql`INSERT INTO campaigns (id, farm_id, year, starts_on, stops_on) VALUES (${camp.id}, ${farm.farmId}, ${year}, make_date(${year}, 1, 1), make_date(${year}, 12, 31))`;
    }
    await sql`
      INSERT INTO productions (id, farm_id, campaign_id, land_parcel_id, nature, cultivation, activity_id, started_on, stopped_on, cycle)
      VALUES (${crypto.randomUUID()}, ${farm.farmId}, ${camp.id}, ${P.p4}, 'vine', 'vitis', ${activity}, make_date(${year - 1}, 11, 1), make_date(${year}, 10, 31), 'perennial')`;
  });
  afterAll(async () => {
    await sql`DELETE FROM import_runs WHERE farm_id = ${farm.farmId}`;
    await sql`DELETE FROM import_files WHERE farm_id = ${farm.farmId}`;
    await sql`DELETE FROM vine_plantings WHERE farm_id = ${farm.farmId}`;
    await teardown(sql, farm.farmId, [farm.userId]);
    await sql`DELETE FROM cadastral_parcels_cache WHERE idu = ANY(${IDUS})`;
    await sql.end();
  });

  const upload = async (text: string, name: string) => {
    const form = new FormData();
    form.set("file", new File([text], name));
    const res = await app.request(`/api/v1/farms/${farm.farmId}/imports/files`, { method: "POST", headers: { authorization: farm.headers.authorization! }, body: form });
    expect(res.status, await res.clone().text()).toBeLessThan(300);
    return res.json();
  };
  const apply = async (runId: string) => {
    const res = await app.request(`/api/v1/farms/${farm.farmId}/imports/${runId}/apply`, { method: "POST", headers: farm.headers });
    expect(res.status, await res.clone().text()).toBe(202);
    await Promise.all([...pendingImports]);
    return (await app.request(`/api/v1/farms/${farm.farmId}/imports/${runId}`, { headers: farm.headers })).json();
  };
  const plantings = () => sql`
    SELECT p.cadastral_ref || '#' || p.order_no AS key, v.land_parcel_id, v.variety_label, v.status, lower(v.valid) AS since
    FROM vine_plantings p JOIN vine_planting_versions v ON v.planting_id = p.id AND v.valid @> now()
    WHERE p.farm_id = ${farm.farmId} ORDER BY 1`;

  it("aperçu : rattachements sûr, ambigu, orphelins et inconnu ; plantations à créer ; vigne sans CVI", { timeout: 60_000 }, async () => {
    vi.stubGlobal("fetch", fakeCarto);
    const run = await upload(cvi, "fiche_de_compte.csv").finally(() => vi.unstubAllGlobals());
    expect(run).toMatchObject({ format: "cvi", status: "analyzed" });
    const vine = run.preview.reconciliation.vine;
    expect(vine.counts).toEqual({ sure: 1, ambiguous: 1, orphan: 3, unknown: 1 });
    const byIdu = Object.fromEntries(vine.parcels.map((p: { idu: string }) => [p.idu, p]));
    expect(byIdu["179990000A0001"]).toMatchObject({ status: "sure", action: "attach", landParcelId: P.p1, name: "Grande pièce" });
    expect(byIdu["16999012AB0007"]).toMatchObject({ status: "ambiguous", action: "attach" });
    expect(byIdu["16999012AB0007"].candidates).toHaveLength(2);
    expect(byIdu["17999000ZB0045"]).toMatchObject({ status: "orphan", action: "create", name: "Les Grands Champs" });
    expect(byIdu["179990000C0102"]).toMatchObject({ status: "orphan", action: "create", name: "Le Puits" });
    expect(byIdu["179990000E0010"]).toMatchObject({ status: "unknown", action: "detach", landParcelId: null });
    expect(vine.plantings).toMatchObject({ create: 12, update: 0, unchanged: 0, missing: [] });
    expect(vine.vineWithoutCvi).toEqual([expect.objectContaining({ landParcelId: P.p4, name: "Vigne hors CVI" })]);
    expect(vine.activities).toEqual([{ group: "cognac", name: "Vigne", action: "link", productions: 5 }]);
    expect(run.preview.warnings.some((w: { level: string }) => w.level === "blocking")).toBe(false);
    expect(run.preview.warnings.map((w: { message: string }) => w.message).join("\n")).toMatch(/inconnue\(s\) du cadastre[\s\S]*ambigu[\s\S]*sans plantation de ce CVI/);
  });

  it("le choix de l'utilisateur l'emporte : AB 7 rattachée à l'autre parcelle candidate, C 102 et D 300 regroupées", async () => {
    const [run] = await sql`SELECT id FROM import_runs WHERE farm_id = ${farm.farmId} AND status = 'analyzed'`;
    const res = await app.request(`/api/v1/farms/${farm.farmId}/imports/${run!.id}/decisions`, {
      method: "PUT",
      headers: farm.headers,
      body: JSON.stringify({
        vine: {
          parcels: {
            "16999012AB0007": { action: "attach", landParcelId: P.p3 },
            // Regroupées : même nom, une seule parcelle créée.
            "179990000C0102": { action: "create", name: "Le Puits" },
            "169990000D0300": { action: "create", name: "Le Puits" },
          },
        },
      }),
    });
    expect(res.status, await res.clone().text()).toBe(200);
    const view = await res.json();
    const byIdu = Object.fromEntries(view.preview.reconciliation.vine.parcels.map((p: { idu: string }) => [p.idu, p]));
    expect(byIdu["16999012AB0007"]).toMatchObject({ action: "attach", landParcelId: P.p3, name: "Est" });
    expect(byIdu["169990000D0300"]).toMatchObject({ action: "create", name: "Le Puits" });
  });

  it("carte du rapprochement : formes cadastrales connues et parcelles de la ferme", async () => {
    const [run] = await sql`SELECT id FROM import_runs WHERE farm_id = ${farm.farmId} AND status = 'analyzed'`;
    const map = await (await app.request(`/api/v1/farms/${farm.farmId}/imports/${run!.id}/vine-map`, { headers: farm.headers })).json();
    expect(map.cadastral.map((f: { properties: { idu: string } }) => f.properties.idu).sort()).toEqual(Object.keys(cadastre).sort());
    expect(map.cadastral.find((f: { properties: { idu: string } }) => f.properties.idu === "16999012AB0007").properties).toMatchObject({ status: "ambiguous", landParcelId: P.p3 });
    expect(map.cadastral[0].geometry.type).toBe("MultiPolygon");
    expect(map.parcels.map((f: { properties: { name: string } }) => f.properties.name)).toEqual(["Est", "Grande pièce", "Ouest", "Vigne hors CVI"]);
  });

  it("écriture : parcelles orphelines créées sur la forme cadastrale, références cadastre, plantations, productions", { timeout: 60_000 }, async () => {
    const [run] = await sql`SELECT id FROM import_runs WHERE farm_id = ${farm.farmId} AND status = 'analyzed'`;
    vi.stubGlobal("fetch", fakeCarto);
    const done = await apply(run!.id).finally(() => vi.unstubAllGlobals());
    expect(done.status, JSON.stringify(done.report)).toBe("completed");
    expect(done.report.vine).toMatchObject({
      parcels: { created: 2, attached: 2, detached: 1 },
      cadastreRefs: 5,
      plantings: { created: 12, updated: 0, grubbed: 0, missing: 0 },
      activities: { created: 0 },
      productions: { created: 4 },
    });
    const [farmRow] = await sql`SELECT cvi, siret FROM farms WHERE id = ${farm.farmId}`;
    expect(farmRow).toEqual({ cvi: "9999900001", siret: "00000000000018" });

    const created = await sql`
      SELECT lp.name, round(v.area_m2) AS area FROM land_parcels lp JOIN land_parcel_versions v ON v.land_parcel_id = lp.id
      WHERE lp.farm_id = ${farm.farmId} AND lp.id <> ALL(${Object.values(P)}) ORDER BY 1`;
    expect(created.map((c) => c.name)).toEqual(["Le Puits", "Les Grands Champs"]);
    // « Le Puits » : union des deux parcelles cadastrales regroupées.
    const [{ n: puits }] = await sql`
      SELECT count(*)::int AS n FROM vine_planting_versions v JOIN land_parcels lp ON lp.id = v.land_parcel_id
      WHERE lp.farm_id = ${farm.farmId} AND lp.name = 'Le Puits' AND v.valid @> now()`;
    expect(puits).toBeGreaterThanOrEqual(2);
    const refs = await sql`SELECT ref, attrs->>'source' AS source FROM parcel_references WHERE farm_id = ${farm.farmId} AND kind = 'cadastre' ORDER BY ref`;
    expect(refs.filter((r) => r.source === "cvi")).toHaveLength(5);

    const list = await plantings();
    expect(list).toHaveLength(12);
    const at = Object.fromEntries(list.map((p) => [p.key, p]));
    expect(at["17999-000-0A-0001#00001"]!.land_parcel_id).toBe(P.p1);
    expect(at["16999-012-AB-0007#00002"]!.land_parcel_id).toBe(P.p3);
    expect(at["17999-000-0E-0010#00001"]!.land_parcel_id).toBeNull();
    // En place depuis la date de plantation.
    expect(new Date(at["17999-000-0A-0001#00001"]!.since).toISOString().slice(0, 10)).toBe("2007-05-14");

    const prods = await sql`
      SELECT p.land_parcel_id, a.name, p.cycle FROM productions p JOIN activities a ON a.id = p.activity_id
      WHERE p.farm_id = ${farm.farmId} AND p.nature = 'vine' AND p.attrs->>'source' = 'cvi'`;
    expect(prods).toHaveLength(4);
    expect(prods.every((p) => p.name === "Vigne" && p.cycle === "perennial")).toBe(true);
  });

  it("le même CVI réimporté ne change rien", { timeout: 60_000 }, async () => {
    vi.stubGlobal("fetch", fakeCarto);
    const run = await upload(cvi, "fiche_de_compte_bis.csv").finally(() => vi.unstubAllGlobals());
    const vine = run.preview.reconciliation.vine;
    expect(vine.counts).toMatchObject({ orphan: 0, unknown: 1 });
    expect(vine.plantings).toMatchObject({ create: 0, update: 0, unchanged: 12, missing: [] });
    expect(vine.activities).toEqual([]);
    await sql`UPDATE import_runs SET status = 'discarded' WHERE id = ${run.id}`;
  });

  it("CVI N+1 : mises à jour seulement ; la plantation disparue n'est arrachée qu'avec une date", { timeout: 60_000 }, async () => {
    vi.stubGlobal("fetch", fakeCarto);
    const run = await upload(cviNext, "fiche_de_compte_n1.csv").finally(() => vi.unstubAllGlobals());
    const vine = run.preview.reconciliation.vine;
    expect(vine.plantings).toMatchObject({ create: 1, update: 1, unchanged: 10 });
    expect(vine.plantings.missing).toEqual([expect.objectContaining({ key: "17999-000-ZB-0045#00002", grubOn: null })]);
    expect(vine.counts.orphan).toBe(0);

    // Sans date : rien n'est arraché.
    vi.stubGlobal("fetch", fakeCarto);
    const first = await apply(run.id).finally(() => vi.unstubAllGlobals());
    expect(first.report.vine).toMatchObject({ parcels: { created: 0 }, plantings: { created: 1, updated: 1, grubbed: 0, missing: 1 } });
    let at = Object.fromEntries((await plantings()).map((p) => [p.key, p]));
    expect(at["17999-000-0A-0001#00001"]!.variety_label).toBe("COLOMBARD B");
    expect(at["17999-000-ZB-0045#00002"]!.status).toBe("planted");
    const [{ n: versions }] = await sql`
      SELECT count(*)::int AS n FROM vine_planting_versions v JOIN vine_plantings p ON p.id = v.planting_id
      WHERE p.farm_id = ${farm.farmId} AND p.cadastral_ref = '17999-000-0A-0001' AND p.order_no = '00001'`;
    expect(versions).toBe(2);

    // Avec la date d'arrachage confirmée : arrachée à cette date.
    vi.stubGlobal("fetch", fakeCarto);
    const again = await upload(cviNext, "fiche_de_compte_n1_bis.csv").finally(() => vi.unstubAllGlobals());
    expect(again.preview.reconciliation.vine.plantings).toMatchObject({ create: 0, update: 0, unchanged: 12 });
    const res = await app.request(`/api/v1/farms/${farm.farmId}/imports/${again.id}/decisions`, {
      method: "PUT",
      headers: farm.headers,
      body: JSON.stringify({ vine: { grub: { "17999-000-ZB-0045#00002": "2026-03-15" } } }),
    });
    expect(res.status, await res.clone().text()).toBe(200);
    vi.stubGlobal("fetch", fakeCarto);
    const second = await apply(again.id).finally(() => vi.unstubAllGlobals());
    expect(second.report.vine.plantings).toMatchObject({ grubbed: 1, missing: 0 });
    at = Object.fromEntries((await plantings()).map((p) => [p.key, p]));
    expect(at["17999-000-ZB-0045#00002"]!.status).toBe("grubbed");
    expect(new Date(at["17999-000-ZB-0045#00002"]!.since).toISOString().slice(0, 10)).toBe("2026-03-14");
  });

  it("annuler le premier import : les plantations restées telles quelles partent, celles modifiées depuis restent", async () => {
    const [first] = await sql`SELECT id FROM import_runs WHERE farm_id = ${farm.farmId} AND status = 'completed' ORDER BY started_at LIMIT 1`;
    const res = await app.request(`/api/v1/farms/${farm.farmId}/imports/${first!.id}/revert`, { method: "POST", headers: farm.headers });
    expect(res.status, await res.clone().text()).toBeLessThan(300);
    const left = (await plantings()).map((p) => p.key);
    // A 1 n° 1 (surgreffée), ZB 45 n° 2 (arrachée) : modifiées par l'import suivant ; A 1 n° 4 : créée par lui.
    expect(left).toEqual(["17999-000-0A-0001#00001", "17999-000-0A-0001#00004", "17999-000-ZB-0045#00002"]);
    // La parcelle créée pour ZB 45 reste (elle porte une plantation) ; celle de C 102 et D 300 part.
    const names = (await sql`SELECT name FROM land_parcels WHERE farm_id = ${farm.farmId} AND id <> ALL(${Object.values(P)}) ORDER BY 1`).map((r) => r.name);
    expect(names).toEqual(["Les Grands Champs"]);
  });

  it("identité (R-CVI-2) : un numéro CVI différent de celui de la ferme bloque, sauf confirmation", { timeout: 60_000 }, async () => {
    await sql`UPDATE farms SET cvi = '9999900002' WHERE id = ${farm.farmId}`;
    try {
      vi.stubGlobal("fetch", fakeCarto);
      const run = await upload(cvi, "fiche_autre_cvi.csv").finally(() => vi.unstubAllGlobals());
      expect(run.preview.warnings).toContainEqual(expect.objectContaining({ level: "blocking", ref: "cvi" }));
      const res = await app.request(`/api/v1/farms/${farm.farmId}/imports/${run.id}/decisions`, {
        method: "PUT",
        headers: farm.headers,
        body: JSON.stringify({ confirmCvi: true }),
      });
      const view = await res.json();
      expect(view.preview.warnings.some((w: { level: string }) => w.level === "blocking")).toBe(false);
      await sql`UPDATE import_runs SET status = 'discarded' WHERE id = ${run.id}`;
    } finally {
      await sql`UPDATE farms SET cvi = '9999900001' WHERE id = ${farm.farmId}`;
    }
  });
});
