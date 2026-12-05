import { createHash, randomBytes } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdir, mkdtemp, readdir, rm, stat } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { PassThrough } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGzip } from "node:zlib";
import type { Sql } from "postgres";

/**
 * Export complet d'une ferme au format `fourmy-farm/1` (C-10, C-11 ; docs/provisioning.md).
 *
 * Archive `.tar.gz` : `manifest.json` puis `tables/<table>.jsonl` (une ligne JSON par
 * enregistrement). La liste des tables vient du **catalogue de la base** — la DDL faisant foi,
 * le schéma Drizzle ne décrit qu'une partie des tables — et non d'une liste en dur :
 *  - la ligne `farms` de la ferme, et toute table qui porte `farm_id`, sauf celles propres à
 *    l'instance (EXCLUDED) ;
 *  - toute table rattachée à une table exportée par une clé étrangère en cascade (versions,
 *    paramètres d'intervention…), de proche en proche ;
 *  - les référentiels partagés (Lexicon, `phyto_*`) n'ont pas de `farm_id` : ils restent.
 * Les colonnes qui visent un compte ou une table non exportée (`people.user_id`,
 * `import_runs.file_id`) sont vidées : ces lignes n'existent pas ailleurs. Les hypertables
 * Timescale (`positions`) sont des tables comme les autres.
 *
 * Les valeurs sont écrites par PostgreSQL (`to_jsonb(…)::text`, aucun nombre arrondi) ; les
 * géométries en EWKT, que `json_populate_recordset` relit (même règle que les fixtures).
 */

export const FARM_EXPORT_FORMAT = "fourmy-farm/1";

/** Tables propres à l'instance : comptes, accès, journaux, files, secrets chiffrés, fichiers. */
export const EXCLUDED = [
  "memberships", "farm_accesses", "access_log", "provisioning_accounts", "provisioning_jobs", "integrations", "audit_log", "outbox_events",
  "import_files", "person_invitations", "agrirouter_inbox", "agrirouter_outbox", "ign_cache_jobs", "external_proposals",
] as const;

export interface PlannedTable {
  name: string;
  /** Condition qui retient les lignes de la ferme (`$1` = farm_id), alias de table `t`. */
  where: string;
  /** Liste de sélection (géométries en EWKT, colonnes vidées à NULL). */
  select: string;
  nullified: string[];
  orderBy: string | null;
}

const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;

/** Plan d'export tiré du catalogue (tables, conditions, colonnes). */
export async function exportPlan(sql: Sql): Promise<PlannedTable[]> {
  const tables = await sql<{ name: string; has_farm: boolean }[]>`
    SELECT c.relname AS name,
           EXISTS (SELECT 1 FROM pg_attribute a WHERE a.attrelid = c.oid AND a.attname = 'farm_id' AND NOT a.attisdropped) AS has_farm
    FROM pg_class c
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND NOT c.relispartition`;
  const fks = await sql<{ tbl: string; col: string; ref: string; refcol: string; cascade: boolean }[]>`
    SELECT cl.relname AS tbl, a.attname AS col, rc.relname AS ref, ra.attname AS refcol, con.confdeltype = 'c' AS cascade
    FROM pg_constraint con
    JOIN pg_class cl ON cl.oid = con.conrelid AND cl.relnamespace = 'public'::regnamespace
    JOIN pg_class rc ON rc.oid = con.confrelid
    JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = con.conkey[1]
    JOIN pg_attribute ra ON ra.attrelid = con.confrelid AND ra.attnum = con.confkey[1]
    WHERE con.contype = 'f' AND array_length(con.conkey, 1) = 1`;
  const columns = await sql<{ tbl: string; col: string; type: string }[]>`
    SELECT c.relname AS tbl, a.attname AS col, t.typname AS type
    FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid JOIN pg_type t ON t.oid = a.atttypid
    WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''
    ORDER BY c.relname, a.attnum`;

  const excluded = new Set<string>(EXCLUDED);
  const hasFarm = new Map(tables.map((t) => [t.name, t.has_farm]));
  const where = new Map<string, string>();
  // La ligne de la ferme elle-même (identité, réglages publics), puis toute table qui porte farm_id.
  where.set("farms", "t.id = $1");
  for (const t of tables) if (t.has_farm && !excluded.has(t.name)) where.set(t.name, "t.farm_id = $1");
  // Tables filles : rattachées en cascade à une table déjà retenue, de proche en proche.
  for (let changed = true; changed; ) {
    changed = false;
    for (const t of tables) {
      if (where.has(t.name) || hasFarm.get(t.name) || excluded.has(t.name)) continue;
      const links = fks.filter((f) => f.tbl === t.name && f.cascade && where.has(f.ref) && f.ref !== t.name);
      if (!links.length) continue;
      where.set(
        t.name,
        links.map((f) => `t.${ident(f.col)} IN (SELECT p.${ident(f.refcol)} FROM ${ident(f.ref)} p WHERE ${where.get(f.ref)!.replace(/\bt\./g, "p.")})`).join(" OR "),
      );
      changed = true;
    }
  }
  // Sous-requêtes imbriquées : chaque `p` masque celui du niveau au-dessus (portée SQL), comme voulu.
  return [...where.entries()].sort(([a], [b]) => a.localeCompare(b)).map(([name, cond]) => {
    const cols = columns.filter((c) => c.tbl === name);
    const nullified = fks
      .filter((f) => f.tbl === name && !where.has(f.ref) && (excluded.has(f.ref) || f.ref === "users" || f.ref.startsWith("auth_") || hasFarm.get(f.ref)))
      .map((f) => f.col);
    const select = cols
      .map((c) =>
        nullified.includes(c.col) ? `NULL::${c.type === "uuid" ? "uuid" : "text"} AS ${ident(c.col)}`
        : c.type === "geometry" ? `ST_AsEWKT(t.${ident(c.col)}) AS ${ident(c.col)}`
        : `t.${ident(c.col)}`,
      )
      .join(", ");
    return { name, where: cond, select, nullified, orderBy: cols.some((c) => c.col === "id") ? "t.id" : null };
  });
}

