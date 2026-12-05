import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { db } from "../db.js";
import { isUuid } from "../context.js";
import { accountState, accountUsage, patchAccount, provisionAccount, ProvisioningConflict } from "./accounts.js";
import { checkProvisioningToken, provisioningConfig } from "./token.js";
import { getJob, lastJob, startJob } from "./jobs.js";
import { checkImportUrl, ImportError } from "./import.js";
import { hashToken, newDownloadToken, type ExportFile } from "./export.js";
import { createReadStream } from "node:fs";
import { stat } from "node:fs/promises";
import { Readable } from "node:stream";
import { sql } from "drizzle-orm";
import { publicOrigin } from "../auth.js";

/**
 * API de provisioning appelée par billing (contrat commun v1, docs/provisioning.md).
 * `/health` est public ; tout le reste exige le jeton de billing (token.ts). Sans
 * `FOURMY_OIDC_ISSUER`, ces routes répondent 404 : le provisioning est fermé.
 */

export const PROVISIONING_CONTRACT = 1;

const problem = (status: number, title: string, detail?: string) =>
  new Response(JSON.stringify({ type: "about:blank", title, status, detail }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });

const requireBilling: MiddlewareHandler = async (c, next) => {
  const cfg = provisioningConfig();
  if (!cfg) return problem(404, "Not Found");
  // Téléchargement d'un export : le lien signé tient lieu de jeton (C-18), vérifié par la route.
  if (c.req.method === "GET" && /^\/api\/v1\/provisioning\/exports\/[^/]+\/download$/.test(c.req.path)) return next();
  const check = await checkProvisioningToken(cfg, c.req.header("authorization"));
  if (!check.ok) return problem(check.status, check.status === 401 ? "Non authentifié" : "Interdit", check.detail);
  await next();
};

const uuid = z.string().regex(/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i);
const options = z.array(z.string().min(1).max(64)).max(50);
const quotas = z.record(z.string().min(1).max(64), z.number().int().min(0));

const accountCreate = z.object({
  idempotency_key: z.string().min(1).max(200),
  farm_id: uuid,
  holder: z.object({
    issuer: z.string().url(),
    sub: z.string().min(1).max(255),
    email: z.string().email().max(320),
    name: z.string().max(200).nullish(),
  }),
  farm: z
    .object({
      siret: z.string().regex(/^\d{14}$/).nullish(),
      legal_name: z.string().max(200).nullish(),
      activities: z.array(z.string().max(64)).max(50).optional(),
    })
    .optional(),
  options: options.optional(),
  quotas: quotas.optional(),
  // Transfert d'une ferme (C-17, C-18) : lien signé d'un export fourmy-farm/1 et son empreinte.
  import: z
    .object({
      url: z.string().url().max(2000),
      sha256: z.string().regex(/^[0-9a-f]{64}$/i),
      manifest: z.unknown().optional(),
    })
    .optional(),
});

const accountPatch = z
  .object({ status: z.enum(["active", "suspended"]).optional(), options: options.optional(), quotas: quotas.optional() })
  .refine((p) => p.status || p.options || p.quotas, "Rien à modifier.");

const invalid = (error: z.ZodError) => problem(400, "Requête invalide", error.issues.map((i) => `${i.path.join(".") || "corps"} : ${i.message}`).join(" ; "));

export const provisioningRoutes = new Hono();

provisioningRoutes.get("/health", (c) =>
  c.json({ version: process.env.FOURMY_VERSION ?? "dev", contract: PROVISIONING_CONTRACT, enabled: provisioningConfig() !== null }),
);

provisioningRoutes.use("/accounts", requireBilling);
provisioningRoutes.use("/accounts/*", requireBilling);
provisioningRoutes.use("/exports/*", requireBilling);
provisioningRoutes.use("/imports/*", requireBilling);
provisioningRoutes.use("/jobs/*", requireBilling);

