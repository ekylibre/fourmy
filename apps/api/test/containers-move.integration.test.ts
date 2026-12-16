import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { createApp } from "../src/app.js";
import { addMember, setupFarm, teardown } from "./helpers.js";

/**
 * Déplacer un contenant (issue #230, lot BA4, D8), contre la vraie base :
 * lieu à deux dates (liste, instantané, plan 3D), contenu inchangé,
 * synchronisation à jour, audit et événement, refus.
 */
const url = process.env.DATABASE_URL;
const app = createApp();

/** Carré d'environ 20 m de côté autour d'un point (bâtiment inventé). */
const square = (lon: number, lat: number) => ({
  type: "Polygon",
  coordinates: [[[lon, lat], [lon + 0.00026, lat], [lon + 0.00026, lat + 0.00018], [lon, lat + 0.00018], [lon, lat]]],
});

describe.skipIf(!url)("déplacer un contenant (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let farmId = "";
  let headers: Record<string, string> = {};
  let worker: Record<string, string> = {};
  let users: string[] = [];
  const oldCellar = crypto.randomUUID();
  const newCellar = crypto.randomUUID();
  const retired = crypto.randomUUID();
  const fallback = crypto.randomUUID();
  const article = crypto.randomUUID();
  const lot = crypto.randomUUID();
  let tank = "";

  beforeAll(async () => {
    const owner = await setupFarm(sql, "Ferme test déplacement");
    farmId = owner.farmId;
    headers = owner.headers;
    const w = await addMember(sql, farmId, "worker");
    worker = w.headers;
    users = [owner.userId, w.userId];
    const places: [string, string, string | null, string | null][] = [
      [oldCellar, "Vieux chai", null, null],
      [newCellar, "Chai neuf", null, null],
      [retired, "Hangar démoli", null, "2025-01-01"],
      [fallback, "Stock non localisé", "fallback", null],
    ];
    for (const [id, name, role, retiredOn] of places) {
      await sql`INSERT INTO places (id, farm_id, name, role, retired_on) VALUES (${id}, ${farmId}, ${name}, ${role}, ${retiredOn})`;
      await sql`INSERT INTO place_versions (id, place_id, kind, source, footprint, height_m, valid)
                VALUES (${crypto.randomUUID()}, ${id}, ${role ? "storage" : "building"}, 'manual',
                        ${id === oldCellar || id === newCellar ? sql`ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(square(id === oldCellar ? 0.5 : 0.501, 44.8))}), 4326)` : null},
                        8, tstzrange('2020-01-01', ${retiredOn}))`;
    }
    await sql`INSERT INTO articles (id, farm_id, name, kind, unit) VALUES (${article}, ${farmId}, 'Vin rouge', 'wine', 'liter')`;
    await sql`INSERT INTO lots (id, farm_id, article_id, code) VALUES (${lot}, ${farmId}, ${article}, 'VR-2025')`;
  });
  afterAll(async () => {
    await sql`DELETE FROM stock_movements WHERE farm_id = ${farmId}`;
    await teardown(sql, farmId, users);
    await sql.end();
  });

  const send = (method: string, path: string, body?: unknown, h = headers) =>
    app.request(`/api/v1/farms/${farmId}${path}`, { method, headers: h, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const ok = async (res: Response, status = 200) => {
    expect(res.status, await res.clone().text()).toBe(status);
    return res.json();
  };
  const move = (placeId: string, on: string, h = headers) => send("POST", `/containers/${tank}/move`, { placeId, on }, h);

  it("B8 : la cuve passe au chai neuf le 01/06/2026 ; son lieu se lit à la date", async () => {
    tank = (await ok(await send("POST", "/containers", { placeId: oldCellar, name: "Cuve 7", kind: "tank", capacityL: 3000, since: "2024-01-01" }), 201)).id;
    await sql`INSERT INTO stock_movements (id, farm_id, lot_id, container_id, quantity, unit, occurred_at, cause)
              VALUES (${crypto.randomUUID()}, ${farmId}, ${lot}, ${tank}, 1200, 'liter', '2025-10-01', 'adjustment')`;
    // Placée à la main dans le vieux chai.
    await ok(await send("PATCH", `/containers/${tank}/placement`, { shape3d: { radius: 0.9, height: 3, x: 1, y: 1, z: 0 } }));
    const syncBefore = new Date().toISOString();

    const moved = await ok(await move(newCellar, "2026-06-01"));
    expect(moved).toMatchObject({ id: tank, placeId: newCellar, version: { shape3d: null, placement: "auto", capacityL: 3000 } });
    expect(moved.version.valid.lower.slice(0, 10)).toBe("2026-06-01");

    const list = async (at: string) => (await ok(await send("GET", `/containers?at=${at}`))).items;
    expect(await list("2026-03-01T12:00:00Z")).toEqual([expect.objectContaining({ id: tank, placeId: oldCellar, volumeL: 1200 })]);
    expect(await list("2026-07-01T12:00:00Z")).toEqual([expect.objectContaining({ id: tank, placeId: newCellar, volumeL: 1200 })]);
    const snap = await ok(await send("GET", "/snapshot?at=2026-07-01T12:00:00Z"));
    expect(snap.containers).toEqual([expect.objectContaining({ id: tank, placeId: newCellar })]);

    // Plan 3D : placée à la main avant, en placement automatique dans le chai neuf après.
    const plan = async (at: string) => (await ok(await send("GET", `/plan3d?at=${at}`))).tanks;
    expect(await plan("2026-03-01T12:00:00Z")).toEqual([expect.objectContaining({ id: tank, placeId: oldCellar, placement: "manual" })]);
    expect(await plan("2026-07-01T12:00:00Z")).toEqual([expect.objectContaining({ id: tank, placeId: newCellar, placement: "auto" })]);

    // Contenu inchangé : les mouvements suivent la cuve.
    const contents = await ok(await send("GET", `/containers/${tank}/contents?at=2026-07-01T12:00:00Z`));
    expect(contents.volumeL).toBe(1200);

    // Le mobile voit la cuve changée.
    const [c] = await sql`SELECT updated_at FROM containers WHERE id = ${tank}`;
    expect(new Date(c!.updated_at).getTime()).toBeGreaterThanOrEqual(new Date(syncBefore).getTime());

    const [a] = await sql`SELECT diff FROM audit_log WHERE farm_id = ${farmId} AND entity_id = ${tank} AND action = 'moved'`;
    expect(a?.diff).toEqual({ from: oldCellar, to: newCellar, on: "2026-06-01" });
    const [e] = await sql`SELECT payload FROM outbox_events WHERE farm_id = ${farmId} AND type = 'container.moved'`;
    expect(e?.payload.data).toMatchObject({ containerId: tank, fromPlaceId: oldCellar, toPlaceId: newCellar, on: "2026-06-01" });
  });

  it("refus : avant la version en cours, même lieu, lieu retiré, repli, salarié, cuve inconnue", async () => {
    expect((await move(oldCellar, "2026-05-01")).status).toBe(400); // une version commence après
    expect((await move(oldCellar, "2026-06-01")).status).toBe(400); // même jour que la version en cours
    expect((await move(newCellar, "2026-09-01")).status).toBe(400); // déjà là
    expect((await move(retired, "2026-09-01")).status).toBe(400);
    expect((await move(fallback, "2026-09-01")).status).toBe(400);
    expect((await move(oldCellar, "2026-09-01", worker)).status).toBe(403);
    expect((await send("POST", `/containers/${crypto.randomUUID()}/move`, { placeId: oldCellar, on: "2026-09-01" })).status).toBe(404);
    expect((await send("POST", `/containers/${tank}/move`, { placeId: oldCellar })).status).toBe(400);
    const versions = await sql`SELECT place_id FROM container_versions WHERE container_id = ${tank} ORDER BY lower(valid)`;
    expect(versions.map((v) => v.place_id)).toEqual([oldCellar, newCellar]);
  });

  it("changer le bâtiment par la modification corrige la version en cours, tracé « corrected »", async () => {
    await ok(await send("PATCH", `/containers/${tank}`, { placeId: oldCellar }));
    const versions = await sql`SELECT place_id FROM container_versions WHERE container_id = ${tank} ORDER BY lower(valid)`;
    expect(versions.map((v) => v.place_id)).toEqual([oldCellar, oldCellar]);
    const [a] = await sql`SELECT diff FROM audit_log WHERE farm_id = ${farmId} AND entity_id = ${tank} AND action = 'corrected'`;
    expect(a?.diff).toMatchObject({ before: { placeId: newCellar }, after: { placeId: oldCellar } });
    // Le lieu de mise en service ne bouge pas : la cuve a deux versions.
    const [c] = await sql`SELECT place_id FROM containers WHERE id = ${tank}`;
    expect(c!.place_id).toBe(oldCellar);
  });
});