export interface ExportManifest {
  format: typeof FARM_EXPORT_FORMAT;
  app: { name: "fourmy"; version: string };
  schema: { migration: string; migrations: number; digest: string };
  farm: { id: string; name: string; data_mode: string };
  exported_at: string;
  tables: { name: string; path: string; rows: number; bytes: number; sha256: string }[];
  excluded: string[];
  nullified: string[];
  counts: Record<string, number>;
}

export interface ExportFile {
  path: string;
  size: number;
  sha256: string;
  manifest: ExportManifest;
}

export const exportsDir = () => process.env.FOURMY_EXPORTS_DIR ?? join(tmpdir(), "fourmy-exports");

/** Écrit l'archive de la ferme dans `dest` (dossier créé au besoin). Lecture en une transaction : image cohérente. */
export async function writeFarmExport(sql: Sql, farmId: string, dest: string): Promise<ExportFile> {
  const work = await mkdtemp(join(tmpdir(), "fourmy-export-"));
  try {
    const manifest = await sql.begin("ISOLATION LEVEL REPEATABLE READ READ ONLY", async (t) => {
      const tx = t as unknown as Sql;
      const [farm] = await tx<{ name: string; data_mode: string }[]>`SELECT name, data_mode FROM farms WHERE id = ${farmId}`;
      if (!farm) throw new Error("Ferme introuvable.");
      const [schema] = await tx<{ migration: string; migrations: number; digest: string }[]>`
        SELECT max(name) AS migration, count(*)::int AS migrations, md5(string_agg(name, ',' ORDER BY name)) AS digest FROM _migrations`;
      const plan = await exportPlan(tx);
      await mkdir(join(work, "tables"));
      const entries: ExportManifest["tables"] = [];
      for (const table of plan) {
        const path = `tables/${table.name}.jsonl`;
        const hash = createHash("sha256");
        let rows = 0;
        let bytes = 0;
        const out = createWriteStream(join(work, path));
        const query = `SELECT to_jsonb(s)::text AS j FROM (SELECT ${table.select} FROM ${ident(table.name)} t WHERE ${table.where}${table.orderBy ? ` ORDER BY ${table.orderBy}` : ""}) s`;
        for await (const batch of tx.unsafe(query, [farmId]).cursor(500)) {
          const chunk = Buffer.from(batch.map((r) => `${(r as unknown as { j: string }).j}\n`).join(""));
          hash.update(chunk);
          bytes += chunk.length;
          rows += batch.length;
          if (!out.write(chunk)) await new Promise((r) => out.once("drain", r));
        }
        await new Promise<void>((resolve, reject) => out.end((e?: Error | null) => (e ? reject(e) : resolve())));
        entries.push({ name: table.name, path, rows, bytes, sha256: hash.digest("hex") });
      }
      return {
        format: FARM_EXPORT_FORMAT,
        app: { name: "fourmy", version: process.env.FOURMY_VERSION ?? "dev" },
        schema: schema!,
        farm: { id: farmId, name: farm.name, data_mode: farm.data_mode },
        exported_at: new Date().toISOString(),
        tables: entries,
        excluded: [...EXCLUDED],
        nullified: plan.flatMap((p) => p.nullified.map((c) => `${p.name}.${c}`)),
        counts: Object.fromEntries(entries.map((e) => [e.name, e.rows])),
      } satisfies ExportManifest;
    });
    await mkdir(dest, { recursive: true });
    const path = join(dest, `${farmId}-${manifest.exported_at.replace(/[:.]/g, "-")}.tar.gz`);
    const members = [
      { name: "manifest.json", data: Buffer.from(`${JSON.stringify(manifest, null, 2)}\n`) },
      ...manifest.tables.map((t) => ({ name: t.path, file: join(work, t.path), size: t.bytes })),
    ];
    const hash = createHash("sha256");
    const tar = new PassThrough();
    const writing = pipeline(tar, createGzip(), async function* (source) {
      for await (const chunk of source) {
        hash.update(chunk as Buffer);
        yield chunk;
      }
    }, createWriteStream(path));
    for (const m of members) {
      const size = "data" in m ? m.data!.length : m.size;
      tar.write(tarHeader(m.name, size));
      if ("data" in m) tar.write(m.data);
      else for await (const chunk of createReadStream(m.file)) if (!tar.write(chunk)) await new Promise((r) => tar.once("drain", r));
      const pad = (512 - (size % 512)) % 512;
      if (pad) tar.write(Buffer.alloc(pad));
    }
    tar.end(Buffer.alloc(1024));
    await writing;
    return { path, size: (await stat(path)).size, sha256: hash.digest("hex"), manifest };
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

/** En-tête tar ustar (noms courts : `tables/<table>.jsonl` tient dans 100 octets). */
function tarHeader(name: string, size: number): Buffer {
  if (Buffer.byteLength(name) > 100) throw new Error(`Nom trop long pour l'archive : ${name}`);
  const h = Buffer.alloc(512);
  h.write(name, 0, "utf8");
  h.write("0000644\0", 100);
  h.write("0000000\0", 108);
  h.write("0000000\0", 116);
  h.write(`${size.toString(8).padStart(11, "0")}\0`, 124);
  h.write(`${Math.floor(Date.now() / 1000).toString(8).padStart(11, "0")}\0`, 136);
  h.write("        ", 148);
  h.write("0", 156);
  h.write("ustar\0", 257);
  h.write("00", 263);
  let sum = 0;
  for (const b of h) sum += b;
  h.write(`${sum.toString(8).padStart(6, "0")}\0 `, 148);
  return h;
}

/** Exports gardés 7 jours, puis effacés (le lien de téléchargement, lui, vaut 24 h). */
export const EXPORT_RETENTION_MS = 7 * 24 * 3_600_000;

export async function purgeExports(root = exportsDir(), now = Date.now()): Promise<number> {
  let removed = 0;
  for (const farm of await readdir(root).catch(() => [] as string[])) {
    for (const name of await readdir(join(root, farm)).catch(() => [] as string[])) {
      const path = join(root, farm, name);
      const s = await stat(path).catch(() => null);
      if (s?.isFile() && now - s.mtimeMs > EXPORT_RETENTION_MS) {
        await rm(path, { force: true });
        removed++;
      }
    }
  }
  return removed;
}

/** Jeton de téléchargement (C-18) : valable 24 h, à usage unique ; seul son haché est gardé. */
export function newDownloadToken(): { token: string; hash: string; expiresAt: Date } {
  const token = randomBytes(32).toString("base64url");
  return { token, hash: hashToken(token), expiresAt: new Date(Date.now() + 24 * 3_600_000) };
}
export const hashToken = (token: string) => createHash("sha256").update(token).digest("hex");
