import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import type { VinePlantingCreate } from "@fourmy/contracts";
import { createApp } from "../src/app.js";
import { db } from "../src/db.js";
import { createPlanting } from "../src/repos/vine-plantings.js";
import { setupFarm, teardown } from "./helpers.js";

/**
 * Vigne, lot VI6 : routes des plantations (liste, correction datée,
 * déplacement, historique), résumé et trois surfaces d'une parcelle, couches
 * de la carte, réglages viticoles (la règle d'entrée en production de la
 * ferme s'applique aux produits sans appellation). Données inventées.
 */
const url = process.env.DATABASE_URL;
const app = createApp();

const base = (over: Partial<VinePlantingCreate>): VinePlantingCreate => ({
  cadastralRef: "17999-000-0A-0001",
  orderNo: "00001",
  source: "cvi",
  landParcelId: null,
  areaM2: 5000,
  varietyCode: "1631",
  varietyLabel: "UGNI BLANC B",
  color: "Blanc",
  rootstockCode: null,
  rootstockLabel: null,
  productCode: "9Z001A",
  productLabel: "Vin destiné à l'élaboration de Cognac Fins Bois",
  cru: "Fins Bois",
  plantedOn: "2007-05-15",
  plantingCampaign: "2006-2007",
  plantSpacingCm: 100,
  rowSpacingCm: 300,
  motive: null,
  productionStartOverride: null,
  status: "planted",
  validFrom: "2020-01-01T00:00:00Z",
  ...over,
});

