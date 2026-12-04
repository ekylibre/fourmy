import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import postgres from "postgres";
import { demoCacheDir, demoRepo, fetchBundle, readBundle, type DemoAccount } from "./bundle.js";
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
      const finishedAt = new Date().toISOString();
      // Informations publiques écrites AVANT l'état « done » : qui lit /status puis /api/v1/demo les trouve à jour.
      await saveInfo({
        version: result.version, ref: result.ref, farmId: result.farmId, loadedAt: finishedAt, today: result.today,
        logins: visitorLogins(bundle.accounts),
      });
      status = { ...status, state: "done", ref: bundle.ref, finishedAt, result };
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

/** Compte de visiteur affiché sur la page de connexion (mot de passe public, publié dans demo-data). */
export type DemoLogin = { email: string; name: string; role: "owner" | "worker"; password: string };

/** Comptes de demo-data ouverts aux visiteurs : ceux qui ont un mot de passe, propriétaire d'abord. */
export function visitorLogins(accounts: DemoAccount[]): DemoLogin[] {
  return accounts
    .filter((a): a is DemoAccount & { role: "owner" | "worker"; password: string } => Boolean(a.password) && a.role !== "service")
    .map(({ email, name, role, password }) => ({ email: email.toLowerCase(), name, role, password }))
    .sort((a, b) => (a.role === b.role ? 0 : a.role === "owner" ? -1 : 1));
}

/** Ce que l'interface montre de la démo (bandeau, carte des imports, page de connexion) ; gardé sur disque d'un démarrage à l'autre. */
export type DemoInfo = {
  version: string; ref: string; farmId: string; loadedAt: string; today: string; license: string; source: string;
  logins: DemoLogin[];
};
const LICENSE = "CC-BY-SA-4.0";
const infoFile = () => join(demoCacheDir(), "last-load.json");

async function saveInfo(info: Omit<DemoInfo, "license" | "source">): Promise<void> {
  await mkdir(demoCacheDir(), { recursive: true });
  await writeFile(infoFile(), JSON.stringify(info));
}

/** Dernier chargement réussi (null si aucun). */
export async function demoInfo(): Promise<DemoInfo | null> {
  const saved = await readFile(infoFile(), "utf8").then((t) => JSON.parse(t) as Omit<DemoInfo, "license" | "source">).catch(() => null);
  // Fichier écrit avant l'ajout des comptes : liste vide jusqu'au prochain chargement.
  return saved ? { ...saved, logins: saved.logins ?? [], license: LICENSE, source: `https://github.com/${demoRepo()}` } : null;
}
