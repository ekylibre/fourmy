import { Hono, type MiddlewareHandler } from "hono";
import { z } from "zod";
import { db } from "../db.js";
import { isUuid } from "../context.js";
import { accountState, accountUsage, patchAccount, provisionAccount, ProvisioningConflict } from "./accounts.js";
import { checkProvisioningToken, provisioningConfig } from "./token.js";

/**
 * API de provisioning appelée par billing (contrat commun v1, docs/provisioning.md).
 * `/health` est public ; tout le reste exige le jeton de billing (token.ts). Sans
 * `FOURMY_PROVISIONING_ISSUER`, ces routes répondent 404 : le provisioning est fermé.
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
  import: z.unknown().optional(),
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

provisioningRoutes.post("/accounts", async (c) => {
  const parsed = accountCreate.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) return invalid(parsed.error);
  // L'import à la création (transfert d'une ferme) arrive avec le lot L5.7.
  if (parsed.data.import !== undefined) return problem(501, "Non implémenté", "L'import à la création n'est pas encore disponible.");
  try {
    const { created, account } = await provisionAccount(db(), parsed.data);
    return c.json(account, created ? 201 : 200);
  } catch (e) {
    if (e instanceof ProvisioningConflict) return problem(409, "Conflit", e.message);
    throw e;
  }
});

provisioningRoutes.get("/accounts/:farmId", async (c) => {
  const farmId = c.req.param("farmId");
  const state = isUuid(farmId) ? await accountState(db(), farmId) : null;
  return state ? c.json(state) : problem(404, "Introuvable", "Aucune ferme créée par billing sous cet identifiant.");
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
