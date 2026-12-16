import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import postgres from "postgres";
import { Client } from "@modelcontextprotocol/sdk/client/index.js";
import { StreamableHTTPClientTransport } from "@modelcontextprotocol/sdk/client/streamableHttp.js";
import { createApp } from "../src/app.js";
import { resetRateLimits } from "../src/external/audit.js";
import { addMember, ensurePhytoReferential, setupFarm, teardown } from "./helpers.js";

/**
 * Caractéristiques du pulvérisateur et volume de bouillie (issue #223, lot CP2),
 * contre la vraie base : réglage par le responsable, largeur résolue de
 * l'avatar, bloc `spraying` de l'intervention (absent : inchangé, null :
 * effacé), réservé aux pulvérisations. Produit E-Phy fictif, données inventées.
 */
const url = process.env.DATABASE_URL;
const app = createApp();

const PRODUCT = 99_000_501; // plage 99_000_5xx propre à ce fichier
const AMM = "9900501";
const parcelId = crypto.randomUUID();
const fongiId = crypto.randomUUID();
const sprayerId = crypto.randomUUID();
const otherId = crypto.randomUUID();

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

describe.skipIf(!url)("Pulvérisation : caractéristiques et volume de bouillie (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let farmId = "";
  let userId = "";
  let workerId = "";
  let headers: Record<string, string> = {};
  let workerHeaders: Record<string, string> = {};
  let base = "";

  beforeAll(async () => {
    ({ farmId, userId, headers } = await setupFarm(sql, "Ferme test bouillie"));
    ({ userId: workerId, headers: workerHeaders } = await addMember(sql, farmId, "worker"));
    base = `/api/v1/farms/${farmId}`;
    await ensurePhytoReferential(sql);
    await sql`INSERT INTO taxonomy (reference_name, parent, rank, label) VALUES
      ('vitis', 'vitaceae', 'genus', 'Vigne'), ('vitaceae', 'plant', 'family', 'Vitacées'), ('plant', NULL, NULL, 'Plante')
      ON CONFLICT (reference_name) DO NOTHING`;
    await sql`INSERT INTO phyto_products (id, amm, name, other_names, natures, state, started_on)
      VALUES (${PRODUCT}, ${AMM}, 'FONGI BOUILLIE TEST', '{}', '{Fongicide}', 'authorized', '2015-01-01')`;
    await sql`INSERT INTO phyto_usages (id, product_id, phrase, crop_label, species, target_label, dose_quantity, dose_unit_label, state)
      VALUES ('test-bouillie-u1', ${PRODUCT}, 'Vigne*Mildiou', 'Vigne', '{vitis}', 'Mildiou', 2, 'L/ha', 'authorized')`;
    await sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${parcelId}, ${farmId}, 'Vigne des cuves')`;
    await sql`INSERT INTO land_parcel_versions (id, land_parcel_id, shape, area_m2, valid)
      VALUES (${crypto.randomUUID()}, ${parcelId},
              ST_GeomFromText('MULTIPOLYGON(((0.6 44.8,0.6013 44.8,0.6013 44.8009,0.6 44.8009,0.6 44.8)))', 4326), 10287, tstzrange('2024-01-01', NULL))`;
    const campaignId = crypto.randomUUID();
    await sql`INSERT INTO campaigns (id, farm_id, year, starts_on, stops_on) VALUES (${campaignId}, ${farmId}, 2025, '2025-01-01', '2025-12-31')`;
    await sql`INSERT INTO productions (id, farm_id, campaign_id, land_parcel_id, nature, species, cultivation)
      VALUES (${crypto.randomUUID()}, ${farmId}, ${campaignId}, ${parcelId}, 'vine', 'Ugni blanc', 'vitis')`;
    await sql`INSERT INTO articles (id, farm_id, name, kind, unit, amm) VALUES (${fongiId}, ${farmId}, 'Fongi bouillie', 'phyto', 'Litre', ${AMM})`;
    await sql`INSERT INTO equipments (id, farm_id, name, kind, avatar) VALUES
      (${sprayerId}, ${farmId}, 'Pulvé traîné', 'sprayer', ${sql.json({ workingWidthM: 18 })}),
      (${otherId}, ${farmId}, 'Herse', 'trailed_equipment', NULL)`;
  });
  beforeEach(() => resetRateLimits());
  afterAll(async () => {
    await sql`DELETE FROM stock_movements WHERE farm_id = ${farmId}`;
    await sql`DELETE FROM interventions WHERE farm_id = ${farmId}`;
    await teardown(sql, farmId, [userId, workerId].filter(Boolean));
    await sql`DELETE FROM phyto_usages WHERE product_id = ${PRODUCT}`;
    await sql`DELETE FROM phyto_products WHERE id = ${PRODUCT}`;
    await sql.end();
  });

  const send = (method: string, path: string, body?: unknown, h = headers) =>
    app.request(`${base}${path}`, { method, headers: h, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const read = async (id: string) => (await (await send("GET", `/interventions/${id}`)).json()) as { spraying?: unknown; status: string };
  const treatment = (extra: object = {}) => ({
    procedure: "spraying",
    periods: [{ startedAt: "2025-06-10T06:00:00Z", stoppedAt: "2025-06-10T08:00:00Z" }],
    targets: [{ kind: "land_parcel", id: parcelId }],
    inputs: [{ articleId: fongiId, quantity: 2, per: "hectare" }],
    tools: [{ equipmentId: sprayerId }],
    ...extra,
  });

  it("C1 : le responsable enregistre les caractéristiques, tracées ; un salarié est refusé", async () => {
    const body = { driftReductionPct: null, tankL: 1000, volumeLPerHa: 150, speedKmH: 6, efficiencyPct: 70 };
    const res = await send("PUT", `/equipments/${sprayerId}/spraying`, body);
    expect(res.status).toBe(200);
    expect(((await res.json()) as { spraying: unknown }).spraying).toEqual(body);
    const [audit] = await sql`SELECT diff FROM audit_log WHERE entity_id = ${sprayerId} AND action = 'spraying_updated' ORDER BY at DESC LIMIT 1`;
    expect((audit!.diff as { after: unknown }).after).toEqual(body);
    expect((await send("PUT", `/equipments/${sprayerId}/spraying`, body, workerHeaders)).status).toBe(403);
    expect((await send("PUT", `/equipments/${sprayerId}/spraying`, { ...body, tankL: 5 })).status).toBe(400);
  });

  it("la liste des matériels porte les caractéristiques et la largeur résolue de l'avatar", async () => {
    const res = (await (await send("GET", "/equipments", undefined, workerHeaders)).json()) as { items: { id: string; spraying: unknown; workingWidthM: number | null }[] };
    const s = res.items.find((e) => e.id === sprayerId)!;
    expect(s.workingWidthM).toBe(18);
    expect(s.spraying).toMatchObject({ tankL: 1000, volumeLPerHa: 150 });
  });

  it("un bloc vide est effacé", async () => {
    const res = await send("PUT", `/equipments/${otherId}/spraying`, { driftReductionPct: null, tankL: null });
    expect(((await res.json()) as { spraying: unknown }).spraying).toBeNull();
    const [row] = await sql`SELECT spraying FROM equipments WHERE id = ${otherId}`;
    expect(row!.spraying).toBeNull();
  });

  it("C5, F10 : planifiée avec un volume, réalisée sans le champ : le volume reste ; null l'efface", async () => {
    const id = crypto.randomUUID();
    const planned = await send("POST", "/interventions", {
      id,
      procedure: "spraying",
      targets: [{ kind: "land_parcel", id: parcelId }],
      tools: [{ equipmentId: sprayerId }],
      spraying: { volumeLPerHa: 200, split: "equal", sprayerId },
    });
    expect(planned.status).toBe(201);
    expect((await read(id)).spraying).toEqual({ volumeLPerHa: 200, split: "equal", sprayerId });

    const done = await send("POST", `/interventions/${id}/complete`, treatment());
    expect(done.status).toBe(200);
    const after = await read(id);
    expect(after.status).toBe("done");
    expect(after.spraying).toEqual({ volumeLPerHa: 200, split: "equal", sprayerId });

    const cleared = await send("PUT", `/interventions/${id}`, { ...treatment(), spraying: null, reason: "volume inconnu" });
    expect(cleared.status, await cleared.clone().text()).toBe(200);
    expect((await read(id)).spraying).toBeNull();
  });

  it("le salarié saisit le volume (C8) ; un pulvérisateur absent de la saisie est oublié", async () => {
    const id = crypto.randomUUID();
    const res = await send("POST", "/interventions", { id, ...treatment({ spraying: { volumeLPerHa: 150, sprayerId: otherId } }) }, workerHeaders);
    expect(res.status).toBe(201);
    expect((await read(id)).spraying).toEqual({ volumeLPerHa: 150, split: "full", sprayerId: null });
  });

  it("refusé hors pulvérisation, et par la base hors bornes", async () => {
    const res = await send("POST", "/interventions", { procedure: "sowing", targets: [{ kind: "land_parcel", id: parcelId }], spraying: { volumeLPerHa: 150 } });
    expect(res.status).toBe(422);
    expect(await res.text()).toContain("ne concerne que les pulvérisations");
    const [i] = await sql`SELECT id FROM interventions WHERE farm_id = ${farmId} LIMIT 1`;
    await expect(sql`UPDATE interventions SET spraying = '{"volumeLPerHa": 5}'::jsonb WHERE id = ${i!.id}`).rejects.toThrow(/interventions_spraying_check/);
  });

  it("F13 : l'assistant propose un volume de bouillie ; le détail donne le total et les cuves", async () => {
    const res = await send("POST", "/accesses", { name: "Assistant", grant: { modules: { parcels: "read", interventions: "write", stocks: "read", equipments: "read" }, activities: "all" } });
    expect(res.status, await res.clone().text()).toBe(201);
    const c = await connect({ "x-api-key": ((await res.json()) as { key: string }).key });
    const call = async (name: string, args: Record<string, unknown>) => (await c.callTool({ name, arguments: args })) as ToolOut;
    const p = await call("proposer_intervention", {
      type: "spraying",
      parcelles: ["Vigne des cuves"],
      debut: "2025-06-12T08:00",
      intrants: [{ produit: "Fongi bouillie", quantite: 2 }],
      volume_bouillie_l_ha: 180,
    });
    expect(p.isError, p.content[0]!.text).toBeFalsy();
    const pid = (p.structuredContent!.proposition as { id: string }).id;
    const [row] = await sql`SELECT payload FROM external_proposals WHERE id = ${pid}`;
    expect((row!.payload as { spraying: unknown }).spraying).toEqual({ volumeLPerHa: 180, split: "full" });

    // Intervention enregistrée avec 150 l/ha et le pulvérisateur de 1 000 l : 1,03 ha → 154 l, 1 cuve.
    const id = crypto.randomUUID();
    expect((await send("POST", "/interventions", { id, ...treatment({ spraying: { volumeLPerHa: 150 } }) })).status).toBe(201);
    const d = await call("detail_intervention", { id });
    expect(d.isError, d.content[0]!.text).toBeFalsy();
    expect(d.content[0]!.text).toContain("Volume de bouillie : 150 l/ha, 154 l au total, 1 cuve (pleines) de Pulvé traîné.");
    expect(d.structuredContent).toMatchObject({ bouillie: { volume_l_ha: 150, total_l: 154, cuves: 1 } });
  });
});
