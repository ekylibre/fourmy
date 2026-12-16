import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { createApp } from "../src/app.js";
import { setupFarm, teardown } from "./helpers.js";

/**
 * Bâtiments et lieux (issue #230), contre la vraie base (RLS, audit).
 * BA1 : lieu daté d'un contenant, repli retrouvé par son rôle.
 */
const url = process.env.DATABASE_URL;
const app = createApp();
let farmId = "";
let userId = "";
let headers: Record<string, string> = {};
let base = "";
const oldCellar = crypto.randomUUID();
const newCellar = crypto.randomUUID();
const tank = crypto.randomUUID();
const parcelId = crypto.randomUUID();
const phytoId = crypto.randomUUID();

describe.skipIf(!url)("bâtiments et lieux (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });

  beforeAll(async () => {
    ({ farmId, userId, headers } = await setupFarm(sql, "Ferme test bâtiments"));
    base = `/api/v1/farms/${farmId}`;
    for (const [id, name] of [[oldCellar, "Vieux chai"], [newCellar, "Chai"]] as const) {
      await sql`INSERT INTO places (id, farm_id, name) VALUES (${id}, ${farmId}, ${name})`;
      await sql`INSERT INTO place_versions (id, place_id, kind, source, valid)
                VALUES (${crypto.randomUUID()}, ${id}, 'building', 'manual', tstzrange('2020-01-01', NULL))`;
    }
    // Cuve mise en service au vieux chai, déménagée au chai le 01/06/2026.
    await sql`INSERT INTO containers (id, farm_id, place_id, name) VALUES (${tank}, ${farmId}, ${oldCellar}, 'Cuve 12')`;
    await sql`INSERT INTO container_versions (id, container_id, kind, capacity_l, placement, valid)
              VALUES (${crypto.randomUUID()}, ${tank}, 'tank', 5000, 'auto', tstzrange('2020-01-01', '2026-06-01'))`;
    await sql`INSERT INTO container_versions (id, container_id, place_id, kind, capacity_l, placement, valid)
              VALUES (${crypto.randomUUID()}, ${tank}, ${newCellar}, 'tank', 5000, 'auto', tstzrange('2026-06-01', NULL))`;
  });
  afterAll(async () => {
    await teardown(sql, farmId, [userId]);
    await sql.end();
  });

  const get = async (path: string) => (await app.request(`${base}${path}`, { headers })).json();

  it("une version insérée sans lieu prend le lieu de mise en service", async () => {
    const rows = await sql`SELECT place_id FROM container_versions WHERE container_id = ${tank} ORDER BY lower(valid)`;
    expect(rows.map((r) => r.place_id)).toEqual([oldCellar, newCellar]);
  });

  it("le lieu d'une cuve se lit à la date : vieux chai avant le déménagement, chai après", async () => {
    const before = await get(`/containers?at=2026-03-01T00:00:00Z`);
    expect(before.items).toEqual([expect.objectContaining({ id: tank, placeId: oldCellar })]);
    const after = await get(`/containers?at=2026-07-01T00:00:00Z`);
    expect(after.items).toEqual([expect.objectContaining({ id: tank, placeId: newCellar })]);
    const snapshot = await get(`/snapshot?at=2026-03-01T00:00:00Z`);
    expect(snapshot.containers).toEqual([expect.objectContaining({ id: tank, placeId: oldCellar })]);
  });

  it("les lieux rendent parent, origine IGN, rôle et retrait", async () => {
    const places = await get(`/places?at=2026-07-01T00:00:00Z`);
    expect(places.items).toHaveLength(2);
    expect(places.items[0]).toMatchObject({ name: "Chai", role: null, retiredOn: null, version: { kind: "building", parentId: null, ignId: null } });
  });

  it("le repli est retrouvé par son rôle, même renommé : pas de second « Stock non localisé »", async () => {
    const fallback = crypto.randomUUID();
    await sql`INSERT INTO places (id, farm_id, name, role) VALUES (${fallback}, ${farmId}, 'Stock à ranger', 'fallback')`;
    await sql`INSERT INTO place_versions (id, place_id, kind, source, valid)
              VALUES (${crypto.randomUUID()}, ${fallback}, 'storage', 'manual', tstzrange('1900-01-01', NULL))`;
    await sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${parcelId}, ${farmId}, 'Les Vignes')`;
    await sql`INSERT INTO land_parcel_versions (id, land_parcel_id, shape, area_m2, valid)
      VALUES (${crypto.randomUUID()}, ${parcelId},
              ST_GeomFromText('MULTIPOLYGON(((0.5 44.8,0.5013 44.8,0.5013 44.8009,0.5 44.8009,0.5 44.8)))', 4326),
              10000, tstzrange('2026-01-01', NULL))`;
    await sql`INSERT INTO campaigns (id, farm_id, year, starts_on, stops_on) VALUES (${crypto.randomUUID()}, ${farmId}, 2026, '2026-01-01', '2026-12-31')`;
    // Intrant sans aucun stock : la sortie va au lieu de repli.
    await sql`INSERT INTO articles (id, farm_id, name, kind, unit, amm) VALUES (${phytoId}, ${farmId}, 'Fongicide Y', 'phyto', 'liter', '9100002')`;

    const id = crypto.randomUUID();
    const post = (path: string, body: unknown) => app.request(`${base}${path}`, { method: "POST", headers, body: JSON.stringify(body) });
    expect((await post("/interventions", { id, procedure: "spraying" })).status).toBe(201);
    const res = await post(`/interventions/${id}/complete`, {
      periods: [{ startedAt: "2026-06-10T08:00:00Z", stoppedAt: "2026-06-10T09:00:00Z" }],
      targets: [{ kind: "land_parcel", id: parcelId }],
      inputs: [{ articleId: phytoId, quantity: 1, per: "hectare" }],
      purposes: ["fungicide"],
    });
    expect(res.status).toBe(200);
    expect((await res.json()).movements[0]).toMatchObject({ placeId: fallback, quantity: -1 });
    const named = await sql`SELECT count(*)::int AS n FROM places WHERE farm_id = ${farmId} AND name = 'Stock non localisé'`;
    expect(named[0]?.n).toBe(0);
  });
});
