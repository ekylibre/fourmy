import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import type { VinePlantingCreate } from "@fourmy/contracts";
import { createApp } from "../src/app.js";
import { db } from "../src/db.js";
import { createPlanting } from "../src/repos/vine-plantings.js";
import { setupFarm, teardown } from "./helpers.js";

/**
 * Réception de vendange, lot VI9 : ticket porté par une vendange, parts des
 * parcelles, lots de vendange dans la cuve (origines, masse, mesure),
 * analyse, registre, récapitulatif (CG-8). Données inventées.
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

describe.skipIf(!url)("vigne : réception de vendange (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let farm: { farmId: string; userId: string; headers: Record<string, string> };
  const A = crypto.randomUUID();
  const B = crypto.randomUUID();
  const place = crypto.randomUUID();
  const tank = crypto.randomUUID();
  const ids: Record<string, string> = {};

  beforeAll(async () => {
    farm = await setupFarm(sql, "Ferme test réception");
    for (const [id, name, x, area] of [[A, "Chez Fictif", 0.5, 10_000], [B, "Le Puits", 0.51, 5_000]] as const) {
      await sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${id}, ${farm.farmId}, ${name})`;
      await sql`INSERT INTO land_parcel_versions (id, land_parcel_id, shape, area_m2, valid)
        VALUES (${crypto.randomUUID()}, ${id}, ST_GeomFromText(${`MULTIPOLYGON(((${x} 44.8,${x + 0.0013} 44.8,${x + 0.0013} 44.8009,${x} 44.8009,${x} 44.8)))`}, 4326), ${area}, tstzrange('2019-01-01', NULL))`;
    }
    await sql`INSERT INTO places (id, farm_id, name) VALUES (${place}, ${farm.farmId}, 'Chai')`;
    await sql`INSERT INTO containers (id, farm_id, place_id, name) VALUES (${tank}, ${farm.farmId}, ${place}, 'Cuve 3')`;
    await sql`INSERT INTO container_versions (id, container_id, kind, capacity_l, placement, valid) VALUES (${crypto.randomUUID()}, ${tank}, 'tank', 50000, 'auto', tstzrange('2020-01-01', NULL))`;
    await sql`INSERT INTO farm_settings (farm_id, vine) VALUES (${farm.farmId}, ${sql.json({ rateKgPerHl: 130, maxYield: { "2026": { hlPerHa: 100 } } })})
              ON CONFLICT (farm_id) DO UPDATE SET vine = EXCLUDED.vine`;
    const ctx = { now: "2026-01-05T10:00:00Z", newId: () => crypto.randomUUID(), actor: farm.userId, origin: "web" as const };
    ids.a1 = (await createPlanting(db(), farm.farmId, ctx, planting({ landParcelId: A, areaM2: 7500 }))).id;
    ids.a2 = (await createPlanting(db(), farm.farmId, ctx, planting({ orderNo: "00002", landParcelId: A, areaM2: 2500, varietyLabel: "COLOMBARD B" }))).id;
    ids.b1 = (await createPlanting(db(), farm.farmId, ctx, planting({ orderNo: "00003", landParcelId: B, areaM2: 5000, cru: "Bons Bois" }))).id;
  });
  afterAll(async () => {
    await sql`DELETE FROM stock_movements WHERE farm_id = ${farm.farmId}`;
    await sql`DELETE FROM vine_plantings WHERE farm_id = ${farm.farmId}`;
    await teardown(sql, farm.farmId, [farm.userId]);
    await sql.end();
  });

  const send = (method: string, path: string, body?: unknown) =>
    app.request(`/api/v1/farms/${farm.farmId}${path}`, { method, headers: farm.headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const ok = async (res: Response, status = 200) => {
    expect(res.status, await res.clone().text()).toBe(status);
    return res.json();
  };
  const reception = (over: Record<string, unknown> = {}) => ({
    receivedAt: "2026-10-02T09:30:00+02:00",
    massKg: 12_000,
    destinations: [{ containerId: tank, volumeHl: 92.3 }],
    analysis: { potential_abv: 9.5, ph: 3.1 },
    ...over,
  });
  const harvest = async (targets: unknown[], rec: Record<string, unknown>) => {
    const planned = await ok(await send("POST", "/interventions", { procedure: "manual_vine_harvest", plannedAt: "2026-10-02T07:00:00Z", targets, reception: rec }), 201);
    return send("POST", `/interventions/${planned.id}/complete`, {
      periods: [{ startedAt: "2026-10-02T07:00:00Z", stoppedAt: "2026-10-02T09:00:00Z" }],
      targets,
      reception: rec,
    });
  };

  let first = "";
  it("ticket de 12 000 kg sur deux parcelles : parts proposées, lot de vendange dans la cuve, analyse copiée", async () => {
    const done = (await ok(await harvest([{ kind: "land_parcel", id: A }, { kind: "land_parcel", id: B }], reception()))).intervention;
    first = done.id;
    expect(Object.fromEntries(done.targets.map((t: { id: string; share: number }) => [t.id, t.share]))).toEqual({ [A]: 0.6667, [B]: 0.3333 });
    const r = done.reception;
    expect(r).toMatchObject({ ticketNo: "R2026-0001", massKg: 12_000, volumeHl: 92.3, estimated: null, rateKgPerHl: 130.01, harvestMode: "manual" });
    // Origines : la part de A répartie entre ses deux plantations au prorata (3/4, 1/4).
    expect(r.origins).toEqual([
      { landParcelId: A, plantingId: ids.a1, share: 0.500025 },
      { landParcelId: A, plantingId: ids.a2, share: 0.166675 },
      { landParcelId: B, plantingId: ids.b1, share: 0.3333 },
    ]);
    const lotId = r.destinations[0].lotId;
    const [lot] = await sql`SELECT code, attrs FROM lots WHERE id = ${lotId}`;
    expect(lot).toMatchObject({ code: "R2026-0001 Cuve 3", attrs: { vintage: 2026, stage: "harvest", ticketNo: "R2026-0001" } });
    const [m] = await sql`SELECT quantity::float8 AS q, unit, mass_kg::float8 AS kg, measure FROM stock_movements WHERE lot_id = ${lotId}`;
    expect(m).toEqual({ q: 9230, unit: "liter", kg: 12_000, measure: { volume: "measured", mass: "measured", rateKgPerHl: 130.01 } });
    const contents = await ok(await send("GET", `/containers/${tank}/contents?at=2026-10-03T00:00:00Z`));
    expect(contents.volumeL).toBe(9230);
    const { items } = await ok(await send("GET", `/cellar/analyses?interventionId=${first}`));
    expect(items).toEqual([expect.objectContaining({ kind: "harvest", values: { potential_abv: 9.5, ph: 3.1 } })]);
  });

  it("ticket pesé, pas encore en cuve : volume estimé par le taux de la ferme ; parts saisies gardées ; numéro suivant", async () => {
    const targets = [{ kind: "land_parcel", id: A, share: 0.25 }, { kind: "land_parcel", id: B, share: 0.75 }];
    const body = await ok(
      await send("POST", "/interventions", { procedure: "manual_vine_harvest", plannedAt: "2026-10-04T07:00:00Z", targets, reception: reception({ receivedAt: "2026-10-04T10:00:00+02:00", massKg: 2600, destinations: [], analysis: { potential_abv: 25 } }) }),
      201,
    );
    expect(body.reception).toMatchObject({ ticketNo: "R2026-0002", volumeHl: 20, estimated: "volume", rateKgPerHl: 130 });
    expect(Object.fromEntries(body.targets.map((t: { id: string; share: number }) => [t.id, t.share]))).toEqual({ [A]: 0.25, [B]: 0.75 });
    // TAV probable de 25 % vol : hors plage plausible, averti sans refus.
    expect(body.warnings.join(" ")).toMatch(/TAV probable de 25 % vol : hors de la plage habituelle/);
    // Une vendange réalisée sans cuve ni sortie reste refusée.
    expect((await send("POST", `/interventions/${body.id}/complete`, { periods: [{ startedAt: "2026-10-04T07:00:00Z", stoppedAt: "2026-10-04T09:00:00Z" }], targets, reception: reception({ massKg: 2600, destinations: [] }) })).status).toBe(422);
  });

  it("refus : parts qui ne font pas 100 %, ticket hors vendange, numéro déjà pris, cuves et volume discordants", async () => {
    const bad = await send("POST", "/interventions", { procedure: "manual_vine_harvest", plannedAt: "2026-10-03T07:00:00Z", targets: [{ kind: "land_parcel", id: A, share: 0.5 }, { kind: "land_parcel", id: B, share: 0.4 }], reception: reception() });
    expect(bad.status).toBe(400);
    expect(await bad.text()).toMatch(/90 %/);
    expect((await send("POST", "/interventions", { procedure: "vine_pruning", plannedAt: "2026-01-03T07:00:00Z", targets: [{ kind: "land_parcel", id: A }], reception: reception() })).status).toBe(400);
    expect((await send("POST", "/interventions", { procedure: "manual_vine_harvest", plannedAt: "2026-10-03T07:00:00Z", targets: [{ kind: "land_parcel", id: A }], reception: reception({ ticketNo: "R2026-0001" }) })).status).toBe(409);
    expect((await send("POST", "/interventions", { procedure: "manual_vine_harvest", plannedAt: "2026-10-03T07:00:00Z", targets: [{ kind: "land_parcel", id: A }], reception: reception({ volumeHl: 120 }) })).status).toBe(400);
    expect((await send("POST", "/interventions", { procedure: "manual_vine_harvest", plannedAt: "2026-10-03T07:00:00Z", targets: [{ kind: "land_parcel", id: A }], reception: reception({ analysis: { ph: 3 } }) })).status).toBe(400);
  });

  it("registre de la campagne (JSON et CSV) ; récapitulatif par parcelle, cépage et cru, rendement au-delà du maximum (CG-8)", async () => {
    const reg = await ok(await send("GET", "/harvest-receptions?campaign=2026"));
    expect(reg.items.map((r: { ticketNo: string }) => r.ticketNo)).toEqual(["R2026-0001", "R2026-0002"]);
    expect(reg.items[0]).toMatchObject({ parcels: [{ name: "Chez Fictif", share: 0.6667 }, { name: "Le Puits", share: 0.3333 }], varieties: ["COLOMBARD B", "UGNI BLANC B"], containers: [{ name: "Cuve 3", volumeHl: 92.3 }] });
    const csv = await (await send("GET", "/harvest-receptions?campaign=2026&format=csv")).text();
    expect(csv.split("\r\n")[0]).toMatch(/^Ticket;Date;Mode;Parcelles/);
    expect(csv).toContain("R2026-0001;");
    expect((await ok(await send("GET", "/harvest-receptions?campaign=2025"))).items).toEqual([]);
    const pdf = await send("GET", "/harvest-receptions?campaign=2026&format=pdf");
    expect(pdf.status).toBe(302);
    expect(pdf.headers.get("location")).toBe(`/f/${farm.farmId}/print/vine/harvest-receptions?campaign=2026`);

    const s = await ok(await send("GET", "/vine/harvest-summary?campaign=2026"));
    expect(s.totals).toMatchObject({ receptions: 2, massKg: 14_600, volumeHl: 112.3 });
    const finsBois = s.byCru.find((c: { cru: string }) => c.cru === "Fins Bois");
    // Fins Bois : 1 ha en production ; 92,3 × 0,6667 hl à 9,5 % + 20 × 0,25 hl à 25 % = 70,95 hl à 10 % vol.
    expect(finsBois).toMatchObject({ areaHa: 1, maxHlPerHa: 100, level: "ok" });
    expect(finsBois.hl10).toBeCloseTo(70.95, 1);
    const bonsBois = s.byCru.find((c: { cru: string }) => c.cru === "Bons Bois");
    // Bons Bois : 0,5 ha ; 92,3 × 0,3333 × 0,95 + 20 × 0,75 × 2,5 = 66,73 hl à 10 % vol, soit 133,5 hl/ha.
    expect(bonsBois).toMatchObject({ areaHa: 0.5, level: "warning" });
    expect(bonsBois.message).toMatch(/au-delà du rendement de la campagne \(100 hl\/ha\)/);
  });

  it("analyses : contrôle de maturité sur une parcelle ; sans parcelle, refusé", async () => {
    const created = await ok(await send("POST", "/cellar/analyses", { kind: "maturity", sampledAt: "2026-09-10T08:00:00Z", landParcelId: A, values: { potential_abv: 8.7, total_acidity: 7.2, health_status: "healthy" } }), 201);
    expect(created).toMatchObject({ analysis: { kind: "maturity", landParcelId: A }, warnings: [] });
    expect((await send("POST", "/cellar/analyses", { kind: "maturity", sampledAt: "2026-09-10T08:00:00Z", values: { potential_abv: 8.7 } })).status).toBe(400);
    expect((await send("POST", "/cellar/analyses", { kind: "must", sampledAt: "2026-09-10T08:00:00Z", values: { inconnu: 1 } })).status).toBe(400);
    const { items } = await ok(await send("GET", `/cellar/analyses?landParcelId=${A}&kind=maturity`));
    expect(items).toHaveLength(1);
  });
});
