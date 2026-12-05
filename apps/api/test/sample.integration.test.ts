import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createHash } from "node:crypto";
import { gunzipSync } from "node:zlib";
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, utimesSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import { createLocalJWKSet, exportJWK, generateKeyPair, SignJWT, type JWK } from "jose";
import postgres from "postgres";
import { createApp } from "../src/app.js";
import { readBundle, type DemoBundle } from "../src/demo/bundle.js";
import { jobDeps, pendingJobs } from "../src/provisioning/jobs.js";
import { remapFixture, uuidv5 } from "../src/provisioning/sample.js";
import { purgeExports } from "../src/provisioning/export.js";
import { importDeps } from "../src/provisioning/import.js";
import { provisioningDeps } from "../src/provisioning/token.js";
import { upsertLocalUser } from "../src/users.js";
import { db } from "../src/db.js";
import { holdDemoFarmLock, signIn, TEST_PASSWORD } from "./helpers.js";

/**
 * Jeu d'exemple dans une ferme cliente (C-12, C-13, R6 ; docs/provisioning.md) sur la
 * mini-fixture de ekylibre/demo-data : renumérotation, chargement, vidage, passage en réel.
 */
const url = process.env.DATABASE_URL;
const ISSUER = "https://id.test/realms/ekylibre-dev";
const FIXTURES = fileURLToPath(new URL("./fixtures/demo-data", import.meta.url));

function makeBundleDir(): string {
  const dir = mkdtempSync(join(tmpdir(), "fourmy-sample-test-"));
  cpSync(FIXTURES, dir, { recursive: true });
  const sum = (rel: string) => createHash("sha256").update(readFileSync(join(dir, rel))).digest("hex");
  writeFileSync(join(dir, "demo-data.yml"), [
    "version: 2026.12.0-test",
    "contents:",
    "  ref:",
    "    path: ref/",
    "    format: demo-ref/1",
    "    sha256:",
    `      farm.yml: ${sum("ref/farm.yml")}`,
    "  fourmy:",
    "    path: fourmy/",
    "    format: fourmy-fixture/1",
    "    sha256:",
    `      gaec-joulin.json: ${sum("fourmy/gaec-joulin.json")}`,
    `      positions.csv: ${sum("fourmy/positions.csv")}`,
    "",
  ].join("\n"));
  return dir;
}

describe("unité : exports", () => {
  it("efface les exports de plus de 7 jours, garde les récents", async () => {
    const root = mkdtempSync(join(tmpdir(), "fourmy-purge-"));
    mkdirSync(join(root, "ferme"));
    const old = join(root, "ferme", "ancien.tar.gz");
    const recent = join(root, "ferme", "recent.tar.gz");
    writeFileSync(old, "x");
    writeFileSync(recent, "x");
    const eightDays = (Date.now() - 8 * 24 * 3_600_000) / 1000;
    utimesSync(old, eightDays, eightDays);
    expect(await purgeExports(root)).toBe(1);
    expect([existsSync(old), existsSync(recent)]).toEqual([false, true]);
    rmSync(root, { recursive: true, force: true });
  });
});

describe("unité : renumérotation du jeu", () => {
  it("UUID v5 conforme (vecteur RFC 9562, espace DNS)", () => {
    expect(uuidv5("www.example.com", "6ba7b810-9dad-11d1-80b4-00c04fd430c8")).toBe("2ed6657d-e927-568b-95e1-2665a8aea6a2");
  });
});

