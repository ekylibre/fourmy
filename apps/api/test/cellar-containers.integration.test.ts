import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { createApp } from "../src/app.js";
import { addMember, setupFarm, teardown } from "./helpers.js";

/**
 * Chai, lot VI8 : contenants (création, série de fûts, modification,
 * réforme) et contenus en volume et en alcool pur. Données inventées.
 */
const url = process.env.DATABASE_URL;
const app = createApp();

describe.skipIf(!url)("chai : contenants et alcool pur (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let farmId = "";
  let users: string[] = [];
  let headers: Record<string, string> = {};
  let worker: Record<string, string> = {};
  const place = crypto.randomUUID();
  const article = crypto.randomUUID();
  const lotA = crypto.randomUUID();
  const lotB = crypto.randomUUID();

  beforeAll(async () => {
    const owner = await setupFarm(sql, "Ferme test chai");
    farmId = owner.farmId;
    headers = owner.headers;
    const w = await addMember(sql, farmId, "worker");
    worker = w.headers;
    users = [owner.userId, w.userId];
    await sql`INSERT INTO places (id, farm_id, name) VALUES (${place}, ${farmId}, 'Chai de vieillissement')`;
    await sql`INSERT INTO articles (id, farm_id, name, kind, unit) VALUES (${article}, ${farmId}, 'Eau-de-vie', 'spirit', 'liter')`;
    await sql`INSERT INTO lots (id, farm_id, article_id, code) VALUES (${lotA}, ${farmId}, ${article}, 'EDV-A'), (${lotB}, ${farmId}, ${article}, 'EDV-B')`;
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

  let tank = "";
  it("création d'une cuve inox ; numéro unique ; réservé au responsable", async () => {
    const created = await ok(await send("POST", "/containers", { placeId: place, name: "Cuve 1", code: "C1", kind: "tank", capacityL: 5000, material: "stainless", since: "2024-01-01" }), 201);
    tank = created.id;
    expect(created).toMatchObject({ name: "Cuve 1", code: "C1", version: { kind: "tank", capacityL: 5000, material: "stainless", attrs: null } });
    expect((await send("POST", "/containers", { placeId: place, name: "Autre", code: "C1", kind: "tank", capacityL: 10 })).status).toBe(409);
    expect((await send("POST", "/containers", { placeId: place, name: "Vieux", kind: "barrel", capacityL: 10 })).status).toBe(400);
    expect((await send("POST", "/containers", { placeId: place, name: "Cuve", kind: "tank", capacityL: 10, attrs: { state: "new" } })).status).toBe(400);
    expect((await send("POST", "/containers", { placeId: place, name: "X", kind: "tank", capacityL: 10 }, worker)).status).toBe(403);
  });

  it("120 fûts en série : numéros, attributs du bois, une seule transaction", async () => {
    const { items } = await ok(
      await send("POST", "/containers/batch", { placeId: place, prefix: "F", from: 1, to: 120, digits: 3, kind: "cask", capacityL: 350, material: "oak", attrs: { woodOrigin: "Limousin", toast: "medium", year: 2024, state: "new" }, since: "2024-01-01" }),
      201,
    );
    expect(items).toHaveLength(120);
    expect([items[0].code, items[119].code]).toEqual(["F001", "F120"]);
    expect(items[0].version).toMatchObject({ kind: "cask", capacityL: 350, attrs: { toast: "medium", state: "new" } });
    // Une série qui chevauche des numéros existants est refusée en entier.
    expect((await send("POST", "/containers/batch", { placeId: place, prefix: "F", from: 120, to: 125, digits: 3, kind: "cask", capacityL: 350 })).status).toBe(409);
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM containers WHERE farm_id = ${farmId} AND code LIKE 'F%'`;
    expect(n).toBe(120);
    expect((await send("POST", "/containers/batch", { placeId: place, from: 1, to: 600, kind: "cask", capacityL: 350 })).status).toBe(400);
  });

  it("contenu en volume et en alcool pur ; un mouvement en kg est ignoré et signalé", async () => {
    const mv = (lot: string, q: number, unit: string, ap: number | null, day: string, cause = "adjustment") =>
      sql`INSERT INTO stock_movements (id, farm_id, lot_id, container_id, quantity, unit, occurred_at, cause, pure_alcohol_l)
          VALUES (${crypto.randomUUID()}, ${farmId}, ${lot}, ${tank}, ${q}, ${unit}, ${day}, ${cause}, ${ap})`;
    await mv(lotA, 20, "hl", 1400, "2024-03-01");
    await mv(lotB, 1000, "liter", 600, "2024-03-02");
    await mv(lotA, 500, "kilogram", null, "2024-03-03");
    await mv(lotA, -30, "liter", -21, "2024-09-01", "loss");
    const c = await ok(await send("GET", `/containers/${tank}/contents?at=2024-12-31T00:00:00Z`));
    expect(c).toMatchObject({ volumeL: 2970, pureAlcoholL: 1979, ignoredMovements: 1 });
    expect(c.abv).toBeCloseTo(66.63, 2);
    expect(c.composition.find((p: { lotCode: string }) => p.lotCode === "EDV-A")).toMatchObject({ volumeL: 1970, pureAlcoholL: 1379 });
    // La liste donne le même volume (calcul SQL aligné sur le domaine).
    const list = await ok(await send("GET", "/containers?at=2024-12-31T00:00:00Z"));
    expect(list.items.find((i: { id: string }) => i.id === tank).volumeL).toBe(2970);
  });

  it("modification : nom, numéro, matériau ; tracée", async () => {
    const updated = await ok(await send("PATCH", `/containers/${tank}`, { name: "Cuve 1 bis", code: "C1B", material: "concrete" }));
    expect(updated).toMatchObject({ name: "Cuve 1 bis", code: "C1B", version: { material: "concrete" } });
    const [a] = await sql`SELECT diff FROM audit_log WHERE farm_id = ${farmId} AND entity_id = ${tank} AND action = 'updated'`;
    expect(a?.diff.before).toMatchObject({ name: "Cuve 1", code: "C1" });
  });

  it("alambic : chaudière et charge saisies sur le matériel ; charge > chaudière refusée", async () => {
    const still = crypto.randomUUID();
    await sql`INSERT INTO equipments (id, farm_id, name, kind) VALUES (${still}, ${farmId}, 'Alambic 25 hl', 'still')`;
    const body = { still: { boilerHl: 25, chargeHl: 23.5, firstHeatingOnly: false } };
    expect(await ok(await send("PUT", `/equipments/${still}/cellar`, body))).toEqual({ cellar: body });
    expect((await ok(await send("GET", `/equipments/${still}/sheet`))).cellar).toEqual(body);
    expect((await send("PUT", `/equipments/${still}/cellar`, { still: { boilerHl: 20, chargeHl: 25 } })).status).toBe(400);
    expect((await send("PUT", `/equipments/${still}/cellar`, body, worker)).status).toBe(403);
  });

  it("réforme : refusée si le contenant n'est pas vide ; ensuite absent de la liste, historique gardé", async () => {
    expect((await send("POST", `/containers/${tank}/retire`, { retiredOn: "2025-01-01" })).status).toBe(409);
    await sql`INSERT INTO stock_movements (id, farm_id, lot_id, container_id, quantity, unit, occurred_at, cause, pure_alcohol_l) VALUES
      (${crypto.randomUUID()}, ${farmId}, ${lotA}, ${tank}, -1970, 'liter', '2024-12-01', 'transfer', -1379),
      (${crypto.randomUUID()}, ${farmId}, ${lotB}, ${tank}, -1000, 'liter', '2024-12-01', 'transfer', -600)`;
    const retired = await ok(await send("POST", `/containers/${tank}/retire`, { retiredOn: "2025-01-01", reason: "Fissure" }));
    expect(retired.retiredOn).toBe("2025-01-01");
    const after = await ok(await send("GET", "/containers?at=2025-06-01T00:00:00Z"));
    expect(after.items.some((i: { id: string }) => i.id === tank)).toBe(false);
    const before = await ok(await send("GET", "/containers?at=2024-06-01T00:00:00Z"));
    expect(before.items.some((i: { id: string }) => i.id === tank)).toBe(true);
  });
});
