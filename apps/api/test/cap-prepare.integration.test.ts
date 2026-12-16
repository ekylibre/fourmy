import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { readTelepac } from "@fourmy/importers";
import { createApp } from "../src/app.js";
import { pendingImports } from "../src/routes/imports.js";
import { setupFarm, teardown } from "./helpers.js";

/**
 * Préparation du brouillon PAC depuis l'assolement (lot PA4) : ferme pilote
 * (dossier telepac 2026 importé), assolement 2027 validé, brouillon 2027 dont
 * tous les îlots sont repris et chaque production représentée ; culture
 * changée, couvert, parcelle hors îlot, âge de l'herbe, haies BD TOPO,
 * mise à jour.
 */
const url = process.env.DATABASE_URL;
const app = createApp();
const root = join(import.meta.dirname, "..", "..", "..");
const telepac = readFileSync(join(root, "packages", "importers", "test", "fixtures", "telepac-pilote.xml"));

/** Haies renvoyées par la BD TOPO simulée. */
let hedges: { type: "Feature"; id: string; properties: Record<string, unknown>; geometry: unknown }[] = [];
const stubFetch = (() => {
  const realFetch = globalThis.fetch;
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const u = input instanceof Request ? input.url : String(input);
    if (u.includes("apicarto")) return Response.json({ type: "FeatureCollection", features: [] });
    if (u.includes("geopf.fr")) return Response.json({ type: "FeatureCollection", features: u.includes("haie") ? hedges : [] });
    return realFetch(input, init);
  }) as typeof fetch;
})();

