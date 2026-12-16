import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { E2E_USER, login } from "./shared";

/**
 * ZNT bâtiments (issue #222) sur une ferme neuve : une vigne, une habitation
 * saisie à ~8 m de son bord (lieu saisi par l'exploitant, sans dépendre de la
 * BD TOPO de l'IGN en CI), un fongicide fictif. La pulvérisation donne
 * l'alerte, la zone travaillée est réduite depuis le formulaire, puis le
 * registre phyto compte la surface réduite. Ferme et produit effacés à la fin.
 */
const PRODUCT = 99_000_201;
const AMM = "9900201";

test("ferme neuve : alerte ZNT bâtiments, zone travaillée réduite, registre sur la surface réduite", async ({ page }) => {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  const farm = crypto.randomUUID();
  const parcel = crypto.randomUUID();
  const campaign = crypto.randomUUID();
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  try {
    await sql`INSERT INTO lexicon_packages (name, version, source, rows) VALUES ('phytosanitary', 'test-fourmy', 'test', 0) ON CONFLICT DO NOTHING`;
    await sql`INSERT INTO taxonomy (reference_name, parent, rank, label) VALUES
      ('vitis', 'vitaceae', 'genus', 'Vigne'), ('vitaceae', 'plant', 'family', 'Vitacées'), ('plant', NULL, NULL, 'Plante')
      ON CONFLICT (reference_name) DO NOTHING`;
    await sql`INSERT INTO phyto_products (id, amm, name, other_names, natures, state, started_on)
      VALUES (${PRODUCT}, ${AMM}, 'FONGI E2E', '{}', '{Fongicide}', 'authorized', '2015-01-01') ON CONFLICT DO NOTHING`;
    await sql`INSERT INTO phyto_usages (id, product_id, phrase, crop_label, species, target_label, dose_quantity, dose_unit_label, state)
      VALUES ('e2e-znt-u1', ${PRODUCT}, 'Vigne*Mildiou', 'Vigne', '{vitis}', 'Mildiou', 2, 'L/ha', 'authorized') ON CONFLICT DO NOTHING`;

    await sql`INSERT INTO farms (id, name) VALUES (${farm}, 'Ferme e2e ZNT')`;
    await sql`INSERT INTO memberships (id, farm_id, user_id, role) VALUES (gen_random_uuid(), ${farm}, ${E2E_USER}, 'owner')`;
    await sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${parcel}, ${farm}, 'Vigne du bourg')`;
    await sql`INSERT INTO land_parcel_versions (id, land_parcel_id, shape, area_m2, valid)
      VALUES (gen_random_uuid(), ${parcel},
              ST_GeomFromText('MULTIPOLYGON(((0.5 44.8,0.5013 44.8,0.5013 44.8009,0.5 44.8009,0.5 44.8)))', 4326), 10287, tstzrange('2024-01-01', NULL))`;
    await sql`INSERT INTO campaigns (id, farm_id, year, starts_on, stops_on) VALUES (${campaign}, ${farm}, 2026, '2026-01-01', '2026-12-31')`;
    await sql`INSERT INTO productions (id, farm_id, campaign_id, land_parcel_id, nature, species, cultivation)
      VALUES (gen_random_uuid(), ${farm}, ${campaign}, ${parcel}, 'vine', 'Ugni blanc', 'vitis')`;
    await sql`INSERT INTO articles (id, farm_id, name, kind, unit, amm) VALUES (gen_random_uuid(), ${farm}, 'Fongi e2e', 'phyto', 'Litre', ${AMM})`;
    // Habitation saisie par l'exploitant, à ~8 m à l'est de la vigne ; bâtiments IGN « chargés ».
    await sql`INSERT INTO znt_receptors (id, farm_id, source, category, name, geom)
      VALUES ('manual-e2e-maison', ${farm}, 'manual', 'dwelling', 'Maison voisine',
              ST_GeomFromText('POLYGON((0.5014 44.8004,0.5015 44.8004,0.5015 44.8005,0.5014 44.8005,0.5014 44.8004))', 4326))`;
    await sql`INSERT INTO znt_syncs (farm_id, bounds, items) VALUES (${farm}, ST_MakeEnvelope(0.49, 44.79, 0.51, 44.81, 4326), 0)`;

    await login(page);
    await expect(page.getByRole("link", { name: /Ferme e2e ZNT/ })).toBeVisible();
    await page.goto(`/f/${farm}/interventions?at=2026-06-10`);
    const button = page.getByRole("button", { name: "Nouvelle intervention" });
    await expect(button).toBeEnabled({ timeout: 15_000 });
    await button.click();
    const form = page.getByRole("form", { name: "Saisie de l'intervention" });
    await form.getByRole("combobox", { name: "Intervention" }).fill("sans fertilisation");
    await page.getByRole("option", { name: "Pulvérisation (sans fertilisation)" }).click();
    await form.getByRole("combobox", { name: "Parcelles" }).click();
    await page.getByRole("option", { name: /Vigne du bourg/ }).click();
    await form.getByRole("combobox", { name: "Produit" }).click();
    await page.getByRole("option", { name: /Fongi e2e/ }).click();
    await form.getByRole("textbox", { name: "Quantité" }).fill("1");

    await expect(form.getByText(/ZNT bâtiments non respectée : Habitation « Maison voisine » à [78] m de Vigne du bourg, ZNT de 10 m/)).toBeVisible({ timeout: 15_000 });
    const panel = form.getByLabel("Réduction de la zone travaillée");
    await panel.getByRole("button", { name: "Réduire la zone travaillée" }).click();
    const preview = panel.getByRole("table", { name: "Aperçu de la réduction" });
    await expect(preview.getByRole("row", { name: /Vigne du bourg/ })).toBeVisible();
    await panel.getByRole("button", { name: "Appliquer" }).click();
    // Zone réduite : le contrôle repasse au vert, le bouton disparaît.
    await expect(form.getByText(/ZNT riverains de 10 m respectée/)).toBeVisible({ timeout: 15_000 });
    await expect(panel).toHaveCount(0);

    await form.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByText("Intervention enregistrée.")).toBeVisible();

    const [target] = await sql`SELECT p.attrs, round(ST_Area(p.working_zone::geography))::int AS zone_m2
                               FROM intervention_parameters p JOIN interventions i ON i.id = p.intervention_id
                               WHERE i.farm_id = ${farm} AND p.role = 'target'`;
    expect(target!.attrs.zntReduction.receptorZnt).toEqual(expect.arrayContaining([{ category: "dwelling", distanceM: 10 }]));
    expect(target!.zone_m2).toBeLessThan(10_287);
    const [reg] = await sql`SELECT area_m2::float8 AS a FROM phyto_register WHERE farm_id = ${farm}`;
    expect(reg!.a).toBe(target!.attrs.workedAreaM2);
    expect(reg!.a).toBeLessThan(10_287);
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
