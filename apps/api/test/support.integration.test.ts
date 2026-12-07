import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from "vitest";
import postgres from "postgres";
import { createApp } from "../src/app.js";
import { setupFarm, teardown } from "./helpers.js";

/**
 * Formulaire « Aide de la recette » (support.ts) : billing simulé (fetch), vraie session, vraie
 * base. L'identité transmise (émetteur, sub, ferme) vient du serveur, jamais du navigateur.
 */
const url = process.env.DATABASE_URL;
const app = createApp();
const ISSUER = "https://id.ekylibre.farm/realms/ekylibre-dev";
const BILLING = "http://billing.test:8000";
const KEY = "cle-de-test-support";
const HELP = "mailto:support-staging@ekylibre.com";

function staging() {
  vi.stubEnv("APP_ENVIRONMENT", "staging");
  vi.stubEnv("FOURMY_SMTP_FROM", "");
  vi.stubEnv("FOURMY_OIDC_ISSUER", ISSUER);
  vi.stubEnv("ZAMMAD_HELP_URL", HELP);
  vi.stubEnv("BILLING_SUPPORT_URL", `${BILLING}/`);
  vi.stubEnv("BILLING_SUPPORT_API_KEY", KEY);
}

/** Remplace l'appel à billing ; les autres appels (s'il y en a) passent. */
function fakeBilling(reply: () => Response | Promise<Response>) {
  const calls: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
  const real = globalThis.fetch;
  vi.spyOn(globalThis, "fetch").mockImplementation(async (input, init) => {
    const target = typeof input === "string" ? input : input instanceof URL ? input.href : input.url;
    if (!target.startsWith(BILLING)) return real(input, init);
    calls.push({ url: target, headers: new Headers(init?.headers), body: JSON.parse(String(init?.body)) });
    return reply();
  });
  return calls;
}

const requestId = () => crypto.randomUUID();

