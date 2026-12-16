import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { createApp } from "../src/app.js";
import { addMember, setupFarm, teardown } from "./helpers.js";

/**
 * Retirer un lieu à une date (issue #230, lot BA5, D7), contre la vraie base :
 * aperçu, retrait en une transaction (cuves déplacées, stock transféré, local
 * rattaché ailleurs), lecture avant et après la date, bloqueurs, aperçu périmé.
 * Données inventées.
 */
const url = process.env.DATABASE_URL;
const app = createApp();

const square = (lon: number, lat: number) =>
  JSON.stringify({ type: "Polygon", coordinates: [[[lon, lat], [lon + 0.0003, lat], [lon + 0.0003, lat + 0.0002], [lon, lat + 0.0002], [lon, lat]]] });

describe.skipIf(!url)("retirer un lieu (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let farmId = "";
  let headers: Record<string, string> = {};
  let worker: Record<string, string> = {};
  let users: string[] = [];
  const oldCellar = crypto.randomUUID();
  const newCellar = crypto.randomUUID();
  const farCellar = crypto.randomUUID();
  const cave = crypto.randomUUID();
  const shed = crypto.randomUUID();
  const fallback = crypto.randomUUID();
  const article = crypto.randomUUID();
  const wine = crypto.randomUUID();
  const product = crypto.randomUUID();
  const tankA = crypto.randomUUID();
  const tankB = crypto.randomUUID();
  const extra = crypto.randomUUID();

  const place = async (id: string, name: string, kind: string, footprint: string | null, parent: string | null = null, role: string | null = null) => {
    await sql`INSERT INTO places (id, farm_id, name, role) VALUES (${id}, ${farmId}, ${name}, ${role})`;
    await sql`INSERT INTO place_versions (id, place_id, kind, source, footprint, parent_id, valid)
              VALUES (${crypto.randomUUID()}, ${id}, ${kind}, 'manual',
                      ${footprint ? sql`ST_SetSRID(ST_GeomFromGeoJSON(${footprint}), 4326)` : null}, ${parent}, tstzrange('2020-01-01', NULL))`;
  };
  const tank = async (id: string, name: string, at: string, litres: number) => {
    await sql`INSERT INTO containers (id, farm_id, place_id, name) VALUES (${id}, ${farmId}, ${at}, ${name})`;
    await sql`INSERT INTO container_versions (id, container_id, place_id, kind, capacity_l, placement, valid)
              VALUES (${crypto.randomUUID()}, ${id}, ${at}, 'tank', 5000, 'auto', tstzrange('2020-01-01', NULL))`;
    await sql`INSERT INTO stock_movements (id, farm_id, lot_id, container_id, quantity, unit, occurred_at, cause)
              VALUES (${crypto.randomUUID()}, ${farmId}, ${wine}, ${id}, ${litres}, 'liter', '2025-10-01', 'adjustment')`;
  };

  beforeAll(async () => {
    const owner = await setupFarm(sql, "Ferme test retrait");
    farmId = owner.farmId;
    headers = owner.headers;
    const w = await addMember(sql, farmId, "worker");
    worker = w.headers;
    users = [owner.userId, w.userId];
    await place(oldCellar, "Vieux chai", "building", square(0.5, 44.8));
    await place(newCellar, "Chai neuf", "building", square(0.501, 44.8));
    await place(farCellar, "Chai lointain", "building", square(0.6, 44.9));
    await place(cave, "Cave à barriques", "room", null, oldCellar);
    await place(shed, "Hangar", "building", square(0.502, 44.8));
    await place(fallback, "Stock non localisé", "storage", null, null, "fallback");
    await sql`INSERT INTO articles (id, farm_id, name, kind, unit) VALUES (${article}, ${farmId}, 'Vin blanc', 'wine', 'liter')`;
    await sql`INSERT INTO lots (id, farm_id, article_id, code) VALUES (${wine}, ${farmId}, ${article}, 'VB-2025'), (${product}, ${farmId}, ${article}, 'SO2')`;
    await tank(tankA, "Cuve A", oldCellar, 1000);
    await tank(tankB, "Cuve B", oldCellar, 800);
    // 200 l de produit rangés au vieux chai, hors cuve.
    await sql`INSERT INTO stock_movements (id, farm_id, lot_id, place_id, quantity, unit, occurred_at, cause)
              VALUES (${crypto.randomUUID()}, ${farmId}, ${product}, ${oldCellar}, 200, 'liter', '2025-11-01', 'purchase')`;
  });
  afterAll(async () => {
    await sql`DELETE FROM stock_movements WHERE farm_id = ${farmId}`;
    await sql`DELETE FROM interventions WHERE farm_id = ${farmId}`;
    await teardown(sql, farmId, users);
    await sql.end();
  });

  const send = (method: string, path: string, body?: unknown, h = headers) =>
    app.request(`/api/v1/farms/${farmId}${path}`, { method, headers: h, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const ok = async (res: Response, status = 200) => {
    expect(res.status, await res.clone().text()).toBe(status);
    return res.json();
  };
  const preview = (id: string, on: string, h = headers) => send("GET", `/places/${id}/retire-preview?on=${on}`, undefined, h);

  it("B7 : aperçu au 01/01/2026 : deux cuves, 200 l de produit, un local ; suggestions vers le chai le plus proche", async () => {
    const p = await ok(await preview(oldCellar, "2026-01-01", worker));
    expect(p.blockers).toEqual([]);
    expect(p.containers).toEqual([
      { id: tankA, name: "Cuve A", volumeL: 1000, suggestedPlaceId: newCellar },
      { id: tankB, name: "Cuve B", volumeL: 800, suggestedPlaceId: newCellar },
    ]);
    expect(p.stock).toEqual([expect.objectContaining({ lotId: product, quantity: 200, unit: "liter" })]);
    expect(p.suggestedStockPlaceId).toBe(newCellar);
    expect(p.children).toEqual([{ id: cave, name: "Cave à barriques", kind: "room", suggestedParentId: newCellar }]);
  });

  it("une cuve pleine ne se réforme pas : rien n'est fait", async () => {
    const res = await send("POST", `/places/${oldCellar}/retire`, {
      on: "2026-01-01",
      containers: [{ id: tankA, to: { placeId: newCellar } }, { id: tankB, to: { retire: true } }],
      stock: { placeId: newCellar },
      children: [{ id: cave, to: { parentId: newCellar } }],
    });
    expect(res.status).toBe(409);
    const versions = await sql`SELECT count(*)::int AS n FROM container_versions WHERE container_id = ${tankA}`;
    expect(versions[0]!.n).toBe(1);
    const [p] = await sql`SELECT retired_on FROM places WHERE id = ${oldCellar}`;
    expect(p!.retired_on).toBeNull();
  });

  it("aperçu périmé : une cuve apparue depuis l'aperçu donne 409 et le nouvel aperçu", async () => {
    await tank(extra, "Cuve C", oldCellar, 0);
    const res = await send("POST", `/places/${oldCellar}/retire`, {
      on: "2026-01-01",
      containers: [{ id: tankA, to: { placeId: newCellar } }, { id: tankB, to: { placeId: newCellar } }],
      stock: { placeId: newCellar },
      children: [{ id: cave, to: { parentId: newCellar } }],
    });
    expect(res.status).toBe(409);
    const body = await res.json();
    expect(body.preview.containers.map((c: { name: string }) => c.name)).toEqual(["Cuve A", "Cuve B", "Cuve C"]);
    // La cuve vide se réforme avec le retrait.
    await sql`DELETE FROM stock_movements WHERE container_id = ${extra}`;
  });

  it("B7 : retrait ; cuves, stock et local avant et après la date ; salarié refusé", async () => {
    const body = {
      on: "2026-01-01",
      containers: [{ id: tankA, to: { placeId: newCellar } }, { id: tankB, to: { placeId: farCellar } }, { id: extra, to: { retire: true } }],
      stock: { placeId: newCellar },
      children: [{ id: cave, to: { parentId: newCellar } }],
    };
    expect((await send("POST", `/places/${oldCellar}/retire`, body, worker)).status).toBe(403);
    const r = await ok(await send("POST", `/places/${oldCellar}/retire`, body));
    expect(r).toEqual({ moved: 2, retired: 1, transferred: 1, children: 1 });

    const containers = async (at: string) => (await ok(await send("GET", `/containers?at=${at}`))).items as { name: string; placeId: string; volumeL: number }[];
    expect((await containers("2025-12-30T12:00:00Z")).map((c) => [c.name, c.placeId, c.volumeL])).toEqual([
      ["Cuve A", oldCellar, 1000],
      ["Cuve B", oldCellar, 800],
      ["Cuve C", oldCellar, 0],
    ]);
    expect((await containers("2026-01-02T12:00:00Z")).map((c) => [c.name, c.placeId, c.volumeL])).toEqual([
      ["Cuve A", newCellar, 1000],
      ["Cuve B", farCellar, 800],
    ]);

    const before = await ok(await send("GET", `/places/${oldCellar}/summary?at=2025-12-30T12:00:00Z`));
    expect(before.stock).toEqual([expect.objectContaining({ lotId: product, quantity: 200 })]);
    const after = await ok(await send("GET", `/places/${newCellar}/summary?at=2026-01-02T12:00:00Z`));
    expect(after.stock).toEqual([expect.objectContaining({ lotId: product, quantity: 200 })]);
    expect(after.children).toEqual([expect.objectContaining({ id: cave })]);
    const transfers = await sql`SELECT quantity::float8 AS q FROM stock_movements WHERE farm_id = ${farmId} AND cause = 'transfer' ORDER BY quantity`;
    expect(transfers.map((t) => t.q)).toEqual([-200, 200]);

    const placesAt = async (at: string) => ((await ok(await send("GET", `/places?at=${at}`))).items as { id: string; version: { parentId: string | null } }[]);
    expect((await placesAt("2025-12-30T12:00:00Z")).find((p) => p.id === oldCellar)).toBeTruthy();
    expect((await placesAt("2025-12-30T12:00:00Z")).find((p) => p.id === cave)!.version.parentId).toBe(oldCellar);
    expect((await placesAt("2026-01-02T12:00:00Z")).find((p) => p.id === oldCellar)).toBeUndefined();
    const [p] = await sql`SELECT retired_on::text AS d FROM places WHERE id = ${oldCellar}`;
    expect(p!.d).toBe("2026-01-01");
    const [a] = await sql`SELECT diff FROM audit_log WHERE farm_id = ${farmId} AND entity_id = ${oldCellar} AND action = 'retired'`;
    expect(a?.diff).toMatchObject({ on: "2026-01-01", moved: 2 });

    // Un lieu retiré ne se retire pas deux fois.
    expect((await preview(oldCellar, "2026-02-01")).status).toBe(409);
  });

  it("bloqueurs : mouvement ou intervention après la date, version plus récente, lieu de repli", async () => {
    const day = "2026-03-01";
    await sql`INSERT INTO stock_movements (id, farm_id, lot_id, place_id, quantity, unit, occurred_at, cause)
              VALUES (${crypto.randomUUID()}, ${farmId}, ${product}, ${shed}, 5, 'liter', '2026-04-01', 'purchase')`;
    const intervention = crypto.randomUUID();
    await sql`INSERT INTO interventions (id, farm_id, procedure, status, origin, started_at) VALUES (${intervention}, ${farmId}, 'cleaning', 'planned', 'web', '2026-05-01')`;
    await sql`INSERT INTO intervention_parameters (id, intervention_id, role, ref_type, ref_id) VALUES (${crypto.randomUUID()}, ${intervention}, 'target', 'place', ${shed})`;
    const kinds = async (id: string, on: string) => ((await ok(await preview(id, on))).blockers as { kind: string }[]).map((b) => b.kind);
    expect(await kinds(shed, day)).toEqual(["later_movement", "later_intervention"]);
    expect(await kinds(newCellar, "2025-06-01")).toContain("later_version"); // Cuve A et la cave y arrivent le 01/01/2026
    expect(await kinds(fallback, day)).toEqual(["fallback"]);
    const res = await send("POST", `/places/${shed}/retire`, { on: day, containers: [], stock: { placeId: newCellar }, children: [] });
    expect(res.status).toBe(409);
    expect((await res.json()).preview.blockers).toHaveLength(2);
  });
});
