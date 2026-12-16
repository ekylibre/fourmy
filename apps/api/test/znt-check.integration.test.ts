import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { createApp } from "../src/app.js";
import { ensurePhytoReferential, setupFarm, teardown } from "./helpers.js";

/**
 * ZNT bâtiments dans le contrôle phyto (issue #222, lot ZB2), contre la vraie
 * base : une vigne à ~8 m d'une maison, réglage de la ferme, pulvérisateur
 * anti-dérive, produit CMR 1, bâtiment de la ferme et son usage, intervention
 * réalisée enregistrée sans motif (alerte). Produits E-Phy fictifs (identifiants
 * réservés, retirés à la fin), données inventées.
 */
const url = process.env.DATABASE_URL;
const app = createApp();

const PRODUCT = 99_000_101;
const CMR = 99_000_102;
const AMM = "9900101";
const AMM_CMR = "9900102";
const parcelId = crypto.randomUUID();
const fongiId = crypto.randomUUID();
const cmrId = crypto.randomUUID();
const sprayerId = crypto.randomUUID();
const houseId = crypto.randomUUID();

/** Carré de ~8 m de côté à l'est de la parcelle (bord à ~8 m). */
const HOUSE = "POLYGON((0.5014 44.8004,0.5015 44.8004,0.5015 44.8005,0.5014 44.8005,0.5014 44.8004))";

