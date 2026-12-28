import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { createApp } from "../src/app.js";
import { addMember, setupFarm, teardown } from "./helpers.js";
import { ignStoreDeps } from "../src/ign/store.js";

/**
 * Bâtiments et lieux (issue #230), contre la vraie base (RLS, audit).
 * BA1 : lieu daté d'un contenant, repli retrouvé par son rôle.
 * BA2 : identification IGN au clic (faux IGN), création, renommage, versions,
 * suppression, droits.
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

/* ------------------------------------------------------------------ */
/* BA2 : API des lieux                                                 */
/* ------------------------------------------------------------------ */

// Un coin isolé (Indre) pour ne pas croiser d'autres tests dans ign_tiles, table commune.
const LON = 2.1;
const LAT = 46.8;
const DLON = 0.00013; // ~10 m
const DLAT = 0.00009; // ~10 m
const square = (lon: number, lat: number) => ({
  type: "Polygon" as const,
  coordinates: [[[lon - DLON, lat - DLAT], [lon + DLON, lat - DLAT], [lon + DLON, lat + DLAT], [lon - DLON, lat + DLAT], [lon - DLON, lat - DLAT]]],
});
/** La BD TOPO livre des contours en 3D (altitude en 3e coordonnée). */
const square3d = (lon: number, lat: number) => ({
  type: "Polygon" as const,
  coordinates: square(lon, lat).coordinates.map((r) => r.map(([x, y]) => [x, y, 152.3])),
});
let ignMode: "ok" | "down" = "ok";
const fakeIgn: typeof fetch = async () => {
  if (ignMode === "down") return new Response("<ServiceException/>", { status: 503, headers: { "content-type": "text/xml" } });
  return Response.json({
    features: [{ geometry: square3d(LON, LAT), properties: { cleabs: "BATIMENT_CHAI", hauteur: 7.5, altitude_minimale_sol: 150, identifiants_rnb: null } }],
  });
};

