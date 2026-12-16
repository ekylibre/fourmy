import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";

/**
 * Noms des cultures et des plantations, lot RN1 (issue #221,
 * claudedocs/conception_renommage_parcelles.md §2 et §3) : rendu des modèles,
 * nom par défaut posé par la base à la création, doublons, filière,
 * convention de la ferme, plantations, recopie de la vigne.
 */
const url = process.env.DATABASE_URL;

describe.skipIf(!url)("noms des cultures et des plantations (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  const farmId = crypto.randomUUID();
  const ids = {
    maize: crypto.randomUUID(),
    vine: crypto.randomUUID(),
    c2025: crypto.randomUUID(),
    c2026: crypto.randomUUID(),
    field: crypto.randomUUID(),
    vineyard: crypto.randomUUID(),
  };

  const production = async (p: { parcel: string; campaign: string; activity: string | null; nature?: string; startedOn?: string }) => {
    const id = crypto.randomUUID();
    await sql`
      INSERT INTO productions (id, farm_id, campaign_id, land_parcel_id, nature, activity_id, started_on)
      VALUES (${id}, ${farmId}, ${p.campaign}, ${p.parcel}, ${p.nature ?? "field_crop"}, ${p.activity}, ${p.startedOn ?? null}::date)`;
    const [row] = await sql<{ name: string; name_mode: string }[]>`SELECT name, name_mode FROM productions WHERE id = ${id}`;
    return { id, ...row! };
  };

  const planting = async (p: { ref: string; parcel: string | null; variety: string; plantedOn?: string }) => {
    const id = crypto.randomUUID();
    await sql`INSERT INTO vine_plantings (id, farm_id, cadastral_ref, order_no, source) VALUES (${id}, ${farmId}, ${p.ref}, '00001', 'cvi')`;
    await sql`
      INSERT INTO vine_planting_versions (id, planting_id, farm_id, land_parcel_id, area_m2, variety_label, planted_on, status, valid)
      VALUES (${crypto.randomUUID()}, ${id}, ${farmId}, ${p.parcel}, 1000, ${p.variety}, ${p.plantedOn ?? null}::date, 'planted',
              tstzrange(now() - interval '1 day', NULL))`;
    return id;
  };
  const plantingName = async (id: string) => (await sql<{ name: string | null }[]>`SELECT name FROM vine_plantings WHERE id = ${id}`)[0]!.name;

  beforeAll(async () => {
    await sql`INSERT INTO farms (id, name) VALUES (${farmId}, 'Ferme test noms')`;
    await sql`INSERT INTO activities (id, farm_id, name, family) VALUES (${ids.maize}, ${farmId}, 'Maïs', 'plant_farming'), (${ids.vine}, ${farmId}, 'Vigne', 'vine_farming')`;
    await sql`
      INSERT INTO campaigns (id, farm_id, year, starts_on, stops_on)
      VALUES (${ids.c2025}, ${farmId}, 2025, '2025-01-01', '2025-12-31'), (${ids.c2026}, ${farmId}, 2026, '2026-01-01', '2026-12-31')`;
    await sql`
      INSERT INTO land_parcels (id, farm_id, name)
      VALUES (${ids.field}, ${farmId}, 'Bernessard'), (${ids.vineyard}, ${farmId}, 'Grande pièce')`;
  });
  afterAll(async () => {
    await sql`DELETE FROM farms WHERE id = ${farmId}`;
    await sql.end();
  });

  it("rendu : variables remplacées, partie vide omise avec son séparateur", async () => {
    const render = async (template: string, values: Record<string, string | null>) =>
      (await sql<{ n: string | null }[]>`SELECT fourmy_naming_render(${template}, ${sql.json(values)}) AS n`)[0]!.n;
    const t = "{production} - {variety} {plantingYear}";
    expect(await render(t, { production: "Grande pièce - Vigne", variety: "Merlot", plantingYear: "2024" })).toBe("Grande pièce - Vigne - Merlot 2024");
    expect(await render(t, { production: "Grande pièce - Vigne", variety: "Merlot", plantingYear: null })).toBe("Grande pièce - Vigne - Merlot");
    expect(await render(t, { production: null, variety: "Merlot", plantingYear: "2024" })).toBe("Merlot 2024");
    expect(await render("{parcel} - {activity} - {campaign}", { parcel: "Les Ormes", activity: null, campaign: "2026" })).toBe("Les Ormes - 2026");
    expect(await render("Parcelle {parcel}  ({activity})", { parcel: "12", activity: "Maïs" })).toBe("Parcelle 12 (Maïs)");
    expect(await render("{parcel}", { parcel: "  " })).toBeNull();
  });

  it("culture : nom par défaut à la création, doublon complété par la date de semis", async () => {
    const first = await production({ parcel: ids.field, campaign: ids.c2025, activity: ids.maize, startedOn: "2025-04-15" });
    expect(first).toMatchObject({ name: "Bernessard - Maïs - 2025", name_mode: "default" });
    const second = await production({ parcel: ids.field, campaign: ids.c2025, activity: ids.maize, startedOn: "2025-06-15" });
    expect(second.name).toBe("Bernessard - Maïs - 2025 - 15/06/2025");
    // Sans date de semis : le doublon reste (signalé à l'écran).
    const third = await production({ parcel: ids.field, campaign: ids.c2025, activity: ids.maize });
    expect(third.name).toBe("Bernessard - Maïs - 2025");
    // Pas de recalcul : la première culture garde son nom.
    expect((await sql`SELECT name FROM productions WHERE id = ${first.id}`)[0]!.name).toBe("Bernessard - Maïs - 2025");
    // Un nom fourni à la création est gardé tel quel.
    const id = crypto.randomUUID();
    await sql`
      INSERT INTO productions (id, farm_id, campaign_id, land_parcel_id, nature, activity_id, name, name_mode)
      VALUES (${id}, ${farmId}, ${ids.c2026}, ${ids.field}, 'field_crop', ${ids.maize}, 'Ormes bio', 'manual')`;
    expect((await sql`SELECT name, name_mode FROM productions WHERE id = ${id}`)[0]).toEqual({ name: "Ormes bio", name_mode: "manual" });
  });

  it("filière : la vigne a son modèle ; sans activité, la nature décide", async () => {
    expect((await production({ parcel: ids.vineyard, campaign: ids.c2026, activity: ids.vine, nature: "vine" })).name).toBe("Grande pièce - Vigne");
    expect((await production({ parcel: ids.vineyard, campaign: ids.c2025, activity: null, nature: "vine" })).name).toBe("Grande pièce");
    expect((await production({ parcel: ids.field, campaign: ids.c2026, activity: null })).name).toBe("Bernessard - 2026");
  });

  it("plantation : nommée d'après la culture de vigne ; sans parcelle, nommée au rattachement", async () => {
    const merlot = await planting({ ref: "17999-000-ZB-0001", parcel: ids.vineyard, variety: "Merlot", plantedOn: "2024-03-01" });
    expect(await plantingName(merlot)).toBe("Grande pièce - Vigne - Merlot 2024");
    const cabernet = await planting({ ref: "17999-000-ZB-0002", parcel: ids.vineyard, variety: "Cabernet" });
    expect(await plantingName(cabernet)).toBe("Grande pièce - Vigne - Cabernet");
    const loose = await planting({ ref: "17999-000-ZB-0003", parcel: null, variety: "Syrah", plantedOn: "2025-03-01" });
    expect(await plantingName(loose)).toBeNull();
    await sql`UPDATE vine_planting_versions SET land_parcel_id = ${ids.vineyard} WHERE planting_id = ${loose}`;
    expect(await plantingName(loose)).toBe("Grande pièce - Vigne - Syrah 2025");
    // Nom saisi à la main : jamais touché par un nouveau rattachement.
    await sql`UPDATE vine_plantings SET name = 'Vieilles vignes', name_mode = 'manual' WHERE id = ${merlot}`;
    await sql`UPDATE vine_planting_versions SET land_parcel_id = ${ids.vineyard} WHERE planting_id = ${merlot}`;
    expect(await plantingName(merlot)).toBe("Vieilles vignes");
  });

  it("convention de la ferme : modèle des grandes cultures changé, vigne inchangée, noms existants gardés", async () => {
    await sql`
      INSERT INTO farm_settings (farm_id, naming) VALUES (${farmId}, ${sql.json({ fieldCrops: { production: "{campaign} {parcel} {activity}" } })})
      ON CONFLICT (farm_id) DO UPDATE SET naming = excluded.naming`;
    expect((await sql`SELECT fourmy_naming_template(${farmId}, 'vine', 'planting') AS t`)[0]!.t).toBe("{production} - {variety} {plantingYear}");
    const p = await production({ parcel: ids.field, campaign: ids.c2026, activity: ids.maize, startedOn: "2026-04-20" });
    expect(p.name).toBe("2026 Bernessard Maïs");
    expect((await production({ parcel: ids.vineyard, campaign: ids.c2026, activity: ids.vine, nature: "vine" })).name).toBe("Grande pièce - Vigne");
    expect((await sql`SELECT count(*)::int AS n FROM productions WHERE farm_id = ${farmId} AND name = 'Bernessard - Maïs - 2025'`)[0]!.n).toBe(2);
    // Aperçu : nouveau nom de parcelle et modèle essayé, sans rien écrire.
    const [preview] = await sql`SELECT fourmy_production_default_name_of(${p.id}, '{}', '{}', 'Les Ormes', '{parcel} / {activity}') AS n`;
    expect(preview!.n).toBe("Les Ormes / Maïs");
    expect((await sql`SELECT name FROM productions WHERE id = ${p.id}`)[0]!.name).toBe("2026 Bernessard Maïs");
    await sql`UPDATE farm_settings SET naming = '{}' WHERE farm_id = ${farmId}`;
  });

  it("recopie de la vigne : nom saisi à la main recopié, nom par défaut reconstruit", async () => {
    // Deux parcelles sans plantation (reconduites quoi qu'il arrive), cultures de vigne 2026.
    const clos = crypto.randomUUID();
    const plantes = crypto.randomUUID();
    await sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${clos}, ${farmId}, 'Le Clos'), (${plantes}, ${farmId}, 'Les Plantes')`;
    await sql`
      INSERT INTO productions (id, farm_id, campaign_id, land_parcel_id, nature, activity_id, name, name_mode)
      VALUES (${crypto.randomUUID()}, ${farmId}, ${ids.c2026}, ${clos}, 'vine', ${ids.vine}, 'Clos de la pièce', 'manual')`;
    await production({ parcel: plantes, campaign: ids.c2026, activity: ids.vine, nature: "vine" });
    await sql.begin(async (tx) => {
      await tx`SELECT fourmy_ensure_vine_productions(${farmId}, 2027)`;
    });
    const carried = await sql<{ parcel: string; name: string; name_mode: string }[]>`
      SELECT lp.name AS parcel, p.name, p.name_mode
      FROM productions p JOIN land_parcels lp ON lp.id = p.land_parcel_id JOIN campaigns c ON c.id = p.campaign_id
      WHERE p.farm_id = ${farmId} AND c.year = 2027 AND p.land_parcel_id IN (${clos}, ${plantes}) ORDER BY lp.name`;
    expect(carried).toEqual([
      { parcel: "Le Clos", name: "Clos de la pièce", name_mode: "manual" },
      { parcel: "Les Plantes", name: "Les Plantes - Vigne", name_mode: "default" },
    ]);
  });
});
