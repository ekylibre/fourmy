import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import type { VinePlantingCreate } from "@fourmy/contracts";
import { createApp } from "../src/app.js";
import { db } from "../src/db.js";
import { createPlanting } from "../src/repos/vine-plantings.js";
import { setupFarm, teardown } from "./helpers.js";

/**
 * Vigne, lot VI7 : interventions au vignoble. Options métier contrôlées par
 * le catalogue, yeux par pied à la taille, intervention restreinte à des
 * plantations (surface recalculée), règles Cognac qui avertissent sans
 * bloquer (CG-4, CG-5, CG-7). Données inventées.
 */
const url = process.env.DATABASE_URL;
const app = createApp();

const planting = (over: Partial<VinePlantingCreate>): VinePlantingCreate => ({
  cadastralRef: "17999-000-0A-0001",
  orderNo: "00001",
  source: "cvi",
  landParcelId: null,
  areaM2: 6000,
  varietyCode: "1631",
  varietyLabel: "UGNI BLANC B",
  color: "Blanc",
  rootstockCode: null,
  rootstockLabel: null,
  productCode: "9Z001A",
  productLabel: "Vin destiné à l'élaboration de Cognac Fins Bois",
  cru: "Fins Bois",
  plantedOn: "2010-04-15",
  plantingCampaign: "2009-2010",
  plantSpacingCm: 100,
  rowSpacingCm: 300,
  motive: null,
  productionStartOverride: null,
  status: "planted",
  validFrom: "2020-01-01T00:00:00Z",
  ...over,
});

