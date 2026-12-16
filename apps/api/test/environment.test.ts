import { afterEach, describe, expect, it, vi } from "vitest";
import { createApp } from "../src/app.js";
import { checkEnvironment, checkIssuer, EnvironmentMismatch, helpUrl } from "../src/environment.js";
import { supportConfig } from "../src/support.js";

/** APP_ENVIRONMENT : recette ou production, vérifié au démarrage (conception du staging, C-6). */
describe("environnement de la plateforme", () => {
  afterEach(() => vi.unstubAllEnvs());

  it("installation libre : variable absente ou vide", () => {
    expect(checkEnvironment(undefined, "noreply@exemple.fr")).toBe("");
    expect(checkEnvironment("  ", "noreply@exemple.fr")).toBe("");
  });

  it("recette avec un expéditeur de recette, avec ou sans nom affiché", () => {
    expect(checkEnvironment("staging", "Fourmy <noreply@ekylibre-dev.com>")).toBe("staging");
    expect(checkEnvironment(" Staging ", "noreply@EKYLIBRE-DEV.COM")).toBe("staging");
  });

  it("recette sans SMTP : rien à vérifier", () => {
    expect(checkEnvironment("staging", undefined)).toBe("staging");
  });

  it("recette : un expéditeur de production est refusé", () => {
    expect(() => checkEnvironment("staging", "noreply@ekylibre.farm")).toThrow(EnvironmentMismatch);
  });

  it("production : un expéditeur de recette est refusé", () => {
    expect(() => checkEnvironment("production", "noreply@ekylibre-dev.com")).toThrow(/ne peut pas/);
    expect(checkEnvironment("production", "noreply@ekylibre.farm")).toBe("production");
  });

  it.each(["prod", "stagging", "recette", "dev"])("valeur inconnue refusée : %s", (value) => {
    expect(() => checkEnvironment(value, "")).toThrow(/inconnu/);
  });

  it("/api/v1/environment : public en recette", async () => {
    vi.stubEnv("APP_ENVIRONMENT", "staging");
    vi.stubEnv("FOURMY_SMTP_FROM", "noreply@ekylibre-dev.com");
    const res = await createApp().request("/api/v1/environment");
    expect(res.status).toBe(200);
    expect(await res.json()).toEqual({ name: "staging" });
  });

  it("/api/v1/environment : lien d'aide de la recette (ZAMMAD_HELP_URL)", async () => {
    vi.stubEnv("APP_ENVIRONMENT", "staging");
    vi.stubEnv("FOURMY_SMTP_FROM", "noreply@ekylibre-dev.com");
    vi.stubEnv("ZAMMAD_HELP_URL", "https://support.ekylibre.farm/#customer_ticket_new");
    const res = await createApp().request("/api/v1/environment");
    expect(await res.json()).toEqual({ name: "staging", helpUrl: "https://support.ekylibre.farm/#customer_ticket_new" });
  });

  it("/api/v1/environment : formulaire d'aide quand billing est configuré", async () => {
    vi.stubEnv("APP_ENVIRONMENT", "staging");
    vi.stubEnv("FOURMY_SMTP_FROM", "noreply@ekylibre-dev.com");
    vi.stubEnv("ZAMMAD_HELP_URL", "mailto:support-staging@ekylibre.com");
    vi.stubEnv("BILLING_SUPPORT_URL", "http://billing:8000");
    vi.stubEnv("BILLING_SUPPORT_API_KEY", "cle");
    const res = await createApp().request("/api/v1/environment");
    expect(await res.json()).toEqual({ name: "staging", helpUrl: "mailto:support-staging@ekylibre.com", support: "form" });
    // Une seule des deux variables : pas de formulaire.
    vi.stubEnv("BILLING_SUPPORT_API_KEY", "");
    expect(await (await createApp().request("/api/v1/environment")).json()).toEqual({ name: "staging", helpUrl: "mailto:support-staging@ekylibre.com" });
  });

  it("formulaire d'aide : jamais hors recette", () => {
    vi.stubEnv("APP_ENVIRONMENT", "production");
    vi.stubEnv("FOURMY_SMTP_FROM", "noreply@ekylibre.farm");
    vi.stubEnv("BILLING_SUPPORT_URL", "http://billing:8000");
    vi.stubEnv("BILLING_SUPPORT_API_KEY", "cle");
    expect(supportConfig()).toBeNull();
    vi.stubEnv("APP_ENVIRONMENT", "staging");
    vi.stubEnv("FOURMY_SMTP_FROM", "");
    expect(supportConfig()).toEqual({ url: "http://billing:8000", apiKey: "cle" });
    vi.stubEnv("BILLING_SUPPORT_URL", "ftp://billing");
    expect(supportConfig()).toBeNull();
  });

  it("/api/v1/support/tickets : 404 hors recette, 401 sans session en recette", async () => {
    vi.stubEnv("APP_ENVIRONMENT", "");
    expect((await createApp().request("/api/v1/support/tickets", { method: "POST" })).status).toBe(404);
    vi.stubEnv("APP_ENVIRONMENT", "staging");
    vi.stubEnv("FOURMY_SMTP_FROM", "");
    expect((await createApp().request("/api/v1/support/tickets", { method: "POST" })).status).toBe(401);
  });

  it.each([
    ["mailto:support-staging@ekylibre.com", "mailto:support-staging@ekylibre.com"],
    ["https://support.ekylibre.farm/", "https://support.ekylibre.farm/"],
    ["http://support.ekylibre.farm/", null],
    ["javascript:alert(1)", null],
    ["mailto:pas une adresse", null],
    ["", null],
  ])("lien d'aide %s → %s", (value, expected) => {
    expect(helpUrl(value)).toBe(expected);
  });

  it("/api/v1/environment : 404 hors recette", async () => {
    vi.stubEnv("APP_ENVIRONMENT", "");
    expect((await createApp().request("/api/v1/environment")).status).toBe(404);
    vi.stubEnv("APP_ENVIRONMENT", "production");
    vi.stubEnv("FOURMY_SMTP_FROM", "noreply@ekylibre.farm");
    expect((await createApp().request("/api/v1/environment")).status).toBe(404);
  });
});

describe("realm Keycloak selon l'environnement (C-7)", () => {
  const dev = "https://id.ekylibre.farm/realms/ekylibre-dev";
  const prod = "https://id.ekylibre.farm/realms/ekylibre-farm";
  it("accepte le realm de l'environnement, avec ou sans barre finale", () => {
    expect(() => checkIssuer("staging", dev)).not.toThrow();
    expect(() => checkIssuer("staging", `${dev}/`)).not.toThrow();
    expect(() => checkIssuer("production", prod)).not.toThrow();
  });
  it("refuse le realm de l'autre environnement", () => {
    expect(() => checkIssuer("staging", prod)).toThrow(EnvironmentMismatch);
    expect(() => checkIssuer("production", dev)).toThrow(/ekylibre-farm/);
  });
  it("laisse libre une installation hors plateforme, et l'absence d'émetteur", () => {
    expect(() => checkIssuer("", "http://localhost:8080/realms/test")).not.toThrow();
    expect(() => checkIssuer("staging", undefined)).not.toThrow();
  });
});