provisioningRoutes.post("/accounts", async (c) => {
  const parsed = accountCreate.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error);
  const request = parsed.data.import;
  if (request) {
    try {
      checkImportUrl(request.url);
    } catch (e) {
      if (e instanceof ImportError) return problem(400, "Requête invalide", e.message);
      throw e;
    }
  }
  try {
    const { created, account } = await provisionAccount(db(), parsed.data);
    if (!request) return c.json(account, created ? 201 : 200);
    // Avec import : 202 et l'import à suivre. Un rejeu renvoie l'import déjà lancé.
    const previous = created ? null : await lastJob(db(), account.external_id, "import");
    if (!created && !previous) return problem(409, "Conflit", "Cette ferme existe déjà sans import : elle ne peut pas en recevoir un.");
    const importId = previous?.job_id ?? (await startJob(db(), account.external_id, "import", { url: new URL(request.url).origin, sha256: request.sha256 }, { url: request.url }));
    return c.json({ ...account, import_id: importId }, 202, { location: `/api/v1/provisioning/imports/${importId}` });
  } catch (e) {
    if (e instanceof ProvisioningConflict) return problem(409, "Conflit", e.message);
    throw e;
  }
});

/** Ferme absente : `410` si elle a été purgée (trace dans provisioning_jobs), `404` sinon. */
async function missing(farmId: string) {
  const purge = isUuid(farmId) ? await lastJob(db(), farmId, "purge") : null;
  return purge?.state === "done"
    ? problem(410, "Purgée", `Ferme purgée le ${purge.finished_at}.`)
    : problem(404, "Introuvable", "Aucune ferme créée par billing sous cet identifiant.");
}

provisioningRoutes.get("/accounts/:farmId", async (c) => {
  const farmId = c.req.param("farmId");
  const state = isUuid(farmId) ? await accountState(db(), farmId) : null;
  return state ? c.json(state) : missing(farmId);
});

// Purge (R5) : seulement une ferme suspendue ; 202, puis 410 une fois faite.
provisioningRoutes.delete("/accounts/:farmId", async (c) => {
  const farmId = c.req.param("farmId");
  const state = isUuid(farmId) ? await accountState(db(), farmId) : null;
  if (!state) return missing(farmId);
  if (state.status !== "suspended") return problem(409, "Conflit", "Suspendre la ferme avant de la purger.");
  const running = await lastJob(db(), farmId, "purge");
  const jobId = running && (running.state === "queued" || running.state === "running") ? running.job_id : await startJob(db(), farmId, "purge");
  return c.json({ job_id: jobId }, 202, { location: `/api/v1/provisioning/jobs/${jobId}` });
});

// Suivi d'un import (transfert).
provisioningRoutes.get("/imports/:importId", async (c) => {
  const id = c.req.param("importId");
  const job = isUuid(id) ? await getJob(db(), id) : null;
  if (!job || job.kind !== "import") return problem(404, "Introuvable", "Import inconnu.");
  const result = job.result as { counts?: Record<string, number> } | null;
  return c.json({ import_id: job.job_id, farm_id: job.farm_id, state: job.state, counts: result?.counts ?? null, error: job.error, finished_at: job.finished_at });
});

provisioningRoutes.patch("/accounts/:farmId", async (c) => {
  const farmId = c.req.param("farmId");
  const parsed = accountPatch.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error);
  const state = isUuid(farmId) ? await patchAccount(db(), farmId, parsed.data) : null;
  return state ? c.json(state) : problem(404, "Introuvable", "Aucune ferme créée par billing sous cet identifiant.");
});

provisioningRoutes.get("/accounts/:farmId/usage", async (c) => {
  const farmId = c.req.param("farmId");
  if (!isUuid(farmId) || !(await accountState(db(), farmId))) return problem(404, "Introuvable", "Aucune ferme créée par billing sous cet identifiant.");
  return c.json(await accountUsage(db(), farmId));
});

const sampleRequest = z.object({
  action: z.enum(["load", "clear"]),
  ref: z.string().regex(/^[\w.-]{1,64}$/).optional(),
});

// Jeu d'exemple (C-12, R6) : charger le GAEC JOULIN, ou vider la ferme. Jamais sur une ferme réelle.
provisioningRoutes.post("/accounts/:farmId/sample", async (c) => {
  const farmId = c.req.param("farmId");
  const parsed = sampleRequest.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error);
  const state = isUuid(farmId) ? await accountState(db(), farmId) : null;
  if (!state) return problem(404, "Introuvable", "Aucune ferme créée par billing sous cet identifiant.");
  if (state.data_mode === "real") return problem(409, "Conflit", "La ferme porte des données réelles : le jeu d'exemple n'y touche pas.");
  const { action, ref } = parsed.data;
  const jobId = await startJob(db(), farmId, action === "load" ? "sample_load" : "sample_clear", action === "load" ? { ref: ref ?? "latest" } : { mode: "empty" });
  return c.json({ job_id: jobId }, 202, { location: `/api/v1/provisioning/jobs/${jobId}` });
});