describe.skipIf(!url)("jeu d'exemple dans une ferme cliente (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  const app = createApp();
  const farms: string[] = [];
  const emails: string[] = [];
  let dir = "";
  let bundle: DemoBundle;
  let key: CryptoKey;
  const saved = { ...process.env };

  const token = () =>
    new SignJWT({ azp: "billing-provisioning", scope: "provisioning:fourmy" })
      .setProtectedHeader({ alg: "RS256", kid: "k1" }).setIssuer(ISSUER).setAudience("fourmy").setIssuedAt().setExpirationTime("5m").sign(key);
  const billing = async (method: string, path: string, body?: unknown) =>
    app.request(`/api/v1/provisioning${path}`, {
      method,
      headers: { "content-type": "application/json", authorization: `Bearer ${await token()}` },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  /** Ferme créée par billing, titulaire connecté ; renvoie l'identifiant et les en-têtes du titulaire. */
  async function provisioned() {
    const farmId = crypto.randomUUID();
    const email = `${crypto.randomUUID()}@test.fourmy`;
    farms.push(farmId);
    emails.push(email);
    const userId = await upsertLocalUser(db(), { email, password: TEST_PASSWORD });
    await sql`UPDATE users SET email_verified = true WHERE id = ${userId}`;
    const res = await billing("POST", "/accounts", {
      idempotency_key: `k-${farmId}`, farm_id: farmId,
      holder: { issuer: ISSUER, sub: crypto.randomUUID(), email, name: "Titulaire" },
      farm: { legal_name: "EARL Cliente" },
    });
    expect(res.status).toBe(201);
    expect(await res.json()).toMatchObject({ data_mode: "empty" });
    const headers = { authorization: `Bearer ${await signIn(email)}`, "content-type": "application/json" };
    return { farmId, userId, headers };
  }
  /** Lance l'opération et attend sa fin ; renvoie son état. */
  async function sample(farmId: string, action: "load" | "clear") {
    const res = await billing("POST", `/accounts/${farmId}/sample`, { action });
    if (res.status !== 202) return { status: res.status };
    const { job_id } = (await res.json()) as { job_id: string };
    await Promise.all([...pendingJobs]);
    const job = (await (await billing("GET", `/jobs/${job_id}`)).json()) as { state: string; error: string | null; result: { counts: Record<string, number> } };
    return { status: 202, job };
  }
  const mode = async (farmId: string) => (await sql`SELECT data_mode FROM farms WHERE id = ${farmId}`)[0]?.data_mode;

  let releaseDemoFarm: (() => Promise<void>) | null = null;

  beforeAll(async () => {
    // La ferme de démo ne doit pas être rechargée par un autre fichier pendant ces vérifications.
    releaseDemoFarm = await holdDemoFarmLock(url!);
    process.env.FOURMY_OIDC_ISSUER = ISSUER;
    process.env.FOURMY_EXPORTS_DIR = mkdtempSync(join(tmpdir(), "fourmy-exports-test-"));
    const pair = await generateKeyPair("RS256");
    key = pair.privateKey;
    const jwk: JWK = { ...(await exportJWK(pair.publicKey)), kid: "k1", alg: "RS256", use: "sig" };
    provisioningDeps.keys = createLocalJWKSet({ keys: [jwk] });
    dir = makeBundleDir();
    bundle = await readBundle(dir, "test");
    jobDeps.bundle = async () => bundle;
  }, 600_000);   // attend la fin de demo-load.integration.test.ts s'il tient la ferme de démo

  afterAll(async () => {
    await releaseDemoFarm?.();
    provisioningDeps.keys = null;
    const exportsDir = process.env.FOURMY_EXPORTS_DIR;
    process.env = saved;
    if (exportsDir) process.env.FOURMY_EXPORTS_DIR = exportsDir;
    rmSync(dir, { recursive: true, force: true });
    if (process.env.FOURMY_EXPORTS_DIR) rmSync(process.env.FOURMY_EXPORTS_DIR, { recursive: true, force: true });
    for (const id of farms) await sql`DELETE FROM farms WHERE id = ${id}`;
    if (emails.length) await sql`DELETE FROM users WHERE email IN ${sql(emails)}`;
    await sql.end();
  });

  it("renumérote tout le jeu, sans toucher à la ferme de démo ; deux fermes ne partagent rien", async () => {
    const a = await provisioned();
    const b = await provisioned();
    const demoFarm = bundle.fixture.meta.farmId;

    const la = await sample(a.farmId, "load");
    expect(la.job).toMatchObject({ state: "done", error: null });
    const lb = await sample(b.farmId, "load");
    expect(lb.job?.state).toBe("done");
    expect(await mode(a.farmId)).toBe("sample");

    // Mêmes comptages que le jeu, ferme par ferme.
    for (const [table, n] of Object.entries(bundle.fixture.meta.expected.counts)) {
      if (table === "farms") continue;
      expect(la.job!.result.counts[table], table).toBe(n);
    }
    // Aucun identifiant du jeu d'origine, aucun partagé entre les deux fermes.
    const parcelsA = (await sql`SELECT id FROM land_parcels WHERE farm_id = ${a.farmId}`).map((r) => r.id as string);
    const parcelsB = (await sql`SELECT id FROM land_parcels WHERE farm_id = ${b.farmId}`).map((r) => r.id as string);
    const original = new Set(bundle.fixture.tables.land_parcels!.map((r) => r.id as string));
    expect(parcelsA.length).toBe(original.size);
    expect(parcelsA.some((id) => original.has(id) || parcelsB.includes(id))).toBe(false);
    // Ferme de démo intacte : aucune de ses parcelles n'a changé de ferme. (Pas de comptage :
    // demo-load.integration recharge la même ferme de démo en parallèle.)
    expect((await sql`SELECT count(*)::int AS n FROM land_parcels WHERE id IN ${sql([...original])} AND farm_id <> ${demoFarm}`)[0]!.n).toBe(0);

    // La ferme garde son identité et son titulaire ; aucun compte de la démo n'y entre.
    expect((await sql`SELECT name FROM farms WHERE id = ${a.farmId}`)[0]).toEqual({ name: "EARL Cliente" });
    expect(await sql`SELECT user_id, role FROM memberships WHERE farm_id = ${a.farmId}`).toEqual([{ user_id: a.userId, role: "owner" }]);
    expect((await app.request(`/api/v1/farms/${a.farmId}/farm/data`, { headers: a.headers }).then((r) => r.json()))).toEqual({ dataMode: "sample" });

    // Rechargement : mêmes identifiants (renumérotation stable).
    expect((await sample(a.farmId, "load")).job?.state).toBe("done");
    const again = (await sql`SELECT id FROM land_parcels WHERE farm_id = ${a.farmId}`).map((r) => r.id as string);
    expect(again.sort()).toEqual([...parcelsA].sort());
  });

  it("C-13 : import refusé dans une ferme d'exemple ; « Repartir à vide » efface et passe en réel ; le jeu n'y revient plus", async () => {
    const f = await provisioned();
    expect((await sample(f.farmId, "load")).job?.state).toBe("done");
    const apply = await app.request(`/api/v1/farms/${f.farmId}/imports/${crypto.randomUUID()}/apply`, { method: "POST", headers: f.headers });
    expect(apply.status).toBe(409);

    const reset = await app.request(`/api/v1/farms/${f.farmId}/farm/data/reset`, { method: "POST", headers: f.headers });
    expect(reset.status).toBe(200);
    expect(await mode(f.farmId)).toBe("real");
    expect((await sql`SELECT count(*)::int AS n FROM land_parcels WHERE farm_id = ${f.farmId}`)[0]!.n).toBe(0);
    expect((await sql`SELECT count(*)::int AS n FROM campaigns WHERE farm_id = ${f.farmId}`)[0]!.n).toBe(1);
    expect(await sql`SELECT user_id FROM memberships WHERE farm_id = ${f.farmId}`).toEqual([{ user_id: f.userId }]);
    expect((await sql`SELECT count(*)::int AS n FROM provisioning_accounts WHERE farm_id = ${f.farmId}`)[0]!.n).toBe(1);

    // Données réelles : billing ne peut ni charger ni vider ; le titulaire ne « repart » plus.
    expect((await sample(f.farmId, "load")).status).toBe(409);
    expect((await sample(f.farmId, "clear")).status).toBe(409);
    expect((await app.request(`/api/v1/farms/${f.farmId}/farm/data/reset`, { method: "POST", headers: f.headers })).status).toBe(409);
  });

  it("billing vide une ferme d'exemple : elle redevient vide, l'assistant est à rejouer", async () => {
    const f = await provisioned();
    expect((await sample(f.farmId, "load")).job?.state).toBe("done");
    const cleared = await sample(f.farmId, "clear");
    expect(cleared.job?.state).toBe("done");
    expect(await mode(f.farmId)).toBe("empty");
    expect((await sql`SELECT count(*)::int AS n FROM interventions WHERE farm_id = ${f.farmId}`)[0]!.n).toBe(0);
    expect((await sql`SELECT onboarding->>'step' AS s FROM farm_settings WHERE farm_id = ${f.farmId}`)[0]).toEqual({ s: "files" });
  });

  it("ferme vide : l'assistant ne compte pas, la première écriture de données la passe en réel", async () => {
    const f = await provisioned();
    const step = await app.request(`/api/v1/farms/${f.farmId}/farm/onboarding`, { method: "PUT", headers: f.headers, body: JSON.stringify({ step: "farm" }) });
    expect(step.status).toBe(200);
    expect(await mode(f.farmId)).toBe("empty");
    // Écriture refusée (corps invalide) : rien ne change.
    await app.request(`/api/v1/farms/${f.farmId}/crew-templates`, { method: "POST", headers: f.headers, body: "{}" });
    expect(await mode(f.farmId)).toBe("empty");
    const profile = (await (await app.request(`/api/v1/farms/${f.farmId}/farm`, { headers: f.headers })).json()) as { identity: Record<string, unknown> };
    expect(await mode(f.farmId)).toBe("empty");
    const identity = await app.request(`/api/v1/farms/${f.farmId}/farm/identity`, {
      method: "PUT", headers: f.headers, body: JSON.stringify({ ...profile.identity, name: "EARL Cliente renommée" }),
    });
    expect(identity.status, await identity.clone().text()).toBe(200);
    expect(await mode(f.farmId)).toBe("real");
  });

  it("export fourmy-farm/1 : tables de la ferme seules, comptes conformes, lien à usage unique", async () => {
    const f = await provisioned();
    expect((await sample(f.farmId, "load")).job?.state).toBe("done");
    // Une seconde ferme pleine à côté : rien d'elle ne doit sortir dans l'export de la première.
    const other = await provisioned();
    expect((await sample(other.farmId, "load")).job?.state).toBe("done");
    const otherIds = new Set(
      (await sql`SELECT id::text FROM land_parcels WHERE farm_id = ${other.farmId}
                 UNION ALL SELECT id::text FROM interventions WHERE farm_id = ${other.farmId}
                 UNION ALL SELECT id::text FROM people WHERE farm_id = ${other.farmId}`).map((r) => r.id as string),
    );
    // Ni la session du titulaire ni une clé d'API de la ferme (fmy_…) n'ouvrent le provisioning.
    const keyRes = await app.request(`/api/v1/farms/${f.farmId}/accesses`, {
      method: "POST", headers: f.headers, body: JSON.stringify({ name: "Clé", grant: { modules: { activities: "read" }, activities: "all" } }),
    });
    expect(keyRes.status, await keyRes.clone().text()).toBe(201);
    const apiKey = ((await keyRes.json()) as { key: string }).key;
    for (const auth of [f.headers.authorization, `Bearer ${apiKey}`]) {
      for (const [method, path] of [["POST", `/accounts/${f.farmId}/exports`], ["GET", `/accounts/${f.farmId}`], ["DELETE", `/accounts/${f.farmId}`]] as const) {
        expect((await app.request(`/api/v1/provisioning${path}`, { method, headers: { authorization: auth } })).status, `${method} ${path}`).toBe(401);
      }
    }
    const res = await billing("POST", `/accounts/${f.farmId}/exports`);
    expect(res.status).toBe(202);
    const { export_id } = (await res.json()) as { export_id: string };
    expect(res.headers.get("location")).toBe(`/api/v1/provisioning/exports/${export_id}`);
    await Promise.all([...pendingJobs]);
    const state = (await (await billing("GET", `/exports/${export_id}`)).json()) as {
      state: string; error: string | null; sha256: string; download_url: string; manifest: { format: string; counts: Record<string, number> };
    };
    expect(state).toMatchObject({ state: "done", error: null, manifest: { format: "fourmy-farm/1" } });

    // Lien signé : sans jeton Keycloak, une seule fois.
    const path = new URL(state.download_url).pathname + new URL(state.download_url).search;
    const dl = await app.request(path);
    expect(dl.status).toBe(200);
    const gz = Buffer.from(await dl.arrayBuffer());
    expect(createHash("sha256").update(gz).digest("hex")).toBe(state.sha256);
    expect((await app.request(path)).status).toBe(410);
    expect((await app.request(path.replace(/token=[^&]+/, "token=" + "x".repeat(43)))).status).toBe(410);

    // Contenu : manifeste, une ligne JSON par enregistrement, uniquement la ferme.
    const files = new Map<string, Buffer>();
    const tar = gunzipSync(gz);
    for (let o = 0; o + 512 <= tar.length; ) {
      const h = tar.subarray(o, o + 512);
      if (h.every((b) => b === 0)) break;
      const name = h.subarray(0, 100).toString("utf8").replace(/\0.*$/s, "");
      const size = parseInt(h.subarray(124, 136).toString("utf8").replace(/\0.*$/s, "").trim(), 8);
      files.set(name, tar.subarray(o + 512, o + 512 + size));
      o += 512 + Math.ceil(size / 512) * 512;
    }
    const manifest = JSON.parse(files.get("manifest.json")!.toString()) as { farm: { id: string }; tables: { name: string; path: string; rows: number }[]; nullified: string[] };
    expect(manifest.farm.id).toBe(f.farmId);
    const names = manifest.tables.map((t) => t.name);
    expect(names).toContain("land_parcels");
    expect(names).toContain("intervention_parameters"); // table fille, sans farm_id
    expect(names.some((n) => n.startsWith("phyto_") || ["memberships", "users", "provisioning_accounts", "integrations"].includes(n))).toBe(false);
    expect(manifest.nullified).toContain("people.user_id");
    for (const t of manifest.tables) {
      const lines = files.get(t.path)!.toString().split("\n").filter(Boolean);
      expect(lines.length, t.name).toBe(t.rows);
      for (const l of lines) {
        const row = JSON.parse(l) as Record<string, unknown>;
        if ("farm_id" in row) expect(row.farm_id, t.name).toBe(f.farmId);
        expect(l.includes(other.farmId), t.name).toBe(false);
        if (typeof row.id === "string") expect(otherIds.has(row.id), t.name).toBe(false);
      }
    }
    const parcels = (await sql`SELECT count(*)::int AS n FROM land_parcels WHERE farm_id = ${f.farmId}`)[0]!.n;
    expect(manifest.tables.find((t) => t.name === "land_parcels")!.rows).toBe(parcels);
    expect(files.get("tables/people.jsonl")!.toString()).not.toContain(f.userId);

    const usage = (await (await billing("GET", `/accounts/${f.farmId}/usage`)).json()) as { last_export_at: string | null };
    expect(usage.last_export_at).not.toBeNull();
  });

  it("transfert : export puis import dans une nouvelle ferme, mêmes comptages ; rejeu, refus ; purge puis 410", async () => {
    // Le téléchargement passe par l'app elle-même (lien signé de l'export).
    importDeps.fetch = async (u) => app.request(u.pathname + u.search);
    const a = await provisioned();
    expect((await sample(a.farmId, "load")).job?.state).toBe("done");
    const ex = (await (await billing("POST", `/accounts/${a.farmId}/exports`)).json()) as { export_id: string };
    await Promise.all([...pendingJobs]);
    const exported = (await (await billing("GET", `/exports/${ex.export_id}`)).json()) as { sha256: string; download_url: string; manifest: { counts: Record<string, number> } };
    // Les identifiants sont gardés : en vrai l'import se fait sur une autre instance ; ici, même
    // base, la ferme d'origine est supprimée d'abord (l'export, lui, reste sur le disque).
    await sql`DELETE FROM farms WHERE id = ${a.farmId}`;

    const farmB = crypto.randomUUID();
    const emailB = `${crypto.randomUUID()}@test.fourmy`;
    farms.push(farmB);
    emails.push(emailB);
    // Compte local vérifié (pour se connecter dans le test) : billing le relie au compte Ekylibre.
    const userB = await upsertLocalUser(db(), { email: emailB, password: TEST_PASSWORD });
    await sql`UPDATE users SET email_verified = true WHERE id = ${userB}`;
    const body = {
      idempotency_key: `k-${farmB}`, farm_id: farmB,
      holder: { issuer: ISSUER, sub: crypto.randomUUID(), email: emailB, name: "Repreneur" },
      import: { url: exported.download_url, sha256: exported.sha256 },
    };
    const res = await billing("POST", "/accounts", body);
    expect(res.status).toBe(202);
    const { import_id } = (await res.json()) as { import_id: string };
    await Promise.all([...pendingJobs]);
    const imp = (await (await billing("GET", `/imports/${import_id}`)).json()) as { state: string; error: string | null; counts: Record<string, number> };
    expect(imp).toMatchObject({ state: "done", error: null });
    expect(imp.counts).toEqual(exported.manifest.counts);
    // Mêmes lignes qu'à l'origine, ferme B ; le titulaire de B est responsable et y accède.
    expect((await sql`SELECT count(*)::int AS n FROM land_parcels WHERE farm_id = ${farmB}`)[0]!.n).toBe(exported.manifest.counts.land_parcels);
    expect((await sql`SELECT count(*)::int AS n FROM positions WHERE farm_id = ${farmB}`)[0]!.n).toBe(exported.manifest.counts.positions ?? 0);
    expect((await sql`SELECT name, data_mode, status FROM farms WHERE id = ${farmB}`)[0]).toEqual({ name: "EARL Cliente", data_mode: "sample", status: "active" });
    expect(await sql`SELECT role FROM memberships WHERE farm_id = ${farmB} AND user_id = ${userB}`).toEqual([{ role: "owner" }]);
    const asB = { authorization: `Bearer ${await signIn(emailB)}` };
    expect((await app.request(`/api/v1/farms/${farmB}/land-parcels`, { headers: asB })).status).toBe(200);

    // Rejeu : même import ; lien déjà utilisé : un nouvel import échouerait sans rien écrire.
    const again = await billing("POST", "/accounts", body);
    expect(again.status).toBe(202);
    expect(((await again.json()) as { import_id: string }).import_id).toBe(import_id);
    const farmC = crypto.randomUUID();
    farms.push(farmC);
    const emailC = `${crypto.randomUUID()}@test.fourmy`;
    emails.push(emailC);
    const bad = await billing("POST", "/accounts", {
      ...body, idempotency_key: `k-${farmC}`, farm_id: farmC, holder: { issuer: ISSUER, sub: crypto.randomUUID(), email: emailC, name: "Autre" },
    });
    expect(bad.status).toBe(202);
    await Promise.all([...pendingJobs]);
    const failed = (await (await billing("GET", `/imports/${((await bad.json()) as { import_id: string }).import_id}`)).json()) as { state: string; error: string };
    expect(failed.state).toBe("failed");
    expect(await mode(farmC)).toBe("empty");
    // Lien qui n'est pas un export Fourmy : refusé d'emblée.
    expect((await billing("POST", "/accounts", { ...body, idempotency_key: "k-x", farm_id: crypto.randomUUID(), import: { url: "http://169.254.169.254/latest", sha256: exported.sha256 } })).status).toBe(400);

    // Purge : seulement suspendue ; 202, puis 410 ; le compte venu d'Ekylibre part avec la ferme.
    expect((await billing("DELETE", `/accounts/${farmB}`)).status).toBe(409);
    expect((await billing("PATCH", `/accounts/${farmB}`, { status: "suspended" })).status).toBe(200);
    expect((await billing("DELETE", `/accounts/${farmB}`)).status).toBe(202);
    await Promise.all([...pendingJobs]);
    expect((await billing("GET", `/accounts/${farmB}`)).status).toBe(410);
    expect((await billing("DELETE", `/accounts/${farmB}`)).status).toBe(410);
    expect((await sql`SELECT count(*)::int AS n FROM farms WHERE id = ${farmB}`)[0]!.n).toBe(0);
    expect((await sql`SELECT count(*)::int AS n FROM positions WHERE farm_id = ${farmB}`)[0]!.n).toBe(0);
    expect(await sql`SELECT id FROM users WHERE id = ${userB}`).toEqual([]);
    expect((await billing("GET", `/accounts/${crypto.randomUUID()}`)).status).toBe(404);
  });

  it("refuse un jeu qui viserait des lignes hors de lui-même", () => {
    const broken = structuredClone(bundle.fixture);
    broken.tables.land_parcels![0]!.campaign_hint = crypto.randomUUID();
    expect(() => remapFixture(broken, [], crypto.randomUUID())).toThrow(/hors du jeu/);
  });
});
