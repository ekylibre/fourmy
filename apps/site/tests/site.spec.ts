import { pbkdf2Sync } from "node:crypto";
import AxeBuilder from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

/** Défi ALTCHA de test, peu coûteux, dont la solution est `counter`. */
function contactChallenge(counter: number) {
  const nonce = "00112233445566778899aabbccddeeff";
  const salt = "ffeeddccbbaa99887766554433221100";
  const password = Buffer.alloc(20);
  password.write(nonce, "hex");
  password.writeUInt32BE(counter, 16);
  const derivedKey = pbkdf2Sync(password, Buffer.from(salt, "hex"), 10, 32, "sha256").toString("hex");
  const parameters = { algorithm: "PBKDF2/SHA-256", nonce, salt, cost: 10, keyLength: 32, keyPrefix: derivedKey.slice(0, 32) };
  return { challenge: { parameters, signature: "test" }, derivedKey };
}

const PAGES = ["/", "/fonctionnalites/", "/comparatif/", "/changelog/", "/installer/", "/demo/", "/contact/", "/mentions-legales/", "/donnees-personnelles/"];

test("« Essayer la démo » en haut à droite mène à la démo", async ({ page }) => {
  await page.goto("/");
  const demo = page.getByTestId("demo");
  await expect(demo).toBeVisible();
  await expect(demo).toHaveAttribute("href", "/demo/");
  const box = (await demo.boundingBox())!;
  const viewport = page.viewportSize()!;
  expect(box.x + box.width).toBeGreaterThan(viewport.width * 0.6);
  expect(box.y).toBeLessThan(120);
});

test("page démo : lien vers demo.fourmy.org", async ({ page }) => {
  await page.goto("/demo/");
  await expect(page.getByTestId("demo-open")).toHaveAttribute("href", /^https:\/\/demo\.fourmy\.org/);
  await expect(page.locator("main")).not.toContainText("Se connecter");
});

test("version et nouveautés calculées depuis l'historique", async ({ page }) => {
  await page.goto("/changelog/");
  const version = (await page.getByTestId("version").textContent())!.replace("Version ", "").trim();
  expect(version).toMatch(/^\d+\.\d+\.\d+$/);
  // La version actuelle peut n'avoir aucune entrée publique (correctif masqué
  // par « Public: non ») : on vérifie seulement que des versions sont listées.
  await expect(page.getByRole("heading", { level: 2, name: /^\d+\.\d+\.\d+/ }).first()).toBeVisible();
  await expect(page.locator(".release li").first()).toBeVisible();
  // Chaque livraison a sa page, et le flux RSS la reprend.
  await page.getByRole("link", { name: /^Page de la version / }).first().click();
  await expect(page.getByRole("heading", { level: 1, name: /^\d+\.\d+\.\d+/ })).toBeVisible();
  const rss = await page.request.get("/changelog/rss.xml");
  expect(rss.ok()).toBe(true);
  expect(await rss.text()).toContain("<item><title>");
  // Aucun jargon interne publié.
  await expect(page.locator("main")).not.toContainText(/agent [A-G0]\b|feat\(|sc:/);
});

test("formulaire de contact : champs, piège invisible, consentement", async ({ page }) => {
  await page.goto("/contact/");
  await expect(page.getByRole("textbox", { name: "Nom" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "E-mail" })).toBeVisible();
  await expect(page.getByRole("checkbox")).toBeVisible();
  await expect(page.locator('input[name="website"]')).not.toBeInViewport();
  expect(Number(await page.locator("#startedAt").inputValue())).toBeGreaterThan(0);
});

test("formulaire de contact : la preuve anti-robot est calculée puis envoyée ; un refus est expliqué", async ({ page }) => {
  const { challenge, derivedKey } = contactChallenge(7);
  let refuse = true;
  await page.route("**/api/public/contact/defi", (route) => route.fulfill({ json: challenge }));
  await page.route("**/api/public/contact", (route) =>
    refuse ? route.fulfill({ status: 422, json: { ok: false, erreur: "robot" } }) : route.fulfill({ json: { ok: true } }));
  await page.goto("/contact/");
  await page.getByRole("textbox", { name: "Nom" }).fill("Camille Martin");
  await page.getByRole("textbox", { name: "E-mail" }).fill("camille@example.org");
  await page.getByRole("textbox", { name: "Message" }).fill("Bonjour, une question.");
  await page.getByRole("checkbox").check();
  await page.getByRole("button", { name: "Envoyer" }).click();
  await expect(page.getByRole("alert")).toContainText("anti-robot");
  refuse = false;
  const sent = page.waitForRequest((request) => request.method() === "POST");
  await page.getByRole("button", { name: "Envoyer" }).click();
  const body = (await sent).postDataJSON();
  expect(JSON.parse(atob(body.altcha))).toEqual({ challenge, solution: { counter: 7, derivedKey } });
  await expect(page.getByRole("status")).toContainText("Merci");
});

for (const path of PAGES) {
  test(`accessibilité ${path}`, async ({ page }) => {
    await page.goto(path);
    const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa"]).analyze();
    expect(violations.map((v) => `${v.id} : ${v.nodes.length}`)).toEqual([]);
  });
}

test("menu : comparatif, nouveautés et installer ; plus de roadmap", async ({ page }) => {
  await page.goto("/");
  const nav = page.getByRole("navigation", { name: "Navigation principale" });
  await expect(nav.getByRole("link")).toHaveText(["Fonctionnalités", "Comparatif", "Nouveautés", "Installer", "Contact"]);
});

test("fonctionnalités rangées par module", async ({ page }) => {
  await page.goto("/fonctionnalites/");
  await expect(page.getByRole("navigation", { name: "Modules" }).getByRole("link").first()).toBeVisible();
  await expect(page.getByRole("heading", { level: 2, name: "Réglementaire" })).toBeVisible();
  await expect(page.getByRole("heading", { level: 3, name: "Contrôle réglementaire des traitements" })).toBeVisible();
});

test("comparatif : chaque case d'un autre logiciel renvoie à sa source", async ({ page }) => {
  await page.goto("/comparatif/");
  const table = page.getByRole("table", { name: /^Fourmy comparé à/ });
  await expect(table.locator("thead").getByRole("columnheader")).toHaveText([/Critère/, /Fourmy/, /MesParcelles/, /Smag Farmer/, /Geofolia/]);
  await expect(table.getByRole("row").filter({ hasText: "Registre phytosanitaire" }).getByRole("link")).toHaveCount(4);
  // Prix publics : chaque prix d'un autre logiciel renvoie à la page qui l'affiche.
  const prices = page.getByRole("table", { name: /^Prix publics/ });
  await expect(prices.getByRole("row").filter({ hasText: "MesParcelles" })).toContainText("400 € HT");
  await expect(prices.getByRole("row").filter({ hasText: /MesParcelles|Smag Farmer|Geofolia/ }).getByRole("link")).toHaveCount(3);
});