describe.skipIf(!url)("ZNT bâtiments dans le contrôle phyto (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let farmId = "";
  let userId = "";
  let headers: Record<string, string> = {};
  let base = "";

  beforeAll(async () => {
    ({ farmId, userId, headers } = await setupFarm(sql, "Ferme test ZNT contrôle"));
    base = `/api/v1/farms/${farmId}`;
    await ensurePhytoReferential(sql);
    await sql`INSERT INTO taxonomy (reference_name, parent, rank, label) VALUES
      ('vitis', 'vitaceae', 'genus', 'Vigne'), ('vitaceae', 'plant', 'family', 'Vitacées'), ('plant', NULL, NULL, 'Plante')
      ON CONFLICT (reference_name) DO NOTHING`;
    await sql`INSERT INTO phyto_products (id, amm, name, other_names, natures, state, started_on)
      VALUES (${PRODUCT}, ${AMM}, 'FONGI TEST', '{}', '{Fongicide}', 'authorized', '2015-01-01'),
             (${CMR}, ${AMM_CMR}, 'CMR TEST', '{}', '{Fongicide}', 'authorized', '2015-01-01')`;
    await sql`INSERT INTO phyto_usages (id, product_id, phrase, crop_label, species, target_label, dose_quantity, dose_unit_label, state)
      VALUES ('test-znt-u1', ${PRODUCT}, 'Vigne*Mildiou', 'Vigne', '{vitis}', 'Mildiou', 2, 'L/ha', 'authorized'),
             ('test-znt-u2', ${CMR}, 'Vigne*Mildiou', 'Vigne', '{vitis}', 'Mildiou', 2, 'L/ha', 'authorized')`;
    await sql`INSERT INTO phyto_risks (product_id, code, phrase) VALUES (${CMR}, 'H350', 'Peut provoquer le cancer')`;
    await sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${parcelId}, ${farmId}, 'Vigne du bourg')`;
    await sql`INSERT INTO land_parcel_versions (id, land_parcel_id, shape, area_m2, valid)
      VALUES (${crypto.randomUUID()}, ${parcelId},
              ST_GeomFromText('MULTIPOLYGON(((0.5 44.8,0.5013 44.8,0.5013 44.8009,0.5 44.8009,0.5 44.8)))', 4326), 10287, tstzrange('2024-01-01', NULL))`;
    const campaignId = crypto.randomUUID();
    await sql`INSERT INTO campaigns (id, farm_id, year, starts_on, stops_on) VALUES (${campaignId}, ${farmId}, 2025, '2025-01-01', '2025-12-31')`;
    await sql`INSERT INTO productions (id, farm_id, campaign_id, land_parcel_id, nature, species, cultivation)
      VALUES (${crypto.randomUUID()}, ${farmId}, ${campaignId}, ${parcelId}, 'vine', 'Ugni blanc', 'vitis')`;
    await sql`INSERT INTO articles (id, farm_id, name, kind, unit, amm) VALUES
      (${fongiId}, ${farmId}, 'Fongi test', 'phyto', 'Litre', ${AMM}), (${cmrId}, ${farmId}, 'CMR test', 'phyto', 'Litre', ${AMM_CMR})`;
    await sql`INSERT INTO equipments (id, farm_id, name, kind) VALUES (${sprayerId}, ${farmId}, 'Pulvé face par face', 'sprayer')`;
    // Bâtiments IGN chargés : une maison à ~8 m.
    await sql`INSERT INTO znt_receptors (id, farm_id, source, category, ign_usage, geom)
      VALUES ('BAT-TEST-MAISON', ${farmId}, 'ign_building', 'dwelling', 'Résidentiel', ST_GeomFromText(${HOUSE}, 4326))`;
    await sql`INSERT INTO znt_syncs (farm_id, bounds, items) VALUES (${farmId}, ST_MakeEnvelope(0.49, 44.79, 0.51, 44.81, 4326), 1)`;
  });
  afterAll(async () => {
    await sql`DELETE FROM stock_movements WHERE farm_id = ${farmId}`;
    await sql`DELETE FROM interventions WHERE farm_id = ${farmId}`;
    await teardown(sql, farmId, [userId]);
    await sql`DELETE FROM phyto_usages WHERE product_id IN (${PRODUCT}, ${CMR})`;
    await sql`DELETE FROM phyto_risks WHERE product_id IN (${PRODUCT}, ${CMR})`;
    await sql`DELETE FROM phyto_products WHERE id IN (${PRODUCT}, ${CMR})`;
    await sql.end();
  });

  const send = (method: string, path: string, body?: unknown) => app.request(`${base}${path}`, { method, headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const spraying = (extra: object = {}, article = fongiId) => ({
    procedure: "spraying",
    periods: [{ startedAt: "2025-06-10T06:00:00Z", stoppedAt: "2025-06-10T08:00:00Z" }],
    targets: [{ kind: "land_parcel", id: parcelId }],
    inputs: [{ articleId: article, quantity: 1, per: "hectare" }],
    ...extra,
  });
  type Check = { level: string; checks: { level: string; indicators: { code: string; level: string; message: string }[]; receptorZnt?: { category: string; distanceM: number }[] }[] };
  const check = async (body: object) => (await (await send("POST", "/phyto/check", body)).json()) as Check;
  const znt = (r: Check) => r.checks[0]!.indicators.find((i) => i.code === "znt_buildings");

  it("Z1 : maison à ~8 m d'une vigne, ZNT de 10 m : alerte", async () => {
    const r = await check(spraying());
    expect(znt(r)).toMatchObject({ level: "warning", message: expect.stringMatching(/^ZNT bâtiments non respectée : Habitation « Résidentiel » à [78] m de Vigne du bourg, ZNT de 10 m \(10 m \(culture haute/) });
    expect(r.checks[0]!.receptorZnt).toEqual(expect.arrayContaining([expect.objectContaining({ category: "dwelling", distanceM: 10 })]));
    expect(r.level).toBe("warning");
  });

  it("Z2 : charte et pulvérisateur à 66 % : 5 m, respectée", async () => {
    expect((await send("PUT", "/settings/znt", { charter: { department: "de la Charente", approvedOn: "2022-06-01" }, farmDwelling: "rule", livestockM: 0, vulnerableM: 10, otherM: 0, products: {} })).status).toBe(200);
    expect((await send("PUT", `/equipments/${sprayerId}/spraying`, { driftReductionPct: 66 })).status).toBe(200);
    const r = await check(spraying({ tools: [{ equipmentId: sprayerId }] }));
    expect(znt(r)).toMatchObject({ level: "ok", message: expect.stringMatching(/^ZNT riverains de 5 m respectée \(.*réduite à 5 m \(charte de la Charente, pulvérisateur à 66 %\)\)/) });
    // Sans le pulvérisateur, pas de réduction.
    expect(znt(await check(spraying()))?.level).toBe("warning");
    const settings = await (await send("GET", "/settings/znt")).json();
    expect(settings).toMatchObject({ isDefault: false, settings: { charter: { department: "de la Charente" } }, rulesVersion: expect.stringMatching(/4 mai 2017/) });
  });

  it("Z3 : produit CMR 1 : 20 m malgré la charte et le matériel", async () => {
    const r = await check(spraying({ tools: [{ equipmentId: sprayerId }] }, cmrId));
    expect(znt(r)).toMatchObject({ level: "warning", message: expect.stringMatching(/ZNT de 20 m \(20 m \(produit CMR 1, sans réduction possible\)\)/) });
  });

  it("D1 : une intervention réalisée dans la ZNT s'enregistre sans motif", async () => {
    const id = crypto.randomUUID();
    expect((await send("POST", "/interventions", { id, procedure: "spraying" })).status).toBe(201);
    const done = await send("POST", `/interventions/${id}/complete`, spraying());
    expect(done.status).toBe(200);
    const saved = (await done.json()).intervention;
    expect(saved.compliance.level).toBe("warning");
    expect(saved.compliance.checks[0].indicators.map((i: { code: string }) => i.code)).toContain("znt_buildings");
  });

  it("Z5 et D4 : le bâtiment de la ferme remplace le bâtiment IGN ; son usage décide de la ZNT", async () => {
    await sql`INSERT INTO places (id, farm_id, name) VALUES (${houseId}, ${farmId}, 'Maison des vignes')`;
    await sql`INSERT INTO place_versions (id, place_id, kind, source, footprint, valid, usage)
      VALUES (${crypto.randomUUID()}, ${houseId}, 'building', 'manual', ST_GeomFromText(${HOUSE}, 4326), tstzrange('2020-01-01', NULL), 'storage')`;
    // Stockage : pas de ZNT, et le bâtiment IGN qu'il recouvre ne compte plus.
    expect(znt(await check(spraying()))?.level).toBe("ok");
    // Habitation de la ferme : règle riverains (10 m).
    expect((await send("POST", `/places/${houseId}/versions`, { on: "2020-01-01", usage: "dwelling" })).status).toBe(200);
    const r = await check(spraying());
    expect(znt(r)).toMatchObject({ level: "warning", message: expect.stringMatching(/Habitation de la ferme « Maison des vignes » à [78] m/) });
    const { items } = (await (await send("GET", "/places?at=2025-06-10T12:00:00Z")).json()) as { items: { id: string; version: { usage: string | null } }[] };
    expect(items.find((p) => p.id === houseId)?.version.usage).toBe("dwelling");
  });

  it("Z11 : bâtiments non chargés : information, distance non vérifiée", async () => {
    await sql`DELETE FROM znt_syncs WHERE farm_id = ${farmId}`;
    await sql`DELETE FROM place_versions WHERE place_id = ${houseId}`;
    await sql`DELETE FROM znt_receptors WHERE farm_id = ${farmId}`;
    const r = await check(spraying());
    expect(znt(r)).toMatchObject({ level: "info", message: "ZNT bâtiments : bâtiments IGN non chargés autour de la ferme, distance non vérifiée." });
  });
});
