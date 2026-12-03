import postgres from "postgres";
import { fetchBundle, readBundle } from "./bundle.js";
import { loadDemo, type DemoLoadResult } from "./load.js";

/**
 * Instance de démonstration (demo.fourmy.org, lot W2.4) : `FOURMY_DEMO=1`
 * ouvre le rechargement ; la clé de Duke vient de `FOURMY_DEMO_API_KEY`.
 * Un seul chargement à la fois ; l'état du dernier est gardé en mémoire.
 */
export const isDemo = () => process.env.FOURMY_DEMO === "1";

export type DemoStatus = {
  state: "idle" | "running" | "done" | "failed";
  ref: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  result: DemoLoadResult | null;
  error: string | null;
};

let status: DemoStatus = { state: "idle", ref: null, startedAt: null, finishedAt: null, result: null, error: null };
let running: Promise<DemoStatus> | null = null;

export const demoStatus = (): DemoStatus => status;

/** Source : étiquette GitHub (`latest` par défaut) ou dossier local d'un clone de demo-data. */
export type DemoSource = { ref?: string; path?: string; now?: Date };

/** Lance un chargement ; s'il en tourne déjà un, renvoie celui-là. */
export function reloadDemo(source: DemoSource = {}): Promise<DemoStatus> {
  if (running) return running;
  const ref = source.path ?? source.ref ?? "latest";
  status = { state: "running", ref, startedAt: new Date().toISOString(), finishedAt: null, result: null, error: null };
  running = (async () => {
    const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    try {
      const bundle = source.path ? await readBundle(source.path, source.path) : await fetchBundle(source.ref ?? "latest");
      const result = await loadDemo(sql, bundle, { now: source.now, apiKey: process.env.FOURMY_DEMO_API_KEY || null });
      status = { ...status, state: "done", ref: bundle.ref, finishedAt: new Date().toISOString(), result };
    } catch (e) {
      status = { ...status, state: "failed", finishedAt: new Date().toISOString(), error: e instanceof Error ? e.message : String(e) };
    } finally {
      await sql.end();
      running = null;
    }
    return status;
  })();
  return running;
}
