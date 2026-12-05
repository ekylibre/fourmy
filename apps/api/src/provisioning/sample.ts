import { createHash } from "node:crypto";
import postgres, { type Sql } from "postgres";
import { analyzeFixture, loadFixtureIn, shiftDemo, type DemoFixture, type DemoPosition } from "@fourmy/db";
import { copyPositions } from "../demo/load.js";
import { applyUpserts } from "../demo/upserts.js";
import type { DemoBundle } from "../demo/bundle.js";

/**
 * Jeu d'exemple dans une ferme cliente (C-12, R6 ; docs/provisioning.md).
 *
 * Le jeu du GAEC JOULIN (ekylibre/demo-data) porte des identifiants fixes : chargé tel quel, il
 * écraserait la ferme de démo. Chaque identifiant est donc **renuméroté** pour la ferme visée
 * (UUID v5 de l'ancien identifiant dans l'espace de la ferme) : deux chargements donnent les
 * mêmes identifiants, deux fermes n'en partagent aucun. Le jeu est fermé sur lui-même (aucun
 * identifiant ne vise une ligne hors du jeu), ce que `remapFixture` vérifie.
 *
 * La ferme garde son identité (nom, SIRET), ses membres, leurs fiches, ses accès et sa ligne de
 * provisioning ; ni les comptes de la démo (visiteur, Duke) ni sa ferme ne sont repris.
 */

export class SampleError extends Error {}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** UUID v5 (RFC 9562, SHA-1) de `name` dans l'espace `namespace`. */
export function uuidv5(name: string, namespace: string): string {
  const h = createHash("sha1").update(Buffer.from(namespace.replace(/-/g, ""), "hex")).update(name).digest();
  h[6] = (h[6]! & 0x0f) | 0x50;
  h[8] = (h[8]! & 0x3f) | 0x80;
  const x = h.subarray(0, 16).toString("hex");
  return `${x.slice(0, 8)}-${x.slice(8, 12)}-${x.slice(12, 16)}-${x.slice(16, 20)}-${x.slice(20)}`;
}

/** Jeu renuméroté pour la ferme `farmId`, sans sa table `farms` ; positions comprises. */
export function remapFixture(fixture: DemoFixture, positions: DemoPosition[], farmId: string): { fixture: DemoFixture; positions: DemoPosition[] } {
  const ids = new Map<string, string>();
  for (const rows of Object.values(fixture.tables)) for (const r of rows) if (typeof r.id === "string") ids.set(r.id, uuidv5(r.id, farmId));
  // Après la boucle : la ferme du jeu devient la ferme visée (pas un identifiant dérivé).
  ids.set(fixture.meta.farmId, farmId);
  const unknown = new Set<string>();
  const walk = (v: unknown): unknown => {
    if (typeof v === "string") {
      const to = ids.get(v);
      if (to) return to;
      if (UUID.test(v)) unknown.add(v);
      return v;
    }
    if (Array.isArray(v)) return v.map(walk);
    if (v && typeof v === "object") return Object.fromEntries(Object.entries(v).map(([k, x]) => [k, walk(x)]));
    return v;
  };
  const tables = Object.fromEntries(
    Object.entries(fixture.tables).filter(([t]) => t !== "farms").map(([t, rows]) => [t, rows.map((r) => walk(r) as Record<string, unknown>)]),
  );
  const upserts = fixture.upserts && (walk(fixture.upserts) as DemoFixture["upserts"]);
  const moved = positions.map((p) => ({ ...p, binding_id: (walk(p.binding_id) as string) }));
  if (unknown.size) throw new SampleError(`Jeu d'exemple : ${unknown.size} identifiant(s) visent des lignes hors du jeu.`);
  return { fixture: { ...fixture, meta: { ...fixture.meta, farmId }, tables, ...(upserts ? { upserts } : {}) }, positions: moved };
}

type Kept = Record<"farm" | "people" | "memberships" | "farm_accesses" | "provisioning_accounts", unknown[]>;

/**
 * Vide la ferme dans la transaction `tx` (rôle propriétaire) : elle est supprimée — toutes ses
 * données partent par cascade — puis recréée avec ce qu'elle garde. `mode` devient son
 * `data_mode`. Le siège vide est recréé par le déclencheur `farms_create_hq`.
 */
export type DataMode = "empty" | "sample" | "real";

/** Les données réelles d'un client ne sont jamais effacées par ces opérations : refus hors de `from`. */
export class DataModeConflict extends SampleError {}

