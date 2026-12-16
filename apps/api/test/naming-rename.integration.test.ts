import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { vineCampaignOf } from "@fourmy/domain";
import type { RenamePreview } from "@fourmy/contracts";
import { createApp } from "../src/app.js";
import { addMember, setupFarm, teardown } from "./helpers.js";

/**
 * Renommage d'une parcelle, d'une culture ou d'une plantation, lot RN2
 * (issue #221, récits R1, R2, R3, R6, R7, R13 des besoins) : aperçu de la
 * cascade, application des lignes cochées recalculée par le serveur, journal.
 */
const url = process.env.DATABASE_URL;
const app = createApp();
const today = new Date().toLocaleDateString("sv-SE", { timeZone: "Europe/Paris" });
const vineYear = vineCampaignOf(today);
const fieldYear = Number(today.slice(0, 4));

describe.skipIf(!url)("renommage : parcelle, culture, plantation (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let owner: { farmId: string; userId: string; headers: Record<string, string> };
  let worker: { userId: string; headers: Record<string, string> };
  const vine = crypto.randomUUID();
  const maize = crypto.randomUUID();
  const parcel = crypto.randomUUID();
  const other = crypto.randomUUID();
  let vineProduction: string;
  let pastProduction: string;
  let merlot: string;
  let cabernet: string;

  const api = (path: string, init: { method?: string; body?: unknown; headers?: Record<string, string> } = {}) =>
    app.request(`/api/v1/farms/${owner.farmId}${path}`, {
      method: init.method ?? "GET",
      headers: init.headers ?? owner.headers,
      ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
    });
  const campaign = async (year: number) => {
    const [c] = await sql<{ id: string }[]>`SELECT id FROM campaigns WHERE farm_id = ${owner.farmId} AND year = ${year}`;
    if (c) return c.id;
    const id = crypto.randomUUID();
    await sql`INSERT INTO campaigns (id, farm_id, year, starts_on, stops_on) VALUES (${id}, ${owner.farmId}, ${year}, make_date(${year}, 1, 1), make_date(${year}, 12, 31))`;
    return id;
  };
  const production = async (parcelId: string, year: number, activity: string, nature: string) => {
    const id = crypto.randomUUID();
    await sql`INSERT INTO productions (id, farm_id, campaign_id, land_parcel_id, nature, activity_id)
              VALUES (${id}, ${owner.farmId}, ${await campaign(year)}, ${parcelId}, ${nature}, ${activity})`;
    return id;
  };
  const planting = async (ref: string, variety: string, plantedOn: string) => {
    const id = crypto.randomUUID();
    await sql`INSERT INTO vine_plantings (id, farm_id, cadastral_ref, order_no, source) VALUES (${id}, ${owner.farmId}, ${ref}, '00001', 'cvi')`;
    await sql`INSERT INTO vine_planting_versions (id, planting_id, farm_id, land_parcel_id, area_m2, variety_label, planted_on, status, valid)
              VALUES (${crypto.randomUUID()}, ${id}, ${owner.farmId}, ${parcel}, 1000, ${variety}, ${plantedOn}::date, 'planted', tstzrange(now() - interval '1 year', NULL))`;
    return id;
  };
  const nameOf = async (table: "productions" | "vine_plantings" | "land_parcels", id: string) =>
    (await sql.unsafe(`SELECT name FROM ${table} WHERE id = $1`, [id]))[0]!.name as string;

  beforeAll(async () => {
    owner = await setupFarm(sql, "Ferme test renommage");
    worker = await addMember(sql, owner.farmId, "worker");
    await sql`INSERT INTO activities (id, farm_id, name, family) VALUES (${vine}, ${owner.farmId}, 'Vigne', 'vine_farming'), (${maize}, ${owner.farmId}, 'Maïs', 'plant_farming')`;
    await sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${parcel}, ${owner.farmId}, 'Parcelle 12'), (${other}, ${owner.farmId}, 'Autre')`;
    await sql`INSERT INTO land_parcel_versions (id, land_parcel_id, shape, area_m2, valid)
              VALUES (${crypto.randomUUID()}, ${parcel}, ST_Multi(ST_GeomFromText('POLYGON((0.5 44.8,0.501 44.8,0.501 44.801,0.5 44.8))', 4326)), 5000, tstzrange(now() - interval '2 years', NULL))`;
    pastProduction = await production(parcel, vineYear - 3, maize, "field_crop");
    vineProduction = await production(parcel, vineYear, vine, "vine");
    merlot = await planting("17999-000-ZB-0101", "Merlot", "2024-03-01");
    cabernet = await planting("17999-000-ZB-0102", "Cabernet", "2025-03-01");
  });
  afterAll(async () => {
    await teardown(sql, owner.farmId, [owner.userId, worker.userId]);
    await sql.end();
  });

  it("R1 : aperçu puis renommage de la parcelle avec cascade, sans nouvelle version de forme", async () => {
    expect(await nameOf("productions", vineProduction)).toBe("Parcelle 12 - Vigne");
    expect(await nameOf("vine_plantings", merlot)).toBe("Parcelle 12 - Vigne - Merlot 2024");

    const res = await api(`/land-parcels/${parcel}/rename-preview?name=${encodeURIComponent("Grande pièce")}`);
    expect(res.status, await res.clone().text()).toBe(200);
    const preview = (await res.json()) as RenamePreview;
    expect(preview.parcel).toEqual({ id: parcel, from: "Parcelle 12", to: "Grande pièce" });
    const lines = preview.campaigns.flatMap((c) => c.productions.map((p) => ({ year: c.year, ...p })));
    expect(lines.find((l) => l.id === vineProduction)).toMatchObject({ to: "Grande pièce - Vigne", checked: true, year: vineYear });
    // Campagne passée : proposée, non cochée (R3).
    expect(lines.find((l) => l.id === pastProduction)).toMatchObject({ to: `Grande pièce - Maïs - ${vineYear - 3}`, checked: false });
    expect(preview.plantings.map((p) => [p.to, p.checked, p.productionId])).toEqual([
      ["Grande pièce - Vigne - Merlot 2024", true, vineProduction],
      ["Grande pièce - Vigne - Cabernet 2025", true, vineProduction],
    ]);

    const versions = (await sql`SELECT count(*)::int AS n FROM land_parcel_versions WHERE land_parcel_id = ${parcel}`)[0]!.n;
    const apply = await api(`/land-parcels/${parcel}/rename`, {
      method: "POST",
      body: { name: "Grande pièce", productions: lines.filter((l) => l.checked).map((l) => l.id), plantings: preview.plantings.filter((p) => p.checked).map((p) => p.id) },
    });
    expect(apply.status, await apply.clone().text()).toBe(200);
    expect(await apply.json()).toEqual({ renamed: 4 });
    expect(await nameOf("land_parcels", parcel)).toBe("Grande pièce");
    expect(await nameOf("productions", vineProduction)).toBe("Grande pièce - Vigne");
    expect(await nameOf("productions", pastProduction)).toBe(`Parcelle 12 - Maïs - ${vineYear - 3}`);
    expect(await nameOf("vine_plantings", merlot)).toBe("Grande pièce - Vigne - Merlot 2024");
    expect(await nameOf("vine_plantings", cabernet)).toBe("Grande pièce - Vigne - Cabernet 2025");
    expect((await sql`SELECT count(*)::int AS n FROM land_parcel_versions WHERE land_parcel_id = ${parcel}`)[0]!.n).toBe(versions);
    // R13 : une ligne de journal par nom changé.
    const log = await sql`SELECT entity, diff FROM audit_log WHERE farm_id = ${owner.farmId} AND action = 'rename' ORDER BY at, entity`;
    expect(log.map((l) => l.entity).sort()).toEqual(["land_parcel", "production", "vine_planting", "vine_planting"]);
    expect(log.find((l) => l.entity === "land_parcel")!.diff).toEqual({ from: "Parcelle 12", to: "Grande pièce" });
  });

  it("R6 et R2 : nom saisi à la main, puis renommage de la parcelle sans cascade et proposé décoché", async () => {
    const res = await api(`/vine/plantings/${merlot}/rename`, { method: "POST", body: { name: "Vieilles vignes" } });
    expect(res.status, await res.clone().text()).toBe(200);
    const preview = (await (await api(`/land-parcels/${parcel}/rename-preview?name=Les%20Rouffiats`)).json()) as RenamePreview;
    expect(preview.plantings.find((p) => p.id === merlot)).toMatchObject({ from: "Vieilles vignes", mode: "manual", checked: false });
    const apply = await api(`/land-parcels/${parcel}/rename`, { method: "POST", body: { name: "Les Rouffiats" } });
    expect(await apply.json()).toEqual({ renamed: 1 });
    expect(await nameOf("land_parcels", parcel)).toBe("Les Rouffiats");
    expect(await nameOf("productions", vineProduction)).toBe("Grande pièce - Vigne");
    expect(await nameOf("vine_plantings", merlot)).toBe("Vieilles vignes");
  });

  it("R7 : renommer une culture seule, ses plantations en cascade, puis revenir au nom par défaut", async () => {
    const preview = (await (await api(`/productions/${vineProduction}/rename-preview?name=Clos%20des%20Rouffiats`)).json()) as RenamePreview;
    expect(preview.parcel).toBeNull();
    expect(preview.campaigns[0]!.productions[0]).toMatchObject({ to: "Clos des Rouffiats", mode: "manual" });
    expect(preview.plantings.find((p) => p.id === cabernet)).toMatchObject({ to: "Clos des Rouffiats - Cabernet 2025", checked: true });
    expect(preview.plantings.find((p) => p.id === merlot)).toMatchObject({ checked: false });

    await api(`/productions/${vineProduction}/rename`, { method: "POST", body: { name: "Clos des Rouffiats", plantings: [cabernet] } });
    expect((await sql`SELECT name, name_mode FROM productions WHERE id = ${vineProduction}`)[0]).toEqual({ name: "Clos des Rouffiats", name_mode: "manual" });
    expect(await nameOf("vine_plantings", cabernet)).toBe("Clos des Rouffiats - Cabernet 2025");

    // Retour au nom par défaut : d'après la parcelle telle qu'elle s'appelle aujourd'hui.
    const back = (await (await api(`/productions/${vineProduction}/rename-preview?mode=default`)).json()) as RenamePreview;
    expect(back.campaigns[0]!.productions[0]!.to).toBe("Les Rouffiats - Vigne");
    await api(`/productions/${vineProduction}/rename`, { method: "POST", body: { name: null } });
    expect((await sql`SELECT name, name_mode FROM productions WHERE id = ${vineProduction}`)[0]).toEqual({ name: "Les Rouffiats - Vigne", name_mode: "default" });
    await api(`/vine/plantings/${merlot}/rename`, { method: "POST", body: { name: null } });
    expect(await nameOf("vine_plantings", merlot)).toBe("Les Rouffiats - Vigne - Merlot 2024");
  });

  it("refus : culture d'une autre parcelle (422), membre non propriétaire (403), nom vide (400)", async () => {
    const foreign = await production(other, fieldYear, maize, "field_crop");
    const res = await api(`/land-parcels/${parcel}/rename`, { method: "POST", body: { name: "X", productions: [foreign] } });
    expect(res.status).toBe(422);
    expect(await nameOf("land_parcels", parcel)).toBe("Les Rouffiats");
    expect((await api(`/land-parcels/${parcel}/rename`, { method: "POST", body: { name: "X" }, headers: worker.headers })).status).toBe(403);
    expect((await api(`/land-parcels/${parcel}/rename`, { method: "POST", body: { name: "  " } })).status).toBe(400);
    expect((await api(`/land-parcels/${parcel}/rename-preview?name=`)).status).toBe(400);
    // Lecture permise au membre.
    expect((await api(`/land-parcels/${parcel}/rename-preview?name=X`, { headers: worker.headers })).status).toBe(200);
  });

  it("aperçu périmé : l'application recalcule avec la convention en vigueur", async () => {
    await api(`/land-parcels/${parcel}/rename-preview?name=Bernessard`);
    await sql`INSERT INTO farm_settings (farm_id, naming) VALUES (${owner.farmId}, ${sql.json({ vine: { production: "{activity} {parcel}" } })})
              ON CONFLICT (farm_id) DO UPDATE SET naming = excluded.naming`;
    await api(`/land-parcels/${parcel}/rename`, { method: "POST", body: { name: "Bernessard", productions: [vineProduction] } });
    expect(await nameOf("productions", vineProduction)).toBe("Vigne Bernessard");
    await sql`UPDATE farm_settings SET naming = '{}' WHERE farm_id = ${owner.farmId}`;
  });

  it("R10 : les noms de parcelles portent en alias les cultures en cours et les plantations en place", async () => {
    const res = await api("/land-parcels/names");
    const items = ((await res.json()) as { items: { id: string; name: string; aliases: string[] }[] }).items;
    const mine = items.find((p) => p.id === parcel)!;
    expect(mine.aliases).toEqual(expect.arrayContaining([await nameOf("productions", vineProduction), await nameOf("vine_plantings", merlot)]));
    expect(mine.aliases.some((a) => /merlot/i.test(a))).toBe(true);
    // Campagne passée : pas d'alias.
    expect(mine.aliases).not.toContain(await nameOf("productions", pastProduction));
  });
});
