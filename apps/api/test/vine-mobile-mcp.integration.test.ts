import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import postgres from "postgres";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { accessModules, type VinePlantingCreate } from "@fourmy/contracts";
import * as R from "@fourmy/contracts/responses";
import { createApp } from "../src/app.js";
import { db } from "../src/db.js";
import { resetRateLimits } from "../src/external/audit.js";
import { createPlanting } from "../src/repos/vine-plantings.js";
import { addGuest, addMember, setupFarm, teardown } from "./helpers.js";

/**
 * Vigne sur le mobile et par l'assistant, lot VI13 : plantations et
 * contenants tirés par la synchro, ticket de vendange saisi hors ligne
 * (lots créés une seule fois), lectures MCP de la vigne et du chai,
 * propositions de vendange et de soutirage acceptées par le responsable,
 * réponses des routes ouvertes conformes à leur schéma. Données inventées.
 */
const url = process.env.DATABASE_URL;
const app = createApp();

const planting = (over: Partial<VinePlantingCreate>): VinePlantingCreate => ({
  cadastralRef: "17999-000-0B-0001",
  orderNo: "00001",
  source: "cvi",
  landParcelId: null,
  areaM2: 8000,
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

type ToolOut = { content: { type: string; text: string }[]; structuredContent?: Record<string, unknown>; isError?: boolean };

async function connect(headers: Record<string, string>) {
  const transport = new StreamableHTTPClientTransport(new URL("http://localhost:3000/mcp"), {
    fetch: (input, init) => Promise.resolve(app.fetch(new Request(input, init))),
    requestInit: { headers },
  });
  const client = new Client({ name: "test", version: "1" });
  await client.connect(transport);
  return client;
}

describe.skipIf(!url)("vigne : mobile et assistant (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let farm: Awaited<ReturnType<typeof setupFarm>>;
  let mobile: { userId: string; headers: Record<string, string> };
  const users: string[] = [];
  const A = crypto.randomUUID();
  const place = crypto.randomUUID();
  const tank3 = crypto.randomUUID();
  const tank4 = crypto.randomUUID();
  const activity = crypto.randomUUID();
  const ids: Record<string, string> = {};
  const base = () => `/api/v1/farms/${farm.farmId}`;

  beforeAll(async () => {
    farm = await setupFarm(sql, "Ferme test vigne mobile");
    users.push(farm.userId);
    mobile = await addMember(sql, farm.farmId, "worker");
    users.push(mobile.userId);
    await sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${A}, ${farm.farmId}, 'Chez Fictif')`;
    await sql`INSERT INTO land_parcel_versions (id, land_parcel_id, shape, area_m2, valid)
      VALUES (${crypto.randomUUID()}, ${A}, ST_GeomFromText('MULTIPOLYGON(((0.5 44.8,0.5013 44.8,0.5013 44.8009,0.5 44.8009,0.5 44.8)))', 4326), 10000, tstzrange('2019-01-01', NULL))`;
    await sql`INSERT INTO activities (id, farm_id, name, family) VALUES (${activity}, ${farm.farmId}, 'Vigne', 'vine_farming')`;
    await sql`INSERT INTO places (id, farm_id, name) VALUES (${place}, ${farm.farmId}, 'Chai')`;
    for (const [id, name, kind] of [[tank3, "Cuve 3", "tank"], [tank4, "Fût 4", "cask"]] as const) {
      await sql`INSERT INTO containers (id, farm_id, place_id, name) VALUES (${id}, ${farm.farmId}, ${place}, ${name})`;
      await sql`INSERT INTO container_versions (id, container_id, kind, capacity_l, placement, valid) VALUES (${crypto.randomUUID()}, ${id}, ${kind}, 50000, 'auto', tstzrange('2020-01-01', NULL))`;
    }
    const ctx = { now: "2026-01-05T10:00:00Z", newId: () => crypto.randomUUID(), actor: farm.userId, origin: "web" as const };
    ids.a1 = (await createPlanting(db(), farm.farmId, ctx, planting({ landParcelId: A }))).id;
    ids.a2 = (await createPlanting(db(), farm.farmId, ctx, planting({ orderNo: "00002", landParcelId: A, areaM2: 2000, varietyLabel: "COLOMBARD B", plantedOn: "2024-04-01", plantingCampaign: "2023-2024" }))).id;
    // Plantation sans parcelle : rien à travailler sur le mobile.
    ids.loose = (await createPlanting(db(), farm.farmId, ctx, planting({ orderNo: "00003" }))).id;
  });
  beforeEach(() => resetRateLimits());
  afterAll(async () => {
    await sql`DELETE FROM auth_api_keys WHERE reference_id = ${farm.userId}`;
    await sql`DELETE FROM stock_movements WHERE farm_id = ${farm.farmId}`;
    await sql`DELETE FROM vine_plantings WHERE farm_id = ${farm.farmId}`;
    await teardown(sql, farm.farmId, users);
    await sql.end();
  });

  const ok = async (res: Response, status = 200) => {
    expect(res.status, await res.clone().text()).toBe(status);
    return res.json();
  };
  const lotsOfTicket = async (ticket: string) => (await sql`SELECT count(*)::int AS n FROM lots WHERE farm_id = ${farm.farmId} AND attrs->>'ticketNo' = ${ticket}`)[0]!.n as number;

  it("synchro : plantations à la demande, nature des contenants, collection inconnue refusée", async () => {
    const plain = await ok(await app.request(`${base()}/sync/pull`, { headers: mobile.headers }));
    expect(plain.changes.vine_plantings).toBeUndefined();
    const tanks = plain.changes.containers.created.map((c: { name: string; kind: string }) => [c.name, c.kind]);
    expect(tanks.sort()).toEqual([["Cuve 3", "tank"], ["Fût 4", "cask"]]);

    const withVine = await ok(await app.request(`${base()}/sync/pull?collections=vine_plantings`, { headers: mobile.headers }));
    const pulled = withVine.changes.vine_plantings.created;
    expect(pulled.map((p: { id: string }) => p.id).sort()).toEqual([ids.a1, ids.a2].sort());
    expect(pulled.find((p: { id: string }) => p.id === ids.a2)).toMatchObject({ land_parcel_id: A, variety_label: "COLOMBARD B", area_m2: 2000, planted_on: "2024-04-01", cru: "Fins Bois" });

    // Arrachée depuis le dernier pull : supprimée sur le mobile.
    await ok(await app.request(`${base()}/vine/plantings/${ids.a2}`, { method: "PATCH", headers: farm.headers, body: JSON.stringify({ status: "grubbed" }) }));
    const next = await ok(await app.request(`${base()}/sync/pull?collections=vine_plantings&lastPulledAt=${encodeURIComponent(withVine.timestamp)}`, { headers: mobile.headers }));
    expect(next.changes.vine_plantings).toMatchObject({ created: [], updated: [], deleted: [ids.a2] });

    expect((await app.request(`${base()}/sync/pull?collections=vine_planting`, { headers: mobile.headers })).status).toBe(400);
  });

  it("synchro : ticket de vendange et taille saisis hors ligne ; re-push sans second lot ; blocs relus au pull", async () => {
    const { timestamp } = await ok(await app.request(`${base()}/sync/pull`, { headers: mobile.headers }));
    const harvest = crypto.randomUUID();
    const pruning = crypto.randomUUID();
    const body = {
      changes: {
        interventions: {
          created: [
            {
              id: harvest,
              procedure: "manual_vine_harvest",
              status: "done",
              periods: [{ startedAt: "2026-10-02T07:00:00Z", stoppedAt: "2026-10-02T09:00:00Z" }],
              targets: [{ kind: "land_parcel", id: A, plantingIds: [ids.a1] }],
              reception: { ticketNo: "S-1", receivedAt: "2026-10-02T09:30:00Z", massKg: 6500, destinations: [{ containerId: tank3, volumeHl: 50 }], analysis: { potential_abv: 9.8 } },
            },
            {
              id: pruning,
              procedure: "vine_pruning",
              status: "done",
              periods: [{ startedAt: "2026-01-20T08:00:00Z", stoppedAt: "2026-01-20T12:00:00Z" }],
              targets: [{ kind: "land_parcel", id: A }],
              options: ["guyot_double"],
              vine: { budsPerPlant: 12 },
            },
          ],
          updated: [],
          deleted: [],
        },
      },
      lastPulledAt: timestamp,
    };
    const push = () => app.request(`${base()}/sync/push`, { method: "POST", headers: mobile.headers, body: JSON.stringify(body) });
    const first = await ok(await push());
    expect(first.failed).toEqual([]);
    expect(first.applied).toEqual([
      { id: harvest, outcome: "completed" },
      { id: pruning, outcome: "completed" },
    ]);
    expect(await lotsOfTicket("S-1")).toBe(1);
    const again = await ok(await push());
    expect(again.applied.map((a: { outcome: string }) => a.outcome)).toEqual(["unchanged", "unchanged"]);
    expect(await lotsOfTicket("S-1")).toBe(1);
    const contents = await ok(await app.request(`${base()}/containers/${tank3}/contents?at=2026-10-03T00:00:00Z`, { headers: farm.headers }));
    expect(contents.volumeL).toBe(5000);

    const pulled = await ok(await app.request(`${base()}/sync/pull?lastPulledAt=${encodeURIComponent(timestamp)}`, { headers: mobile.headers }));
    const rec = pulled.changes.interventions.updated.find((i: { id: string }) => i.id === harvest);
    const prune = pulled.changes.interventions.updated.find((i: { id: string }) => i.id === pruning);
    expect(JSON.parse(rec.body_json).reception).toMatchObject({ ticketNo: "S-1", massKg: 6500, volumeHl: 50 });
    expect(JSON.parse(rec.body_json).targets[0].plantingIds).toEqual([ids.a1]);
    expect(JSON.parse(prune.body_json)).toMatchObject({ options: ["guyot_double"], vine: { budsPerPlant: 12 } });
  });

  const key = async (grant: unknown) => {
    const res = await app.request(`${base()}/accesses`, { method: "POST", headers: farm.headers, body: JSON.stringify({ name: "Assistant", grant }) });
    expect(res.status, await res.clone().text()).toBe(201);
    return (await res.json()) as { access: { id: string }; key: string };
  };
  const call = async (client: Client, name: string, args: Record<string, unknown> = {}) => (await client.callTool({ name, arguments: args })) as ToolOut;

  it("assistant : plantations, réceptions et chai en lecture, selon les modules", async () => {
    const c = await connect({ "x-api-key": (await key({ modules: { parcels: "read", stocks: "read" }, activities: "all" })).key });
    const names = (await c.listTools()).tools.map((t) => t.name);
    expect(names).toEqual(expect.arrayContaining(["plantations", "receptions", "chai"]));

    const p = await call(c, "plantations");
    expect(p.isError, p.content[0]!.text).toBeFalsy();
    expect(p.content[0]!.text).toMatch(/^2 plantations en place, 1,6 ha au total\. Cépages : UGNI BLANC B 1,6 ha\. 1 plantation n.est rattachée à aucune parcelle/);
    expect((p.structuredContent!.plantations as { parcelle: string }[]).map((x) => x.parcelle)).toEqual(["Chez Fictif", null]);

    const r = await call(c, "receptions", { campagne: 2026 });
    expect(r.content[0]!.text.split("\n")[0]).toBe("Campagne 2026 : 1 réception, 6,5 t de raisin et 50 hl au total.");
    expect((r.structuredContent!.receptions as unknown[])[0]).toMatchObject({ ticket: "S-1", parcelles: ["Chez Fictif"], cuves: [{ cuve: "Cuve 3", volume_hl: 50 }], tav_probable: 9.8 });

    const chai = await call(c, "chai");
    expect(chai.content[0]!.text).toMatch(/^2 contenants, dont 1 non vide : 50 hl en tout\./);
    expect(chai.structuredContent!.contenants).toEqual([{ id: tank3, contenant: "Cuve 3", nature: "cuve", capacite_hl: 500, volume_hl: 50, remplissage: "10 %" }]);

    // Module Stocks fermé : ni réceptions ni chai.
    const parcels = await connect({ "x-api-key": (await key({ modules: { parcels: "read" }, activities: "all" })).key });
    const only = (await parcels.listTools()).tools.map((t) => t.name);
    expect(only).toContain("plantations");
    expect(only).not.toContain("chai");
  });

  it("assistant : vendange et soutirage proposés, acceptés par le responsable ; contenants refusés à un accès limité", async () => {
    const c = await connect({ "x-api-key": (await key({ modules: { parcels: "read", interventions: "write", stocks: "read" }, activities: "all" })).key });
    const v = await call(c, "proposer_intervention", {
      type: "Vendange manuelle",
      parcelles: ["chez fictif"],
      debut: "2026-10-05T08:00",
      fin: "2026-10-05T11:00",
      vendange: { poids_kg: 2600, tav_probable: 10.2, cuves: [{ cuve: "cuve 3", volume_hl: 20 }], ticket: "M-1" },
      message: "Dicté au chai",
    });
    expect(v.isError, v.content[0]!.text).toBeFalsy();
    expect(v.content[0]!.text).toMatch(/^Proposition déposée : Vendange manuelle réalisée le 05\/10\/2026 08:00 sur 1 parcelle \(Chez Fictif\), avec le ticket de réception \(1 cuve\)\./);
    const vid = (v.structuredContent!.proposition as { id: string }).id;
    expect(await lotsOfTicket("M-1")).toBe(0);
    await ok(await app.request(`${base()}/proposals/${vid}/accept`, { method: "POST", headers: farm.headers, body: "{}" }));
    expect(await lotsOfTicket("M-1")).toBe(1);

    // Soutirage de la cuve 3 vers le fût 4 : contenants désignés par leur nom, sans parcelle.
    expect((await call(c, "proposer_intervention", { type: "partial_wine_transfer", debut: "2026-10-20T09:00" })).content[0]!.text).toMatch(/opération de chai : décrivez-la dans « chai »/);
    const t = await call(c, "proposer_intervention", {
      type: "partial_wine_transfer",
      debut: "2026-10-20T09:00",
      chai: { sources: [{ contenant: "Cuve 3", volume_l: 3000 }], destinations: [{ contenant: "Fût 4", volume_l: 3000 }] },
    });
    expect(t.isError, t.content[0]!.text).toBeFalsy();
    expect(t.content[0]!.text).toMatch(/sur 2 contenants \(Cuve 3, Fût 4\)\. Elle attend la validation/);
    const tid = (t.structuredContent!.proposition as { id: string }).id;
    await ok(await app.request(`${base()}/proposals/${tid}/accept`, { method: "POST", headers: farm.headers, body: "{}" }));
    const cask = await ok(await app.request(`${base()}/containers/${tank4}/contents?at=2026-10-21T00:00:00Z`, { headers: farm.headers }));
    expect(cask.volumeL).toBe(3000);

    // Accès limité à l'activité Vigne : les contenants sont hors de son périmètre.
    const scoped = await connect({ "x-api-key": (await key({ modules: { parcels: "read", interventions: "write", stocks: "read" }, activities: [activity] })).key });
    const refused = await call(scoped, "proposer_intervention", {
      type: "partial_wine_transfer",
      debut: "2026-10-21T09:00",
      chai: { sources: [{ contenant: tank3, volume_l: 100 }], destinations: [{ contenant: tank4, volume_l: 100 }] },
    });
    expect(refused.isError).toBe(true);
    expect(refused.content[0]!.text).toMatch(/ne peut pas désigner de contenant/);
  });

  it("API ouverte : réponses de la vigne et du chai conformes à leur schéma", async () => {
    const guest = await addGuest(sql, farm.farmId, { modules: Object.fromEntries(accessModules.map((m) => [m, "read"])), activities: "all" });
    users.push(guest.userId);
    const get = async (path: string) => ok(await app.request(`${base()}${path}`, { headers: guest.headers }));
    const checks: [string, { safeParse: (v: unknown) => { success: boolean; error?: unknown } }][] = [
      ["/vine/plantings", R.vinePlantingsResponse],
      [`/vine/plantings/${ids.a1}/history`, R.vinePlantingsHistoryResponse],
      ["/vine/parcels", R.vineParcelsResponse],
      [`/vine/parcels/${A}/summary`, R.vineParcelsSummaryResponse],
      ["/vine/harvest-summary?campaign=2026", R.vineHarvestSummaryResponse],
      ["/vine/compliance?campaign=2026", R.vineComplianceResponse],
      ["/harvest-receptions?campaign=2026", R.harvestReceptionsResponse],
      ["/cellar/analyses", R.cellarAnalysesResponse],
      ["/cellar/stock", R.cellarStockResponse],
      ["/cellar/distillation?campaign=2026", R.cellarDistillationResponse],
      [`/containers/${tank4}/composition?at=2026-10-21T00:00:00Z`, R.containersCompositionResponse],
    ];
    for (const [path, schema] of checks) {
      const parsed = schema.safeParse(await get(path));
      expect(parsed.success, `${path} : ${JSON.stringify(parsed.error)?.slice(0, 500)}`).toBe(true);
    }
    expect((await get("/harvest-receptions?campaign=2026")).items.map((r: { ticketNo: string }) => r.ticketNo)).toEqual(["S-1", "M-1"]);
    // Réglages viticoles : toujours fermés.
    expect((await app.request(`${base()}/farm/settings/vine`, { headers: guest.headers })).status).toBe(404);
  });
});
