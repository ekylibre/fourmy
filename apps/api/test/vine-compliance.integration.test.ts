import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import type { AppellationCompliance, VinePlantingCreate } from "@fourmy/contracts";
import { createApp } from "../src/app.js";
import { db } from "../src/db.js";
import { createPlanting } from "../src/repos/vine-plantings.js";
import { setupFarm, teardown } from "./helpers.js";

/**
 * Vigne, lot VI12 : tableau de conformité Cognac. Des saisies qui enfreignent
 * les règles sont toutes enregistrées (rien ne bloque) ; le tableau de la
 * campagne les relève, avec les parcelles et les interventions en cause, et
 * rappelle les échéances. Données inventées.
 */
const url = process.env.DATABASE_URL;
const app = createApp();

const planting = (over: Partial<VinePlantingCreate>): VinePlantingCreate => ({
  cadastralRef: "17999-000-0B-0001",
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

describe.skipIf(!url)("vigne : tableau de conformité Cognac (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let farm: { farmId: string; userId: string; headers: Record<string, string> };
  const A = crypto.randomUUID();
  const B = crypto.randomUUID();
  const herbicide = crypto.randomUUID();
  const place = crypto.randomUUID();
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    farm = await setupFarm(sql, "Ferme test conformité vigne");
    for (const [id, name, x] of [[A, "Les Ormeaux fictifs", 0.6], [B, "La Garenne fictive", 0.61]] as const) {
      await sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${id}, ${farm.farmId}, ${name})`;
      await sql`INSERT INTO land_parcel_versions (id, land_parcel_id, shape, area_m2, valid)
        VALUES (${crypto.randomUUID()}, ${id}, ST_GeomFromText(${`MULTIPOLYGON(((${x} 44.8,${x + 0.0013} 44.8,${x + 0.0013} 44.8009,${x} 44.8009,${x} 44.8)))`}, 4326), 10000, tstzrange('2019-01-01', NULL))`;
    }
    await sql`INSERT INTO campaigns (id, farm_id, year, starts_on, stops_on) VALUES (${crypto.randomUUID()}, ${farm.farmId}, 2026, '2026-01-01', '2026-12-31')`;
    await sql`INSERT INTO places (id, farm_id, name) VALUES (${place}, ${farm.farmId}, 'Hangar')`;
    await sql`INSERT INTO place_versions (id, place_id, kind, source, valid) VALUES (${crypto.randomUUID()}, ${place}, 'building', 'manual', tstzrange('2000-01-01', NULL))`;
    await sql`INSERT INTO articles (id, farm_id, name, kind, unit, amm) VALUES (${herbicide}, ${farm.farmId}, 'Herbicide Y', 'phyto', 'liter', '9100002')`;
    const lot = crypto.randomUUID();
    await sql`INSERT INTO lots (id, farm_id, article_id, code) VALUES (${lot}, ${farm.farmId}, ${herbicide}, 'LOT-Y')`;
    await sql`INSERT INTO stock_movements (id, farm_id, lot_id, place_id, quantity, unit, occurred_at, cause)
      VALUES (${crypto.randomUUID()}, ${farm.farmId}, ${lot}, ${place}, 50, 'liter', '2026-01-10', 'purchase')`;
    const ctx = { now: "2026-01-05T10:00:00Z", newId: () => crypto.randomUUID(), actor: farm.userId, origin: "web" as const };
    await createPlanting(db(), farm.farmId, ctx, planting({ landParcelId: A }));
    // CG-1 : cépage non admis ; CG-2 : écartement de 3,60 m, plantée en 2015.
    await createPlanting(db(), farm.farmId, ctx, planting({ orderNo: "00002", landParcelId: B, areaM2: 1000, varietyCode: "0000", varietyLabel: "MERLOT N" }));
    await createPlanting(db(), farm.farmId, ctx, planting({ orderNo: "00003", landParcelId: B, areaM2: 2000, rowSpacingCm: 360, plantedOn: "2015-03-10", plantingCampaign: "2014-2015" }));
  });
  afterAll(async () => {
    await sql`DELETE FROM vine_plantings WHERE farm_id = ${farm.farmId}`;
    await teardown(sql, farm.farmId, [farm.userId]);
    await sql.end();
  });

  const post = (path: string, body: unknown) => app.request(`/api/v1/farms/${farm.farmId}${path}`, { method: "POST", headers: farm.headers, body: JSON.stringify(body) });
  const period = (day: string) => ({ startedAt: `${day}T08:00:00Z`, stoppedAt: `${day}T11:00:00Z` });
  /** Saisie réalisée : prévue puis terminée, comme le formulaire. */
  const done = async (procedure: string, day: string, body: Record<string, unknown>) => {
    const planned = await post("/interventions", { procedure, plannedAt: `${day}T08:00:00Z`, ...body });
    expect(planned.status, await planned.clone().text()).toBe(201);
    const { id } = await planned.json();
    const res = await post(`/interventions/${id}/complete`, { periods: [period(day)], ...body, compliance: { reason: "Essai" } });
    expect(res.status, await res.clone().text()).toBe(200);
    return id as string;
  };

  it("des saisies hors règles sont enregistrées ; le tableau les relève, avec leurs liens", async () => {
    // CG-4 : 30 yeux par pied à 3 333 pieds/ha ; la taille ne touche que la parcelle A (CG-3 pour B).
    ids.pruning = await done("vine_pruning", "2026-01-20", { targets: [{ kind: "land_parcel", id: A }], options: ["guyot_double"], vine: { budsPerPlant: 30 } });
    // CG-7 : désherbage chimique en plein.
    ids.weeding = await done("vine_chemical_weeding", "2026-04-02", {
      targets: [{ kind: "land_parcel", id: A }],
      inputs: [{ articleId: herbicide, quantity: 1, per: "hectare" }],
      purposes: ["herbicide"],
      options: ["total"],
    });
    // CG-6 : 40 % de pieds manquants sur A (au plus 35 % au-delà de 2 900 pieds/ha).
    const count = await post("/cellar/analyses", { kind: "maturity", sampledAt: "2026-08-20T09:00:00Z", landParcelId: A, values: { missing_plants: 40 } });
    expect(count.status, await count.clone().text()).toBe(201);

    const res = await app.request(`/api/v1/farms/${farm.farmId}/vine/compliance?campaign=2026`, { headers: farm.headers });
    expect(res.status, await res.clone().text()).toBe(200);
    const body = (await res.json()) as AppellationCompliance;
    expect(body).toMatchObject({ campaign: 2026, period: { from: "2025-11-01", to: "2026-10-31" }, appellation: { id: "cognac", label: "Cognac" } });
    expect(body.rules).toHaveLength(16);
    const rule = (code: string) => body.rules.find((r) => r.code === code)!;
    const warned = body.rules.filter((r) => r.state === "warning").map((r) => r.code);
    expect(warned).toEqual(["CG-1", "CG-2", "CG-3", "CG-4", "CG-6", "CG-7"]);
    expect(rule("CG-3").findings[0]!.refs.parcelIds).toEqual([B]);
    expect(rule("CG-4").findings[0]!.refs.interventionIds).toEqual([ids.pruning]);
    expect(rule("CG-7").findings[0]!.refs.interventionIds).toEqual([ids.weeding]);
    expect(rule("CG-6").findings[0]!.refs.parcelIds).toEqual([A]);
    expect(body.labels[B]).toBe("La Garenne fictive");
    expect(body.labels[ids.pruning!]).toMatch(/ du 20\/01\/2026$/);
    // Sans vendange ni chauffe : non évaluables ; sans ajout en cuve : respectée.
    expect(rule("CG-5").state).toBe("unknown");
    expect(rule("CG-8").state).toBe("unknown");
    expect(rule("CG-12")).toMatchObject({ state: "unknown", note: "Aucune chauffe dans la campagne." });
    expect(rule("CG-10").state).toBe("ok");
    expect(body.deadlines.map((d) => [d.id, d.due])).toEqual([
      ["reserve_release", "2026-04-23"],
      ["claim", "2026-05-01"],
      ["assignment", "2026-07-01"],
    ]);
  });

  it("campagne sans plantation en place : pas d'appellation", async () => {
    const res = await app.request(`/api/v1/farms/${farm.farmId}/vine/compliance?campaign=2019`, { headers: farm.headers });
    expect(await res.json()).toMatchObject({ appellation: null, rules: [], deadlines: [] });
  });
});
