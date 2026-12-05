import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import type { VinePlantingCreate } from "@fourmy/contracts";
import { db } from "../src/db.js";
import { createPlanting, grubPlanting, listPlantings, movePlanting, parcelVineSummary, patchPlanting } from "../src/repos/vine-plantings.js";
import { setupFarm, teardown } from "./helpers.js";

/**
 * Vigne, lot VI1 (migration 0090) : plantations datées sous la parcelle,
 * cloisonnées par ferme ; corrections, déplacement et arrachage en versions.
 * Données inventées.
 */
const url = process.env.DATABASE_URL;

const COGNAC = "Vin destiné à l'élaboration de Cognac Petite Champagne ou Petite Fine Champagne";

const planting = (over: Partial<VinePlantingCreate> = {}): VinePlantingCreate => ({
  cadastralRef: "17999-000-0A-0123",
  orderNo: "00001",
  source: "cvi",
  landParcelId: null,
  areaM2: 2476,
  varietyCode: "1631",
  varietyLabel: "UGNI BLANC B",
  color: "Blanc",
  rootstockCode: null,
  rootstockLabel: null,
  productCode: "1B608E",
  productLabel: COGNAC,
  cru: "Petite Champagne",
  plantedOn: "2007-05-15",
  plantingCampaign: "2006-2007",
  plantSpacingCm: 110,
  rowSpacingCm: 300,
  motive: "Replantation",
  productionStartOverride: null,
  status: "planted",
  validFrom: "2020-01-01T00:00:00Z",
  ...over,
});

