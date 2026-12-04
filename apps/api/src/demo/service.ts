import { mkdir, readFile, writeFile } from "node:fs/promises";
import { join } from "node:path";
import postgres from "postgres";
import { sql as dsql } from "drizzle-orm";
import type { DomainCtx } from "@fourmy/domain";
import { db } from "../db.js";
import { createJob } from "../ign/cache.js";
import { seedIntegration } from "../integrations/repo.js";
import { demoCacheDir, demoRepo, fetchBundle, readBundle, type DemoAccount } from "./bundle.js";
import { loadDemo, type DemoLoadResult } from "./load.js";

/**
 * Instance de démonstration (demo.fourmy.org, lot W2.4) : `FOURMY_DEMO=1`
 * ouvre le rechargement ; la clé de Duke vient de `FOURMY_DEMO_API_KEY`.
 * Un seul chargement à la fois ; l'état du dernier est gardé en mémoire.
 *
 * Après le chargement (hors de sa transaction : ces étapes passent par les
 * fonctions de l'application, `withFarm`) : intégration Copernicus de la démo
 * et préchargement des tuiles IGN (retours de test, conception §3.2–3.3). Un
 * échec y est noté dans le résultat sans annuler le chargement, rattrapé au
 * chargement suivant.
 */
export const isDemo = () => process.env.FOURMY_DEMO === "1";

/** Étapes faites après le chargement. */
export type DemoAfterLoad = {
  /** Intégration Copernicus posée ; null : identifiants absents (`FOURMY_DEMO_COPERNICUS_CLIENT_*`). */
  copernicus: boolean | null;
  /** Tâche de préchargement IGN créée (id), null si aucune (pas de siège placé, ou tâche déjà en cours). */
  ignJob: string | null;
  /** Erreurs de ces étapes (le chargement, lui, a réussi). */
  errors: string[];
};

/** Budget mensuel de requêtes Copernicus de la démo (compte CDSE dédié, 10 000 requêtes gratuites par mois). */
export const DEMO_COPERNICUS_MONTHLY_REQUESTS = "10000";

/**
 * Copernicus et IGN pour la ferme de démo, juste chargée. Chaque étape est
 * indépendante : l'échec de l'une n'empêche pas l'autre.
 */
export async function afterDemoLoad(farmId: string, env: NodeJS.ProcessEnv = process.env): Promise<DemoAfterLoad> {
  const out: DemoAfterLoad = { copernicus: null, ignJob: null, errors: [] };
  const clientId = env.FOURMY_DEMO_COPERNICUS_CLIENT_ID?.trim();
  const secret = env.FOURMY_DEMO_COPERNICUS_CLIENT_SECRET?.trim();
  if (clientId && secret) {
    try {
      await seedIntegration(db(), farmId, "copernicus", { clientId, monthlyRequests: DEMO_COPERNICUS_MONTHLY_REQUESTS }, secret);
      out.copernicus = true;
    } catch (e) {
      out.copernicus = false;
      out.errors.push(`Copernicus : ${e instanceof Error ? e.message : String(e)}`);
    }
  }
  try {
    // Demandeur de la tâche : le propriétaire de la démo (colonne liée aux utilisateurs).
    const [owner] = (await db().execute(
      dsql`SELECT user_id FROM memberships WHERE farm_id = ${farmId} AND role = 'owner' ORDER BY user_id LIMIT 1`,
    )) as unknown as { user_id: string }[];
    // Sans propriétaire (jeu sans compte), la colonne reste vide : `actor` est alors null en base.
    const ctx: DomainCtx = { now: new Date().toISOString(), newId: () => crypto.randomUUID(), actor: owner?.user_id ?? (null as unknown as string), origin: "plugin" };
    // Le plan dépend du siège : sans siège placé, createJob refuse (Conflict) — ce n'est pas une erreur ici.
    const job = await createJob(db(), farmId, ctx, { confirm: true });
    out.ignJob = job.id;
  } catch (e) {
    const message = e instanceof Error ? e.message : String(e);
    if (!/siège|déjà en cours/.test(message)) out.errors.push(`IGN : ${message}`);
  }
  return out;
}

export type DemoStatus = {
  state: "idle" | "running" | "done" | "failed";
  ref: string | null;
  startedAt: string | null;
  finishedAt: string | null;
  result: DemoLoadResult | null;
  /** Copernicus et IGN, après un chargement réussi. */
  after: DemoAfterLoad | null;
  error: string | null;
};

let status: DemoStatus = { state: "idle", ref: null, startedAt: null, finishedAt: null, result: null, after: null, error: null };
let running: Promise<DemoStatus> | null = null;

export const demoStatus = (): DemoStatus => status;

/** Source : étiquette GitHub (`latest` par défaut) ou dossier local d'un clone de demo-data. */
export type DemoSource = { ref?: string; path?: string; now?: Date };

/** Lance un chargement ; s'il en tourne déjà un, renvoie celui-là. */
export function reloadDemo(source: DemoSource = {}): Promise<DemoStatus> {
  if (running) return running;
  const ref = source.path ?? source.ref ?? "latest";
  status = { state: "running", ref, startedAt: new Date().toISOString(), finishedAt: null, result: null, after: null, error: null };
  running = (async () => {
    const sql = postgres(process.env.DATABASE_URL!, { max: 1, onnotice: () => {} });
    try {
      const bundle = source.path ? await readBundle(source.path, source.path) : await fetchBundle(source.ref ?? "latest");
      const result = await loadDemo(sql, bundle, { now: source.now, apiKey: process.env.FOURMY_DEMO_API_KEY || null });
      const after = await afterDemoLoad(result.farmId);
      for (const e of after.errors) console.warn(`[démo] après le chargement : ${e}`);
      const finishedAt = new Date().toISOString();
      // Informations publiques écrites AVANT l'état « done » : qui lit /status puis /api/v1/demo les trouve à jour.
      await saveInfo({
        version: result.version, ref: result.ref, farmId: result.farmId, loadedAt: finishedAt, today: result.today,
        logins: visitorLogins(bundle.accounts),
      });
      status = { ...status, state: "done", ref: bundle.ref, finishedAt, result, after };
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
