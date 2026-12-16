import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { createApp } from "../src/app.js";
import { db } from "../src/db.js";
import { syncFarmReceptors } from "../src/repos/znt.js";
import { addMember, setupFarm, teardown } from "./helpers.js";

/**
 * Bâtiments et lieux sensibles autour des parcelles (issue #222, lot ZB1),
 * contre la vraie base : synchro IGN simulée, catégories, corrections et
 * saisies qui survivent au rechargement, erreur IGN, droits. Données inventées.
 */
const url = process.env.DATABASE_URL;
const app = createApp();

const box = (lon: number, lat: number, d = 0.0001) => ({ type: "Polygon", coordinates: [[[lon, lat], [lon + d, lat], [lon + d, lat + d], [lon, lat + d], [lon, lat]]] });

/** WFS simulé : une maison, un hangar agricole, une ruine, un collège. */
function fakeIgn(extra: object[] = []): typeof fetch {
  return (async (u: string) => {
    const zones = String(u).includes("zone_d_activite");
    const features = zones
      ? [{ geometry: box(0.503, 44.8), properties: { cleabs: "ZONE-COLLEGE", categorie: "Science et enseignement", nature: "Collège", toponyme: "Collège d'essai" } }]
      : [
          { geometry: box(0.5014, 44.8), properties: { cleabs: "BAT-MAISON", usage_1: "Résidentiel", etat_de_l_objet: "En service" } },
          { geometry: box(0.5016, 44.8), properties: { cleabs: "BAT-HANGAR", usage_1: "Agricole", etat_de_l_objet: "En service" } },
          { geometry: box(0.5018, 44.8), properties: { cleabs: "BAT-RUINE", usage_1: "Résidentiel", etat_de_l_objet: "En ruine" } },
          ...extra,
        ];
    return new Response(JSON.stringify({ features }), { status: 200 });
  }) as unknown as typeof fetch;
}

describe.skipIf(!url)("ZNT bâtiments : récepteurs (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let farmId = "";
  let headers: Record<string, string> = {};
  let worker: Record<string, string> = {};
  let users: string[] = [];

  beforeAll(async () => {
    const owner = await setupFarm(sql, "Ferme test ZNT bâtiments");
    farmId = owner.farmId;
    headers = owner.headers;
    const w = await addMember(sql, farmId, "worker");
    worker = w.headers;
    users = [owner.userId, w.userId];
    const parcel = crypto.randomUUID();
    await sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${parcel}, ${farmId}, 'Vigne du bourg')`;
    await sql`INSERT INTO land_parcel_versions (id, land_parcel_id, shape, area_m2, valid)
      VALUES (${crypto.randomUUID()}, ${parcel},
              ST_GeomFromText('MULTIPOLYGON(((0.5 44.8,0.5013 44.8,0.5013 44.8009,0.5 44.8009,0.5 44.8)))', 4326), 10287, tstzrange('2024-01-01', NULL))`;
  });
  afterAll(async () => {
    await teardown(sql, farmId, users);
    await sql.end();
  });

  const send = (method: string, path: string, body?: unknown, h = headers) =>
    app.request(`/api/v1/farms/${farmId}${path}`, { method, headers: h, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });

  type Fc = { features: { properties: { id: string; source: string; category: string; ignCategory: string | null; ignored: boolean; name: string | null } }[]; sync: { items: number; lastError: string | null } | null };
  const receptors = async (all = false) => (await (await send("GET", `/phyto/znt/receptors${all ? "?all=1" : ""}`)).json()) as Fc;
  const byId = (fc: Fc) => Object.fromEntries(fc.features.map((f) => [f.properties.id, f.properties]));

  it("charge l'IGN : habitation, lieu vulnérable ; les ruines écartées, le hangar seulement sur demande", async () => {
    expect((await receptors()).sync).toBeNull();
    expect(await syncFarmReceptors(db(), farmId, fakeIgn())).toEqual({ items: 3, error: null });
    const fc = await receptors();
    expect(fc.sync).toMatchObject({ items: 3, lastError: null });
    expect(byId(fc)).toMatchObject({
      "BAT-MAISON": { source: "ign_building", category: "dwelling" },
      "ZONE-COLLEGE": { source: "ign_activity", category: "vulnerable", name: "Collège d'essai" },
    });
    expect(byId(fc)["BAT-HANGAR"]).toBeUndefined();
    expect(byId(fc)["BAT-RUINE"]).toBeUndefined();
    expect(byId(await receptors(true))["BAT-HANGAR"]).toMatchObject({ category: "other" });
  });

  it("reclasse, ignore et saisit ; tout survit au rechargement", async () => {
    expect((await send("PUT", "/phyto/znt/overrides/BAT-HANGAR", { category: "livestock", note: "Stabulation" })).status).toBe(204);
    expect((await send("PUT", "/phyto/znt/overrides/BAT-MAISON", { category: null })).status).toBe(204);
    const created = await send("POST", "/phyto/znt/receptors", { category: "vulnerable", name: "Crèche", geometry: { type: "Point", coordinates: [0.5012, 44.8012] } });
    expect(created.status).toBe(201);
    const { id } = (await created.json()) as { id: string };

    await syncFarmReceptors(db(), farmId, fakeIgn());
    const r = byId(await receptors());
    expect(r["BAT-HANGAR"]).toMatchObject({ category: "livestock", ignCategory: "other", ignored: false });
    expect(r["BAT-MAISON"]).toMatchObject({ category: "dwelling", ignored: true });
    expect(r[id]).toMatchObject({ source: "manual", category: "vulnerable", name: "Crèche" });

    expect((await send("DELETE", "/phyto/znt/overrides/BAT-MAISON")).status).toBe(204);
    expect(byId(await receptors())["BAT-MAISON"]).toMatchObject({ ignored: false });
    expect((await send("DELETE", `/phyto/znt/receptors/${id}`)).status).toBe(204);
    expect(byId(await receptors())[id]).toBeUndefined();
    const [{ n }] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM audit_log WHERE farm_id = ${farmId} AND entity = 'znt_receptor'`;
    expect(n).toBe(5);
  });

  it("une erreur IGN est notée, l'ancien jeu reste", async () => {
    const down = (async () => new Response("", { status: 503 })) as unknown as typeof fetch;
    const r = await syncFarmReceptors(db(), farmId, down);
    expect(r.error).toMatch(/503/);
    const fc = await receptors();
    expect(fc.sync?.lastError).toMatch(/503/);
    expect(byId(fc)["BAT-MAISON"]).toBeDefined();
  });

  it("lecture pour tous, écriture réservée au propriétaire, saisie validée", async () => {
    expect((await send("GET", "/phyto/znt/receptors", undefined, worker)).status).toBe(200);
    expect((await send("PUT", "/phyto/znt/overrides/BAT-HANGAR", { category: null }, worker)).status).toBe(403);
    expect((await send("POST", "/phyto/znt/receptors", { category: "dwelling", geometry: { type: "Point", coordinates: [0.5, 44.8] } }, worker)).status).toBe(403);
    expect((await send("POST", "/phyto/znt/receptors", { category: "school", geometry: { type: "Point", coordinates: [0.5, 44.8] } })).status).toBe(400);
    expect((await send("PUT", "/phyto/znt/overrides/INCONNU", { category: "dwelling" })).status).toBe(404);
  });
});