describe.skipIf(!url)("vigne : plantations (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  const farms: { farmId: string; userId: string }[] = [];
  const parcelA = crypto.randomUUID();
  const parcelB = crypto.randomUUID();
  let ctx: { now: string; newId: () => string; actor: string; origin: "web" };

  beforeAll(async () => {
    farms.push(await setupFarm(sql, "Ferme test vigne"), await setupFarm(sql, "Ferme voisine vigne"));
    const farmId = farms[0]!.farmId;
    ctx = { now: "2026-06-01T10:00:00Z", newId: () => crypto.randomUUID(), actor: farms[0]!.userId, origin: "web" };
    await sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${parcelA}, ${farmId}, 'Les Grands Champs'), (${parcelB}, ${farmId}, 'Le Puits')`;
  });
  afterAll(async () => {
    for (const f of farms) await teardown(sql, f.farmId, [f.userId]);
    await sql.end();
  });

  it("crée une plantation et calcule densité et entrée en production", async () => {
    const p = await createPlanting(db(), farms[0]!.farmId, ctx, planting({ landParcelId: parcelA }));
    expect(p).toMatchObject({ cadastralRef: "17999-000-0A-0123", landParcelId: parcelA, appellation: "cognac", firstProductionCampaign: 2009, productionRule: "appellation" });
    expect(p.densityPerHa).toBeCloseTo(3030.3, 1);
    const young = await createPlanting(db(), farms[0]!.farmId, ctx, planting({ orderNo: "00002", landParcelId: parcelA, areaM2: 1000, plantedOn: "2025-09-10", plantingCampaign: "2025-2026" }));
    expect(young.firstProductionCampaign).toBe(2028);
  });

  it("refuse une plantation en double (même référence et même numéro d'ordre)", async () => {
    await expect(createPlanting(db(), farms[0]!.farmId, ctx, planting())).rejects.toThrow();
  });

  it("un surgreffage crée une version datée et garde l'historique", async () => {
    const [p] = await listPlantings(db(), farms[0]!.farmId, { at: "2026-06-01T00:00:00Z", landParcelId: parcelA });
    const after = await patchPlanting(db(), farms[0]!.farmId, ctx, p!.id, { varietyLabel: "COLOMBARD B", varietyCode: "1640", plantedOn: "2026-04-20", at: "2026-04-20T00:00:00Z" });
    expect(after.varietyLabel).toBe("COLOMBARD B");
    expect(after.validFrom).toBe("2026-04-20T00:00:00.000Z");
    const before = await listPlantings(db(), farms[0]!.farmId, { at: "2025-01-01T00:00:00Z", landParcelId: parcelA });
    expect(before.find((x) => x.id === p!.id)?.varietyLabel).toBe("UGNI BLANC B");
    const audit = await sql`SELECT action, diff FROM audit_log WHERE entity = 'vine_planting' AND entity_id = ${p!.id} ORDER BY at`;
    expect(audit.map((a) => a.action)).toEqual(["create", "version"]);
  });

  it("refuse une date d'effet antérieure à la dernière version", async () => {
    const [p] = (await listPlantings(db(), farms[0]!.farmId, { landParcelId: parcelA, at: "2026-06-01T00:00:00Z" })).filter((x) => x.orderNo === "00001");
    await expect(patchPlanting(db(), farms[0]!.farmId, ctx, p!.id, { motive: "Autre", at: "2026-01-01T00:00:00Z" })).rejects.toThrow(/plus récente/);
  });

  it("déplace une plantation vers une autre parcelle, puis l'arrache", async () => {
    const [p] = (await listPlantings(db(), farms[0]!.farmId, { landParcelId: parcelA, at: "2026-06-01T00:00:00Z" })).filter((x) => x.orderNo === "00002");
    const moved = await movePlanting(db(), farms[0]!.farmId, ctx, p!.id, parcelB, "2026-05-01T00:00:00Z");
    expect(moved.landParcelId).toBe(parcelB);
    expect(await listPlantings(db(), farms[0]!.farmId, { landParcelId: parcelB, at: "2026-04-30T00:00:00Z" })).toHaveLength(0);
    const partial = await grubPlanting(db(), farms[0]!.farmId, ctx, p!.id, { at: "2026-05-10T00:00:00Z", remainingAreaM2: 400 });
    expect(partial.areaM2).toBe(400);
    const grubbed = await grubPlanting(db(), farms[0]!.farmId, ctx, p!.id, { at: "2026-05-20T00:00:00Z" });
    expect(grubbed.status).toBe("grubbed");
  });

  it("résume la parcelle à la campagne viticole", async () => {
    // Le 15 décembre 2025 : campagne viticole 2026 (V10). La plantation de
    // septembre 2025 (après le 31 juillet) ne produit qu'en 2028.
    const s = await parcelVineSummary(db(), farms[0]!.farmId, parcelA, "2025-12-15T10:00:00Z");
    expect(s).toMatchObject({ campaign: 2026, plantingCount: 2, areaM2: 3476, youngAreaM2: 1000, productiveAreaM2: 2476, dominantVariety: { label: "UGNI BLANC B", share: 1 } });
    // Juin 2026 : la jeune plantation est partie sur l'autre parcelle ; la
    // plantation surgreffée en avril 2026 ne produit qu'en 2028.
    const after = await parcelVineSummary(db(), farms[0]!.farmId, parcelA, "2026-06-01T10:00:00Z");
    expect(after).toMatchObject({ campaign: 2026, youngAreaM2: 2476, productiveAreaM2: 0 });
  });

  it("une autre ferme ne voit pas ces plantations (RLS)", async () => {
    expect(await listPlantings(db(), farms[1]!.farmId, { at: "2026-06-01T00:00:00Z" })).toEqual([]);
  });

  it("refuse deux versions qui se chevauchent", async () => {
    const [p] = await listPlantings(db(), farms[0]!.farmId, { landParcelId: parcelA, at: "2026-06-01T00:00:00Z" });
    await expect(
      sql`INSERT INTO vine_planting_versions (id, planting_id, farm_id, area_m2, variety_label, status, valid)
          VALUES (${crypto.randomUUID()}, ${p!.id}, ${farms[0]!.farmId}, 100, 'X', 'planted', tstzrange('2026-05-01', NULL))`,
    ).rejects.toThrow();
  });

  it("refuse une référence cadastrale mal formée", async () => {
    await expect(createPlanting(db(), farms[0]!.farmId, ctx, planting({ cadastralRef: "17999-A-0123", orderNo: "00009" }))).rejects.toThrow();
  });
});