// Suivi d'une opération longue (jeu d'exemple ; exports et imports ont aussi leur propre route).
provisioningRoutes.get("/jobs/:jobId", async (c) => {
  const jobId = c.req.param("jobId");
  const job = isUuid(jobId) ? await getJob(db(), jobId) : null;
  return job ? c.json(job) : problem(404, "Introuvable", "Opération inconnue.");
});

// Export complet de la ferme (C-10, C-11), format fourmy-farm/1.
provisioningRoutes.post("/accounts/:farmId/exports", async (c) => {
  const farmId = c.req.param("farmId");
  if (!isUuid(farmId) || !(await accountState(db(), farmId))) return problem(404, "Introuvable", "Aucune ferme créée par billing sous cet identifiant.");
  const exportId = await startJob(db(), farmId, "export");
  return c.json({ export_id: exportId }, 202, { location: `/api/v1/provisioning/exports/${exportId}` });
});

/**
 * État d'un export. Une fois prêt, chaque lecture donne un **nouveau** lien de téléchargement,
 * valable 24 h et à usage unique (C-18) : le précédent ne sert plus.
 */
provisioningRoutes.get("/exports/:exportId", async (c) => {
  const id = c.req.param("exportId");
  const job = isUuid(id) ? await getJob(db(), id) : null;
  if (!job || job.kind !== "export") return problem(404, "Introuvable", "Export inconnu.");
  const file = job.result as ExportFile | null;
  const body = {
    export_id: job.job_id,
    farm_id: job.farm_id,
    state: job.state,
    error: job.error,
    size: file?.size ?? null,
    sha256: file?.sha256 ?? null,
    manifest: file ? { format: file.manifest.format, schema: file.manifest.schema, counts: file.manifest.counts } : null,
  };
  if (job.state !== "done" || !file) return c.json(body);
  const { token, hash, expiresAt } = newDownloadToken();
  await db().execute(sql`UPDATE provisioning_jobs SET download_hash = ${hash}, download_expires_at = ${expiresAt.toISOString()} WHERE id = ${id}`);
  return c.json({ ...body, download_url: `${publicOrigin()}/api/v1/provisioning/exports/${id}/download?token=${token}`, download_expires_at: expiresAt.toISOString() });
});

provisioningRoutes.get("/exports/:exportId/download", async (c) => {
  const id = c.req.param("exportId");
  const token = c.req.query("token") ?? "";
  if (!isUuid(id) || !/^[\w-]{43}$/.test(token)) return problem(404, "Introuvable", "Lien de téléchargement invalide.");
  // Usage unique : le haché est effacé dans la même requête qui le vérifie.
  const [row] = (await db().execute(sql`
    UPDATE provisioning_jobs SET download_hash = NULL, download_expires_at = NULL
    WHERE id = ${id} AND kind = 'export' AND state = 'done' AND download_hash = ${hashToken(token)} AND download_expires_at > now()
    RETURNING result`)) as unknown as { result: ExportFile }[];
  if (!row) return problem(410, "Lien expiré", "Lien de téléchargement expiré ou déjà utilisé : relisez l'export pour en obtenir un nouveau.");
  const size = await stat(row.result.path).then((s) => s.size).catch(() => null);
  if (size === null) return problem(410, "Export effacé", "Le fichier de cet export n'est plus disponible : demandez un nouvel export.");
  return new Response(Readable.toWeb(createReadStream(row.result.path)) as ReadableStream, {
    headers: {
      "content-type": "application/gzip",
      "content-length": String(size),
      "content-disposition": `attachment; filename="fourmy-farm-${row.result.manifest.farm.id}.tar.gz"`,
      "x-content-sha256": row.result.sha256,
      "cache-control": "no-store",
    },
  });
});