describe.skipIf(!url)("vigne : interventions au vignoble (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let farm: { farmId: string; userId: string; headers: Record<string, string> };
  const A = crypto.randomUUID();
  const B = crypto.randomUUID();
  const herbicide = crypto.randomUUID();
  const place = crypto.randomUUID();
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    farm = await setupFarm(sql, "Ferme test interventions vigne");
    for (const [id, name, x] of [[A, "Chez Fictif", 0.5], [B, "Le Puits", 0.51]] as const) {
      await sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${id}, ${farm.farmId}, ${name})`;
      await sql`INSERT INTO land_parcel_versions (id, land_parcel_id, shape, area_m2, valid)
        VALUES (${crypto.randomUUID()}, ${id}, ST_GeomFromText(${`MULTIPOLYGON(((${x} 44.8,${x + 0.0013} 44.8,${x + 0.0013} 44.8009,${x} 44.8009,${x} 44.8)))`}, 4326), 10000, tstzrange('2019-01-01', NULL))`;
    }
    await sql`INSERT INTO campaigns (id, farm_id, year, starts_on, stops_on) VALUES (${crypto.randomUUID()}, ${farm.farmId}, 2026, '2026-01-01', '2026-12-31')`;
    await sql`INSERT INTO places (id, farm_id, name) VALUES (${place}, ${farm.farmId}, 'Hangar')`;
    await sql`INSERT INTO place_versions (id, place_id, kind, source, valid) VALUES (${crypto.randomUUID()}, ${place}, 'building', 'manual', tstzrange('2000-01-01', NULL))`;
    await sql`INSERT INTO articles (id, farm_id, name, kind, unit, amm) VALUES (${herbicide}, ${farm.farmId}, 'Herbicide X', 'phyto', 'liter', '9100002')`;
    const lot = crypto.randomUUID();
    await sql`INSERT INTO lots (id, farm_id, article_id, code) VALUES (${lot}, ${farm.farmId}, ${herbicide}, 'LOT-H')`;
    await sql`INSERT INTO stock_movements (id, farm_id, lot_id, place_id, quantity, unit, occurred_at, cause)
      VALUES (${crypto.randomUUID()}, ${farm.farmId}, ${lot}, ${place}, 50, 'liter', '2026-01-10', 'purchase')`;
    const ctx = { now: "2026-01-05T10:00:00Z", newId: () => crypto.randomUUID(), actor: farm.userId, origin: "web" as const };
    ids.old = (await createPlanting(db(), farm.farmId, ctx, planting({ landParcelId: A }))).id;
    ids.young = (await createPlanting(db(), farm.farmId, ctx, planting({ orderNo: "00002", landParcelId: A, areaM2: 1500, plantedOn: "2025-04-20", plantingCampaign: "2024-2025" }))).id;
    ids.other = (await createPlanting(db(), farm.farmId, ctx, planting({ orderNo: "00003", landParcelId: B }))).id;
    // Écartement de 3,60 m, plantée en 2015 : hors mesure transitoire (CG-2).
    await createPlanting(db(), farm.farmId, ctx, planting({ orderNo: "00004", landParcelId: B, areaM2: 2000, rowSpacingCm: 360, plantedOn: "2015-03-10", plantingCampaign: "2014-2015" }));
  });
  afterAll(async () => {
    await sql`DELETE FROM vine_plantings WHERE farm_id = ${farm.farmId}`;
    await teardown(sql, farm.farmId, [farm.userId]);
    await sql.end();
  });

  const post = (path: string, body: unknown) => app.request(`/api/v1/farms/${farm.farmId}${path}`, { method: "POST", headers: farm.headers, body: JSON.stringify(body) });
  const period = (day: string) => ({ startedAt: `${day}T08:00:00Z`, stoppedAt: `${day}T11:00:00Z` });

  it("taille : mode enregistré, yeux par pied ; plus de 80 000 yeux/ha avertit (CG-4)", async () => {
    const res = await post("/interventions", { procedure: "vine_pruning", plannedAt: "2026-01-20T08:00:00Z", targets: [{ kind: "land_parcel", id: A }], options: ["guyot_double"], vine: { budsPerPlant: 25 } });
    expect(res.status, await res.clone().text()).toBe(201);
    const i = await res.json();
    expect(i).toMatchObject({ options: ["guyot_double"], vine: { budsPerPlant: 25 }, appellationCheck: { level: "warning" } });
    expect(i.appellationCheck.findings.map((f: { ruleId: string }) => f.ruleId)).toEqual(["cognac.CG-4"]);
    expect(i.appellationCheck.findings[0].message).toMatch(/jusqu.à 83\s333 yeux\/ha sur 2 plantations/);
  });

  it("option inconnue ou yeux hors de la taille : refusés", async () => {
    const bad = await post("/interventions", { procedure: "vine_pruning", plannedAt: "2026-01-20T08:00:00Z", targets: [{ kind: "land_parcel", id: A }], options: ["espalier"] });
    expect(bad.status).toBe(400);
    expect(await bad.text()).toContain("espalier");
    const buds = await post("/interventions", { procedure: "vine_trimming", plannedAt: "2026-06-20T08:00:00Z", targets: [{ kind: "land_parcel", id: A }], vine: { budsPerPlant: 10 } });
    expect(buds.status).toBe(400);
  });

  it("plantations ciblées : surface travaillée = leur somme ; une plantation d'une autre parcelle est refusée", async () => {
    const res = await post("/interventions", { procedure: "vine_leaves_removing", plannedAt: "2026-06-20T08:00:00Z", targets: [{ kind: "land_parcel", id: A, plantingIds: [ids.young] }], options: ["both_sides"] });
    expect(res.status, await res.clone().text()).toBe(201);
    const i = await res.json();
    expect(i.targets).toEqual([{ kind: "land_parcel", id: A, workedAreaM2: 1500, plantingIds: [ids.young] }]);
    const wrong = await post("/interventions", { procedure: "vine_leaves_removing", plannedAt: "2026-06-20T08:00:00Z", targets: [{ kind: "land_parcel", id: A, plantingIds: [ids.other] }] });
    expect(wrong.status).toBe(400);
  });

  it("désherbage chimique en plein sur une vigne Cognac : réalisé, avec l'avertissement CG-7", async () => {
    const planned = await (await post("/interventions", { procedure: "vine_chemical_weeding", plannedAt: "2026-04-02T08:00:00Z", targets: [{ kind: "land_parcel", id: A }], inputs: [{ articleId: herbicide, quantity: 1, per: "hectare" }], purposes: ["herbicide"] })).json();
    const res = await post(`/interventions/${planned.id}/complete`, {
      periods: [period("2026-04-02")],
      targets: [{ kind: "land_parcel", id: A }],
      inputs: [{ articleId: herbicide, quantity: 1, per: "hectare" }],
      purposes: ["herbicide"],
      options: ["total"],
      compliance: { reason: "Essai" },
    });
    expect(res.status, await res.clone().text()).toBe(200);
    const done = (await res.json()).intervention;
    expect(done).toMatchObject({ status: "done", options: ["total"] });
    expect(done.appellationCheck.findings).toEqual([expect.objectContaining({ ruleId: "cognac.CG-7", level: "warning", message: expect.stringContaining("en plein interdit") })]);
  });

  it("pulvérisation herbicide : zone gardée ; fongicide : zone ignorée", async () => {
    const weed = await (await post("/interventions", { procedure: "vine_spraying_without_fertilizing", plannedAt: "2026-04-03T08:00:00Z", targets: [{ kind: "land_parcel", id: B }], inputs: [{ articleId: herbicide, quantity: 1, per: "hectare" }], purposes: ["herbicide"], options: ["under_row"] })).json();
    expect(weed).toMatchObject({ options: ["under_row"], appellationCheck: null });
    const fungi = await (await post("/interventions", { procedure: "vine_spraying_without_fertilizing", plannedAt: "2026-04-03T08:00:00Z", targets: [{ kind: "land_parcel", id: B }], inputs: [{ articleId: herbicide, quantity: 1, per: "hectare" }], purposes: ["fungicide"], options: ["under_row"] })).json();
    expect(fungi.options).toEqual([]);
  });

  it("fiche parcelle : constats CG-2 des plantations, aucun sur une parcelle conforme", async () => {
    const get = async (id: string) => (await app.request(`/api/v1/farms/${farm.farmId}/vine/parcels/${id}/summary?at=2026-06-01T00:00:00Z`, { headers: farm.headers })).json();
    expect((await get(A)).appellation).toEqual([]);
    const b = await get(B);
    expect(b.appellation).toEqual([expect.objectContaining({ ruleId: "cognac.CG-2", level: "warning", message: expect.stringContaining("écartement de 3,6 m") })]);
  });

  it("brouillon : le contrôle du formulaire renvoie les constats d'appellation (vendange d'une jeune vigne, CG-5)", async () => {
    const res = await post("/control/check", { procedure: "manual_vine_harvest", plannedAt: "2026-09-25T08:00:00Z", targets: [{ kind: "land_parcel", id: A }] });
    expect(res.status, await res.clone().text()).toBe(200);
    const { appellation } = await res.json();
    expect(appellation.findings).toEqual([expect.objectContaining({ ruleId: "cognac.CG-5", message: expect.stringContaining("1 jeune(s) vigne(s)") })]);
    // Sans plantation : aucun constat.
    const none = await (await post("/control/check", { procedure: "manual_vine_harvest", plannedAt: "2026-09-25T08:00:00Z", targets: [] })).json();
    expect(none.appellation).toBeNull();
  });
});
