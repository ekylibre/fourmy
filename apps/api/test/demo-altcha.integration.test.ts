import { afterAll, afterEach, beforeAll, describe, expect, it } from "vitest";
import postgres from "postgres";
import { solveChallenge, type Challenge } from "altcha-lib";
import { deriveKey } from "altcha-lib/algorithms/pbkdf2";
import { createApp } from "../src/app.js";
import { db } from "../src/db.js";
import { upsertLocalUser } from "../src/users.js";
import { resetAltchaRegistry } from "../src/demo/altcha.js";
import { TEST_PASSWORD } from "./helpers.js";

/** ALTCHA sur la connexion de la démo, avec better-auth et la base : la preuve valide ouvre la session, une seule fois. */
const app = createApp();
const email = `${crypto.randomUUID()}@test.fourmy`;

async function payload(): Promise<string> {
  const challenge = (await (await app.request("/api/v1/demo/altcha")).json()) as Challenge;
  const solution = await solveChallenge({ challenge, deriveKey });
  return Buffer.from(JSON.stringify({ challenge, solution })).toString("base64");
}

const signIn = (headers: Record<string, string> = {}) =>
  app.request("/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json", ...headers },
    body: JSON.stringify({ email, password: TEST_PASSWORD }),
  });

describe("ALTCHA de la démo : connexion réelle", () => {
  beforeAll(async () => {
    await upsertLocalUser(db(), { email, password: TEST_PASSWORD });
  });
  afterEach(() => {
    delete process.env.FOURMY_DEMO;
    delete process.env.FOURMY_DEMO_ALTCHA_SECRET;
    delete process.env.FOURMY_DEMO_ALTCHA_COST;
    resetAltchaRegistry();
  });
  afterAll(async () => {
    const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    await sql`DELETE FROM users WHERE email = ${email}`;
    await sql.end();
  });

  it("en démo : preuve valide → session ; la même preuve rejouée → 403", async () => {
    process.env.FOURMY_DEMO = "1";
    process.env.FOURMY_DEMO_ALTCHA_SECRET = "s".repeat(32);
    process.env.FOURMY_DEMO_ALTCHA_COST = "10";
    const p = await payload();
    const ok = await signIn({ "x-altcha": p });
    expect(ok.status).toBe(200);
    expect(ok.headers.get("set-auth-token")).toBeTruthy();
    expect((await signIn({ "x-altcha": p })).status).toBe(403);
  });

  it("hors démo : connexion comme avant, sans preuve", async () => {
    expect((await signIn()).status).toBe(200);
  });
});
