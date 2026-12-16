import { expect, test } from "@playwright/test";
import postgres from "postgres";
import { E2E_USER, login } from "./shared";

/**
 * Bâtiments (issue #230, jalon B1) sur une ferme neuve, sans bâtiment : depuis
 * le chai, « Nouveau bâtiment », contour dessiné sur la photo aérienne autour
 * du siège, puis une cuve rangée dedans. Le dessin évite de dépendre des
 * tuiles BD TOPO de l'IGN en CI (le clic sur un bâtiment IGN est couvert par
 * les tests de l'API, avec un faux IGN). La ferme est effacée à la fin.
 */
test("ferme neuve : du chai vide au bâtiment dessiné, puis à la cuve", async ({ page }) => {
  const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  const farm = crypto.randomUUID();
  const crashes: string[] = [];
  page.on("pageerror", (e) => crashes.push(e.message));
  try {
    await sql`INSERT INTO farms (id, name) VALUES (${farm}, 'Ferme e2e bâtiments')`;
    await sql`INSERT INTO memberships (id, farm_id, user_id, role) VALUES (gen_random_uuid(), ${farm}, ${E2E_USER}, 'owner')`;
    // Siège : la carte de création s'ouvre dessus, à l'échelle d'un bâtiment.
    // (la ferme reçoit son siège à la création : on lui donne une position).
    await sql`UPDATE farm_sites SET location = ST_SetSRID(ST_MakePoint(-0.3, 45.7), 4326), location_source = 'manual'
              WHERE farm_id = ${farm} AND is_headquarters`;

    await login(page);
    await expect(page.getByRole("link", { name: /Ferme e2e bâtiments/ })).toBeVisible();
    await page.goto(`/f/${farm}/cellar`);
    await expect(page.getByText("Pas encore de bâtiment")).toBeVisible();
    await page.getByRole("button", { name: "Nouveau bâtiment" }).click();

    const form = page.getByRole("form", { name: "Nouveau lieu" });
    await form.getByRole("textbox", { name: "Nom" }).fill("Chai e2e");
    await form.getByRole("button", { name: "Dessiner le contour" }).click();
    const map = page.getByLabel("Carte des bâtiments");
    await expect(map.locator("canvas")).toBeVisible({ timeout: 30_000 });
    const box = (await map.boundingBox())!;
    const cx = box.x + box.width / 2;
    const cy = box.y + box.height / 2;
    // Un rectangle d'une quarantaine de mètres sur trente au zoom 17, fermé sur son premier point.
    await page.mouse.click(cx - 30, cy - 20);
    await page.mouse.click(cx + 30, cy - 20);
    await page.mouse.click(cx + 30, cy + 20);
    await page.mouse.click(cx - 30, cy + 20);
    await page.mouse.click(cx - 30, cy - 20);
    await expect(form.getByText(/Contour dessiné : [\d\s ]+ m²/)).toBeVisible();
    await form.getByRole("textbox", { name: "Hauteur (m)" }).fill("7");
    await form.getByRole("button", { name: "Créer" }).click();
    await expect(page.getByText("Bâtiment « Chai e2e » créé.")).toBeVisible();

    const [place] = await sql`SELECT v.kind, v.source, v.height_m::float8 AS h, ST_Area(v.footprint::geography) AS area
                              FROM places p JOIN place_versions v ON v.place_id = p.id WHERE p.farm_id = ${farm} AND p.name = 'Chai e2e'`;
    expect(place).toMatchObject({ kind: "building", source: "manual", h: 7 });
    expect(place!.area).toBeGreaterThan(100);
    expect(place!.area).toBeLessThan(10_000);

    // Le chai propose maintenant de créer une cuve dans ce bâtiment.
    await page.getByRole("button", { name: "Nouveau contenant" }).click();
    const tank = page.getByRole("form", { name: "Contenant" });
    await tank.getByRole("textbox", { name: "Nom" }).fill("Cuve e2e");
    await expect(tank.getByRole("combobox", { name: "Bâtiment" })).toHaveValue("Chai e2e");
    await tank.getByRole("textbox", { name: "Capacité (l)" }).fill("5000");
    await tank.getByRole("button", { name: "Enregistrer" }).click();
    await expect(page.getByText("Contenant créé.")).toBeVisible();
    await expect(page.getByRole("button", { name: "Contenu de Cuve e2e" })).toBeVisible();

    // Ma ferme › Bâtiments : le chai et sa cuve.
    await page.goto(`/f/${farm}/farm?tab=places`);
    const row = page.getByRole("table", { name: "Bâtiments et lieux de stockage" }).getByRole("row", { name: /Chai e2e/ });
    await expect(row).toContainText("Bâtiment");
    await expect(row).toContainText("7 m");
    expect(crashes).toEqual([]);
  } finally {
    await sql`DELETE FROM farms WHERE id = ${farm}`;
    await sql.end();
  }
});
