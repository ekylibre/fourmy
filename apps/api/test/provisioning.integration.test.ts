import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import postgres from "postgres";
import { createApp } from "../src/app.js";
import { provisioningDeps } from "../src/provisioning/token.js";
import { upsertLocalUser } from "../src/users.js";
import { db } from "../src/db.js";
import { signIn, TEST_PASSWORD } from "./helpers.js";

/**
 * Provisioning par billing (contrat commun v1, docs/provisioning.md) : jeton, création
 * idempotente, état, suspension, usage. Le realm Keycloak est simulé par une clé locale.
 */
const url = process.env.DATABASE_URL;
const ISSUER = "https://id.test/realms/ekylibre-dev";
const app = createApp();

describe.skipIf(!url)("provisioning par billing (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  const farms: string[] = [];
  const emails: string[] = [];
  let key: CryptoKey;
  let otherKey: CryptoKey;
  const saved = { ...process.env };

  const token = (claims: Record<string, unknown> = {}, opts: { issuer?: string; audience?: string; signer?: CryptoKey } = {}) =>
    new SignJWT({ azp: "billing-provisioning", scope: "profile provisioning:fourmy", ...claims })
      .setProtectedHeader({ alg: "RS256", kid: "k1" })
      .setIssuer(opts.issuer ?? ISSUER)
      .setAudience(opts.audience ?? "fourmy")
      .setIssuedAt()
      .setExpirationTime("5m")
      .sign(opts.signer ?? key);
  const call = async (method: string, path: string, body?: unknown, bearer?: string) =>
    app.request(`/api/v1/provisioning${path}`, {
      method,
      headers: { "content-type": "application/json", ...(bearer === "" ? {} : { authorization: `Bearer ${bearer ?? (await token())}` }) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const account = (farmId = crypto.randomUUID(), email = `${crypto.randomUUID()}@test.fourmy`) => {
    farms.push(farmId);
    emails.push(email);
    return {
      idempotency_key: `sub-${farmId}`,
      farm_id: farmId,
      holder: { issuer: ISSUER, sub: crypto.randomUUID(), email, name: "Titulaire Test" },
      farm: { siret: "12345678901234", legal_name: "GAEC des Tests" },
      options: ["paie"],
      quotas: { users: 3 },
    };
  };

  beforeAll(async () => {
    process.env.FOURMY_OIDC_ISSUER = ISSUER;
    const pair = await generateKeyPair("RS256");
    key = pair.privateKey;
    otherKey = (await generateKeyPair("RS256")).privateKey;
    const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
    provisioningDeps.keys = createLocalJWKSet({ keys: [jwk] });
  });

  afterAll(async () => {
    provisioningDeps.keys = null;
    process.env = saved;
    for (const id of farms) await sql`DELETE FROM farms WHERE id = ${id}`;
    if (emails.length) await sql`DELETE FROM users WHERE email IN ${sql(emails)}`;
    await sql.end();
  });

  it("répond à la sonde de santé sans jeton", async () => {
    const res = await call("GET", "/health", undefined, "");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ contract: 1, enabled: true });
  });

  it("refuse un jeton absent, mal signé, d'un autre realm, d'une autre app, sans portée ou d'un autre client", async () => {
    const body = account();
    expect((await call("POST", "/accounts", body, "")).status).toBe(401);
    expect((await call("POST", "/accounts", body, await token({}, { signer: otherKey }))).status).toBe(401);
    expect((await call("POST", "/accounts", body, await token({}, { issuer: "https://id.test/realms/ekylibre-farm" }))).status).toBe(401);
    expect((await call("POST", "/accounts", body, await token({}, { audience: "lyvre" }))).status).toBe(401);
    expect((await call("POST", "/accounts", body, await token({ scope: "provisioning:lyvre" }))).status).toBe(403);
    expect((await call("POST", "/accounts", body, await token({ azp: "fourmy" }))).status).toBe(403);
    // Rien n'a été créé.
    expect(await sql`SELECT 1 FROM farms WHERE id = ${body.farm_id}`).toHaveLength(0);
  });

  it("crée la ferme une seule fois, avec son titulaire responsable, puis renvoie la même", async () => {
    const body = account();
    const first = await call("POST", "/accounts", body);
    expect(first.status).toBe(201);
    expect(await first.json()).toMatchObject({ external_id: body.farm_id, data_mode: "empty" });
    const again = await call("POST", "/accounts", body);
    expect(again.status).toBe(200);
    const [farm] = await sql`SELECT name, siret, status FROM farms WHERE id = ${body.farm_id}`;
    expect(farm).toMatchObject({ name: "GAEC des Tests", siret: "12345678901234", status: "active" });
    const members = await sql`SELECT m.role, u.email FROM memberships m JOIN users u ON u.id = m.user_id WHERE m.farm_id = ${body.farm_id}`;
    expect(members).toEqual([{ role: "owner", email: body.holder.email }]);
    const [link] = await sql`SELECT provider_id FROM auth_accounts a JOIN users u ON u.id = a.user_id
                             WHERE u.email = ${body.holder.email} AND a.account_id = ${body.holder.sub}`;
    expect(link).toEqual({ provider_id: "ekylibre" });
  });

  it("refuse une clé déjà prise par une autre ferme et une ferme Fourmy de même identifiant", async () => {
    const a = account();
    expect((await call("POST", "/accounts", a)).status).toBe(201);
    const b = { ...account(), idempotency_key: a.idempotency_key };
    expect((await call("POST", "/accounts", b)).status).toBe(409);
    const local = crypto.randomUUID();
    farms.push(local);
    await sql`INSERT INTO farms (id, name) VALUES (${local}, 'Ferme locale')`;
    expect((await call("POST", "/accounts", account(local))).status).toBe(409);
    expect((await call("GET", `/accounts/${local}`)).status).toBe(404);
  });

  it("rattache le titulaire à son compte local de même e-mail vérifié, jamais à un compte non vérifié", async () => {
    const email = `${crypto.randomUUID()}@test.fourmy`;
    const userId = await upsertLocalUser(db(), { email, password: TEST_PASSWORD });
    const body = account(undefined, email);
    expect((await call("POST", "/accounts", body)).status).toBe(409);
    expect(await sql`SELECT 1 FROM farms WHERE id = ${body.farm_id}`).toHaveLength(0);
    await sql`UPDATE users SET email_verified = true WHERE id = ${userId}`;
    expect((await call("POST", "/accounts", body)).status).toBe(201);
    const [m] = await sql`SELECT user_id FROM memberships WHERE farm_id = ${body.farm_id}`;
    expect(m!.user_id).toBe(userId);
  });

  it("suspend : l'état le dit et le titulaire n'accède plus à la ferme ; la réactivation rend l'accès", async () => {
    const email = `${crypto.randomUUID()}@test.fourmy`;
    const localId = await upsertLocalUser(db(), { email, password: TEST_PASSWORD });
    await sql`UPDATE users SET email_verified = true WHERE id = ${localId}`;
    const body = account(undefined, email);
    expect((await call("POST", "/accounts", body)).status).toBe(201);
    const session = { authorization: `Bearer ${await signIn(email)}` };
    const farmPath = `/api/v1/farms/${body.farm_id}/farm`;
    expect((await app.request(farmPath, { headers: session })).status).toBe(200);

    const suspended = await call("PATCH", `/accounts/${body.farm_id}`, { status: "suspended", quotas: { users: 1 } });
    expect(suspended.status).toBe(200);
    expect(await suspended.json()).toMatchObject({ status: "suspended", data_mode: "empty", options: ["paie"], quotas: { users: 1 } });
    expect((await app.request(farmPath, { headers: session })).status).toBe(403);

    expect((await call("PATCH", `/accounts/${body.farm_id}`, { status: "active" })).status).toBe(200);
    expect((await app.request(farmPath, { headers: session })).status).toBe(200);
    expect((await call("PATCH", `/accounts/${crypto.randomUUID()}`, { status: "active" })).status).toBe(404);
    expect((await call("PATCH", `/accounts/${body.farm_id}`, {})).status).toBe(400);
  });

  it("le worker laisse de côté une ferme suspendue, et la reprend à la réactivation", async () => {
    const body = account();
    expect((await call("POST", "/accounts", body)).status).toBe(201);
    await sql`INSERT INTO activities (id, farm_id, name, family) VALUES (${crypto.randomUUID()}, ${body.farm_id}, 'Vigne', 'vine_farming')`;
    const vineFarms = async () => (await sql`SELECT farm_id FROM fourmy_vine_farms()`).map((r) => r.farm_id as string);
    expect(await vineFarms()).toContain(body.farm_id);
    await call("PATCH", `/accounts/${body.farm_id}`, { status: "suspended" });
    expect(await vineFarms()).not.toContain(body.farm_id);
    await call("PATCH", `/accounts/${body.farm_id}`, { status: "active" });
    expect(await vineFarms()).toContain(body.farm_id);
  });

  it("donne l'usage agrégé de la ferme", async () => {
    const body = account();
    expect((await call("POST", "/accounts", body)).status).toBe(201);
    const res = await call("GET", `/accounts/${body.farm_id}/usage`);
    expect(res.status).toBe(200);
    const usage = (await res.json()) as Record<string, unknown>;
    expect(usage).toMatchObject({ active_users_7d: 0, counters: { interventions: 0, parcels: 0, documents: 0, imports: 0 }, last_export_at: null });
    expect(usage.storage_bytes).toBeGreaterThan(0);
  });

  it("valide le corps de la création", async () => {
    const bad = { ...account(), farm_id: "pas-un-uuid" };
    const res = await call("POST", "/accounts", bad);
    expect(res.status).toBe(400);
    expect(((await res.json()) as { detail: string }).detail).toContain("farm_id");
  });
});
