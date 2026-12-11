import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import type { Article } from "@fourmy/contracts";
import { createApp } from "../src/app.js";
import { addMember, setupFarm, teardown } from "./helpers.js";

/**
 * Issue #225 : une ferme sans import n'avait aucun moyen de créer le produit
 * qu'une récolte demande. POST /articles/harvest le crée (récolte ou
 * coproduit seulement) et reprend un article de même nom.
 */
const url = process.env.DATABASE_URL;
const app = createApp();

describe.skipIf(!url)("produits récoltés créés à la saisie (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let farmId = "";
  const users: string[] = [];
  let owner: Record<string, string> = {};
  let worker: Record<string, string> = {};
  let reader: Record<string, string> = {};
  const send = (headers: Record<string, string>, method: string, path: string, body?: unknown) =>
    app.request(`/api/v1/farms/${farmId}${path}`, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}) });

  beforeAll(async () => {
    const o = await setupFarm(sql, "Ferme test produits récoltés");
    farmId = o.farmId;
    owner = o.headers;
    users.push(o.userId);
    const w = await addMember(sql, farmId, "worker");
    const r = await addMember(sql, farmId, "reader");
    worker = w.headers;
    reader = r.headers;
    users.push(w.userId, r.userId);
    // Une semence homonyme ne doit pas être reprise comme produit récolté.
    await sql`INSERT INTO articles (id, farm_id, name, kind, unit) VALUES (${crypto.randomUUID()}, ${farmId}, 'Blé tendre d''hiver', 'seed', 'kilogram')`;
  });
  afterAll(async () => {
    await teardown(sql, farmId, users);
    await sql.end();
  });

  it("le salarié crée le produit récolté, qui rejoint le catalogue", async () => {
    const res = await send(worker, "POST", "/articles/harvest", { name: "Blé tendre d'hiver", kind: "harvest", unit: "ton" });
    expect(res.status).toBe(201);
    const created = (await res.json()) as Article;
    expect(created).toMatchObject({ name: "Blé tendre d'hiver", kind: "harvest", unit: "ton", farmId });
    const { items } = (await (await send(worker, "GET", "/articles?kind=harvest")).json()) as { items: Article[] };
    expect(items.map((a) => a.id)).toEqual([created.id]);
  });

  it("un nom déjà connu (casse, accents) reprend l'article sans doublon", async () => {
    const res = await send(owner, "POST", "/articles/harvest", { name: "  ble TENDRE d’hiver ", kind: "harvest", unit: "quintal" });
    expect(res.status).toBe(200);
    expect(((await res.json()) as Article).unit).toBe("ton");
    const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM articles WHERE farm_id = ${farmId} AND kind = 'harvest'`;
    expect(n).toBe(1);
  });

  it("crée un coproduit, refuse un intrant et le compte en lecture seule", async () => {
    expect((await send(owner, "POST", "/articles/harvest", { name: "Paille de blé", kind: "byproduct", unit: "ton" })).status).toBe(201);
    expect((await send(owner, "POST", "/articles/harvest", { name: "Glyphosate", kind: "phyto", unit: "liter" })).status).toBe(400);
    expect((await send(owner, "POST", "/articles/harvest", { name: " ", kind: "harvest", unit: "ton" })).status).toBe(400);
    expect((await send(reader, "POST", "/articles/harvest", { name: "Orge", kind: "harvest", unit: "ton" })).status).toBe(403);
  });
});
