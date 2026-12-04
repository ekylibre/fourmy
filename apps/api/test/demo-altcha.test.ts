import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { solveChallenge, type Challenge } from "altcha-lib";
import { deriveKey } from "altcha-lib/algorithms/pbkdf2";
import { createApp } from "../src/app.js";
import { ALTCHA_TTL_MS, altchaEnabled, createDemoChallenge, resetAltchaRegistry, verifyDemoPayload } from "../src/demo/altcha.js";

/** ALTCHA sur la connexion de la démo : défi, vérification, rejeu, expiration. */
const SECRET = "s".repeat(32);

async function solved(challenge?: Challenge): Promise<string> {
  const c = challenge ?? (await createDemoChallenge());
  const solution = await solveChallenge({ challenge: c, deriveKey });
  return Buffer.from(JSON.stringify({ challenge: c, solution })).toString("base64");
}

describe("ALTCHA de la démo", () => {
  beforeEach(() => {
    process.env.FOURMY_DEMO = "1";
    process.env.FOURMY_DEMO_ALTCHA_SECRET = SECRET;
    process.env.FOURMY_DEMO_ALTCHA_COST = "10"; // calcul rapide dans les tests
    resetAltchaRegistry();
  });
  afterEach(() => {
    delete process.env.FOURMY_DEMO;
    delete process.env.FOURMY_DEMO_ALTCHA_SECRET;
    delete process.env.FOURMY_DEMO_ALTCHA_COST;
    vi.useRealTimers();
  });

  it("actif seulement en démo, avec un secret assez long", () => {
    expect(altchaEnabled()).toBe(true);
    process.env.FOURMY_DEMO_ALTCHA_SECRET = "court";
    expect(altchaEnabled()).toBe(false);
    process.env.FOURMY_DEMO_ALTCHA_SECRET = SECRET;
    delete process.env.FOURMY_DEMO;
    expect(altchaEnabled()).toBe(false);
  });

  it("défi signé, PBKDF2, expiration à 20 min", async () => {
    const now = Date.now();
    const c = await createDemoChallenge(now);
    expect(c.signature).toBeTruthy();
    expect(c.parameters).toMatchObject({ algorithm: "PBKDF2/SHA-256", cost: 10 });
    expect(c.parameters.expiresAt).toBe(Math.floor((now + ALTCHA_TTL_MS) / 1000));
  });

  it("solution valide acceptée une fois, puis refusée (rejeu)", async () => {
    const payload = await solved();
    expect(await verifyDemoPayload(payload)).toBe("ok");
    expect(await verifyDemoPayload(payload)).toBe("replayed");
  });

  it("absente, illisible, trafiquée ou signée par un autre secret : refusée", async () => {
    expect(await verifyDemoPayload(undefined)).toBe("missing");
    expect(await verifyDemoPayload("")).toBe("missing");
    expect(await verifyDemoPayload("pas du base64 json")).toBe("invalid");
    const c = await createDemoChallenge();
    const solution = await solveChallenge({ challenge: c, deriveKey });
    const forged = { challenge: { ...c, parameters: { ...c.parameters, cost: 1 } }, solution };
    expect(await verifyDemoPayload(Buffer.from(JSON.stringify(forged)).toString("base64"))).toBe("invalid");
    const unsigned = { challenge: { parameters: c.parameters }, solution };
    expect(await verifyDemoPayload(Buffer.from(JSON.stringify(unsigned)).toString("base64"))).toBe("invalid");
    const other = await solved();
    process.env.FOURMY_DEMO_ALTCHA_SECRET = "t".repeat(32);
    expect(await verifyDemoPayload(other)).toBe("invalid");
  });

  it("défi expiré refusé", async () => {
    const payload = await solved();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.now() + ALTCHA_TTL_MS + 60_000);
    expect(await verifyDemoPayload(payload)).toBe("expired");
  });

  it("route du défi : 200 sans cache en démo, 404 sinon", async () => {
    const app = createApp();
    const res = await app.request("/api/v1/demo/altcha");
    expect(res.status).toBe(200);
    expect(res.headers.get("cache-control")).toBe("no-store");
    expect(await res.json()).toMatchObject({ parameters: { algorithm: "PBKDF2/SHA-256" }, signature: expect.any(String) });
    delete process.env.FOURMY_DEMO;
    expect((await app.request("/api/v1/demo/altcha")).status).toBe(404);
  });

  it("connexion en démo sans preuve, ou avec une preuve fausse : 403 avant better-auth", async () => {
    const app = createApp();
    const signIn = (headers: Record<string, string>) =>
      app.request("/api/auth/sign-in/email", {
        method: "POST",
        headers: { "content-type": "application/json", ...headers },
        body: JSON.stringify({ email: "demo@ekylibre.org", password: "demo-gaec-joulin" }),
      });
    const none = await signIn({});
    expect(none.status).toBe(403);
    expect(none.headers.get("content-type")).toContain("application/problem+json");
    expect(await none.json()).toMatchObject({ code: "demo_altcha", detail: "Preuve anti-robot absente." });
    expect((await signIn({ "x-altcha": "Zm9v" })).status).toBe(403);
  });
});
