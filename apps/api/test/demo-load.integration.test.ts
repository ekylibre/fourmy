import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash } from "node:crypto";
import { cpSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { createApp } from "../src/app.js";
import { getAuth } from "../src/auth.js";
import { DemoBundleError, fetchBundle, readBundle, untar } from "../src/demo/bundle.js";
import { DemoLoadError, hashApiKey, loadDemo } from "../src/demo/load.js";
import { signIn } from "./helpers.js";

/**
 * Chargeur de la démo unifiée (lots W2.2, W2.3) sur la mini-fixture de
 * ekylibre/demo-data (test/fixtures/demo-data : fourmy/mini et ref/farm.yml
 * copiés du dépôt ; le manifeste est recalculé ici).
 */
const url = process.env.DATABASE_URL;
const FIXTURES = fileURLToPath(new URL("./fixtures/demo-data", import.meta.url));
const KEY = "fmy_demo_test_0123456789abcdefghijklmnopqrstuvwxyz";
const PASSWORD = "demo-gaec-joulin";

/** Dossier demo-data minimal : fichiers de test et manifeste avec leurs sommes. */
function makeBundleDir(format = "fourmy-fixture/1"): string {
  const dir = mkdtempSync(join(tmpdir(), "fourmy-demo-test-"));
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
    `    format: ${format}`,
    "    sha256:",
    `      gaec-joulin.json: ${sum("fourmy/gaec-joulin.json")}`,
    `      positions.csv: ${sum("fourmy/positions.csv")}`,
    "",
  ].join("\n"));
  return dir;
}

describe("jeu de démo : lecture et vérification", () => {
  it("lit la fixture, les positions et les comptes", async () => {
    const b = await readBundle(makeBundleDir(), "local");
    expect(b.version).toBe("2026.12.0-test");
    expect(b.fixture.meta.referenceYear).toBe(2026);
    expect(b.positions.length).toBe(b.fixture.meta.expected.counts.positions);
    expect(b.accounts.map((a) => a.role)).toEqual(["owner", "worker", "service"]);
  });

  it("refuse un fichier modifié", async () => {
    const dir = makeBundleDir();
    writeFileSync(join(dir, "fourmy/positions.csv"), "binding_id,time,lon,lat,speed,heading,working\n");
    await expect(readBundle(dir, "local")).rejects.toThrow(/Somme de contrôle fausse/);
  });

  it("refuse un format inconnu", async () => {
    await expect(readBundle(makeBundleDir("fourmy-fixture/2"), "local")).rejects.toBeInstanceOf(DemoBundleError);
  });

  it("télécharge l'archive d'une étiquette une fois, puis lit le cache", async () => {
    const dir = makeBundleDir();
    const archive = join(mkdtempSync(join(tmpdir(), "fourmy-demo-tgz-")), "a.tar.gz");
    // Même forme que codeload.github.com : un dossier racine demo-data-<étiquette>/.
    execFileSync("tar", ["-czf", archive, "--transform", "s,^\\.,demo-data-v1,", "-C", dir, "."]);
    let hits = 0;
    const server: Server = createServer((req, res) => {
      hits++;
      if (req.url !== "/v1") return res.writeHead(404).end();
      res.writeHead(200, { "content-type": "application/gzip" }).end(readFileSync(archive));
    });
    await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
    const { port } = server.address() as { port: number };
    process.env.FOURMY_DEMO_CACHE_DIR = mkdtempSync(join(tmpdir(), "fourmy-demo-cache-"));
    try {
      const baseUrl = `http://127.0.0.1:${port}`;
      expect((await fetchBundle("v1", { baseUrl })).version).toBe("2026.12.0-test");
      expect((await fetchBundle("v1", { baseUrl })).positions.length).toBeGreaterThan(0);
      expect(hits).toBe(1);
      await expect(fetchBundle("v2", { baseUrl })).rejects.toThrow(/HTTP 404/);
    } finally {
      server.close();
      rmSync(process.env.FOURMY_DEMO_CACHE_DIR, { recursive: true, force: true });
      delete process.env.FOURMY_DEMO_CACHE_DIR;
    }
  });

  it("untar ignore ce qui sort du dossier et ce qui n'est pas demandé", () => {
    const dir = makeBundleDir();
    const archive = join(mkdtempSync(join(tmpdir(), "fourmy-demo-tar-")), "a.tar");
    execFileSync("tar", ["-cf", archive, "--transform", "s,^\\.,root,", "-C", dir, "."]);
    const files = untar(readFileSync(archive));
    expect([...files.keys()].sort()).toEqual(["demo-data.yml", "fourmy/gaec-joulin.json", "fourmy/positions.csv", "ref/farm.yml"]);
  });
});

