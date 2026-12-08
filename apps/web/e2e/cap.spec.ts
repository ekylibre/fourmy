import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { login } from "./shared";

/**
 * Déclaration PAC (lot PA6) sur la ferme pilote viticole, campagne 2027 :
 * préparer le brouillon depuis les cultures, corriger un îlot découvert
 * (IP04), compléter la culture de la parcelle créée depuis l'alerte n°610,
 * puis exporter le dossier telepac. Retour après dépôt (lot PA7) : le fichier
 * exporté, réimporté comme dossier déposé, ne montre aucun écart et archive
 * le brouillon ; l'import est ensuite annulé. Le brouillon est effacé avant et
 * après, l'identité de la ferme (que l'import complète) remise en état.
 */
const FARM = process.env.E2E_FARM_ID ?? "a3803fc8-5e47-589c-8d8b-266d5930080f";
const YEAR = 2027;

let identity: { siret: string | null; pacage: string | null; legal_name: string | null; email: string | null } | undefined;
let startedAt = new Date();

async function clean() {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  try {
    await sql`DELETE FROM cap_declarations WHERE farm_id = ${FARM} AND year = ${YEAR} AND status IN ('draft', 'archived')`;
    if (identity) {
      // Après le parcours : import de ce test (annulé) retiré, identité de la ferme d'avant.
      await sql`DELETE FROM import_runs WHERE farm_id = ${FARM} AND started_at >= ${startedAt} AND status = 'reverted'`;
      await sql`UPDATE farms SET siret = ${identity.siret}, pacage = ${identity.pacage}, legal_name = ${identity.legal_name}, email = ${identity.email} WHERE id = ${FARM}`;
    } else {
      [identity] = await sql<NonNullable<typeof identity>[]>`SELECT siret, pacage, legal_name, email FROM farms WHERE id = ${FARM}`;
      startedAt = new Date();
    }
  } finally {
    await sql.end();
  }
}

test("préparer la déclaration PAC, corriger IP04, compléter la culture, exporter", async ({ page }) => {
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  await clean();
  try {
    await login(page);
    await expect(page.getByRole("link", { name: /Ferme pilote — viticulture/ })).toBeVisible();
    await page.goto(`/f/${FARM}/pac/${YEAR}`);
    await page.getByRole("button", { name: `Préparer la déclaration ${YEAR}` }).click();
    await expect(page.getByText(/brouillon · révision 0/)).toBeVisible();

    // Brouillon réduit à l'îlot 1 (les parcelles de la ferme pilote se recouvrent, et chaque
    // vigne attend le choix de sa précision), dont la parcelle est retirée : IP04 au rechargement.
    const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    try {
      const [d] = await sql<{ id: string }[]>`SELECT id FROM cap_declarations WHERE farm_id = ${FARM} AND year = ${YEAR} AND status = 'draft'`;
      await sql`DELETE FROM cap_islets WHERE declaration_id = ${d!.id} AND number <> 1`;
      await sql`DELETE FROM cap_landscape_items WHERE declaration_id = ${d!.id}`;
      await sql`DELETE FROM cap_parcels WHERE islet_id IN (SELECT id FROM cap_islets WHERE declaration_id = ${d!.id})`;
    } finally {
      await sql.end();
    }
    await page.reload();

    await page.getByRole("tab", { name: /Alertes/ }).click();
    const blocking = page.getByRole("list", { name: "Alertes bloquantes" });
    const ip04 = blocking.getByRole("listitem", { name: "Alerte IP04" });
    await expect(ip04).toBeVisible();
    await ip04.getByRole("button", { name: "Corriger" }).click();
    await expect(page.getByText(/Correction IP04 appliquée/)).toBeVisible();

    // La parcelle créée est sans culture (n°610) : centrer, l'ouvrir sur la carte, la compléter.
    const missing = blocking.getByRole("listitem", { name: "Alerte 610" });
    await expect(missing).toBeVisible();
    await missing.getByRole("button", { name: "Centrer" }).click();
    const map = page.getByTestId("cap-map");
    await expect(map.locator("canvas")).toBeVisible();
    await page.waitForTimeout(1_000);
    const box = (await map.boundingBox())!;
    await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
    const sheet = page.getByLabel("Fiche de l'objet PAC");
    await expect(sheet.getByRole("heading", { name: /^Parcelle / })).toBeVisible();
    await sheet.getByRole("combobox", { name: "Culture", exact: true }).fill("VRC");
    await page.getByRole("option", { name: /^VRC/ }).click();
    const precision = sheet.getByRole("combobox", { name: "Précision", exact: true });
    if (await precision.isVisible()) {
      await precision.click();
      await page.getByRole("option").first().click();
    }
    await sheet.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByText(/Enregistré · aucune alerte bloquante/)).toBeVisible();

    // Export du dossier telepac.
    await page.getByRole("tab", { name: "Ma déclaration" }).click();
    await expect(page.getByRole("list", { name: "Vérifications avant dépôt" }).getByText("Aucune alerte bloquante")).toBeVisible();
    const download = page.waitForEvent("download");
    await page.getByRole("button", { name: "Dossier telepac (XML)" }).click();
    const file = await download;
    expect(file.suggestedFilename()).toMatch(new RegExp(`^telepac-.*-${YEAR}-brouillon\\.xml$`));
    const saved = test.info().outputPath(`Dossier-PAC-${YEAR}.xml`);
    await file.saveAs(saved);

    // Retour après dépôt : le dossier déposé (ici, le fichier tel quel) réimporté.
    await page.goto(`/f/${FARM}/imports`);
    await page.locator('input[type="file"][accept*=".xml"]').setInputFiles(saved);
    const apercu = page.getByLabel("Aperçu de l'import");
    await expect(apercu).toBeVisible({ timeout: 30_000 });
    await expect(apercu.getByText(`Brouillon PAC ${YEAR} : écart avec le dossier déposé`)).toBeVisible();
    await expect(apercu.getByText(/Aucun écart/)).toBeVisible();
    await apercu.getByRole("button", { name: "Importer" }).click();
    const rapport = page.getByLabel("Rapport de l'import");
    await expect(rapport).toBeVisible({ timeout: 120_000 });
    await expect(rapport.getByText("Brouillon PAC archivé")).toBeVisible();

    await page.goto(`/f/${FARM}/pac/${YEAR}?status=archived`);
    await expect(page.getByText("brouillon archivé", { exact: true })).toBeVisible();
    await expect(page.getByText(/Aucun écart/)).toBeVisible();
    await page.getByRole("tab", { name: "Ma déclaration" }).click();
    await expect(page.getByRole("button", { name: "Récapitulatif (CSV)" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Dossier telepac (XML)" })).toHaveCount(0);

    // Annulation de l'import : le brouillon revient.
    await page.goto(`/f/${FARM}/imports`);
    await page.getByRole("table", { name: "Imports de la ferme" }).getByRole("button", { name: /^Ouvrir l'import du/ }).first().click();
    await page.getByLabel("Rapport de l'import").getByRole("button", { name: "Annuler l'import" }).click();
    await page.getByRole("dialog", { name: "Annuler cet import ?" }).getByRole("button", { name: "Annuler l'import" }).click();
    await expect(page.getByText(/Supprimé :/)).toBeVisible({ timeout: 30_000 });
    await page.goto(`/f/${FARM}/pac/${YEAR}`);
    await expect(page.getByText(/brouillon · révision/)).toBeVisible();
    expect(crashes).toEqual([]);
  } finally {
    await clean();
  }
});