describe.skipIf(!url)("API des lieux (intégration, faux IGN)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  const realFetch = ignStoreDeps.fetch;
  const startedAt = new Date();
  let farm = "";
  let owner = { userId: "", headers: {} as Record<string, string> };
  let worker = { userId: "", headers: {} as Record<string, string> };
  let b = "";
  let chaiId = "";

  beforeAll(async () => {
    ignStoreDeps.fetch = fakeIgn;
    const o = await setupFarm(sql, "Ferme test lieux API");
    farm = o.farmId;
    owner = { userId: o.userId, headers: o.headers };
    worker = await addMember(sql, farm, "worker");
    b = `/api/v1/farms/${farm}`;
  });
  afterAll(async () => {
    ignStoreDeps.fetch = realFetch;
    await sql`DELETE FROM ign_tiles WHERE layer = 'buildings' AND fetched_at >= ${startedAt}`;
    await teardown(sql, farm, [owner.userId, worker.userId]);
    await sql.end();
  });

  const call = (method: string, path: string, body?: unknown, h = owner.headers) =>
    app.request(`${b}${path}`, { method, headers: h, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

  it("B1 : un clic propose le bâtiment IGN, on le crée, puis une cuve dedans", async () => {
    const found = await (await call("GET", `/places/identify?lat=${LAT}&lon=${LON + DLON / 2}`)).json();
    expect(found.ignUnavailable).toBe(false);
    expect(found.places).toEqual([]);
    expect(found.ign).toHaveLength(1);
    expect(found.ign[0]).toMatchObject({ ignId: "BATIMENT_CHAI", heightM: 7.5, knownPlaceId: null, partial: false });
    expect(found.ign[0].areaM2).toBeGreaterThan(300);
    // Contour ramené en 2D : le formulaire le renvoie tel quel à la création.
    expect(found.ign[0].footprint.coordinates[0].every((pt: number[]) => pt.length === 2)).toBe(true);

    const res = await call("POST", "/places", {
      name: "Chai", kind: "building", since: "2026-01-01",
      footprint: found.ign[0].footprint, heightM: found.ign[0].heightM, ignId: found.ign[0].ignId,
    });
    expect(res.status).toBe(201);
    const chai = await res.json();
    chaiId = chai.id;
    expect(chai).toMatchObject({ name: "Chai", version: { kind: "building", source: "ign", ignId: "BATIMENT_CHAI", heightM: 7.5 } });

    // Le bâtiment IGN est désormais signalé « déjà dans Fourmy », et le clic tombe dans le chai.
    const again = await (await call("GET", `/places/identify?lat=${LAT}&lon=${LON}`)).json();
    expect(again.ign[0].knownPlaceId).toBe(chaiId);
    expect(again.places).toEqual([{ id: chaiId, name: "Chai", kind: "building" }]);

    const tank = await call("POST", "/containers", { placeId: chaiId, name: "Cuve 1", kind: "tank", capacityL: 5000, since: "2026-01-01" });
    expect(tank.status).toBe(201);
    const [audit] = await sql`SELECT action FROM audit_log WHERE farm_id = ${farm} AND entity = 'places' AND entity_id = ${chaiId}`;
    expect(audit?.action).toBe("created");
  });

  it("B2 : IGN injoignable, on dessine le contour ; un bâtiment sans contour est refusé", async () => {
    ignMode = "down";
    try {
      const far = await (await call("GET", `/places/identify?lat=${LAT + 0.05}&lon=${LON + 0.05}`)).json();
      expect(far).toMatchObject({ ign: [], ignUnavailable: true });
    } finally {
      ignMode = "ok";
    }
    const none = await call("POST", "/places", { name: "Hangar", kind: "building" });
    expect(none.status).toBe(400);
    const drawn = await call("POST", "/places", { name: "Hangar", kind: "building", footprint: square(LON + 0.001, LAT) });
    expect(drawn.status).toBe(201);
    expect((await drawn.json()).version).toMatchObject({ source: "manual", ignId: null });
  });

  it("B3, B4 : un local dans un bâtiment, un lieu de stockage avec ou sans bâtiment", async () => {
    expect((await call("POST", "/places", { name: "Barriques", kind: "room" })).status).toBe(400);
    const room = await call("POST", "/places", { name: "Chai à barriques", kind: "room", parentId: chaiId, since: "2026-02-01" });
    expect(room.status).toBe(201);
    const roomId = (await room.json()).id;
    // Un local ne contient pas d'autre local.
    expect((await call("POST", "/places", { name: "Placard", kind: "storage", parentId: roomId })).status).toBe(400);
    expect((await call("POST", "/places", { name: "Aire de stockage", kind: "storage" })).status).toBe(201);
    const summary = await (await call("GET", `/places/${chaiId}/summary?at=2026-03-01T00:00:00Z`)).json();
    expect(summary.children).toEqual([{ id: roomId, name: "Chai à barriques", kind: "room" }]);
    expect(summary.containers).toEqual([expect.objectContaining({ name: "Cuve 1", volumeL: 0, capacityL: 5000 })]);
    expect(summary.deletable).toBe(false);
  });

  it("B5 : renommer change le nom partout, historique compris", async () => {
    const res = await call("PATCH", `/places/${chaiId}`, { name: "Cuverie inox" });
    expect(res.status).toBe(200);
    const past = await (await call("GET", "/places?at=2026-01-15T00:00:00Z")).json();
    expect(past.items.map((p: { name: string }) => p.name)).toContain("Cuverie inox");
  });

  it("B6 : nouvelle version datée du contour ; l'ancien reste avant la date", async () => {
    const bigger = square(LON, LAT);
    bigger.coordinates[0]![1]![0] += DLON;
    bigger.coordinates[0]![2]![0] += DLON;
    const res = await call("POST", `/places/${chaiId}/versions`, { on: "2027-01-01", footprint: bigger, heightM: 8 });
    expect(res.status).toBe(200);
    expect((await res.json()).version).toMatchObject({ source: "manual", ignId: null, heightM: 8 });
    const before = await (await call("GET", "/places?at=2026-12-01T00:00:00Z")).json();
    expect(before.items.find((p: { id: string }) => p.id === chaiId).version).toMatchObject({ source: "ign", heightM: 7.5 });
    // Une date antérieure à la version en cours est refusée.
    expect((await call("POST", `/places/${chaiId}/versions`, { on: "2026-06-01", heightM: 9 })).status).toBe(400);
    // Le premier jour de la version en cours : correction en place.
    expect((await call("POST", `/places/${chaiId}/versions`, { on: "2027-01-01", heightM: 8.5 })).status).toBe(200);
    const versions = await sql`SELECT count(*)::int AS n FROM place_versions WHERE place_id = ${chaiId}`;
    expect(versions[0]?.n).toBe(2);
  });

  it("B9 : supprimer un lieu jamais cité ; refusé (409) pour un lieu cité", async () => {
    const extra = await (await call("POST", "/places", { name: "Chai", kind: "storage" })).json();
    expect((await call("DELETE", `/places/${extra.id}`)).status).toBe(204);
    expect((await sql`SELECT 1 FROM places WHERE id = ${extra.id}`).length).toBe(0);
    expect((await call("DELETE", `/places/${chaiId}`)).status).toBe(409);
  });

  it("B10 : un salarié lit mais n'écrit pas", async () => {
    expect((await call("GET", `/places/${chaiId}/summary`, undefined, worker.headers)).status).toBe(200);
    expect((await call("POST", "/places", { name: "X", kind: "storage" }, worker.headers)).status).toBe(403);
    expect((await call("PATCH", `/places/${chaiId}`, { name: "X" }, worker.headers)).status).toBe(403);
    expect((await call("DELETE", `/places/${chaiId}`, undefined, worker.headers)).status).toBe(403);
  });
});
