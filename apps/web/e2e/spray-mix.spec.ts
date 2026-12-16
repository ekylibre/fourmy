import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { E2E_USER, login } from "./shared";

/**
 * Préparation de la bouillie (issue #223) sur une ferme neuve : une vigne de
 * 7,24 ha, un pulvérisateur traîné de 18 m (largeur de l'avatar), un
 * fongicide fictif. On saisit les caractéristiques du pulvérisateur (débit
 * calculé 7,56 ha/h), puis une pulvérisation : 150 l/ha préremplis, 1 086 l en
 * 2 cuves ; on passe à 200 l/ha, on enregistre, la fiche montre 1 448 l.
 * Ferme et produit effacés à la fin.
 */
const PRODUCT = 99_000_502;
const AMM = "9900502";

test("ferme neuve : caractéristiques du pulvérisateur, préparation de la bouillie, volume enregistré", async ({ page }) => {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  const farm = crypto.randomUUID();
  const parcel = crypto.randomUUID();
  const campaign = crypto.randomUUID();
  const sprayer = crypto.randomUUID();
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  try {
    await sql`INSERT INTO lexicon_packages (name, version, source, rows) VALUES ('phytosanitary', 'test-fourmy', 'test', 0) ON CONFLICT DO NOTHING`;
    await sql`INSERT INTO taxonomy (reference_name, parent, rank, label) VALUES
      ('vitis', 'vitaceae', 'genus', 'Vigne'), ('vitaceae', 'plant', 'family', 'Vitacées'), ('plant', NULL, NULL, 'Plante')
      ON CONFLICT (reference_name) DO NOTHING`;
    await sql`INSERT INTO phyto_products (id, amm, name, other_names, natures, state, started_on)
      VALUES (${PRODUCT}, ${AMM}, 'FONGI BOUILLIE E2E', '{}', '{Fongicide}', 'authorized', '2015-01-01') ON CONFLICT DO NOTHING`;
    await sql`INSERT INTO phyto_usages (id, product_id, phrase, crop_label, species, target_label, dose_quantity, dose_unit_label, state)
      VALUES ('e2e-bouillie-u1', ${PRODUCT}, 'Vigne*Mildiou', 'Vigne', '{vitis}', 'Mildiou', 2, 'L/ha', 'authorized') ON CONFLICT DO NOTHING`;

    await sql`INSERT INTO farms (id, name) VALUES (${farm}, 'Ferme e2e bouillie')`;
    await sql`INSERT INTO memberships (id, farm_id, user_id, role) VALUES (gen_random_uuid(), ${farm}, ${E2E_USER}, 'owner')`;
    await sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${parcel}, ${farm}, 'Vigne des cuves')`;
    await sql`INSERT INTO land_parcel_versions (id, land_parcel_id, shape, area_m2, valid)
      VALUES (gen_random_uuid(), ${parcel},
              ST_GeomFromText('MULTIPOLYGON(((0.6 44.8,0.6034 44.8,0.6034 44.8024,0.6 44.8024,0.6 44.8)))', 4326), 72400, tstzrange('2024-01-01', NULL))`;
    await sql`INSERT INTO campaigns (id, farm_id, year, starts_on, stops_on) VALUES (${campaign}, ${farm}, 2026, '2026-01-01', '2026-12-31')`;
    await sql`INSERT INTO productions (id, farm_id, campaign_id, land_parcel_id, nature, species, cultivation)
      VALUES (gen_random_uuid(), ${farm}, ${campaign}, ${parcel}, 'vine', 'Ugni blanc', 'vitis')`;
    await sql`INSERT INTO articles (id, farm_id, name, kind, unit, amm) VALUES (gen_random_uuid(), ${farm}, 'Fongi bouillie e2e', 'phyto', 'Litre', ${AMM})`;
    await sql`INSERT INTO equipments (id, farm_id, name, kind, equipment_type, avatar)
      VALUES (${sprayer}, ${farm}, 'Pulvé e2e', 'trailed_equipment', 'trailed_sprayer', ${sql.json({ workingWidthM: 18 })})`;

    await login(page);
    await expect(page.getByRole("link", { name: /Ferme e2e bouillie/ })).toBeVisible();

    // C1 : caractéristiques du pulvérisateur, débit calculé.
    await page.goto(`/f/${farm}/equipments/${sprayer}`);
    const box = page.getByLabel("Pulvérisation");
    await expect(box.getByRole("textbox", { name: /Largeur de travail/ })).toHaveValue("18", { timeout: 15_000 });
    await box.getByRole("textbox", { name: /Capacité de la cuve/ }).fill("1000");
    await box.getByRole("textbox", { name: /Volume de bouillie habituel/ }).fill("150");
    await box.getByRole("textbox", { name: /Vitesse d'avancement/ }).fill("6");
    await box.getByRole("textbox", { name: /Rendement de chantier/ }).fill("70");
    await expect(box.getByLabel("Débit de chantier", { exact: true })).toContainText("7,56 ha/h");
    await box.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByText("Caractéristiques de pulvérisation enregistrées.")).toBeVisible();

    // C3 puis C5 : pulvérisation, 150 l/ha préremplis, 1 086 l en 2 cuves ; 200 l/ha enregistrés.
    await page.goto(`/f/${farm}/interventions?at=2026-06-10`);
    const button = page.getByRole("button", { name: "Nouvelle intervention" });
    await expect(button).toBeEnabled({ timeout: 15_000 });
    await button.click();
    const form = page.getByRole("form", { name: "Saisie de l'intervention" });
    await form.getByRole("combobox", { name: "Intervention" }).fill("sans fertilisation");
    await page.getByRole("option", { name: "Pulvérisation (sans fertilisation)" }).click();
    await form.getByRole("combobox", { name: "Parcelles" }).click();
    await page.getByRole("option", { name: /Vigne des cuves/ }).click();
    await form.getByRole("combobox", { name: "Matériels" }).click();
    await page.getByRole("option", { name: "Pulvé e2e" }).click();
    await form.getByRole("combobox", { name: "Produit" }).click();
    await page.getByRole("option", { name: /Fongi bouillie e2e/ }).click();
    await form.getByRole("textbox", { name: "Quantité" }).fill("2");

    const prep = form.getByLabel("Préparation de la bouillie");
    const volume = prep.getByRole("textbox", { name: "Volume de bouillie (l/ha)" });
    await expect(volume).toHaveValue("150", { timeout: 15_000 });
    await expect(prep.getByText(/Total :/)).toContainText(/1\s086 l/);
    const tanks = prep.getByRole("table", { name: "Préparation cuve par cuve" });
    await expect(tanks.getByRole("row", { name: /Cuve 1/ })).toContainText(/1\s000/);
    await expect(tanks.getByRole("row", { name: /Cuve 1/ })).toContainText("13,33");
    await expect(tanks.getByRole("row", { name: /Cuve 2/ })).toContainText("86");
    await expect(prep.getByLabel("Durée du chantier")).toContainText("55 min");

    await volume.fill("200");
    await expect(prep.getByText(/Total :/)).toContainText(/1\s448 l/);
    await form.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByText("Intervention enregistrée.")).toBeVisible();

    const [i] = await sql`SELECT id, spraying FROM interventions WHERE farm_id = ${farm}`;
    expect(i!.spraying).toEqual({ volumeLPerHa: 200, split: "full", sprayerId: null });
    await page.goto(`/f/${farm}/interventions/${i!.id}`);
    const sheet = page.getByLabel("Préparation de la bouillie");
    await expect(sheet).toContainText(/Volume de bouillie : 200 l\/ha, 1\s448 l/, { timeout: 15_000 });
    await expect(sheet.getByRole("table", { name: "Préparation cuve par cuve" }).getByRole("row", { name: /Cuve 2/ })).toContainText("448");
    expect(crashes).toEqual([]);
  } finally {
    await sql`DELETE FROM stock_movements WHERE farm_id = ${farm}`;
    await sql`DELETE FROM interventions WHERE farm_id = ${farm}`;
    await sql`DELETE FROM farms WHERE id = ${farm}`;
    await sql`DELETE FROM phyto_usages WHERE product_id = ${PRODUCT}`;
    await sql`DELETE FROM phyto_products WHERE id = ${PRODUCT}`;
    await sql.end();
  }
});
