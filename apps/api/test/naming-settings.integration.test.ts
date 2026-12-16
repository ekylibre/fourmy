import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import type { NamingPreview, NamingSettings } from "@fourmy/contracts";
import { createApp } from "../src/app.js";
import { addMember, setupFarm, teardown } from "./helpers.js";

/**
 * Convention de nommage de la ferme, lot RN6 (issue #221, récit R9, mesure
 * N4) : convention complétée, aperçu d'un modèle, enregistrement, application
 * aux seules lignes cochées ; la vigne n'est pas touchée par le modèle des
 * grandes cultures ; un nom saisi à la main n'est jamais proposé.
 */
const url = process.env.DATABASE_URL;
const app = createApp();
const year = Number(new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" }).slice(0, 4));

describe.skipIf(!url)("convention de nommage (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let owner: { farmId: string; userId: string; headers: Record<string, string> };
  let worker: { userId: string; headers: Record<string, string> };
  const big: { farmId: string; userId: string; headers: Record<string, string> }[] = [];
  const wheat = crypto.randomUUID();
  const vine = crypto.randomUUID();
  const ormes = crypto.randomUUID();
  const vignes = crypto.randomUUID();
  const ids = { now: "", past: "", manual: "", vine: "" };

  const api = (farmId: string, headers: Record<string, string>, path: string, method = "GET", body?: unknown) =>
    app.request(`/api/v1/farms/${farmId}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const nameOf = async (id: string) => (await sql`SELECT name FROM productions WHERE id = ${id}`)[0]!.name as string;

  beforeAll(async () => {
    owner = await setupFarm(sql, "Ferme test convention");
    worker = await addMember(sql, owner.farmId, "worker");
    const f = owner.farmId;
    await sql`INSERT INTO activities (id, farm_id, name, family) VALUES (${wheat}, ${f}, 'Blé tendre', 'plant_farming'), (${vine}, ${f}, 'Vigne', 'vine_farming')`;
    await sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${ormes}, ${f}, 'Les Ormes'), (${vignes}, ${f}, 'Les Vignes')`;
    const campaign = async (y: number) => {
      const id = crypto.randomUUID();
      await sql`INSERT INTO campaigns (id, farm_id, year, starts_on, stops_on) VALUES (${id}, ${f}, ${y}, make_date(${y}, 1, 1), make_date(${y}, 12, 31))`;
      return id;
    };
    const [cNow, cPast, cNext] = [await campaign(year), await campaign(year - 2), await campaign(year + 1)];
    const insert = async (campaignId: string, parcel: string, activity: string, nature: string) => {
      const id = crypto.randomUUID();
      await sql`INSERT INTO productions (id, farm_id, campaign_id, land_parcel_id, nature, activity_id) VALUES (${id}, ${f}, ${campaignId}, ${parcel}, ${nature}, ${activity})`;
      return id;
    };
    ids.now = await insert(cNow, ormes, wheat, "field_crop");
    ids.past = await insert(cPast, ormes, wheat, "field_crop");
    ids.manual = await insert(cNext, ormes, wheat, "field_crop");
    await sql`UPDATE productions SET name = 'Mon blé', name_mode = 'manual' WHERE id = ${ids.manual}`;
    ids.vine = await insert(cNow, vignes, vine, "vine");
  });
  afterAll(async () => {
    for (const b of big) await teardown(sql, b.farmId, [b.userId]);
    await teardown(sql, owner.farmId, [owner.userId, worker.userId]);
    await sql.end();
  });

  it("convention complétée des modèles par défaut", async () => {
    const res = await api(owner.farmId, owner.headers, "/farm/settings/naming");
    expect(await res.json()).toEqual({
      fieldCrops: { production: "{parcel} - {activity} - {campaign}" },
      vine: { production: "{parcel} - {activity}", planting: "{production} - {variety} {plantingYear}" },
    });
  });

  it("R9 : aperçu, enregistrement, application aux lignes cochées ; vigne et nom saisi à la main intouchés", async () => {
    const template = "{campaign} {parcel} {activity}";
    const res = await api(owner.farmId, worker.headers, `/farm/settings/naming/preview?sector=fieldCrops&production=${encodeURIComponent(template)}`);
    expect(res.status, await res.clone().text()).toBe(200);
    const preview = (await res.json()) as NamingPreview;
    expect(preview.examples.map((e) => e.to)).toContain(`${year} Les Ormes Blé tendre`);
    expect(preview.parcels.map((p) => p.name)).toEqual(["Les Ormes"]);
    const lines = preview.parcels[0]!.campaigns.flatMap((c) => c.productions.map((p) => [c.year, p.id, p.to, p.checked]));
    expect(lines).toEqual([
      [year, ids.now, `${year} Les Ormes Blé tendre`, true],
      [year - 2, ids.past, `${year - 2} Les Ormes Blé tendre`, false],
    ]);

    // Enregistrer ne renomme rien.
    const settings: NamingSettings = {
      fieldCrops: { production: template },
      vine: { production: "{parcel} - {activity}", planting: "{production} - {variety} {plantingYear}" },
    };
    expect((await api(owner.farmId, worker.headers, "/farm/settings/naming", "PUT", settings)).status).toBe(403);
    const put = await api(owner.farmId, owner.headers, "/farm/settings/naming", "PUT", settings);
    expect(put.status).toBe(200);
    expect(await nameOf(ids.now)).toBe(`Les Ormes - Blé tendre - ${year}`);

    const apply = await api(owner.farmId, owner.headers, "/farm/settings/naming/apply", "POST", { productions: [ids.now, ids.manual] });
    expect(await apply.json()).toEqual({ renamed: 1 });
    expect(await nameOf(ids.now)).toBe(`${year} Les Ormes Blé tendre`);
    expect(await nameOf(ids.past)).toBe(`Les Ormes - Blé tendre - ${year - 2}`);
    expect(await nameOf(ids.manual)).toBe("Mon blé");
    expect(await nameOf(ids.vine)).toBe("Les Vignes - Vigne");
    const log = await sql`SELECT entity, action, diff FROM audit_log WHERE farm_id = ${owner.farmId} AND action IN ('rename', 'naming') ORDER BY at`;
    expect(log.map((l) => [l.entity, l.action])).toEqual([["farm_settings", "naming"], ["production", "rename"]]);
    expect(log[1]!.diff).toMatchObject({ from: `Les Ormes - Blé tendre - ${year}`, to: `${year} Les Ormes Blé tendre` });

    // Une nouvelle culture prend la convention enregistrée.
    const [c] = await sql<{ id: string }[]>`SELECT id FROM campaigns WHERE farm_id = ${owner.farmId} AND year = ${year - 2}`;
    const [fresh] = await sql<{ name: string }[]>`INSERT INTO productions (id, farm_id, campaign_id, land_parcel_id, nature, activity_id)
      VALUES (${crypto.randomUUID()}, ${owner.farmId}, ${c!.id}, ${vignes}, 'field_crop', ${wheat}) RETURNING name`;
    expect(fresh!.name).toBe(`${year - 2} Les Vignes Blé tendre`);
  });

  it("modèle invalide refusé (422), variable de plantation dans un modèle de culture", async () => {
    const bad = await api(owner.farmId, owner.headers, `/farm/settings/naming/preview?sector=fieldCrops&production=${encodeURIComponent("{parcel} {variety}")}`);
    expect(bad.status).toBe(422);
    const put = await api(owner.farmId, owner.headers, "/farm/settings/naming", "PUT", {
      fieldCrops: { production: "sans variable" },
      vine: { production: "{parcel}", planting: "{variety}" },
    });
    expect(put.status).toBe(422);
  });

  it("N4 : convention appliquée à une ferme de 500 parcelles en moins de 10 s", async () => {
    const b = await setupFarm(sql, "Ferme test 500 parcelles");
    big.push(b);
    const act = crypto.randomUUID();
    const camp = crypto.randomUUID();
    await sql`INSERT INTO activities (id, farm_id, name, family) VALUES (${act}, ${b.farmId}, 'Maïs', 'plant_farming')`;
    await sql`INSERT INTO campaigns (id, farm_id, year, starts_on, stops_on) VALUES (${camp}, ${b.farmId}, ${year}, make_date(${year}, 1, 1), make_date(${year}, 12, 31))`;
    await sql`INSERT INTO land_parcels (id, farm_id, name) SELECT gen_random_uuid(), ${b.farmId}, 'Parcelle ' || g FROM generate_series(1, 500) g`;
    await sql`INSERT INTO productions (id, farm_id, campaign_id, land_parcel_id, nature, activity_id)
              SELECT gen_random_uuid(), ${b.farmId}, ${camp}, lp.id, 'field_crop', ${act} FROM land_parcels lp WHERE lp.farm_id = ${b.farmId}`;
    const t0 = performance.now();
    await api(b.farmId, b.headers, "/farm/settings/naming", "PUT", {
      fieldCrops: { production: "{activity} {campaign} - {parcel}" },
      vine: { production: "{parcel} - {activity}", planting: "{production} - {variety} {plantingYear}" },
    });
    const preview = (await (await api(b.farmId, b.headers, "/farm/settings/naming/preview?sector=fieldCrops")).json()) as NamingPreview;
    expect(preview.total).toBe(500);
    const all = preview.parcels.flatMap((p) => p.campaigns.flatMap((c) => c.productions.map((x) => x.id)));
    const res = await api(b.farmId, b.headers, "/farm/settings/naming/apply", "POST", { productions: all });
    expect(await res.json()).toEqual({ renamed: 500 });
    const elapsed = performance.now() - t0;
    expect(elapsed).toBeLessThan(10_000);
    expect((await sql`SELECT count(*)::int AS n FROM productions WHERE farm_id = ${b.farmId} AND name LIKE ${`Maïs ${year} - Parcelle %`}`)[0]!.n).toBe(500);
  });
});
