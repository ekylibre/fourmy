import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { createApp } from "../src/app.js";
import { pendingImports } from "../src/routes/imports.js";
import { setupFarm, teardown } from "./helpers.js";

/**
 * Contrôles de la déclaration PAC (lot PA5) : chaque alerte graphique de
 * telepac de part et d'autre de son seuil, sur un brouillon dessiné en
 * Lambert 93 ; îlots en enveloppes convexes (IP03 et IP04) ; ferme pilote
 * sans alerte bloquante ; refus d'export ; performance.
 */
const url = process.env.DATABASE_URL;
const app = createApp();
const root = join(import.meta.dirname, "..", "..", "..");
const telepac = readFileSync(join(root, "packages", "importers", "test", "fixtures", "telepac-pilote.xml"));
const YEAR = 2031;
/** Origine des dessins (Lambert 93, Beauce). */
const X0 = 600_000;
const Y0 = 6_800_000;

/** Codes sans précision ; les autres reçoivent « 001 » par défaut. */
const NO_PRECISION = new Set(["PTR", "BOR"]);

type Finding = { ruleId: string; level: string; value?: number; refs: { capIds?: string[] }; location?: { bbox: number[] } };

describe.skipIf(!url)("contrôles de la déclaration PAC (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let farm: { farmId: string; userId: string; headers: Record<string, string> };
  let farmId: string;
  const get = (path: string) => app.request(`/api/v1/farms/${farmId}${path}`, { headers: farm.headers });

  /** Rectangle Lambert 93 relatif à l'origine, en mètres. */
  const rect = (x1: number, y1: number, x2: number, y2: number) =>
    `MULTIPOLYGON(((${X0 + x1} ${Y0 + y1},${X0 + x2} ${Y0 + y1},${X0 + x2} ${Y0 + y2},${X0 + x1} ${Y0 + y2},${X0 + x1} ${Y0 + y1})))`;
  const point = (x: number, y: number) => `POINT(${X0 + x} ${Y0 + y})`;

  interface Drawing {
    islets?: { n: number; wkt: string; hull?: boolean }[];
    parcels?: { islet: number; n: number; wkt: string; crop?: string | null; precision?: string | null; attached?: number }[];
    landscape?: { kind: "sna" | "zdh"; type?: string; ref: string; wkt: string; width?: number }[];
  }

  /** Brouillon `YEAR` tout neuf, dessiné d'après `d` ; renvoie ses constats. */
  async function draw(d: Drawing): Promise<Finding[]> {
    await sql`DELETE FROM cap_declarations WHERE farm_id = ${farmId} AND year = ${YEAR}`;
    const [decl] = await sql<{ id: string }[]>`
      INSERT INTO cap_declarations (id, farm_id, year, status) VALUES (gen_random_uuid(), ${farmId}, ${YEAR}, 'draft') RETURNING id`;
    const islets = new Map<number, string>();
    for (const i of d.islets ?? []) {
      const [row] = await sql<{ id: string }[]>`
        INSERT INTO cap_islets (id, farm_id, declaration_id, number, geom, geom_l93)
        SELECT gen_random_uuid(), ${farmId}, ${decl!.id}, ${i.n}, ST_Transform(h, 4326), h
        FROM (SELECT CASE WHEN ${!!i.hull} THEN ST_Multi(ST_ConvexHull(g)) ELSE g END AS h FROM (SELECT ST_GeomFromText(${i.wkt}, 2154) AS g) a) x
        RETURNING id`;
      islets.set(i.n, row!.id);
    }
    for (const p of d.parcels ?? []) {
      const crop = p.crop === undefined ? "BTH" : p.crop;
      const precision = p.precision === undefined ? (crop && !NO_PRECISION.has(crop) ? "001" : null) : p.precision;
      await sql`
        INSERT INTO cap_parcels (id, farm_id, islet_id, number, crop_code, precision, attached_number, geom, geom_l93, origin)
        VALUES (gen_random_uuid(), ${farmId}, ${islets.get(p.islet)!}, ${p.n}, ${crop}, ${precision}, ${p.attached ?? null},
                ST_Transform(ST_GeomFromText(${p.wkt}, 2154), 4326), ST_GeomFromText(${p.wkt}, 2154), 'manual')`;
    }
    for (const l of d.landscape ?? []) {
      await sql`
        INSERT INTO cap_landscape_items (id, farm_id, declaration_id, kind, ref, type, width_m, geom, geom_l93)
        VALUES (gen_random_uuid(), ${farmId}, ${decl!.id}, ${l.kind}, ${l.ref}, ${l.type ?? null}, ${l.width ?? null},
                ST_Transform(ST_GeomFromText(${l.wkt}, 2154), 4326), ST_GeomFromText(${l.wkt}, 2154))`;
    }
    const res = await get(`/cap/declarations/${YEAR}/checks?status=draft`);
    expect(res.status, await res.clone().text()).toBe(200);
    return (await res.json()).findings;
  }
  const rules = async (d: Drawing) => (await draw(d)).map((f) => f.ruleId);
  /** Un îlot 100 × 10 m couvert d'une parcelle : le fond de chaque cas. */
  const plain: Drawing = { islets: [{ n: 1, wkt: rect(0, 0, 100, 10) }], parcels: [{ islet: 1, n: 1, wkt: rect(0, 0, 100, 10) }] };
  const emptyRpg = (async () => Response.json({ type: "FeatureCollection", features: [] })) as typeof fetch;

  beforeAll(async () => {
    farm = await setupFarm(sql, "Ferme test PAC PA5");
    farmId = farm.farmId;
    vi.stubGlobal("fetch", emptyRpg);
  });

  afterAll(async () => {
    vi.unstubAllGlobals();
    await teardown(sql, farmId, [farm.userId]);
    await sql.end();
  });

  it("îlot couvert d'une parcelle : aucun constat", async () => {
    expect(await draw(plain)).toEqual([]);
  });

  it("IP03 et IP14 : chevauchement d'îlots, de parcelles, au-delà de 50 m²", async () => {
    const islets = (overlap: number): Drawing => ({
      islets: [
        { n: 1, wkt: rect(0, 0, 50 + overlap, 10) },
        { n: 2, wkt: rect(50, 0, 100, 10) },
      ],
      parcels: [
        { islet: 1, n: 1, wkt: rect(0, 0, 50 + overlap, 10) },
        { islet: 2, n: 1, wkt: rect(50, 0, 100, 10), crop: "MIS" },
      ],
    });
    const above = (await draw(islets(6))).filter((f) => f.level === "danger");
    expect(above.map((f) => f.ruleId).sort()).toEqual(["pac.IP03", "pac.IP14"]);
    expect(above[0]).toMatchObject({ value: 60, refs: { capIds: expect.any(Array) } });
    expect(above[0]!.refs.capIds).toHaveLength(2);
    expect(above[0]!.location!.bbox[0]).toBeLessThan(above[0]!.location!.bbox[2]!);
    expect((await draw(islets(4))).filter((f) => f.level === "danger")).toEqual([]);
  });

  it("IP04 : îlot non couvert au-delà de 50 m²", async () => {
    const d = (gap: number): Drawing => ({ islets: plain.islets, parcels: [{ islet: 1, n: 1, wkt: rect(0, 0, 100 - gap, 10) }] });
    expect(await rules(d(6))).toEqual(["pac.IP04"]);
    expect(await rules(d(4))).toEqual([]);
  });

  it("IP15 : parcelle débordant de son îlot", async () => {
    const d = (out: number): Drawing => ({ islets: plain.islets, parcels: [{ islet: 1, n: 1, wkt: rect(0, 0, 100 + out, 10) }] });
    expect(await rules(d(0.2))).toEqual(["pac.IP15"]);
    expect(await rules(d(0.05))).toEqual([]);
  });

  it("IP10 : bordure qui ne borde pas sa parcelle de rattachement", async () => {
    const d = (gap: number): Drawing => ({
      islets: [{ n: 1, wkt: rect(0, 0, 100, 20) }],
      parcels: [
        { islet: 1, n: 1, wkt: rect(0, 0, 100, 10) },
        { islet: 1, n: 2, wkt: rect(0, 10 + gap, 100, 20), crop: "BOR", precision: null, attached: 1 },
        ...(gap ? [{ islet: 1, n: 3, wkt: rect(0, 10, 100, 10 + gap), crop: "MIS" }] : []),
      ],
    });
    expect(await rules(d(2))).toEqual(["pac.IP10"]);
    expect(await rules(d(0))).toEqual([]);
  });

  it("PP02 : prairie permanente non couverte de ZDH au-delà de 50 m²", async () => {
    const d = (gap: number): Drawing => ({
      islets: plain.islets,
      parcels: [{ islet: 1, n: 1, wkt: rect(0, 0, 100, 10), crop: "PPH" }],
      landscape: [{ kind: "zdh", ref: "Z1", wkt: rect(gap, 0, 100, 10) }],
    });
    expect(await rules(d(6))).toEqual(["pac.PP02"]);
    expect(await rules(d(4))).toEqual([]);
  });

  it("SN22, SN18 et PP09 : SNA de même type superposées ou contiguës, ZDH superposées", async () => {
    const sna = (x2: number): Drawing => ({
      ...plain,
      landscape: [
        { kind: "sna", type: "V3", ref: "S1", wkt: rect(0, 0, x2, 10) },
        { kind: "sna", type: "V3", ref: "S2", wkt: rect(20, 0, 40, 10) },
      ],
    });
    expect(await rules(sna(20.2))).toContain("pac.SN22");
    expect(await rules(sna(20))).toEqual(["pac.SN18"]);
    expect(await rules(sna(19))).toEqual([]);
    const zdh = (x2: number): Drawing => ({
      ...plain,
      landscape: [
        { kind: "zdh", ref: "Z1", wkt: rect(0, 0, x2, 10) },
        { kind: "zdh", ref: "Z2", wkt: rect(50, 0, 100, 10) },
      ],
    });
    expect(await rules(zdh(50.2))).toEqual(["pac.PP09"]);
    expect(await rules(zdh(50))).toEqual([]);
  });

  it("SN17 et SN06 : largeur de haie, bosquet, mare, forêt", async () => {
    const one = (type: string, wkt: string, width?: number) =>
      rules({ ...plain, landscape: [{ kind: "sna", type, ref: "S", wkt, ...(width ? { width } : {}) }] });
    expect(await one("V4", rect(0, 0, 500, 21))).toEqual(["pac.SN06"]);
    expect(await one("V4", rect(0, 0, 500, 19))).toEqual([]);
    expect(await one("V4", rect(0, 0, 500, 30), 15)).toEqual([]);
    expect(await one("V4", `LINESTRING(${X0} ${Y0},${X0 + 50} ${Y0})`)).toEqual(["pac.SN17"]);
    expect(await one("V3", rect(0, 0, 50.1, 100))).toEqual(["pac.SN06"]);
    expect(await one("V3", rect(0, 0, 49.9, 100))).toEqual([]);
    const forest = await draw({ ...plain, landscape: [{ kind: "sna", type: "V5", ref: "F", wkt: rect(0, 0, 49.9, 100) }] });
    expect(forest).toMatchObject([{ ruleId: "pac.SN06", level: "warning" }]);
    expect(await one("V5", rect(0, 0, 50.1, 100))).toEqual([]);
  });

  it("SN19 : plus de 100 arbres isolés par hectare de parcelle", async () => {
    // Parcelle de 500 m² : 6 arbres = 120/ha, 4 arbres = 80/ha.
    const trees = (n: number): Drawing => ({
      islets: [{ n: 1, wkt: rect(0, 0, 50, 10) }],
      parcels: [{ islet: 1, n: 1, wkt: rect(0, 0, 50, 10) }],
      landscape: Array.from({ length: n }, (_, i) => ({ kind: "sna" as const, type: "V1", ref: `A${i}`, wkt: point(5 + 7 * i, 5) })),
    });
    expect(await rules(trees(6))).toEqual(["pac.SN19"]);
    expect(await rules(trees(4))).toEqual([]);
  });

  it("IP08, IP07, RP02, RP03 : informatives", async () => {
    const contiguous = (gap: number): Drawing => ({
      islets: [
        { n: 1, wkt: rect(0, 0, 50, 10) },
        { n: 2, wkt: rect(50 + gap, 0, 100, 10) },
      ],
      parcels: [
        { islet: 1, n: 1, wkt: rect(0, 0, 50, 10) },
        { islet: 2, n: 1, wkt: rect(50 + gap, 0, 100, 10) },
      ],
    });
    expect(await draw(contiguous(0))).toMatchObject([{ ruleId: "pac.IP08", level: "warning" }]);
    expect(await rules(contiguous(1))).toEqual([]);
    const same = (crop: string): Drawing => ({
      islets: plain.islets,
      parcels: [
        { islet: 1, n: 1, wkt: rect(0, 0, 50, 10) },
        { islet: 1, n: 2, wkt: rect(50, 0, 100, 10), crop },
      ],
    });
    expect(await rules(same("BTH"))).toEqual(["pac.IP07"]);
    expect(await rules(same("MIS"))).toEqual([]);
    const small = (w: number): Drawing => ({ islets: [{ n: 1, wkt: rect(0, 0, w, 10) }], parcels: [{ islet: 1, n: 1, wkt: rect(0, 0, w, 10) }] });
    expect(await rules(small(9.9))).toEqual(["pac.RP02"]);
    expect(await rules(small(10.1))).toEqual([]);
    const tiny = (w: number): Drawing => ({
      islets: plain.islets,
      parcels: [
        { islet: 1, n: 1, wkt: rect(0, 0, 100 - w, 10) },
        { islet: 1, n: 2, wkt: rect(100 - w, 0, 100, 10), crop: "MIS" },
      ],
    });
    expect(await rules(tiny(4.9))).toEqual(["pac.RP03"]);
    expect(await rules(tiny(5.1))).toEqual([]);
  });

  it("attributs : code culture absent (n°610), précision", async () => {
    const [missing] = await draw({ islets: plain.islets, parcels: [{ islet: 1, n: 1, wkt: rect(0, 0, 100, 10), crop: null }] });
    expect(missing).toMatchObject({ ruleId: "pac.610", location: { bbox: expect.any(Array) } });
    expect(await rules({ islets: plain.islets, parcels: [{ islet: 1, n: 1, wkt: rect(0, 0, 100, 10), precision: null }] })).toEqual(["pac.precision"]);
  });

  it("îlots en enveloppes convexes de champs en L : IP03 et IP04", async () => {
    // Deux champs en L tête-bêche ; les îlots sont leurs enveloppes convexes, les parcelles les L.
    const l1 = `MULTIPOLYGON(((${X0} ${Y0},${X0 + 100} ${Y0},${X0 + 100} ${Y0 + 20},${X0 + 20} ${Y0 + 20},${X0 + 20} ${Y0 + 100},${X0} ${Y0 + 100},${X0} ${Y0})))`;
    const l2 = `MULTIPOLYGON(((${X0 + 110} ${Y0 + 25},${X0 + 110} ${Y0 + 110},${X0 + 25} ${Y0 + 110},${X0 + 25} ${Y0 + 90},${X0 + 90} ${Y0 + 90},${X0 + 90} ${Y0 + 25},${X0 + 110} ${Y0 + 25})))`;
    const found = await rules({
      islets: [
        { n: 1, wkt: l1, hull: true },
        { n: 2, wkt: l2, hull: true },
      ],
      parcels: [
        { islet: 1, n: 1, wkt: l1 },
        { islet: 2, n: 1, wkt: l2, crop: "MIS" },
      ],
    });
    expect(found).toEqual(expect.arrayContaining(["pac.IP03", "pac.IP04"]));
    expect(found).not.toContain("pac.IP14");
  });

  it("ferme pilote : aucune alerte bloquante sur le dossier déposé ; export refusé d'un brouillon bloqué", { timeout: 120_000 }, async () => {
    const form = new FormData();
    form.set("file", new File([telepac], "Dossier-PAC-2026.xml"));
    const run = await (await app.request(`/api/v1/farms/${farmId}/imports/files`, { method: "POST", headers: { authorization: farm.headers.authorization! }, body: form })).json();
    expect((await app.request(`/api/v1/farms/${farmId}/imports/${run.id}/apply`, { method: "POST", headers: farm.headers })).status).toBe(202);
    await Promise.all([...pendingImports]);

    const res = await get("/cap/declarations/2026/checks");
    expect(res.status).toBe(200);
    const checks = await res.json();
    const blocking = checks.findings.filter((f: Finding) => f.level === "danger");
    expect(blocking, JSON.stringify(blocking.slice(0, 5))).toEqual([]);
    expect(checks.blocking).toBe(0);
    // Le RPG voisin injoignable n'empêche pas le contrôle : constat « na ».
    vi.stubGlobal("fetch", (async () => new Response("", { status: 503 })) as typeof fetch);
    const withNeighbours = await (await get("/cap/declarations/2026/checks?neighbours=1")).json();
    expect(withNeighbours.findings.at(-1)).toMatchObject({ ruleId: "pac.rpg-neighbour", level: "na" });
    vi.stubGlobal("fetch", emptyRpg);

    // Brouillon bloqué : 409 avec les alertes ; corrigé : exporté.
    await draw({ islets: plain.islets, parcels: [{ islet: 1, n: 1, wkt: rect(0, 0, 90, 10) }] });
    const refused = await get(`/cap/declarations/${YEAR}/export.xml?status=draft`);
    expect(refused.status).toBe(409);
    expect((await refused.json()).findings).toMatchObject([{ ruleId: "pac.IP04" }]);
    await draw(plain);
    const ok = await get(`/cap/declarations/${YEAR}/export.xml?status=draft`);
    expect(ok.status, await ok.clone().text()).toBe(200);
    expect(ok.headers.get("content-disposition")).toContain(`-${YEAR}-brouillon.xml`);
    expect((await get("/cap/declarations/2026/export.xml")).status).toBe(200);
    expect((await get("/cap/declarations/2026/export.xml?status=archived")).status).toBe(400);
    expect((await get("/cap/declarations/2026/checks?status=autre")).status).toBe(400);
    expect((await get("/cap/declarations/2040/checks")).status).toBe(404);
  });

  it("performance : 100 îlots, 300 parcelles, 500 SNA en moins de 2 s", { timeout: 120_000 }, async () => {
    const islets: { n: number; wkt: string }[] = [];
    const parcels: { islet: number; n: number; wkt: string; crop: string; precision: string | null }[] = [];
    const landscape: { ref: string; wkt: string }[] = [];
    for (let i = 0; i < 100; i++) {
      const x = (i % 10) * 220;
      const y = Math.floor(i / 10) * 220;
      islets.push({ n: i + 1, wkt: rect(x, y, x + 200, y + 200) });
      for (let k = 0; k < 3; k++) {
        parcels.push({ islet: i + 1, n: k + 1, wkt: rect(x + k * 70, y, k === 2 ? x + 200 : x + k * 70 + 70, y + 200), crop: ["BTH", "MIS", "ORH"][k]!, precision: "001" });
      }
      for (let k = 0; k < 5; k++) landscape.push({ ref: `A${i}-${k}`, wkt: point(x + 10 + 40 * k, y + 100) });
    }
    await draw({});
    // Insertion en masse, puis contrôle seul chronométré.
    const [decl] = await sql<{ id: string }[]>`SELECT id FROM cap_declarations WHERE farm_id = ${farmId} AND year = ${YEAR}`;
    await sql`
      INSERT INTO cap_islets (id, farm_id, declaration_id, number, geom, geom_l93)
      SELECT gen_random_uuid(), ${farmId}, ${decl!.id}, (e->>'n')::int, ST_Transform(ST_GeomFromText(e->>'wkt', 2154), 4326), ST_GeomFromText(e->>'wkt', 2154)
      FROM jsonb_array_elements(${sql.json(islets)}) e`;
    await sql`
      INSERT INTO cap_parcels (id, farm_id, islet_id, number, crop_code, precision, geom, geom_l93, origin)
      SELECT gen_random_uuid(), ${farmId}, i.id, (e->>'n')::int, e->>'crop', e->>'precision',
             ST_Transform(ST_GeomFromText(e->>'wkt', 2154), 4326), ST_GeomFromText(e->>'wkt', 2154), 'manual'
      FROM jsonb_array_elements(${sql.json(parcels)}) e JOIN cap_islets i ON i.declaration_id = ${decl!.id} AND i.number = (e->>'islet')::int`;
    await sql`
      INSERT INTO cap_landscape_items (id, farm_id, declaration_id, kind, ref, type, geom, geom_l93)
      SELECT gen_random_uuid(), ${farmId}, ${decl!.id}, 'sna', e->>'ref', 'V1', ST_Transform(ST_GeomFromText(e->>'wkt', 2154), 4326), ST_GeomFromText(e->>'wkt', 2154)
      FROM jsonb_array_elements(${sql.json(landscape)}) e`;
    const t0 = performance.now();
    const res = await get(`/cap/declarations/${YEAR}/checks?status=draft`);
    const ms = performance.now() - t0;
    expect(res.status).toBe(200);
    const { findings } = await res.json();
    console.info(`[PA5] contrôles 100 îlots / 300 parcelles / 500 SNA : ${Math.round(ms)} ms, ${findings.length} constats`);
    expect(findings.filter((f: Finding) => f.level === "danger")).toEqual([]);
    expect(ms).toBeLessThan(2000);
  });
  it("écritures sur le brouillon : If-Match, motif de contour, corrections IP04, IP15, IP14 journalisées", { timeout: 60_000 }, async () => {
    await draw({ islets: [{ n: 1, wkt: rect(0, 0, 100, 10) }], parcels: [{ islet: 1, n: 1, wkt: rect(0, 0, 100, 10) }] });
    const wgs = async (wkt: string) => (await sql<{ g: unknown }[]>`SELECT ST_AsGeoJSON(ST_Transform(ST_GeomFromText(${wkt}, 2154), 4326), 9)::json AS g`)[0]!.g;
    const [islet] = await sql<{ id: string }[]>`SELECT i.id FROM cap_islets i JOIN cap_declarations d ON d.id = i.declaration_id WHERE d.farm_id = ${farmId} AND d.year = ${YEAR}`;
    const [parcel] = await sql<{ id: string }[]>`SELECT id FROM cap_parcels WHERE islet_id = ${islet!.id}`;
    const send = (method: string, path: string, body: unknown, revision?: number | string) =>
      app.request(`/api/v1/farms/${farmId}/cap/declarations/${YEAR}${path}`, {
        method,
        headers: { ...farm.headers, "content-type": "application/json", ...(revision !== undefined ? { "if-match": String(revision) } : {}) },
        ...(body === null ? {} : { body: JSON.stringify(body) }),
      });
    let revision = 0;
    const ok = async (res: Response, status = 200) => {
      expect(res.status, await res.clone().text()).toBe(status);
      const out = await res.json();
      expect(res.headers.get("etag")).toBe(`"${out.revision}"`);
      expect(out.revision).toBe(revision + 1);
      revision = out.revision;
      return out as { id: string | null; blocking: number; findings: Finding[] };
    };
    const ids = (out: { findings: Finding[] }) => out.findings.map((f) => f.ruleId);

    // Révision absente, périmée ; motif exigé quand le contour de l'îlot change.
    const bigger = await wgs(rect(0, 0, 110, 10));
    expect((await send("PATCH", `/islets/${islet!.id}`, { geometry: bigger, changeReason: "agrandi" })).status).toBe(428);
    const stale = await send("PATCH", `/islets/${islet!.id}`, { geometry: bigger, changeReason: "agrandi" }, 7);
    expect(stale.status).toBe(412);
    expect(await stale.json()).toMatchObject({ current: 0 });
    expect((await send("PATCH", `/islets/${islet!.id}`, { geometry: bigger }, revision)).status).toBe(400);

    // Îlot agrandi : IP04 ; corrigé par une parcelle nouvelle, culture à renseigner (n°610).
    let out = await ok(await send("PATCH", `/islets/${islet!.id}`, { geometry: bigger, changeReason: "fossé comblé" }, `"${revision}"`));
    expect(ids(out)).toEqual(["pac.IP04"]);
    const [changed] = await sql<{ filiation: string; change_reason: string }[]>`SELECT filiation, change_reason FROM cap_islets WHERE id = ${islet!.id}`;
    expect(changed).toEqual({ filiation: "modified", change_reason: "fossé comblé" });
    out = await ok(await send("POST", "/fixes", { rule: "IP04", isletId: islet!.id }, revision));
    expect(ids(out)).toEqual(["pac.610"]);
    const added = out.id!;
    out = await ok(await send("PATCH", `/parcels/${added}`, { cropCode: "MIS", precision: "001" }, revision));
    expect(out.blocking).toBe(0);

    // Parcelle débordante : IP15 ; rognée.
    out = await ok(await send("PATCH", `/parcels/${parcel!.id}`, { geometry: await wgs(rect(0, -3, 100, 10)) }, revision));
    expect(ids(out)).toEqual(["pac.IP15"]);
    out = await ok(await send("POST", "/fixes", { rule: "IP15", parcelId: parcel!.id }, revision));
    expect(out.blocking).toBe(0);

    // Parcelle en chevauchement : IP14 ; la partie commune retirée de la nouvelle.
    out = await ok(await send("POST", "/parcels", { isletId: islet!.id, cropCode: "ORH", precision: "001", geometry: await wgs(rect(95, 0, 108, 10)) }, revision), 201);
    expect(ids(out)).toContain("pac.IP14");
    out = await ok(await send("POST", "/fixes", { rule: "IP14", keepId: added, trimId: out.id }, revision));
    expect(ids(out).filter((r) => r === "pac.IP14")).toEqual([]);
    expect((await send("POST", "/fixes", { rule: "IP04", isletId: islet!.id }, revision)).status).toBe(409);

    // SNA ajoutée puis supprimée ; corps invalide.
    out = await ok(await send("POST", "/landscape", { kind: "sna", type: "V3", geometry: await wgs(rect(0, 0, 80, 100)) }, revision), 201);
    expect(ids(out)).toContain("pac.SN06");
    out = await ok(await send("DELETE", `/landscape/${out.id}`, null, revision));
    expect(ids(out)).not.toContain("pac.SN06");
    expect((await send("PATCH", `/parcels/${added}`, { cropCode: "trop long" }, revision)).status).toBe(400);
    expect((await send("DELETE", `/autres/${added}`, null, revision)).status).toBe(404);

    // Journal des corrections ; la déclaration déposée ne s'écrit pas.
    const log = await sql<{ action: string }[]>`SELECT action FROM audit_log WHERE farm_id = ${farmId} AND action LIKE 'fix:%' ORDER BY at`;
    expect(log.map((l) => l.action)).toEqual(["fix:IP04", "fix:IP15", "fix:IP14"]);
    const filed = await app.request(`/api/v1/farms/${farmId}/cap/declarations/2026/parcels/${added}`, {
      method: "PATCH",
      headers: { ...farm.headers, "content-type": "application/json", "if-match": "0" },
      body: JSON.stringify({ cropCode: "BTH" }),
    });
    expect(filed.status).toBe(404);
  });
});