describe.skipIf(!url)("formulaire d'aide de la recette (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let a: Awaited<ReturnType<typeof setupFarm>>;
  let b: Awaited<ReturnType<typeof setupFarm>>;
  const SUB = `kc-${crypto.randomUUID()}`;

  beforeAll(async () => {
    a = await setupFarm(sql, "Ferme Support");
    b = await setupFarm(sql, "Ferme Voisine");
    await sql`INSERT INTO auth_accounts (user_id, account_id, provider_id) VALUES (${a.userId}, ${SUB}, 'ekylibre')`;
  });
  afterEach(() => {
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
  });
  afterAll(async () => {
    await teardown(sql, a.farmId, [a.userId]);
    await teardown(sql, b.farmId, [b.userId]);
    await sql.end();
  });

  const send = (headers: Record<string, string>, body: unknown) =>
    app.request("/api/v1/support/tickets", { method: "POST", headers: { ...headers, "user-agent": "Navigateur/1.0" }, body: JSON.stringify(body) });
  const valid = () => ({ farm_id: a.farmId, subject: "Parcelle absente", message: "La parcelle du Pré ne s'affiche pas.", request_id: requestId(), page_url: "https://fourmy.ekylibre-dev.com/f/x" });

  it("refusé sans session", async () => {
    staging();
    const res = await app.request("/api/v1/support/tickets", { method: "POST", body: "{}" });
    expect(res.status).toBe(401);
  });

  it("404 hors recette, même connecté", async () => {
    vi.stubEnv("APP_ENVIRONMENT", "");
    expect((await send(a.headers, valid())).status).toBe(404);
  });

  it("503 avec le lien d'aide quand le formulaire n'est pas configuré", async () => {
    staging();
    vi.stubEnv("BILLING_SUPPORT_API_KEY", "");
    const res = await send(a.headers, valid());
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ helpUrl: HELP });
  });

  it.each([
    ["objet vide", { subject: "  " }],
    ["objet trop long", { subject: "x".repeat(151) }],
    ["message vide", { message: "" }],
    ["message trop long", { message: "x".repeat(5001) }],
    ["request_id absent", { request_id: undefined }],
    ["request_id pas v4", { request_id: "00000000-0000-7000-8000-000000000001" }],
    ["page_url douteuse", { page_url: "javascript:alert(1)" }],
    ["ferme invalide", { farm_id: "abc" }],
  ])("validation : %s → 400, billing non appelé", async (_, patch) => {
    staging();
    const calls = fakeBilling(() => new Response("{}", { status: 201 }));
    const res = await send(a.headers, { ...valid(), ...patch });
    expect(res.status).toBe(400);
    expect(calls).toHaveLength(0);
  });

  it("transmet à billing l'identité établie par le serveur, et renvoie le numéro du ticket", async () => {
    staging();
    vi.stubEnv("BETTER_AUTH_URL", "https://fourmy.ekylibre-dev.com/");
    const calls = fakeBilling(() => Response.json({ ticket_id: 42, ticket_number: "31042" }, { status: 201 }));
    const body = valid();
    // Champs d'identité glissés par le navigateur : ignorés.
    const res = await send(a.headers, { ...body, issuer: "https://pirate.example", sub: "autre", app: "lyvre", instance_url: "https://pirate.example" });
    expect(res.status).toBe(201);
    expect(await res.json()).toEqual({ ticket_number: "31042" });
    expect(calls).toHaveLength(1);
    const [call] = calls;
    expect(call!.url).toBe(`${BILLING}/internal/support/farms/${a.farmId}/tickets`);
    expect(call!.headers.get("x-billing-support-key")).toBe(KEY);
    expect(call!.body).toEqual({
      issuer: ISSUER,
      sub: SUB,
      app: "fourmy",
      instance_url: "https://fourmy.ekylibre-dev.com",
      page_url: body.page_url,
      subject: body.subject,
      message: body.message,
      request_id: body.request_id,
      user_agent: "Navigateur/1.0",
    });
  });

  it("ferme dont on n'est pas membre : 403, billing non appelé", async () => {
    staging();
    const calls = fakeBilling(() => new Response("{}", { status: 201 }));
    const res = await send(a.headers, { ...valid(), farm_id: b.farmId });
    expect(res.status).toBe(403);
    expect(calls).toHaveLength(0);
  });

  it("compte local sans compte Ekylibre : 403 et lien d'aide", async () => {
    staging();
    const calls = fakeBilling(() => new Response("{}", { status: 201 }));
    const res = await send(b.headers, { ...valid(), farm_id: b.farmId });
    expect(res.status).toBe(403);
    expect(await res.json()).toMatchObject({ title: "Compte Ekylibre requis", helpUrl: HELP });
    expect(calls).toHaveLength(0);
  });

  it.each([
    [403, 403, undefined],
    [404, 403, undefined],
    [409, 409, undefined],
    [422, 422, undefined],
    [429, 429, undefined],
    [401, 503, HELP],
    [500, 503, HELP],
    [503, 503, HELP],
  ])("billing répond %i → %i", async (billingStatus, status, help) => {
    staging();
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    fakeBilling(() => Response.json({ detail: "secret" }, { status: billingStatus }));
    const res = await send(a.headers, valid());
    expect(res.status).toBe(status);
    const json = await res.json();
    expect(json.helpUrl).toBe(help);
    if (status === 409) expect(json.title).toBe("Support pas encore prêt");
    // Ni la clé ni le message dans les journaux.
    for (const args of warn.mock.calls) expect(JSON.stringify(args)).not.toMatch(new RegExp(`${KEY}|Pré`));
  });

  it("billing injoignable : 503 et lien d'aide", async () => {
    staging();
    vi.spyOn(console, "warn").mockImplementation(() => {});
    fakeBilling(() => {
      throw new TypeError("fetch failed");
    });
    const res = await send(a.headers, valid());
    expect(res.status).toBe(503);
    expect(await res.json()).toMatchObject({ helpUrl: HELP });
  });
});
