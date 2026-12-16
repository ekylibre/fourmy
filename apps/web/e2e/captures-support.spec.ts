import { fileURLToPath } from "node:url";
import { expect, test, type Locator, type Page } from "@playwright/test";
import postgres from "postgres";
import { E2E_USER, login } from "./shared";

/**
 * Captures des fiches de support (doc/support, lot DS9), sur la ferme de
 * démonstration GAEC JOULIN (ekylibre/demo-data, CC-BY-SA) : jamais sur une
 * ferme réelle. Lancées à la demande, pas en CI :
 *   pnpm --filter @fourmy/api demo:load
 *   CAPTURES=1 DATABASE_URL=… pnpm --filter @fourmy/web exec playwright test e2e/captures-support.spec.ts
 * (API et application démarrées, comme pour le parcours e2e ; E2E_BASE_URL
 * pour viser le serveur de développement). Les images vont dans
 * doc/support/images/FY-xx-sujet-n.png ; rien n'est enregistré dans la ferme.
 */
test.skip(!process.env.CAPTURES, "Captures à la demande : CAPTURES=1");
test.describe.configure({ mode: "serial" });

const FARM = "29832a23-fa8f-587b-b515-88f7ec54e898";
const out = (name: string) => fileURLToPath(new URL(`../../../doc/support/images/${name}.png`, import.meta.url));

/** Ni champ en cours de saisie, ni nom ou photo du compte connecté. */
const tidy = (page: Page) =>
  page.evaluate(() => {
    (document.activeElement as HTMLElement | null)?.blur();
    for (const b of document.querySelectorAll<HTMLElement>('button[aria-label^="Compte de"]')) b.style.visibility = "hidden";
  });

const snap = async (page: Page, name: string, focus?: Locator) => {
  if (focus) await focus.scrollIntoViewIfNeeded();
  await tidy(page);
  await page.screenshot({ path: out(name), animations: "disabled" });
};

const sql = () => postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });

test.beforeAll(async () => {
  const db = sql();
  try {
    const [farm] = await db`SELECT id FROM farms WHERE id = ${FARM}`;
    if (!farm) throw new Error("Ferme de démonstration absente : pnpm --filter @fourmy/api demo:load");
    // Le compte e2e devient responsable le temps des captures ; global-teardown retire ses adhésions.
    await db`INSERT INTO memberships (id, farm_id, user_id, role) VALUES (gen_random_uuid(), ${FARM}, ${E2E_USER}, 'owner')
             ON CONFLICT (farm_id, user_id) DO NOTHING`;
  } finally {
    await db.end();
  }
});

test.beforeEach(async ({ page }) => {
  await login(page);
  await expect(page.getByRole("link", { name: /GAEC JOULIN/ })).toBeVisible();
});

test("tableau de bord, carte, activités, matériels", async ({ page }) => {
  await page.goto(`/f/${FARM}?at=2026-06-15`);
  await expect(page.getByText(/Interventions des 30 derniers jours/)).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1_500);
  await snap(page, "FY-08-tableau-de-bord-1");

  await page.goto(`/f/${FARM}/map?at=2026-06-15`);
  await expect(page.locator(".maplibregl-canvas")).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(4_000);
  await snap(page, "FY-11-plan-2d-1");

  await page.goto(`/f/${FARM}/activities?at=2026-06-15`);
  await expect(page.getByRole("button", { name: "Nouvelle activité" })).toBeVisible();
  await snap(page, "FY-13-activites-1");

  await page.goto(`/f/${FARM}/equipments?at=2026-06-15`);
  await expect(page.getByRole("button", { name: "Nouveau matériel" })).toBeVisible();
  await expect(page.locator("table tbody tr").first()).toBeVisible();
  await snap(page, "FY-44-materiels-1");
});

test("fiche de parcelle", async ({ page }) => {
  const db = sql();
  const [parcel] = await db`SELECT id FROM land_parcels WHERE farm_id = ${FARM} ORDER BY name LIMIT 1`;
  await db.end();
  await page.goto(`/f/${FARM}/land-parcels/${parcel!.id}?at=2026-06-15`);
  await expect(page.getByRole("tab", { name: "Général" })).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(3_000);
  await snap(page, "FY-10-fiche-parcelle-1");
});

test("interventions : liste, récolte, contrôle d'un traitement", async ({ page }) => {
  await page.goto(`/f/${FARM}/interventions?at=2025-04-23`);
  await expect(page.getByRole("button", { name: "Nouvelle intervention" })).toBeVisible();
  await page.waitForTimeout(1_500);
  await snap(page, "FY-20-interventions-1");

  // Formulaire de récolte, jamais enregistré : la section des produits récoltés.
  await page.goto(`/f/${FARM}/interventions?at=2025-07-15`);
  await page.getByRole("button", { name: "Nouvelle intervention" }).click();
  const form = page.getByRole("form", { name: "Saisie de l'intervention" });
  await form.getByRole("combobox", { name: "Intervention" }).fill("Récolte");
  await page.getByRole("option", { name: "Récolte", exact: true }).click();
  await form.getByRole("combobox", { name: "Parcelles" }).click();
  await page.getByRole("option").first().click();
  await page.keyboard.press("Escape");
  const suggestions = form.getByText("Nouveau produit récolté");
  await expect(suggestions).toBeVisible({ timeout: 30_000 });
  await snap(page, "FY-21-recolte-produit-recolte-1", suggestions);

  const db = sql();
  const [spray] = await db`SELECT id FROM interventions WHERE farm_id = ${FARM} AND procedure = 'spraying'
                             AND status = 'done' AND started_at >= '2025-04-01' ORDER BY started_at LIMIT 1`;
  await db.end();
  await page.goto(`/f/${FARM}/interventions/${spray!.id}?at=2025-04-23`);
  const control = page.getByText("Contrôle réglementaire").first();
  await expect(control).toBeVisible({ timeout: 30_000 });
  await page.waitForTimeout(1_500);
  await snap(page, "FY-22-controle-reglementaire-1", control);
});

test("registre phyto", async ({ page }) => {
  await page.goto(`/f/${FARM}/register?at=2025-12-31`);
  await expect(page.getByRole("heading", { name: /Registre phytosanitaire/ }).first()).toBeVisible({ timeout: 30_000 });
  await expect(page.locator("table tbody tr").first()).toBeVisible({ timeout: 30_000 });
  await snap(page, "FY-50-registre-phyto-1");
});