describe.skipIf(!url)("préparation de la déclaration PAC (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let farm: { farmId: string; userId: string; headers: Record<string, string> };
  let farmId: string;
  const post = (path: string, body: unknown) =>
    app.request(`/api/v1/farms/${farmId}${path}`, { method: "POST", headers: { ...farm.headers, "content-type": "application/json" }, body: JSON.stringify(body) });
  /** Parcelle 2027 passée au tournesol ; parcelle hors îlot. */
  let changed: string;
  let outsideParcel: string;

  beforeAll(async () => {
    farm = await setupFarm(sql, "Ferme test PAC PA4");
    farmId = farm.farmId;
    vi.stubGlobal("fetch", stubFetch);

    // Dossier 2026 déposé.
    const form = new FormData();
    form.set("file", new File([telepac], "Dossier-PAC-2026.xml"));
    const run = await (await app.request(`/api/v1/farms/${farmId}/imports/files`, { method: "POST", headers: { authorization: farm.headers.authorization! }, body: form })).json();
    expect((await app.request(`/api/v1/farms/${farmId}/imports/${run.id}/apply`, { method: "POST", headers: farm.headers })).status).toBe(202);
    await Promise.all([...pendingImports]);

    // Assolement 2027 validé : mêmes cultures, sauf une parcelle passée au tournesol (activité avec son code PAC).
    const sunflower = await post("/activities", { name: "Tournesol PA4", family: "plant_farming", capCode: "TRN" });
    expect(sunflower.status, await sunflower.clone().text()).toBe(201);
    const activity = await sunflower.json();
    expect(activity.cap).toEqual({ code: "TRN", proposed: false });
    const [campaign] = await sql<{ id: string }[]>`
      INSERT INTO campaigns (id, farm_id, year, starts_on, stops_on) VALUES (gen_random_uuid(), ${farmId}, 2027, '2026-09-01', '2027-08-31') RETURNING id`;
    await sql`
      INSERT INTO productions (id, farm_id, campaign_id, land_parcel_id, nature, activity_id, attrs)
      SELECT gen_random_uuid(), p.farm_id, ${campaign!.id}, p.land_parcel_id, p.nature, p.activity_id, p.attrs
      FROM productions p JOIN campaigns c ON c.id = p.campaign_id WHERE p.farm_id = ${farmId} AND c.year = 2026`;
    const [mais] = await sql<{ land_parcel_id: string }[]>`
      SELECT p.land_parcel_id FROM productions p WHERE p.campaign_id = ${campaign!.id} AND p.attrs->>'capCode' = 'MIS' LIMIT 1`;
    changed = mais!.land_parcel_id;
    await sql`UPDATE productions SET activity_id = ${activity.id}, attrs = '{}' WHERE campaign_id = ${campaign!.id} AND land_parcel_id = ${changed}`;
    // Couvert après le tournesol, du 15/11 au 15/02.
    await sql`
      INSERT INTO cover_crops (id, farm_id, land_parcel_id, campaign, family, species, sown_on, kind)
      VALUES (gen_random_uuid(), ${farmId}, ${changed}, 2028, 'melange_cruciferes_legumineuses', 'Mélange CIPAN', '2027-09-10', 'sown')`;
    // Parcelle hors de tout îlot, cultivée en 2027 : à 2 km à l'est du premier îlot.
    const [lp] = await sql<{ id: string }[]>`INSERT INTO land_parcels (id, farm_id, name) VALUES (gen_random_uuid(), ${farmId}, 'Hors îlot') RETURNING id`;
    outsideParcel = lp!.id;
    await sql`
      INSERT INTO land_parcel_versions (id, land_parcel_id, shape, area_m2, valid)
      SELECT gen_random_uuid(), ${outsideParcel}, ST_Multi(ST_Transform(ST_Buffer(ST_Translate(ST_Centroid(geom_l93), 2000, 0), 60, 'quad_segs=2'), 4326)),
             ST_Area(ST_Buffer(ST_Translate(ST_Centroid(geom_l93), 2000, 0), 60, 'quad_segs=2')), tstzrange('2020-01-01', NULL)
      FROM cap_islets WHERE farm_id = ${farmId} ORDER BY number LIMIT 1`;
    await sql`
      INSERT INTO productions (id, farm_id, campaign_id, land_parcel_id, nature, activity_id, attrs)
      VALUES (gen_random_uuid(), ${farmId}, ${campaign!.id}, ${outsideParcel}, 'field_crop', ${activity.id}, '{}')`;
    await sql`INSERT INTO crop_plans (id, farm_id, year, status, current_version) VALUES (gen_random_uuid(), ${farmId}, 2027, 'validated', 1)`;

    // BD TOPO : une haie dans un îlot, loin de toute SNA ; une autre loin des îlots.
    const [spot] = await sql<{ line: unknown }[]>`
      SELECT ST_AsGeoJSON(ST_Transform(ST_MakeLine(ST_Translate(pt, -15, 0), ST_Translate(pt, 15, 0)), 4326))::json AS line
      FROM (SELECT (ST_Dump(ST_GeneratePoints(geom_l93, 200, 1))).geom AS pt FROM cap_islets WHERE farm_id = ${farmId}) p
      WHERE NOT EXISTS (SELECT 1 FROM cap_landscape_items l WHERE l.farm_id = ${farmId} AND ST_DWithin(l.geom_l93, p.pt, 40))
      LIMIT 1`;
    hedges = [
      { type: "Feature", id: "haie.1", properties: { cleabs: "HAIE0001" }, geometry: spot!.line },
      { type: "Feature", id: "haie.2", properties: { cleabs: "HAIE0002" }, geometry: { type: "LineString", coordinates: [[2, 46], [2.001, 46]] } },
    ];
  }, 180_000);

  afterAll(async () => {
    vi.unstubAllGlobals();
    await sql`DELETE FROM import_runs WHERE farm_id = ${farmId}`;
    await teardown(sql, farmId, [farm.userId]);
    await sql.end();
  });

  it("brouillon 2027 : îlots repris, chaque production représentée, cultures et précisions", { timeout: 120_000 }, async () => {
    const res = await post("/cap/declarations/2027/prepare", { mode: "create" });
    expect(res.status, await res.clone().text()).toBe(201);
    const { declaration: d, report } = await res.json();
    expect(d).toMatchObject({ year: 2027, status: "draft", pacage: "040000003", revision: 0 });
    expect(d.preparedFrom.cropPlan).toMatchObject({ version: 1, status: "validated" });
    expect(report).toMatchObject({ mode: "create", fromYear: 2026, newIslets: 1, landscape: 135, hedgesUnavailable: null });

    const filed = await (await app.request(`/api/v1/farms/${farmId}/cap/declarations/2026`, { headers: farm.headers })).json();
    const reused = d.islets.filter((i: { filiation: string }) => i.filiation === "reference");
    expect(reused.map((i: { reference: string }) => i.reference).sort()).toEqual(filed.islets.map((i: { reference: string }) => i.reference).sort());

    const parcels = d.islets.flatMap((i: { parcels: unknown[] }) => i.parcels) as {
      landParcelId: string;
      cropCode: string;
      precision: string | null;
      secondaryCode: string | null;
      origin: string;
      grassAge: number | null;
      toCheck: { code: string }[];
    }[];
    const productions = await sql<{ land_parcel_id: string }[]>`
      SELECT p.land_parcel_id FROM productions p JOIN campaigns c ON c.id = p.campaign_id WHERE p.farm_id = ${farmId} AND c.year = 2027`;
    for (const p of productions) expect(parcels.some((x) => x.landParcelId === p.land_parcel_id), p.land_parcel_id).toBe(true);
    expect(parcels.every((p) => p.origin === "derived")).toBe(true);

    // Culture inchangée : précision reprise, rien à vérifier.
    const mis = parcels.find((p) => p.cropCode === "MIS")!;
    expect(mis).toMatchObject({ precision: "002", toCheck: [] });
    // Culture changée : signalée ; couvert dans la fenêtre sans code déduit (mélange) : à choisir.
    const trn = parcels.find((p) => p.landParcelId === changed)!;
    expect(trn.cropCode).toBe("TRN");
    expect(trn.toCheck.map((t) => t.code)).toEqual(expect.arrayContaining(["crop-changed", "cover-code"]));
    // Terres arables sans couvert : A00.
    expect(parcels.find((p) => p.cropCode === "PTR")!.secondaryCode).toBe("A00");
    // Prairie permanente : en herbe depuis la déclaration 2026 au moins.
    expect(parcels.find((p) => p.cropCode === "PPH")!.grassAge).toBeGreaterThanOrEqual(2);
    // Production hors de tout îlot : nouvel îlot.
    const fresh = d.islets.find((i: { filiation: string }) => i.filiation === "new");
    expect(fresh).toMatchObject({ reference: null, changeReason: "nouvelle surface", toCheck: [{ code: "new-islet" }] });
    expect(fresh.parcels[0]).toMatchObject({ landParcelId: outsideParcel, cropCode: "TRN", number: 1 });
    // Haie BD TOPO dans un îlot, sans SNA proche : proposée ; celle hors des îlots : non.
    expect(report.hedges.map((h: { id: string }) => h.id)).toEqual(["HAIE0001"]);
    // La déposée n'a pas bougé.
    expect((await app.request(`/api/v1/farms/${farmId}/cap/declarations`, { headers: farm.headers }).then((r) => r.json())).declarations).toHaveLength(2);
  });

  it("un second « create » est refusé ; « update » recalcule les parcelles tirées de l'assolement", { timeout: 120_000 }, async () => {
    expect((await post("/cap/declarations/2027/prepare", { mode: "create" })).status).toBe(409);
    await sql`UPDATE productions SET attrs = jsonb_build_object('capCode', 'ORH') WHERE land_parcel_id = ${changed}
              AND campaign_id = (SELECT id FROM campaigns WHERE farm_id = ${farmId} AND year = 2027)`;
    const res = await post("/cap/declarations/2027/prepare", { mode: "update" });
    expect(res.status, await res.clone().text()).toBe(200);
    const { declaration: d, report } = await res.json();
    expect(d.revision).toBe(1);
    expect(report).toMatchObject({ mode: "update", newIslets: 0, landscape: 0 });
    expect(report.replaced).toBe(report.parcels);
    const parcels = d.islets.flatMap((i: { parcels: { landParcelId: string; cropCode: string }[] }) => i.parcels);
    expect(parcels.filter((p: { landParcelId: string }) => p.landParcelId === changed).map((p: { cropCode: string }) => p.cropCode)).toEqual(["ORH"]);
    expect(d.islets.filter((i: { filiation: string }) => i.filiation === "new")).toHaveLength(1);
  });

  it("paramètres : mode inconnu, brouillon absent, code PAC d'activité inconnu", async () => {
    expect((await post("/cap/declarations/2027/prepare", { mode: "autre" })).status).toBe(400);
    expect((await post("/cap/declarations/2030/prepare", { mode: "update" })).status).toBe(404);
    expect((await post("/activities", { name: "Code faux", family: "plant_farming", capCode: "ZZZ" })).status).toBe(400);
  });
  it("recette (lot PA7) : brouillon 2027 sans alerte bloquante, exporté, déposé puis réimporté → écart vide", { timeout: 180_000 }, async () => {
    const get = (path: string) => app.request(`/api/v1/farms/${farmId}${path}`, { headers: farm.headers });
    const checks = await (await get("/cap/declarations/2027/checks?status=draft")).json();
    const blocking = checks.findings.filter((f: { level: string }) => f.level === "danger");
    // 1. Aucune alerte bloquante sur le brouillon préparé (informatives seulement).
    expect(blocking.map((f: { ruleId: string; message: string }) => `${f.ruleId} ${f.message}`)).toEqual([]);
    // 2. Export du brouillon, tel que l'agriculteur l'importe dans telepac.
    const exported = await get("/cap/declarations/2027/export.xml?status=draft");
    expect(exported.status, await exported.clone().text()).toBe(200);
    expect(exported.headers.get("content-disposition")).toBe('attachment; filename="telepac-040000003-2027-brouillon.xml"');
    const bytes = new Uint8Array(await exported.arrayBuffer());
    const back = readTelepac(bytes, "telepac-040000003-2027-brouillon.xml");
    expect(back.capDeclaration?.year).toBe(2027);
    // 3. Dossier déposé tel quel puis réimporté : écart vide, brouillon archivé.
    const form = new FormData();
    form.set("file", new File([bytes], "Dossier-PAC-2027.xml"));
    const run = await (await app.request(`/api/v1/farms/${farmId}/imports/files`, { method: "POST", headers: { authorization: farm.headers.authorization! }, body: form })).json();
    expect(run.preview.reconciliation.capDiff).toMatchObject({ year: 2027, diff: { empty: true } });
    expect((await app.request(`/api/v1/farms/${farmId}/imports/${run.id}/apply`, { method: "POST", headers: farm.headers })).status).toBe(202);
    await Promise.all([...pendingImports]);
    const done = await (await get(`/imports/${run.id}`)).json();
    expect(done.status, JSON.stringify(done.report)).toBe("completed");
    expect(done.report.counts.capDeclaration.archived.diff.empty).toBe(true);
    const list = (await (await get("/cap/declarations")).json()).declarations as { year: number; status: string }[];
    expect(list.filter((d) => d.year === 2027).map((d) => d.status).sort()).toEqual(["archived", "filed"]);
  });
});