async function resetFarm(tx: Sql, farmId: string, mode: DataMode, from: DataMode[]): Promise<void> {
  const [current] = await tx<{ data_mode: DataMode }[]>`SELECT data_mode FROM farms WHERE id = ${farmId} FOR UPDATE`;
  if (!current) throw new SampleError("Ferme introuvable.");
  if (!from.includes(current.data_mode)) {
    throw new DataModeConflict(`La ferme est en mode « ${current.data_mode} » : opération réservée aux modes ${from.join(", ")}.`);
  }
  const grab = async (q: Promise<{ j: unknown }[]>) => (await q).map((r) => r.j);
  const kept: Kept = {
    farm: await grab(tx`SELECT to_jsonb(f) || jsonb_build_object('legal_rep_person_id', NULL, 'logo_asset_id', NULL) AS j FROM farms f WHERE id = ${farmId}`),
    // Fiches des membres (sans photo : les photos sont des données de la ferme).
    people: await grab(tx`SELECT to_jsonb(p) || jsonb_build_object('photo_id', NULL) AS j FROM people p WHERE farm_id = ${farmId} AND user_id IS NOT NULL`),
    memberships: await grab(tx`SELECT to_jsonb(m) AS j FROM memberships m WHERE farm_id = ${farmId}`),
    farm_accesses: await grab(tx`SELECT to_jsonb(a) AS j FROM farm_accesses a WHERE farm_id = ${farmId}`),
    provisioning_accounts: await grab(tx`SELECT to_jsonb(p) AS j FROM provisioning_accounts p WHERE farm_id = ${farmId}`),
  };
  if (!kept.farm.length) throw new SampleError("Ferme introuvable.");
  await tx`DELETE FROM farms WHERE id = ${farmId}`;
  const restore = (table: string, rows: unknown[]) =>
    rows.length ? tx.unsafe(`INSERT INTO ${table} SELECT * FROM jsonb_populate_recordset(NULL::${table}, $1::text::jsonb)`, [JSON.stringify(rows)]) : null;
  await restore("farms", kept.farm);
  await tx`UPDATE farms SET data_mode = ${mode}, updated_at = now() WHERE id = ${farmId}`;
  await restore("people", kept.people);
  await restore("memberships", kept.memberships);
  await restore("farm_accesses", kept.farm_accesses);
  await restore("provisioning_accounts", kept.provisioning_accounts);
}

/**
 * Vide la ferme (« Repartir à vide ») : réglages neufs, campagne de l'année, assistant de premier
 * démarrage à rejouer. `mode` : `empty` quand billing la vide, `real` quand le titulaire repart
 * à vide pour ses données (C-13).
 */
export async function clearFarm(sql: Sql, farmId: string, mode: "empty" | "real"): Promise<void> {
  // Billing vide une ferme d'exemple (ou vide) ; le titulaire repart à vide depuis le jeu d'exemple.
  const from: DataMode[] = mode === "empty" ? ["empty", "sample"] : ["sample"];
  const year = new Date().getFullYear();
  await sql.begin(async (t) => {
    const tx = t as unknown as Sql;
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`farm-data:${farmId}`}))`;
    await resetFarm(tx, farmId, mode, from);
    await tx`INSERT INTO farm_settings (farm_id, onboarding) VALUES (${farmId}, ${tx.json({ step: "files", completedAt: null })})`;
    await tx`INSERT INTO campaigns (id, farm_id, year, starts_on, stops_on)
             VALUES (gen_random_uuid(), ${farmId}, ${year}, make_date(${year}, 1, 1), make_date(${year}, 12, 31))`;
  });
}

export interface SampleResult {
  ref: string;
  version: string;
  counts: Record<string, number>;
}

/** Charge le jeu (décalé à aujourd'hui, renuméroté) dans la ferme, vidée d'abord ; `data_mode` = `sample`. */
export async function loadSample(sql: Sql, farmId: string, bundle: DemoBundle, now = new Date()): Promise<SampleResult> {
  const shifted = shiftDemo(bundle.fixture, bundle.positions, now);
  const { fixture, positions } = remapFixture(shifted.fixture, shifted.positions, farmId);
  const counts = await sql.begin(async (t) => {
    const tx = t as unknown as Sql;
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`farm-data:${farmId}`}))`;
    await resetFarm(tx, farmId, "sample", ["empty", "sample"]);
    await loadFixtureIn(tx, fixture);
    await tx`SELECT fourmy_ensure_activities(${farmId})`;
    await copyPositions(tx, farmId, positions);
    await applyUpserts(tx, fixture);
    // Jeu déjà parcouru : pas d'assistant de premier démarrage.
    await tx`INSERT INTO farm_settings (farm_id, onboarding)
             VALUES (${farmId}, ${tx.json({ step: "done", completedAt: now.toISOString() })})
             ON CONFLICT (farm_id) DO UPDATE SET onboarding = excluded.onboarding, updated_at = now()`;
    // Contrôle : chaque ligne du jeu est dans la ferme.
    const got: Record<string, number> = {};
    for (const [table, expected] of Object.entries(fixture.meta.expected.counts)) {
      if (table === "farms") continue;
      if (!/^[a-z_]+$/.test(table)) throw new SampleError(`table invalide : ${table}`);
      const ids = (fixture.tables[table] ?? []).map((r) => r.id as string);
      const [{ n }] = (table === "positions"
        ? await tx.unsafe("SELECT count(*)::int AS n FROM positions WHERE farm_id = $1", [farmId])
        : await tx.unsafe(`SELECT count(*)::int AS n FROM ${table} WHERE id = ANY($1::uuid[])`, [ids] as never[])) as unknown as [{ n: number }];
      got[table] = n;
      if (n !== expected) throw new SampleError(`Jeu d'exemple : ${table} compte ${n} lignes, ${expected} attendues.`);
    }
    return got;
  });
  await analyzeFixture(sql, fixture);
  return { ref: bundle.ref, version: bundle.version, counts };
}

/** « Repartir à vide pour mes données » (C-13), demandé par le titulaire depuis Fourmy. */
export async function resetSampleForRealData(farmId: string): Promise<void> {
  const conn = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
  try {
    await clearFarm(conn, farmId, "real");
  } finally {
    await conn.end();
  }
}
