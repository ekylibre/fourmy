import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import { createDb } from "@fourmy/db";
import { phytoRegister, phytoRegisterCsv } from "../src/repos/registers.js";
import { setupFarm, teardown } from "./helpers.js";

/**
 * Registre phyto et noms des cultures (issue #221, lot RN5) : les colonnes du
 * registre ne changent pas (non-régression), la culture est le nom de la
 * culture en place à la date du traitement (`fourmy_production_at`), l'espèce
 * en repli. Données inventées.
 */
const url = process.env.DATABASE_URL;

describe.skipIf(!url)("registre phyto : nom de la culture en place (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  const db = createDb(url!);
  let farmId = "";
  let userId = "";
  const parcel = crypto.randomUUID();
  const bare = crypto.randomUUID();
  const product = crypto.randomUUID();
  const maize = crypto.randomUUID();
  const cover = crypto.randomUUID();

  const treat = async (parcelId: string, day: string) => {
    const id = crypto.randomUUID();
    await sql`INSERT INTO interventions (id, farm_id, procedure, status, started_at, stopped_at, origin)
              VALUES (${id}, ${farmId}, 'spraying', 'done', ${`${day}T08:00:00Z`}, ${`${day}T10:00:00Z`}, 'web')`;
    await sql`INSERT INTO intervention_parameters (id, intervention_id, role, ref_type, ref_id) VALUES (${crypto.randomUUID()}, ${id}, 'target', 'land_parcel', ${parcelId})`;
    await sql`INSERT INTO intervention_parameters (id, intervention_id, role, ref_type, ref_id, quantity, unit)
              VALUES (${crypto.randomUUID()}, ${id}, 'input', 'article', ${product}, 1.5, 'liter')`;
  };

  beforeAll(async () => {
    ({ farmId, userId } = await setupFarm(sql, "Ferme test registre nommé"));
    const campaign = crypto.randomUUID();
    await sql`INSERT INTO campaigns (id, farm_id, year, starts_on, stops_on) VALUES (${campaign}, ${farmId}, 2026, '2026-01-01', '2026-12-31')`;
    await sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${parcel}, ${farmId}, 'Bernessard'), (${bare}, ${farmId}, 'La Lande')`;
    for (const id of [parcel, bare])
      await sql`INSERT INTO land_parcel_versions (id, land_parcel_id, shape, area_m2, valid)
                VALUES (${crypto.randomUUID()}, ${id}, ST_GeomFromText('MULTIPOLYGON(((0.5 44.8,0.5013 44.8,0.5013 44.8009,0.5 44.8009,0.5 44.8)))', 4326), 20000, tstzrange('2025-01-01', NULL))`;
    await sql`INSERT INTO articles (id, farm_id, name, kind, unit, amm) VALUES (${product}, ${farmId}, 'Désherbant test', 'phyto', 'liter', '9999999')`;
    // Maïs puis couvert : le traitement de mai tombe sur le maïs.
    await sql`INSERT INTO productions (id, farm_id, campaign_id, land_parcel_id, nature, species, started_on, stopped_on)
              VALUES (${maize}, ${farmId}, ${campaign}, ${parcel}, 'field_crop', 'zea_mays', '2026-04-15', '2026-09-30'),
                     (${cover}, ${farmId}, ${campaign}, ${parcel}, 'field_crop', 'sinapis_alba', '2026-10-05', '2026-12-31')`;
    await sql`UPDATE productions SET name = 'Bernessard - Maïs grain' WHERE id = ${maize}`;
    await treat(parcel, "2026-05-10");
    await treat(parcel, "2026-11-02");
    await treat(bare, "2026-05-10");
  });
  afterAll(async () => {
    await teardown(sql, farmId, [userId]);
    await sql.end();
  });

  it("colonnes inchangées, culture = nom de la culture en place à la date", async () => {
    const entries = await phytoRegister(db, farmId, 2026);
    expect(entries.map((e) => [e.doneOn.slice(0, 10), e.parcelName, e.areaM2, e.productName, e.amm, e.quantity, e.unit])).toEqual([
      ["2026-05-10", "Bernessard", 20000, "Désherbant test", "9999999", 1.5, "liter"],
      ["2026-05-10", "La Lande", 20000, "Désherbant test", "9999999", 1.5, "liter"],
      ["2026-11-02", "Bernessard", 20000, "Désherbant test", "9999999", 1.5, "liter"],
    ]);
    const cover = (await sql<{ name: string }[]>`SELECT name FROM productions WHERE species = 'sinapis_alba' AND farm_id = ${farmId}`)[0]!.name;
    expect(entries.map((e) => e.crop)).toEqual(["Bernessard - Maïs grain", undefined, cover]);
    expect(phytoRegisterCsv(entries).split("\r\n")[0]).toBe("Date;Parcelle;Surface (ha);Culture;Produit;N° AMM;Dose;Unité;Applicateur");
  });

  it("le registre suit un renommage (noms actuels, D12)", async () => {
    await sql`UPDATE productions SET name = 'Maïs du bas', name_mode = 'manual' WHERE id = ${maize}`;
    const entries = await phytoRegister(db, farmId, 2026);
    expect(entries[0]!.crop).toBe("Maïs du bas");
  });
});
