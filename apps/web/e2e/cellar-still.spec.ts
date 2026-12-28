import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { E2E_USER, login } from "./shared";

/**
 * Onglet Chai de la fiche matériel (issue #232) sur une ferme neuve et
 * inventée : une activité de vigne, un matériel sans rôle de chai. On le
 * déclare alambic depuis l'onglet Chai, puis on ouvre une première chauffe
 * avec ce matériel : sa capacité s'affiche, sans le message « aucun
 * alambic ». Ferme effacée à la fin.
 */
test("ferme viticole neuve : alambic déclaré dans l'onglet Chai, reconnu à la saisie d'une chauffe", async ({ page }) => {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  const farm = crypto.randomUUID();
  const still = crypto.randomUUID();
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  try {
    await sql`INSERT INTO farms (id, name) VALUES (${farm}, 'Ferme e2e alambic')`;
    await sql`INSERT INTO memberships (id, farm_id, user_id, role) VALUES (gen_random_uuid(), ${farm}, ${E2E_USER}, 'owner')`;
    await sql`INSERT INTO activities (id, farm_id, name, family) VALUES (gen_random_uuid(), ${farm}, 'Vigne e2e', 'vine_farming')`;
    await sql`INSERT INTO equipments (id, farm_id, name, kind) VALUES (${still}, ${farm}, 'Alambic e2e', 'trailed_equipment')`;

    await login(page);
    await expect(page.getByRole("link", { name: /Ferme e2e alambic/ })).toBeVisible();

    // Onglet Chai : le matériel devient un alambic de 25 hl.
    await page.goto(`/f/${farm}/equipments/${still}`);
    await page.getByRole("tab", { name: "Chai" }).click({ timeout: 15_000 });
    await expect(page).toHaveURL(/[?&]tab=cellar/);
    const block = page.getByRole("tabpanel", { name: "Chai" });
    await expect(block).toContainText("Ni alambic, ni pressoir, ni pompe.");
    await block.getByRole("button", { name: "Modifier" }).click();
    await block.getByText("Alambic", { exact: true }).click();
    await block.getByRole("textbox", { name: "Chaudière (hl)" }).fill("25");
    await block.getByRole("textbox", { name: "Charge (hl)" }).fill("25");
    await block.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByText("Matériel de chai enregistré.")).toBeVisible();
    await expect(page.getByText("Alambic : chaudière de 25 hl, charge de 25 hl.")).toBeVisible();
    await expect(page.getByLabel("Activité de l'alambic")).toContainText(/Aucune chauffe sur la campagne/);

    // Première chauffe avec ce matériel : l'alambic est reconnu.
    await page.goto(`/f/${farm}/interventions/new?procedure=first_heating&status=done`);
    const form = page.getByRole("form", { name: "Saisie de l'intervention" });
    await form.getByRole("combobox", { name: "Matériels" }).click({ timeout: 15_000 });
    await page.getByRole("option", { name: "Alambic e2e" }).click();
    const op = form.getByLabel("Opération de chai");
    await expect(op.getByText("Alambic e2e : chaudière de 25 hl, charge de 25 hl.")).toBeVisible({ timeout: 15_000 });
    await expect(op.getByText(/Aucun des matériels choisis/)).toHaveCount(0);
    expect(crashes).toEqual([]);
  } finally {
    await sql`DELETE FROM farms WHERE id = ${farm}`;
    await sql.end();
  }
});
