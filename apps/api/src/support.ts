import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { z } from "zod";
import { db } from "./db.js";
import { publicOrigin } from "./auth.js";
import { appEnvironment, helpUrl } from "./environment.js";
import { isUuid, resolveFarmAccess, type Env } from "./context.js";
import { oidcIssuer, SSO_PROVIDER } from "./sso.js";

/**
 * Formulaire « Aide de la recette » (L8) : l'utilisateur connecté écrit au support, billing crée
 * le ticket Zammad (`POST {BILLING_SUPPORT_URL}/internal/support/farms/{farm_id}/tickets`).
 *
 * Seulement en recette (`APP_ENVIRONMENT=staging`) et avec `BILLING_SUPPORT_URL` et
 * `BILLING_SUPPORT_API_KEY`. L'identité envoyée à billing est établie ici, jamais lue dans la
 * requête du navigateur : émetteur OIDC (`FOURMY_OIDC_ISSUER`), `sub` du compte Ekylibre relié
 * (`auth_accounts`, fournisseur « ekylibre »), ferme dont l'utilisateur est membre (vérifié),
 * URL publique de l'instance, navigateur (en-tête `User-Agent`). Ni la clé ni le message ne
 * sont journalisés.
 */

export const SUPPORT_APP = "fourmy";
const TIMEOUT_MS = 10_000;

export interface SupportConfig {
  url: string;
  apiKey: string;
}

/** Configuration du formulaire, ou null (hors recette, variable absente, URL invalide). */
export function supportConfig(): SupportConfig | null {
  if (appEnvironment() !== "staging") return null;
  const raw = process.env.BILLING_SUPPORT_URL?.trim().replace(/\/+$/, "") ?? "";
  const apiKey = process.env.BILLING_SUPPORT_API_KEY?.trim() ?? "";
  if (!raw || !apiKey) return null;
  try {
    const protocol = new URL(raw).protocol;
    // http : billing est joint par le réseau interne de la pile (lan-relay).
    if (protocol !== "https:" && protocol !== "http:") return null;
  } catch {
    return null;
  }
  return { url: raw, apiKey };
}

const UUID_V4 = /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i;

const ticketInput = z.object({
  /** Ferme ouverte dans l'interface : l'appartenance est vérifiée ci-dessous. */
  farm_id: z.string().refine(isUuid, "identifiant de ferme invalide"),
  subject: z.string().trim().min(1, "Objet requis.").max(150, "Objet trop long (150 caractères au plus)."),
  message: z.string().trim().min(1, "Message requis.").max(5000, "Message trop long (5 000 caractères au plus)."),
  /** Clé d'idempotence tirée à l'ouverture du formulaire : un double envoi ne crée qu'un ticket. */
  request_id: z.string().regex(UUID_V4, "request_id doit être un UUID v4."),
  page_url: z
    .string()
    .max(2000)
    .refine((v) => {
      try {
        return ["https:", "http:"].includes(new URL(v).protocol);
      } catch {
        return false;
      }
    }, "page_url doit être une adresse web.")
    .optional(),
});

type Extra = Record<string, unknown>;
const problem = (status: number, title: string, detail?: string, extra: Extra = {}) =>
  new Response(JSON.stringify({ type: "about:blank", title, status, detail, ...extra }), {
    status,
    headers: { "content-type": "application/problem+json" },
  });

/** Support injoignable : le lien d'aide (`ZAMMAD_HELP_URL`) sert de repli à l'interface. */
const unavailable = (detail: string) => {
  const help = helpUrl();
  return problem(503, "Support indisponible", detail, help ? { helpUrl: help } : {});
};

/** `sub` Keycloak du compte Ekylibre relié à l'utilisateur, ou null (compte local seulement). */
async function keycloakSub(userId: string): Promise<string | null> {
  const [row] = (await db().execute(
    sql`SELECT account_id FROM auth_accounts WHERE user_id = ${userId} AND provider_id = ${SSO_PROVIDER} ORDER BY created_at LIMIT 1`,
  )) as unknown as { account_id: string }[];
  return row?.account_id ?? null;
}

export const supportRoutes = new Hono<Env>();

supportRoutes.post("/tickets", async (c) => {
  const cfg = supportConfig();
  if (!cfg) return unavailable("Le formulaire d'aide n'est pas configuré sur cette instance.");
  const parsed = ticketInput.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) {
    return problem(400, "Requête invalide", parsed.error.issues.map((i) => `${i.path.join(".") || "corps"} : ${i.message}`).join(" ; "));
  }
  const input = parsed.data;
  const userId = c.get("userId");
  const access = await resolveFarmAccess(input.farm_id, { kind: "session", userId, accessId: null, clientId: null });
  if (!access.ok) return problem(403, "Accès refusé", access.detail);
  const issuer = oidcIssuer();
  const sub = await keycloakSub(userId);
  if (!issuer || !sub) {
    const help = helpUrl();
    return problem(403, "Compte Ekylibre requis", "Le formulaire d'aide demande une connexion par le compte Ekylibre.", help ? { helpUrl: help } : {});
  }
  const userAgent = c.req.header("user-agent")?.slice(0, 500);
  const body = {
    issuer,
    sub,
    app: SUPPORT_APP,
    instance_url: publicOrigin(),
    ...(input.page_url ? { page_url: input.page_url } : {}),
    subject: input.subject,
    message: input.message,
    request_id: input.request_id,
    ...(userAgent ? { user_agent: userAgent } : {}),
  };
  let res: Response;
  try {
    res = await fetch(`${cfg.url}/internal/support/farms/${encodeURIComponent(input.farm_id)}/tickets`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "application/json", "x-billing-support-key": cfg.apiKey },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(TIMEOUT_MS),
    });
  } catch (e) {
    const reason = e instanceof Error && (e.name === "TimeoutError" || e.name === "AbortError") ? "délai dépassé" : "injoignable";
    console.warn(`[support] billing ${reason} (ferme ${input.farm_id.slice(0, 8)})`);
    return unavailable("Le support ne répond pas pour le moment.");
  }
  if (res.ok) {
    const data = (await res.json().catch(() => null)) as { ticket_number?: unknown } | null;
    const ticketNumber = data?.ticket_number;
    if (typeof ticketNumber !== "string" && typeof ticketNumber !== "number") {
      console.warn(`[support] réponse de billing sans numéro de ticket (${res.status})`);
      return unavailable("Réponse inattendue du support.");
    }
    return c.json({ ticket_number: String(ticketNumber) }, 201);
  }
  // Corps de l'erreur ignoré : il peut reprendre des éléments de la demande.
  await res.body?.cancel().catch(() => {});
  switch (res.status) {
    case 403:
    case 404:
      return problem(403, "Accès refusé", "Le support ne reconnaît pas votre accès à cette ferme.");
    case 409:
      return problem(409, "Support pas encore prêt", "Le support de cette ferme n'est pas encore prêt : réessayez dans quelques minutes.");
    case 422:
      return problem(422, "Demande refusée", "Le support a refusé la demande : vérifiez l'objet et le message.");
    case 429:
      return problem(429, "Trop de demandes", "Trop de demandes envoyées : réessayez plus tard.");
    default:
      // 401 : clé refusée (configuration) ; 5xx : Zammad ou billing indisponible.
      console.warn(`[support] billing a répondu ${res.status} (ferme ${input.farm_id.slice(0, 8)})`);
      return unavailable("Le support est indisponible pour le moment.");
  }
});
