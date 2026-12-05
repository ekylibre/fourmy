import { createHash } from "node:crypto";
import { createReadStream, createWriteStream } from "node:fs";
import { mkdtemp, open, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { createInterface } from "node:readline";
import { Readable } from "node:stream";
import { pipeline } from "node:stream/promises";
import { createGunzip } from "node:zlib";
import type { Sql } from "postgres";
import { exportPlan, FARM_EXPORT_FORMAT, type ExportManifest } from "./export.js";

/**
 * Import d'un export `fourmy-farm/1` dans une ferme neuve de billing (C-11, C-17, C-18 ;
 * docs/provisioning.md). L'archive est téléchargée par son lien signé, vérifiée (empreinte de
 * l'archive, de chaque table, nombre de lignes), puis chargée **en une transaction** :
 *  - la ferme visée doit être vide (`empty`) ; elle garde son titulaire, ses accès et sa ligne
 *    de provisioning ; tout le reste vient de l'export ;
 *  - les identifiants sont **gardés**, sauf celui de la ferme, remplacé par la ferme visée ;
 *  - les lignes sont insérées déclencheurs et contraintes suspendus (l'ordre des tables
 *    n'importe plus, ni les références croisées ferme ↔ personnes), puis **toutes les clés
 *    étrangères des lignes importées sont vérifiées** et les comptages comparés au manifeste ;
 *  - un schéma plus récent que celui de cette instance est refusé ; un schéma plus ancien passe :
 *    une colonne absente prend sa valeur par défaut, une colonne disparue est ignorée.
 * Une erreur n'écrit rien.
 */

export class ImportError extends Error {}

/** Taille maximale de l'archive téléchargée. */
export const MAX_IMPORT_BYTES = 4 * 1024 ** 3;
const BATCH = 1000;
const DOWNLOAD_PATH = /^\/api\/v1\/provisioning\/exports\/[0-9a-f-]{36}\/download$/i;

export interface ImportRequest {
  url: string;
  sha256: string;
}

/** Seuls les liens de téléchargement d'un export Fourmy sont suivis (pas de requête arbitraire). */
export function checkImportUrl(raw: string): URL {
  let url: URL;
  try {
    url = new URL(raw);
  } catch {
    throw new ImportError("Lien d'import invalide.");
  }
  if (!/^https?:$/.test(url.protocol) || !DOWNLOAD_PATH.test(url.pathname) || !url.searchParams.get("token")) {
    throw new ImportError("Le lien d'import doit être un lien de téléchargement d'export Fourmy.");
  }
  return url;
}

/** Téléchargement ; remplaçable par les tests. */
export const importDeps: { fetch: (url: URL) => Promise<Response> } = { fetch: (url) => fetch(url, { redirect: "error" }) };

async function download(url: URL, dest: string): Promise<string> {
  const res = await importDeps.fetch(url);
  if (!res.ok || !res.body) throw new ImportError(`Téléchargement de l'export refusé (${res.status}).`);
  const hash = createHash("sha256");
  let bytes = 0;
  await pipeline(
    Readable.fromWeb(res.body as never),
    async function* (source) {
      for await (const chunk of source) {
        bytes += (chunk as Buffer).length;
        if (bytes > MAX_IMPORT_BYTES) throw new ImportError("Archive trop volumineuse.");
        hash.update(chunk as Buffer);
        yield chunk;
      }
    },
    createWriteStream(dest),
  );
  return hash.digest("hex");
}

type Member = { offset: number; size: number };

/** Index d'une archive tar (fichiers ordinaires). */
async function tarIndex(path: string): Promise<Map<string, Member>> {
  const fh = await open(path, "r");
  const members = new Map<string, Member>();
  try {
    const header = Buffer.alloc(512);
    const str = (b: Buffer) => b.toString("utf8").replace(/\0.*$/s, "");
    for (let offset = 0; ; ) {
      const { bytesRead } = await fh.read(header, 0, 512, offset);
      if (bytesRead < 512 || header.every((b) => b === 0)) break;
      const size = parseInt(str(header.subarray(124, 136)).trim() || "0", 8);
      const type = String.fromCharCode(header[156]!);
      const prefix = str(header.subarray(345, 500));
      const name = prefix ? `${prefix}/${str(header.subarray(0, 100))}` : str(header.subarray(0, 100));
      if (type === "0" || type === "\0") members.set(name, { offset: offset + 512, size });
      offset += 512 + Math.ceil(size / 512) * 512;
    }
  } finally {
    await fh.close();
  }
  return members;
}

const readMember = async (path: string, m: Member) => {
  const chunks: Buffer[] = [];
  if (m.size) for await (const c of createReadStream(path, { start: m.offset, end: m.offset + m.size - 1 })) chunks.push(c as Buffer);
  return Buffer.concat(chunks);
};

/** Lignes d'un membre JSONL, par lots ; empreinte et nombre de lignes du membre entier. */
async function* jsonlBatches(path: string, m: Member, summary: { sha256: string; rows: number }) {
  const hash = createHash("sha256");
  let rows = 0;
  if (m.size) {
    const stream = createReadStream(path, { start: m.offset, end: m.offset + m.size - 1 });
    stream.on("data", (c) => hash.update(c as Buffer));
    let batch: string[] = [];
    for await (const line of createInterface({ input: stream, crlfDelay: Infinity })) {
      if (!line) continue;
      batch.push(line);
      rows++;
      if (batch.length >= BATCH) {
        yield batch;
        batch = [];
      }
    }
    if (batch.length) yield batch;
  }
  summary.sha256 = hash.digest("hex");
  summary.rows = rows;
}

const ident = (s: string) => `"${s.replace(/"/g, '""')}"`;
const migrationNumber = (name: string) => parseInt(/^(\d+)/.exec(name)?.[1] ?? "0", 10);

export interface ImportResult {
  counts: Record<string, number>;
  source: { farm_id: string; exported_at: string; schema: ExportManifest["schema"] };
}

/** Télécharge, vérifie et charge l'export dans la ferme `farmId` (vide). */
export async function importFarm(sql: Sql, farmId: string, request: ImportRequest): Promise<ImportResult> {
  const url = checkImportUrl(request.url);
  const work = await mkdtemp(join(tmpdir(), "fourmy-import-"));
  try {
    const gz = join(work, "export.tar.gz");
    const sha = await download(url, gz);
    if (sha !== request.sha256.toLowerCase()) throw new ImportError("Empreinte de l'archive différente de celle annoncée.");
    const tar = join(work, "export.tar");
    await pipeline(createReadStream(gz), createGunzip(), createWriteStream(tar)).catch(() => {
      throw new ImportError("Archive illisible.");
    });
    await rm(gz);
    const members = await tarIndex(tar);
    const manifestMember = members.get("manifest.json");
    if (!manifestMember) throw new ImportError("Archive sans manifest.json.");
    const manifest = JSON.parse((await readMember(tar, manifestMember)).toString("utf8")) as ExportManifest;
    if (manifest.format !== FARM_EXPORT_FORMAT) throw new ImportError(`Format inconnu : ${String(manifest.format)}.`);
    return await load(sql, farmId, tar, members, manifest);
  } finally {
    await rm(work, { recursive: true, force: true });
  }
}

async function load(sql: Sql, farmId: string, tar: string, members: Map<string, Member>, manifest: ExportManifest): Promise<ImportResult> {
  const source = manifest.farm.id;
  if (!/^[0-9a-f-]{36}$/i.test(source)) throw new ImportError("Manifeste : identifiant de ferme invalide.");
  const swap = (line: string) => (source === farmId ? line : line.replaceAll(`"${source}"`, `"${farmId}"`));

  return sql.begin(async (t) => {
    const tx = t as unknown as Sql;
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`farm-data:${farmId}`}))`;
    const [own] = await tx<{ migration: string }[]>`SELECT max(name) AS migration FROM _migrations`;
    if (migrationNumber(manifest.schema.migration) > migrationNumber(own!.migration)) {
      throw new ImportError(`Export d'un schéma plus récent (${manifest.schema.migration}) que cette instance (${own!.migration}) : mettre Fourmy à jour d'abord.`);
    }
    const plan = new Map((await exportPlan(tx)).map((p) => [p.name, p]));
    const unknown = manifest.tables.filter((m) => !plan.has(m.name)).map((m) => m.name);
    if (unknown.length) throw new ImportError(`Tables inconnues de cette instance : ${unknown.join(", ")}.`);
    if (!manifest.tables.some((m) => m.name === "farms" && m.rows === 1)) throw new ImportError("Manifeste : la ligne de la ferme manque.");
    const columns = new Map<string, Set<string>>();
    for (const r of await tx<{ tbl: string; col: string }[]>`
      SELECT c.relname AS tbl, a.attname AS col FROM pg_attribute a JOIN pg_class c ON c.oid = a.attrelid
      WHERE c.relnamespace = 'public'::regnamespace AND c.relkind IN ('r', 'p') AND a.attnum > 0 AND NOT a.attisdropped AND a.attgenerated = ''`) {
      if (!columns.has(r.tbl)) columns.set(r.tbl, new Set());
      columns.get(r.tbl)!.add(r.col);
    }

    // La ferme visée : vide, créée par billing. On garde son titulaire, ses accès, son état.
    const [farm] = await tx<{ data_mode: string; status: string }[]>`SELECT data_mode, status FROM farms WHERE id = ${farmId} FOR UPDATE`;
    if (!farm) throw new ImportError("Ferme introuvable.");
    if (farm.data_mode !== "empty") throw new ImportError(`La ferme n'est pas vide (mode « ${farm.data_mode} ») : import refusé.`);
    const grab = async (q: Promise<{ j: unknown }[]>) => (await q).map((r) => r.j);
    const kept = {
      memberships: await grab(tx`SELECT to_jsonb(m) AS j FROM memberships m WHERE farm_id = ${farmId}`),
      farm_accesses: await grab(tx`SELECT to_jsonb(a) AS j FROM farm_accesses a WHERE farm_id = ${farmId}`),
      provisioning_accounts: await grab(tx`SELECT to_jsonb(p) AS j FROM provisioning_accounts p WHERE farm_id = ${farmId}`),
      people: await tx<{ j: Record<string, unknown>; email: string | null }[]>`
        SELECT to_jsonb(p) || jsonb_build_object('photo_id', NULL) AS j, lower(u.email) AS email
        FROM people p JOIN users u ON u.id = p.user_id WHERE p.farm_id = ${farmId}`,
    };
    await tx`DELETE FROM farms WHERE id = ${farmId}`;

    // Chargement, déclencheurs et contraintes suspendus le temps des insertions.
    await tx`SET LOCAL session_replication_role = replica`;
    const order = [...manifest.tables].sort((a, b) => (a.name === "farms" ? -1 : b.name === "farms" ? 1 : 0));
    for (const entry of order) {
      const member = members.get(entry.path);
      if (!member) throw new ImportError(`Archive : ${entry.path} manque.`);
      const target = columns.get(entry.name)!;
      const summary = { sha256: "", rows: 0 };
      for await (const batch of jsonlBatches(tar, member, summary)) {
        const rows = batch.map((l) => JSON.parse(swap(l)) as Record<string, unknown>);
        for (const r of rows) {
          if ("farm_id" in r && r.farm_id !== farmId) throw new ImportError(`${entry.name} : ligne d'une autre ferme.`);
          if (entry.name === "farms" && r.id !== farmId) throw new ImportError("farms : ligne d'une autre ferme.");
        }
        const cols = Object.keys(rows[0]!).filter((c) => target.has(c)).map(ident).join(", ");
        await tx.unsafe(
          `INSERT INTO ${ident(entry.name)} (${cols}) SELECT ${cols} FROM jsonb_populate_recordset(NULL::${ident(entry.name)}, $1::text::jsonb)`,
          [JSON.stringify(rows)],
        );
      }
      if (summary.rows !== entry.rows) throw new ImportError(`${entry.name} : ${summary.rows} lignes, ${entry.rows} annoncées.`);
      if (summary.sha256 !== entry.sha256) throw new ImportError(`${entry.name} : empreinte différente du manifeste.`);
    }
    // La ferme garde son état (suspendue ou non) ; une ferme exportée vide est réelle ici.
    await tx`UPDATE farms SET status = ${farm.status}, data_mode = CASE WHEN data_mode = 'empty' THEN 'real' ELSE data_mode END, updated_at = now() WHERE id = ${farmId}`;
    const restore = (table: string, rows: unknown[]) =>
      rows.length ? tx.unsafe(`INSERT INTO ${table} SELECT * FROM jsonb_populate_recordset(NULL::${table}, $1::text::jsonb)`, [JSON.stringify(rows)]) : null;
    await restore("memberships", kept.memberships);
    await restore("farm_accesses", kept.farm_accesses);
    await restore("provisioning_accounts", kept.provisioning_accounts);
    // Fiche du titulaire : celle de l'export à son adresse, sinon la sienne.
    let extraPeople = 0;
    for (const p of kept.people) {
      const linked = p.email
        ? await tx`UPDATE people SET user_id = ${p.j.user_id as string} WHERE id = (
                     SELECT p.id FROM people p JOIN person_private x ON x.person_id = p.id
                     WHERE p.farm_id = ${farmId} AND p.user_id IS NULL AND lower(x.email) = ${p.email} LIMIT 1) RETURNING id`
        : [];
      if (!linked.length) {
        await restore("people", [p.j]);
        extraPeople++;
      }
    }
    await tx`SET LOCAL session_replication_role = origin`;

    // Contrôles : clés étrangères des lignes importées, comptages.
    const fks = await tx<{ tbl: string; col: string; ref: string; refcol: string }[]>`
      SELECT cl.relname AS tbl, a.attname AS col, rc.relname AS ref, ra.attname AS refcol
      FROM pg_constraint con
      JOIN pg_class cl ON cl.oid = con.conrelid AND cl.relnamespace = 'public'::regnamespace
      JOIN pg_class rc ON rc.oid = con.confrelid
      JOIN pg_attribute a ON a.attrelid = con.conrelid AND a.attnum = con.conkey[1]
      JOIN pg_attribute ra ON ra.attrelid = con.confrelid AND ra.attnum = con.confkey[1]
      WHERE con.contype = 'f' AND array_length(con.conkey, 1) = 1`;
    const counts: Record<string, number> = {};
    for (const entry of manifest.tables) {
      const p = plan.get(entry.name)!;
      for (const fk of fks.filter((f) => f.tbl === entry.name)) {
        const [{ n }] = (await tx.unsafe(
          `SELECT count(*)::int AS n FROM ${ident(entry.name)} t WHERE (${p.where}) AND t.${ident(fk.col)} IS NOT NULL
             AND NOT EXISTS (SELECT 1 FROM ${ident(fk.ref)} r WHERE r.${ident(fk.refcol)} = t.${ident(fk.col)})`,
          [farmId],
        )) as unknown as [{ n: number }];
        if (n) throw new ImportError(`${entry.name}.${fk.col} : ${n} référence(s) vers ${fk.ref} introuvable(s).`);
      }
      const [{ n }] = (await tx.unsafe(`SELECT count(*)::int AS n FROM ${ident(entry.name)} t WHERE ${p.where}`, [farmId])) as unknown as [{ n: number }];
      const expected = entry.rows + (entry.name === "people" ? extraPeople : 0);
      if (n !== expected) throw new ImportError(`${entry.name} : ${n} lignes dans la ferme, ${expected} attendues.`);
      counts[entry.name] = entry.rows;
    }
    return { counts, source: { farm_id: source, exported_at: manifest.exported_at, schema: manifest.schema } };
  });
}