describe.skipIf(!url)("chargement de la démo (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  const app = createApp();
  let farmId = "";
  const snapshot = async () =>
    (await sql`SELECT (SELECT count(*) FROM interventions WHERE farm_id = ${farmId})::int AS interventions,
               (SELECT count(*) FROM interventions WHERE farm_id = ${farmId} AND status = 'planned')::int AS planned,
               (SELECT count(*) FROM stock_movements WHERE farm_id = ${farmId})::int AS movements,
               (SELECT count(*) FROM positions WHERE farm_id = ${farmId})::int AS positions,
               (SELECT count(*) FROM memberships WHERE farm_id = ${farmId})::int AS members,
               (SELECT min(started_at)::text FROM interventions WHERE farm_id = ${farmId}) AS first`)[0]!;

  beforeAll(async () => {
    farmId = (await readBundle(makeBundleDir(), "local")).fixture.meta.farmId;
  });
  afterAll(async () => {
    await sql`DELETE FROM farms WHERE id = ${farmId}`;
    await sql`DELETE FROM auth_api_keys WHERE key = ${hashApiKey(KEY)}`;
    await sql`DELETE FROM users WHERE email IN ('demo@ekylibre.org', 'ouvrier@ekylibre.org', 'duke@demo.ekylibre.org')`;
    await sql.end();
  });

  it("année de référence : tout est fait, deux chargements donnent le même état", async () => {
    const bundle = await readBundle(makeBundleDir(), "local");
    const now = new Date("2026-12-03T10:00:00+01:00");
    const r = await loadDemo(sql, bundle, { now, apiKey: KEY });
    expect(r).toMatchObject({ delta: 0, planned: 0, apiKey: true });
    expect(r.counts.interventions).toBe(10);
    expect(r.counts.positions).toBe(300);
    const first = await snapshot();
    await loadDemo(sql, bundle, { now, apiKey: KEY });
    expect(await snapshot()).toEqual(first);
    expect(first).toMatchObject({ interventions: 10, planned: 0, positions: 300, members: 3 });
  });

  it("le visiteur se connecte ; la clé de Duke lit les parcelles", async () => {
    const token = await signIn("demo@ekylibre.org", PASSWORD);
    const own = await app.request(`/api/v1/farms/${farmId}/land-parcels`, { headers: { authorization: `Bearer ${token}` } });
    expect(own.status).toBe(200);
    const v = await getAuth().api.verifyApiKey({ body: { key: KEY } });
    expect(v.valid).toBe(true);
    const res = await app.request(`/api/v1/farms/${farmId}/land-parcels`, { headers: { "x-api-key": KEY } });
    expect(res.status).toBe(200);
    expect(((await res.json()) as { items: unknown[] }).items.length).toBe(11);
    expect((await app.request(`/api/v1/farms/${farmId}/land-parcels`, { headers: { "x-api-key": `${KEY}x` } })).status).toBe(401);
  });

  it("un an plus tard, au printemps : dates décalées, la suite de la campagne est prévue", async () => {
    const bundle = await readBundle(makeBundleDir(), "local");
    const r = await loadDemo(sql, bundle, { now: new Date("2027-04-15T10:00:00+02:00"), apiKey: KEY });
    expect(r.delta).toBe(1);
    expect(r.planned).toBeGreaterThan(0);
    const s = await snapshot();
    expect(s.planned).toBe(r.planned);
    expect(s.first!.slice(0, 4)).toBe("2026");
    expect(s.positions).toBe(r.counts.positions);
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM stock_movements m JOIN interventions i ON i.id = m.intervention_id
                               WHERE i.farm_id = ${farmId} AND i.status = 'planned'`;
    expect(n).toBe(0);
  });

  it("échec du contrôle : rien n'est changé", async () => {
    const before = await snapshot();
    const bundle = await readBundle(makeBundleDir(), "local");
    bundle.fixture.meta.expected.counts.interventions = 999;
    await expect(loadDemo(sql, bundle, { now: new Date("2026-12-03T10:00:00+01:00"), apiKey: KEY })).rejects.toBeInstanceOf(DemoLoadError);
    expect(await snapshot()).toEqual(before);
  });

  it("refuse une clé sans le préfixe de Fourmy", async () => {
    const bundle = await readBundle(makeBundleDir(), "local");
    await expect(loadDemo(sql, bundle, { apiKey: "secret" })).rejects.toThrow(/fmy_/);
  });
});

describe.skipIf(!url)("routes d'administration de la démo", () => {
  const app = createApp();
  const TOKEN = "jeton-admin-demo-0123456789abcdefghijkl";
  const call = (method: string, path: string, token?: string, body?: unknown) =>
    app.request(`/api/v1/admin/demo${path}`, {
      method,
      headers: { "content-type": "application/json", ...(token ? { authorization: `Bearer ${token}` } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  const saved = { ...process.env };

  afterAll(async () => {
    for (const k of ["FOURMY_DEMO", "FOURMY_DEMO_ADMIN_TOKEN", "FOURMY_DEMO_CACHE_DIR", "FOURMY_DEMO_API_KEY"]) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
    const sql = postgres(url!, { max: 1, onnotice: () => {} });
    const farmId = (await readBundle(makeBundleDir(), "local")).fixture.meta.farmId;
    await sql`DELETE FROM farms WHERE id = ${farmId}`;
    await sql`DELETE FROM users WHERE email IN ('demo@ekylibre.org', 'ouvrier@ekylibre.org', 'duke@demo.ekylibre.org')`;
    await sql.end();
  });

  it("introuvables hors d'une instance de démo", async () => {
    delete process.env.FOURMY_DEMO;
    process.env.FOURMY_DEMO_ADMIN_TOKEN = TOKEN;
    expect((await call("GET", "/status", TOKEN)).status).toBe(404);
  });

  it("jeton exigé", async () => {
    process.env.FOURMY_DEMO = "1";
    expect((await call("GET", "/status")).status).toBe(401);
    expect((await call("POST", "/reload", `${TOKEN}x`, {})).status).toBe(401);
  });

  it("rechargement d'une étiquette (lue dans le cache) : 202, puis état « done »", async () => {
    process.env.FOURMY_DEMO = "1";
    delete process.env.FOURMY_DEMO_API_KEY;
    const cache = mkdtempSync(join(tmpdir(), "fourmy-demo-cache-"));
    cpSync(makeBundleDir(), join(cache, "test-tag"), { recursive: true });
    process.env.FOURMY_DEMO_CACHE_DIR = cache;
    const res = await call("POST", "/reload", TOKEN, { ref: "test-tag" });
    expect(res.status).toBe(202);
    expect(await res.json()).toMatchObject({ state: "running", ref: "test-tag" });
    let status: { state: string; result?: { counts: Record<string, number> } | null; error?: string | null } = { state: "running" };
    for (let i = 0; i < 100 && status.state === "running"; i++) {
      await new Promise((r) => setTimeout(r, 100));
      status = (await (await call("GET", "/status", TOKEN)).json()) as typeof status;
    }
    expect(status.error ?? null).toBeNull();
    expect(status.state).toBe("done");
    expect(status.result!.counts.interventions).toBe(10);
    const info = await app.request("/api/v1/demo");
    expect(info.status).toBe(200);
    expect(await info.json()).toMatchObject({ version: "2026.12.0-test", ref: "test-tag", license: "CC-BY-SA-4.0" });
    delete process.env.FOURMY_DEMO;
    expect((await app.request("/api/v1/demo")).status).toBe(404);
  });
});
