import { randomUUID } from "node:crypto";
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { E2E_USER, login } from "./shared";

/**
 * Vigne, lot VI5 : l'assistant avec un CVI. Dépôt du CVI synthétique,
 * aperçu, étape « Vigne » (parcelles orphelines, une regroupée avec une
 * autre), import, puis plantations et parcelles en base. Le cadastre
 * synthétique est mis dans le cache de l'API (communes inventées : l'IGN ne
 * les connaît pas). Ferme créée pour l'occasion, supprimée ensuite.
 */
const fixtures = (name: string) => fileURLToPath(new URL(`../../../packages/importers/test/fixtures/${name}`, import.meta.url));
const CVI = fixtures("cvi-synthetique.csv");
const cadastre = JSON.parse(readFileSync(fixtures("cadastre-synthetique.json"), "utf8")) as Record<string, { geometry: unknown; properties: { contenance?: number } }>;
const farmId = randomUUID();
const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });

test.beforeAll(async () => {
  await sql`INSERT INTO farms (id, name) VALUES (${farmId}, 'Ferme e2e vigne')`;
  await sql`INSERT INTO memberships (id, farm_id, user_id, role) VALUES (gen_random_uuid(), ${farmId}, ${E2E_USER}, 'owner')`;
  for (const [idu, f] of Object.entries(cadastre)) {
    await sql`
      INSERT INTO cadastral_parcels_cache (idu, insee, prefix, section, number, contenance_m2, shape, fetched_at)
      VALUES (${idu}, ${idu.slice(0, 5)}, ${idu.slice(5, 8)}, ${idu.slice(8, 10)}, ${idu.slice(10)}, ${f.properties.contenance ?? null},
              ST_Multi(ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(f.geometry)}), 4326)), now())
      ON CONFLICT (idu) DO UPDATE SET shape = EXCLUDED.shape, contenance_m2 = EXCLUDED.contenance_m2, fetched_at = now()`;
  }
});
test.afterAll(async () => {
  await sql`DELETE FROM import_runs WHERE farm_id = ${farmId}`;
  await sql`DELETE FROM vine_plantings WHERE farm_id = ${farmId}`;
  await sql`DELETE FROM farms WHERE id = ${farmId}`;
  await sql`DELETE FROM cadastral_parcels_cache WHERE idu = ANY(${Object.keys(cadastre)})`;
  await sql.end();
});

test("assistant avec un CVI : étape « Vigne », regroupement, import des plantations", async ({ page }) => {
  test.setTimeout(240_000);
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  await login(page);
  await expect(page.getByRole("link", { name: /Ferme e2e vigne/ })).toBeVisible({ timeout: 20_000 });
  await page.goto(`/f/${farmId}/onboarding/files`);

  await expect(page.getByRole("heading", { name: "Mes fichiers" })).toBeVisible({ timeout: 20_000 });
  await page.locator('input[type="file"][multiple]').setInputFiles(CVI);
  await expect(page.getByRole("table", { name: "Fichiers déposés" }).getByText("Lu")).toHaveCount(1, { timeout: 60_000 });
  await page.getByRole("button", { name: "Voir l'aperçu" }).click();

  await expect(page.getByLabel("Vigne (CVI)")).toBeVisible({ timeout: 20_000 });
  await page.getByRole("button", { name: "Continuer" }).click();
  await expect(page.getByRole("heading", { name: "Rapprochements" })).toBeVisible();
  await expect(page.getByText("5. Vigne")).toBeVisible();
  await page.getByRole("button", { name: "Continuer" }).click();

  // Étape « Vigne » : aucune parcelle dans la ferme, les parcelles cadastrales connues sont à créer.
  await expect(page.getByRole("heading", { name: "Vigne", level: 1 })).toBeVisible();
  const table = page.getByRole("table", { name: "Rattachement des parcelles cadastrales" });
  await expect(table.getByText("à créer")).toHaveCount(5, { timeout: 30_000 });
  await expect(table.getByText("inconnue du cadastre")).toHaveCount(1);
  await expect(page.getByTestId("vine-match-map")).toBeVisible();
  await page.getByRole("combobox", { name: "Rattachement de D 300" }).click();
  await page.getByRole("option", { name: "Regrouper dans « Le Puits »" }).click();
  await expect(page.getByRole("combobox", { name: "Rattachement de D 300" })).toHaveValue("Regrouper dans « Le Puits »", { timeout: 20_000 });
  await page.getByRole("button", { name: "Continuer" }).click();

  await expect(page.getByRole("heading", { name: "Paramétrage" })).toBeVisible();
  await page.getByRole("button", { name: "Continuer" }).click();
  await expect(page.getByRole("heading", { name: "Import", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "Lancer l'import" }).click();
  await expect(page.getByLabel("Rapport de l'import")).toHaveCount(1, { timeout: 120_000 });
  await expect(page.getByRole("table", { name: "Vigne (CVI)" })).toBeVisible();

  const [farm] = await sql<{ parcels: number; plantings: number; puits: number }[]>`
    SELECT (SELECT count(*) FROM land_parcels WHERE farm_id = ${farmId})::int AS parcels,
           (SELECT count(*) FROM vine_plantings WHERE farm_id = ${farmId})::int AS plantings,
           (SELECT count(DISTINCT v.planting_id) FROM vine_planting_versions v JOIN land_parcels lp ON lp.id = v.land_parcel_id
             WHERE lp.farm_id = ${farmId} AND lp.name = 'Le Puits')::int AS puits`;
  // 5 parcelles cadastrales connues, deux regroupées : 4 parcelles ; 12 plantations dont celles de C 102 et D 300 sur « Le Puits ».
  expect(farm).toEqual({ parcels: 4, plantings: 12, puits: expect.any(Number) });
  expect(farm!.puits).toBeGreaterThanOrEqual(2);
  expect(crashes).toEqual([]);
});
