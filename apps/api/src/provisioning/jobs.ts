import postgres, { type Sql } from "postgres";
import { sql } from "drizzle-orm";
import type { Database } from "@fourmy/db";
import { fetchBundle, type DemoBundle } from "../demo/bundle.js";
import { clearFarm, loadSample } from "./sample.js";
import { exportsDir, purgeExports, writeFarmExport } from "./export.js";
import { importFarm } from "./import.js";
import { purgeFarm } from "./purge.js";
import { join } from "node:path";

/**
 * Opérations longues du provisioning (contrat : `202` puis ressource à interroger) : jeu
 * d'exemple, export, import. Une ligne de `provisioning_jobs` par demande ; l'opération tourne
 * dans le processus de l'API. Une opération coupée par un redémarrage est marquée en échec au
 * démarrage suivant (`recoverJobs`) : billing la redemande.
 */

export type JobKind = "sample_load" | "sample_clear" | "export" | "import" | "purge";
export type JobState = "queued" | "running" | "done" | "failed";

export interface JobView {
  job_id: string;
  farm_id: string;
  kind: JobKind;
  state: JobState;
  result: unknown;
  error: string | null;
  created_at: string;
  finished_at: string | null;
}

/** Source du jeu d'exemple ; remplaçable par les tests (jeu local). */
export const jobDeps: { bundle: (ref: string) => Promise<DemoBundle> } = { bundle: (ref) => fetchBundle(ref) };

/** Opérations en cours (les tests les attendent). */
export const pendingJobs = new Set<Promise<void>>();

type Handler = (sql: Sql, farmId: string, params: Record<string, unknown>) => Promise<unknown>;

const handlers: Partial<Record<JobKind, Handler>> = {
  sample_load: async (sql, farmId, params) => loadSample(sql, farmId, await jobDeps.bundle(String(params.ref ?? "latest"))),
  sample_clear: async (sql, farmId, params) => {
    await clearFarm(sql, farmId, params.mode === "real" ? "real" : "empty");
    return { cleared: true };
  },
  export: async (sql, farmId) => {
    await purgeExports();
    return writeFarmExport(sql, farmId, join(exportsDir(), farmId));
  },
  import: async (sql, farmId, params) => importFarm(sql, farmId, { url: String(params.url), sha256: String(params.sha256) }),
  purge: async (sql, farmId) => purgeFarm(sql, farmId),
};

const rows = async <T>(db: Database, q: ReturnType<typeof sql>) => (await db.execute(q)) as unknown as T[];

const view = (r: {
  id: string; farm_id: string; kind: JobKind; state: JobState; result: unknown; error: string | null; created_at: Date; finished_at: Date | null;
}): JobView => ({
  job_id: r.id, farm_id: r.farm_id, kind: r.kind, state: r.state, result: r.result, error: r.error,
  created_at: new Date(r.created_at).toISOString(), finished_at: r.finished_at ? new Date(r.finished_at).toISOString() : null,
});

/**
 * Enregistre l'opération et la lance en tâche de fond ; renvoie son identifiant. `secret` est
 * passé à l'opération sans être écrit en base (lien de téléchargement signé d'un import).
 */
export async function startJob(
  db: Database, farmId: string, kind: JobKind, params: Record<string, unknown> = {}, secret: Record<string, unknown> = {},
): Promise<string> {
  const handler = handlers[kind];
  if (!handler) throw new Error(`Opération non disponible : ${kind}`);
  const [job] = await rows<{ id: string }>(
    db,
    sql`INSERT INTO provisioning_jobs (farm_id, kind, params) VALUES (${farmId}, ${kind}, ${JSON.stringify(params)}::jsonb) RETURNING id`,
  );
  const id = job!.id;
  const run = (async () => {
    const conn = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    try {
      await conn`UPDATE provisioning_jobs SET state = 'running', started_at = now() WHERE id = ${id}`;
      const result = await handler(conn, farmId, { ...params, ...secret });
      await conn`UPDATE provisioning_jobs SET state = 'done', result = ${conn.json(JSON.parse(JSON.stringify(result ?? null)))}, finished_at = now() WHERE id = ${id}`;
    } catch (e) {
      const message = e instanceof Error ? e.message : String(e);
      console.warn(`[provisioning] ${kind} ferme ${farmId.slice(0, 8)} : ${message}`);
      await conn`UPDATE provisioning_jobs SET state = 'failed', error = ${message.slice(0, 1000)}, finished_at = now() WHERE id = ${id}`.catch(() => {});
    } finally {
      await conn.end();
    }
  })();
  pendingJobs.add(run);
  void run.finally(() => pendingJobs.delete(run));
  return id;
}

/** Dernière opération d'un type pour une ferme (rejeu idempotent d'un import, trace d'une purge). */
export async function lastJob(db: Database, farmId: string, kind: JobKind): Promise<JobView | null> {
  const [r] = await rows<Parameters<typeof view>[0]>(
    db,
    sql`SELECT id, farm_id, kind, state, result, error, created_at, finished_at FROM provisioning_jobs
        WHERE farm_id = ${farmId} AND kind = ${kind} ORDER BY created_at DESC LIMIT 1`,
  );
  return r ? view(r) : null;
}

export async function getJob(db: Database, id: string): Promise<JobView | null> {
  const [r] = await rows<Parameters<typeof view>[0]>(
    db,
    sql`SELECT id, farm_id, kind, state, result, error, created_at, finished_at FROM provisioning_jobs WHERE id = ${id}`,
  );
  return r ? view(r) : null;
}

/** Au démarrage de l'API : les opérations restées en cours ont été coupées. */
export async function recoverJobs(db: Database): Promise<number> {
  const done = await rows<{ id: string }>(
    db,
    sql`UPDATE provisioning_jobs SET state = 'failed', error = 'Interrompue par un redémarrage de Fourmy : à redemander.', finished_at = now()
        WHERE state IN ('queued', 'running') RETURNING id`,
  );
  return done.length;
}
