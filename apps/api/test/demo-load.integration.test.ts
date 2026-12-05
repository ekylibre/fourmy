import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { execFileSync } from "node:child_process";
import { createHash, randomUUID } from "node:crypto";
import { cpSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { createServer, type Server } from "node:http";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import postgres from "postgres";
import { createApp } from "../src/app.js";
import { getAuth } from "../src/auth.js";
import { DemoBundleError, fetchBundle, readBundle, untar, type DemoBundle } from "../src/demo/bundle.js";
import { DemoLoadError, hashApiKey, loadDemo } from "../src/demo/load.js";
import { afterDemoLoad } from "../src/demo/service.js";
import { decryptSecret } from "../src/secrets.js";
import { signIn, holdDemoFarmLock } from "./helpers.js";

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

// Toute la ferme de démo est à ce fichier pendant qu'il tourne (voir holdDemoFarmLock).
let releaseDemoFarm: (() => Promise<void>) | null = null;
beforeAll(async () => {
  if (process.env.DATABASE_URL) releaseDemoFarm = await holdDemoFarmLock(process.env.DATABASE_URL);
}, 600_000);
afterAll(async () => {
  await releaseDemoFarm?.();
});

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

/**
 * Retours de test de demo.fourmy.org (conception_retours_demo_fourmy.md
 * §3) : télédétection gardée d'un chargement à l'autre, intégration
 * Copernicus et préchargement IGN posés après le chargement, tables de
 * fixture sans colonne `id` (fiche sol). Même ferme que plus haut : ces
 * cas restent dans ce fichier, que vitest exécute en série (deux fichiers en
 * parallèle sur la même ferme se gêneraient).
 */
/** Jeu mini de demo-data (lots D1–D3 : siège, sols, photos, avatars), s'il est à côté du dépôt. */
const MINI = process.env.FOURMY_DEMO_MINI_DIR ?? fileURLToPath(new URL("../../../../demo-data/fourmy/mini", import.meta.url));
const RETOURS_NOW = new Date("2026-12-03T10:00:00+01:00");

function retoursBundleDir(fourmy?: string): string {
  const dir = mkdtempSync(join(tmpdir(), "fourmy-demo-retours-"));
  cpSync(FIXTURES, dir, { recursive: true });
  if (fourmy) cpSync(fourmy, join(dir, "fourmy"), { recursive: true });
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

/** Jeu avec, en plus, une section `upserts` comme celle de demo-data : siège placé, une fiche sol par parcelle. */
async function bundleWithSite(): Promise<DemoBundle> {
  const b = await readBundle(retoursBundleDir(), "local");
  const farmId = b.fixture.meta.farmId;
  const soils = (b.fixture.tables.land_parcels ?? []).map((p) => ({
    land_parcel_id: p.id, farm_id: farmId, taw_mm: null, irrigated: false, soil_type: "argilo_calcaire", soil_type_region: "nouvelle-aquitaine",
  }));
  b.fixture.upserts = {
    farm_sites: [{
      farm_id: farmId, name: "Siège", is_headquarters: true, address_line1: "8 rue du bouil bleu", postal_code: "17250",
      city: "SAINT-PORCHAIRE", location: "SRID=4326;POINT(-0.783794 45.827801)", location_source: "geocoded",
    }],
    parcel_soils: soils,
  };
  b.fixture.meta.upserts = { farm_sites: { key: ["farm_id", "is_headquarters"], count: 1 }, parcel_soils: { key: ["land_parcel_id"], count: soils.length } };
  return b;
}

describe.skipIf(!url)("démo : retours de test (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let farmId = "";
  const saved = { ...process.env };

  beforeAll(async () => {
    farmId = (await readBundle(retoursBundleDir(), "local")).fixture.meta.farmId;
  });
  afterEach(() => {
    for (const k of ["FOURMY_DEMO_COPERNICUS_CLIENT_ID", "FOURMY_DEMO_COPERNICUS_CLIENT_SECRET"]) {
      if (saved[k] === undefined) delete process.env[k];
      else process.env[k] = saved[k];
    }
  });
  afterAll(async () => {
    await sql`DELETE FROM farms WHERE id = ${farmId}`;
    await sql`DELETE FROM users WHERE email IN ('demo@ekylibre.org', 'ouvrier@ekylibre.org', 'duke@demo.ekylibre.org')`;
    await sql.end();
  });

  it("upserts : siège complété (pas de second siège), fiches sol par parcelle, rechargés sans doublon", async () => {
    const bundle = await bundleWithSite();
    const r = await loadDemo(sql, bundle, { now: RETOURS_NOW });
    expect(r.counts.parcel_soils).toBe(11);
    expect(r.counts.farm_sites).toBe(1);
    const [first] = await sql`SELECT id FROM farm_sites WHERE farm_id = ${farmId}`;
    await loadDemo(sql, bundle, { now: RETOURS_NOW });
    const [{ soils, typed }] = await sql`SELECT count(*)::int AS soils, count(soil_type)::int AS typed FROM parcel_soils WHERE farm_id = ${farmId}`;
    expect({ soils, typed }).toEqual({ soils: 11, typed: 11 });
    const sites = await sql`SELECT id, is_headquarters, city, location_source, radius_m, round(ST_X(location::geometry)::numeric, 6)::float AS lon
                            FROM farm_sites WHERE farm_id = ${farmId}`;
    expect(sites).toHaveLength(1);
    // Colonnes non fournies : valeurs par défaut du siège posé par le déclencheur.
    expect(sites[0]).toMatchObject({ is_headquarters: true, city: "SAINT-PORCHAIRE", location_source: "geocoded", radius_m: 10000, lon: -0.783794 });
    expect(sites[0]!.id).not.toBe(first!.id); // ferme recréée : siège neuf, complété à nouveau
  });

  it("jeu sans upserts : chargé comme avant", async () => {
    const r = await loadDemo(sql, await readBundle(retoursBundleDir(), "local"), { now: RETOURS_NOW });
    expect(r.counts.parcel_soils).toBeUndefined();
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM farm_sites WHERE farm_id = ${farmId} AND location IS NULL`;
    expect(n).toBe(1);
  });

  it.skipIf(!existsSync(join(MINI, "gaec-joulin.json")))("jeu mini de demo-data de bout en bout : sols, siège placé, photos, avatars, tâche IGN", async () => {
    const r = await loadDemo(sql, await readBundle(retoursBundleDir(MINI), "local"), { now: RETOURS_NOW });
    expect(r.counts.parcel_soils).toBe(11);
    expect(r.counts.farm_sites).toBe(1);
    expect(r.counts.person_photos).toBe(3);
    const [soil] = await sql`SELECT count(*)::int AS n, count(soil_type)::int AS typed FROM parcel_soils WHERE farm_id = ${farmId}`;
    expect(soil).toEqual({ n: 11, typed: 11 });
    const [hq] = await sql`SELECT location IS NOT NULL AS placed, city FROM farm_sites WHERE farm_id = ${farmId} AND is_headquarters`;
    expect(hq).toEqual({ placed: true, city: "SAINT-PORCHAIRE" });
    const [ph] = await sql`SELECT count(*)::int AS photos, bool_and(octet_length(bytes) = size AND encode(sha256(bytes), 'hex') = sha256) AS intact
                           FROM person_photos WHERE farm_id = ${farmId}`;
    expect(ph).toEqual({ photos: 3, intact: true });
    const [{ linked }] = await sql`SELECT count(*)::int AS linked FROM people p JOIN person_photos f ON f.id = p.photo_id WHERE p.farm_id = ${farmId}`;
    expect(linked).toBe(3);
    const [{ avatars }] = await sql`SELECT count(*)::int AS avatars FROM equipments WHERE farm_id = ${farmId} AND avatar->>'template' IS NOT NULL`;
    expect(avatars).toBe(3);
    delete process.env.FOURMY_DEMO_COPERNICUS_CLIENT_ID;
    const after = await afterDemoLoad(farmId);
    expect(after.errors).toEqual([]);
    expect(after.ignJob).toMatch(/^[0-9a-f-]{36}$/);
  });

  it("télédétection gardée sur deux chargements ; lignes d'une parcelle disparue écartées", async () => {
    const bundle = await bundleWithSite();
    await loadDemo(sql, bundle, { now: RETOURS_NOW });
    const [version] = bundle.fixture.tables.land_parcel_versions!;
    const [parcel] = bundle.fixture.tables.land_parcels!;
    // Parcelle hors du jeu (saisie d'un visiteur) : elle disparaît au chargement suivant, sa ligne aussi.
    const extra = randomUUID();
    await sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${extra}, ${farmId}, 'Saisie du visiteur')`;
    await sql`INSERT INTO remote_sensing_usage (farm_id, month, requests, pu) VALUES (${farmId}, '2026-12-01', 1234, 56.5)`;
    await sql`INSERT INTO satellite_scenes (farm_id, acquired_on, valid_ratio) VALUES (${farmId}, '2026-11-20', 0.9)`;
    await sql`INSERT INTO satellite_images (farm_id, acquired_on, kind, west, south, east, north, width, height, png, etag)
              VALUES (${farmId}, '2026-11-20', 'ndvi', -0.8, 45.8, -0.7, 45.9, 2, 2, ${Buffer.from("png-factice")}, 'e1')`;
    await sql`INSERT INTO parcel_indices (farm_id, land_parcel_version_id, acquired_on, vegetation_index, mean, valid_px, parcel_px, method)
              VALUES (${farmId}, ${version!.id as string}, '2026-11-20', 'ndvi', 0.61, 90, 100, 'test')`;
    await sql`INSERT INTO parcel_index_cursors (land_parcel_version_id, farm_id, fetched_from, fetched_until, geometry_hash)
              VALUES (${version!.id as string}, ${farmId}, '2025-01-01', '2026-11-20', 'h')`;
    await sql`INSERT INTO remote_sensing_dismissals (farm_id, land_parcel_id, event_to) VALUES (${farmId}, ${parcel!.id as string}, '2026-11-20')`;
    await sql`INSERT INTO remote_sensing_dismissals (farm_id, land_parcel_id, event_to) VALUES (${farmId}, ${extra}, '2026-11-20')`;

    const r = await loadDemo(sql, bundle, { now: RETOURS_NOW });
    expect(r.remoteSensing.rows).toEqual({
      remote_sensing_usage: 1, satellite_scenes: 1, satellite_images: 1, parcel_indices: 1, parcel_index_cursors: 1, remote_sensing_dismissals: 1,
    });
    expect(r.remoteSensing.dropped).toBe(1);
    expect(r.remoteSensing.imageBytes).toBe(Buffer.from("png-factice").length);
    const [usage] = await sql`SELECT requests, pu FROM remote_sensing_usage WHERE farm_id = ${farmId}`;
    expect(usage).toEqual({ requests: 1234, pu: 56.5 });
    const [img] = await sql`SELECT png FROM satellite_images WHERE farm_id = ${farmId}`;
    expect(Buffer.from(img!.png as Uint8Array).toString()).toBe("png-factice");
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM land_parcels WHERE id = ${extra}`;
    expect(n).toBe(0);
  });

  it("après le chargement : Copernicus posé avec les identifiants de la démo, tâche IGN créée depuis le siège", async () => {
    process.env.FOURMY_DEMO_COPERNICUS_CLIENT_ID = "sh-00000000-0000-0000-0000-000000000000";
    process.env.FOURMY_DEMO_COPERNICUS_CLIENT_SECRET = "secret-de-test-copernicus-0123456789";
    await loadDemo(sql, await bundleWithSite(), { now: RETOURS_NOW });
    const after = await afterDemoLoad(farmId);
    expect(after.errors).toEqual([]);
    expect(after.copernicus).toBe(true);
    expect(after.ignJob).toMatch(/^[0-9a-f-]{36}$/);
    const [i] = await sql`SELECT settings, secret_ciphertext, secret_hint, enabled, status FROM integrations WHERE farm_id = ${farmId} AND provider = 'copernicus'`;
    expect(i!.settings).toEqual({ clientId: "sh-00000000-0000-0000-0000-000000000000", monthlyRequests: "10000" });
    expect(decryptSecret(i!.secret_ciphertext as string)).toBe("secret-de-test-copernicus-0123456789");
    expect(i!.secret_ciphertext).not.toContain("secret-de-test");
    expect({ enabled: i!.enabled, status: i!.status }).toEqual({ enabled: true, status: "pending" });
    const [job] = await sql`SELECT status, requested_by FROM ign_cache_jobs WHERE id = ${after.ignJob!}`;
    expect(job!.status).toBe("pending");
    expect(job!.requested_by).not.toBeNull();
    // Tâche déjà en cours : pas de seconde tâche, pas d'erreur.
    const again = await afterDemoLoad(farmId);
    expect(again).toMatchObject({ ignJob: null, errors: [] });
  });

  it("sans identifiants ni siège : ni intégration ni tâche, sans erreur", async () => {
    delete process.env.FOURMY_DEMO_COPERNICUS_CLIENT_ID;
    delete process.env.FOURMY_DEMO_COPERNICUS_CLIENT_SECRET;
    await loadDemo(sql, await readBundle(retoursBundleDir(), "local"), { now: RETOURS_NOW });
    const after = await afterDemoLoad(farmId);
    expect(after).toEqual({ copernicus: null, ignJob: null, errors: [] });
    const [{ n }] = await sql`SELECT count(*)::int AS n FROM integrations WHERE farm_id = ${farmId}`;
    expect(n).toBe(0);
  });
});