describe.skipIf(!url)("vigne : routes des plantations et réglages (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let farm: { farmId: string; userId: string; headers: Record<string, string> };
  let other: { farmId: string; userId: string; headers: Record<string, string> };
  const A = crypto.randomUUID();
  const B = crypto.randomUUID();
  const foreign = crypto.randomUUID();
  const ids: Record<string, string> = {};
  const path = (p: string) => `/api/v1/farms/${farm.farmId}${p}`;

  beforeAll(async () => {
    farm = await setupFarm(sql, "Ferme test routes vigne");
    other = await setupFarm(sql, "Ferme voisine routes vigne");
    const square = (x: number) => JSON.stringify({ type: "MultiPolygon", coordinates: [[[[x, 45.5], [x + 0.001, 45.5], [x + 0.001, 45.501], [x, 45.501], [x, 45.5]]]] });
    for (const [id, name, x, f] of [[A, "Les Grands Champs", -3, farm.farmId], [B, "Le Puits", -2.99, farm.farmId], [foreign, "Voisine", -2.98, other.farmId]] as const) {
      await sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${id}, ${f}, ${name})`;
      await sql`
        INSERT INTO land_parcel_versions (id, land_parcel_id, shape, area_m2, valid)
        VALUES (${crypto.randomUUID()}, ${id}, ST_SetSRID(ST_GeomFromGeoJSON(${square(x)}), 4326), 10000, tstzrange('2019-01-01', NULL))`;
    }
    const ctx = { now: "2026-06-01T10:00:00Z", newId: () => crypto.randomUUID(), actor: farm.userId, origin: "web" as const };
    ids.old = (await createPlanting(db(), farm.farmId, ctx, base({ landParcelId: A }))).id;
    // Jeune vigne d'un produit sans appellation reconnue : règle de la ferme.
    ids.young = (
      await createPlanting(db(), farm.farmId, ctx, base({ orderNo: "00002", landParcelId: A, areaM2: 2000, productLabel: "Vin de pays", productCode: null, cru: null, plantedOn: "2025-05-10", plantingCampaign: "2024-2025", varietyLabel: "COLOMBARD B" }))
    ).id;
    // Trois surfaces : PAC (vigne déclarée) et contenance cadastrale.
    await sql`
      INSERT INTO parcel_references (id, farm_id, land_parcel_id, kind, ref, year, label, code, area_m2, overlap_m2, attrs)
      VALUES (${crypto.randomUUID()}, ${farm.farmId}, ${A}, 'cap', 'P1', 2026, 'Vigne', 'VRC', 7200, 7100, '{"source":"telepac"}'::jsonb),
             (${crypto.randomUUID()}, ${farm.farmId}, ${A}, 'cadastre', '179990000A0001', 0, 'A 1', NULL, 12000, 9000, '{"source":"cvi"}'::jsonb)`;
  });
  afterAll(async () => {
    for (const f of [farm, other]) {
      await sql`DELETE FROM vine_plantings WHERE farm_id = ${f.farmId}`;
      await teardown(sql, f.farmId, [f.userId]);
    }
    await sql.end();
  });

  it("liste à une date et par parcelle", async () => {
    const res = await app.request(path(`/vine/plantings?landParcelId=${A}&at=2026-06-02T00:00:00Z`), { headers: farm.headers });
    expect(res.status).toBe(200);
    const { items } = await res.json();
    expect(items.map((p: { orderNo: string }) => p.orderNo)).toEqual(["00001", "00002"]);
    expect(items[1]).toMatchObject({ productionRule: "farm", firstProductionCampaign: 2027 });
    const bad = await app.request(path("/vine/plantings?at=demain"), { headers: farm.headers });
    expect(bad.status).toBe(400);
  });

  it("réglages : délai de la ferme porté à 3 ans, la jeune vigne entre en production un an plus tard", async () => {
    expect(await (await app.request(path("/farm/settings/vine"), { headers: farm.headers })).json()).toEqual({ rateKgPerHl: null, productionDelayYears: 2, plantedBy: "07-31", maxYield: {} });
    const put = await app.request(path("/farm/settings/vine"), {
      method: "PUT",
      headers: farm.headers,
      body: JSON.stringify({ rateKgPerHl: 130, productionDelayYears: 3, plantedBy: "07-31", maxYield: { "2026": { hlPerHa: 120 } } }),
    });
    expect(put.status, await put.clone().text()).toBe(200);
    const { items } = await (await app.request(path(`/vine/plantings?landParcelId=${A}&at=2026-06-02T00:00:00Z`), { headers: farm.headers })).json();
    expect(items[1].firstProductionCampaign).toBe(2028);
    // Cognac : la règle de l'appellation, pas celle de la ferme.
    expect(items[0]).toMatchObject({ productionRule: "appellation", firstProductionCampaign: 2009 });
    const invalid = await app.request(path("/farm/settings/vine"), { method: "PUT", headers: farm.headers, body: JSON.stringify({ productionDelayYears: 40 }) });
    expect(invalid.status).toBe(400);
  });

  it("résumé et trois surfaces de la parcelle", async () => {
    const s = await (await app.request(path(`/vine/parcels/${A}/summary?at=2026-06-02T00:00:00Z`), { headers: farm.headers })).json();
    expect(s).toMatchObject({ campaign: 2026, plantingCount: 2, areaM2: 7000, productiveAreaM2: 5000, youngAreaM2: 2000 });
    expect(s.dominantVariety).toMatchObject({ label: "UGNI BLANC B" });
    expect(s.areas).toEqual({ parcelM2: 10000, pacM2: 7100, pacYear: 2026, cviM2: 7000, cadastreM2: 12000 });
  });

  it("correction datée (surgreffage) puis historique", async () => {
    const res = await app.request(path(`/vine/plantings/${ids.old}`), {
      method: "PATCH",
      headers: farm.headers,
      body: JSON.stringify({ varietyLabel: "COLOMBARD B", varietyCode: "1640", motive: "Surgreffage", at: "2026-04-01T00:00:00Z" }),
    });
    expect(res.status, await res.clone().text()).toBe(200);
    const { items } = await (await app.request(path(`/vine/plantings/${ids.old}/history`), { headers: farm.headers })).json();
    expect(items.map((v: { varietyLabel: string }) => v.varietyLabel)).toEqual(["COLOMBARD B", "UGNI BLANC B"]);
    expect(items[1].validTo).toBe(new Date("2026-04-01T00:00:00Z").toISOString());
  });

  it("déplacement vers une autre parcelle ; refusé vers la parcelle d'une autre ferme", async () => {
    const moved = await app.request(path(`/vine/plantings/${ids.young}/move`), { method: "POST", headers: farm.headers, body: JSON.stringify({ landParcelId: B, at: "2026-05-01T00:00:00Z" }) });
    expect(moved.status, await moved.clone().text()).toBe(200);
    expect((await moved.json()).landParcelId).toBe(B);
    const before = await (await app.request(path(`/vine/plantings?landParcelId=${A}&at=2026-04-15T00:00:00Z`), { headers: farm.headers })).json();
    expect(before.items).toHaveLength(2);
    const refused = await app.request(path(`/vine/plantings/${ids.old}/move`), { method: "POST", headers: farm.headers, body: JSON.stringify({ landParcelId: foreign }) });
    expect(refused.status).toBe(400);
  });

  it("couches de la carte : cépage dominant, âge, produit par parcelle", async () => {
    const { items } = await (await app.request(path("/vine/parcels?at=2026-06-02T00:00:00Z"), { headers: farm.headers })).json();
    const byId = Object.fromEntries(items.map((l: { landParcelId: string }) => [l.landParcelId, l]));
    expect(byId[A]).toMatchObject({ dominantVariety: "COLOMBARD B", appellation: "cognac", areaM2: 5000 });
    expect(byId[A].meanAgeYears).toBe(19);
    expect(byId[B]).toMatchObject({ dominantProduct: "Vin de pays", youngAreaM2: 2000 });
  });

  it("cloisonnement : la ferme voisine ne voit ni les plantations ni leur historique", async () => {
    const { items } = await (await app.request(`/api/v1/farms/${other.farmId}/vine/plantings`, { headers: other.headers })).json();
    expect(items).toEqual([]);
    const notFound = await app.request(`/api/v1/farms/${other.farmId}/vine/plantings/${ids.old}/history`, { headers: other.headers });
    expect(notFound.status).toBe(404);
  });
});
