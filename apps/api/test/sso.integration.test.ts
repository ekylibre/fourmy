import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createServer, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import postgres from "postgres";

/**
 * Connexion par le compte Ekylibre (sso.ts, lot L5.1) contre un faux Keycloak local :
 * découverte, clés, échange du code. Le parcours complet passe par better-auth : démarrage,
 * retour, vérification de l'ID token, groupe `app:fourmy`, création ou liaison du compte.
 */
const url = process.env.DATABASE_URL;
const REALM = "/realms/ekylibre-dev";

describe.skipIf(!url)("connexion par le compte Ekylibre (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  const emails: string[] = [];
  let server: Server;
  let issuer = "";
  let key: CryptoKey;
  let jwk: JWK;
  /** Revendications de l'ID token que le faux Keycloak renverra au prochain échange. */
  let next: Record<string, unknown> = {};
  let nonce = "";
  let app: ReturnType<typeof import("../src/app.js")["createApp"]>;
  const saved = { ...process.env };

  beforeAll(async () => {
    const pair = await generateKeyPair("RS256");
    key = pair.privateKey;
    jwk = { ...(await exportJWK(pair.publicKey)), kid: "kc1", alg: "RS256", use: "sig" };
    server = createServer(async (req, res) => {
      const path = new URL(req.url ?? "/", issuer).pathname;
      const json = (body: unknown) => {
        res.writeHead(200, { "content-type": "application/json" });
        res.end(JSON.stringify(body));
      };
      if (path === `${REALM}/.well-known/openid-configuration`) {
        return json({
          issuer,
          authorization_endpoint: `${issuer}/protocol/openid-connect/auth`,
          token_endpoint: `${issuer}/protocol/openid-connect/token`,
          userinfo_endpoint: `${issuer}/protocol/openid-connect/userinfo`,
          jwks_uri: `${issuer}/protocol/openid-connect/certs`,
          id_token_signing_alg_values_supported: ["RS256"],
        });
      }
      if (path === `${REALM}/protocol/openid-connect/certs`) return json({ keys: [jwk] });
      if (path === `${REALM}/protocol/openid-connect/token`) {
        const idToken = await new SignJWT({ nonce, email_verified: true, ...next })
          .setProtectedHeader({ alg: "RS256", kid: "kc1" })
          .setIssuer(issuer)
          .setAudience("fourmy")
          .setIssuedAt()
          .setExpirationTime("5m")
          .sign(key);
        return json({ access_token: "opaque", token_type: "Bearer", expires_in: 300, id_token: idToken });
      }
      res.writeHead(404).end();
    });
    await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
    issuer = `http://127.0.0.1:${(server.address() as AddressInfo).port}${REALM}`;
    process.env.FOURMY_OIDC_ISSUER = issuer;
    process.env.FOURMY_OIDC_CLIENT_SECRET = "secret-de-test-du-client-fourmy";
    // Après la configuration : better-auth lit le fournisseur à sa création.
    app = (await import("../src/app.js")).createApp();
  });

  afterAll(async () => {
    process.env = saved;
    if (emails.length) await sql`DELETE FROM users WHERE email IN ${sql(emails)}`;
    await sql.end();
    await new Promise((resolve) => server.close(resolve));
  });

  const cookiesOf = (res: Response) => res.headers.getSetCookie().map((c) => c.split(";")[0]).join("; ");

  /** Démarre la connexion, puis revient de Keycloak avec un code ; renvoie la réponse du retour. */
  async function login(claims: Record<string, unknown>): Promise<Response> {
    const start = await app.request("/api/auth/sign-in/social", {
      method: "POST",
      headers: { "content-type": "application/json", origin: "http://localhost:5173" },
      body: JSON.stringify({ provider: "ekylibre", callbackURL: "/farms", errorCallbackURL: "/login?sso=refused" }),
    });
    expect(start.status).toBe(200);
    const target = new URL(((await start.json()) as { url: string }).url);
    expect(target.origin + target.pathname).toBe(`${issuer}/protocol/openid-connect/auth`);
    expect(target.searchParams.get("code_challenge_method")).toBe("S256");
    nonce = target.searchParams.get("nonce") ?? "";
    next = claims;
    const state = target.searchParams.get("state")!;
    return app.request(`/api/auth/callback/ekylibre?code=code-de-test&state=${encodeURIComponent(state)}`, {
      headers: { cookie: cookiesOf(start) },
    });
  }
  const person = () => {
    const email = `${crypto.randomUUID()}@test.fourmy`;
    emails.push(email);
    return { sub: crypto.randomUUID(), email, name: "Titulaire Test" };
  };

  it("annonce le bouton de connexion", async () => {
    const res = await app.request("/api/v1/sso");
    expect(await res.json()).toEqual({ provider: "ekylibre", name: "Ekylibre" });
  });

  it("membre du groupe app:fourmy : compte créé, relié par sub, session ouverte", async () => {
    const p = person();
    const res = await login({ ...p, groups: ["app:fourmy", "farm:x"] });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toBe("/farms");
    expect(res.headers.getSetCookie().some((c) => c.includes("session_token"))).toBe(true);
    const [link] = await sql`SELECT a.provider_id, a.account_id FROM auth_accounts a JOIN users u ON u.id = a.user_id WHERE u.email = ${p.email}`;
    expect(link).toEqual({ provider_id: "ekylibre", account_id: p.sub });
  });

  it("sans le groupe app:fourmy : refusé, aucun compte créé", async () => {
    const p = person();
    const res = await login({ ...p, groups: ["app:lyvre"] });
    expect(res.status).toBe(302);
    expect(res.headers.get("location")).toContain("/login?sso=refused");
    expect(await sql`SELECT 1 FROM users WHERE email = ${p.email}`).toHaveLength(0);
  });

  it("titulaire créé par billing : il retrouve le compte relié par le provisioning", async () => {
    const p = person();
    const [u] = await sql`INSERT INTO users (id, email, name, email_verified) VALUES (gen_random_uuid(), ${p.email}, 'Titulaire', true) RETURNING id`;
    await sql`INSERT INTO auth_accounts (user_id, account_id, provider_id) VALUES (${u!.id}, ${p.sub}, 'ekylibre')`;
    const res = await login({ ...p, email: "autre-adresse@test.fourmy", groups: ["app:fourmy"] });
    expect(res.headers.get("location")).toBe("/farms");
    expect(await sql`SELECT 1 FROM users WHERE email = 'autre-adresse@test.fourmy'`).toHaveLength(0);
    const accounts = await sql`SELECT provider_id FROM auth_accounts WHERE user_id = ${u!.id}`;
    expect(accounts).toEqual([{ provider_id: "ekylibre" }]);
  });

  it("compte local de même e-mail vérifié : relié au compte Ekylibre", async () => {
    const p = person();
    const [u] = await sql`INSERT INTO users (id, email, email_verified) VALUES (gen_random_uuid(), ${p.email}, true) RETURNING id`;
    const res = await login({ ...p, groups: ["app:fourmy"] });
    expect(res.headers.get("location")).toBe("/farms");
    const [link] = await sql`SELECT user_id FROM auth_accounts WHERE provider_id = 'ekylibre' AND account_id = ${p.sub}`;
    expect(link!.user_id).toBe(u!.id);
  });

  it("compte local de même e-mail jamais vérifié : pas de liaison (prise de compte impossible)", async () => {
    const p = person();
    await sql`INSERT INTO users (id, email) VALUES (gen_random_uuid(), ${p.email})`;
    const res = await login({ ...p, groups: ["app:fourmy"] });
    expect(res.headers.get("location")).toContain("error=account_not_linked");
    expect(await sql`SELECT 1 FROM auth_accounts WHERE provider_id = 'ekylibre' AND account_id = ${p.sub}`).toHaveLength(0);
  });
});
