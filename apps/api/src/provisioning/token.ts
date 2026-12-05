import { createRemoteJWKSet, errors, jwtVerify, type JWTVerifyGetKey } from "jose";
import { oidcIssuer } from "../sso.js";

/**
 * Jeton de billing pour le provisioning (plateforme Ekylibre, docs/provisioning.md).
 *
 * Billing obtient un jeton « client credentials » du realm Keycloak de l'environnement
 * (client `billing-provisioning`, portée `provisioning:fourmy`). Fourmy vérifie :
 * - la signature, par les clés publiques du realm (JWKS, mises en cache par jose) ;
 * - l'émetteur : celui de l'environnement, jamais un autre realm (un jeton de production
 *   est refusé en recette, et l'inverse) ;
 * - l'audience `fourmy`, le client `billing-provisioning` et la portée `provisioning:fourmy`.
 *
 * Sans `FOURMY_OIDC_ISSUER` (émetteur commun avec la connexion, sso.ts), le provisioning est
 * fermé (installation libre).
 */

export interface ProvisioningConfig {
  issuer: string;
  audience: string;
  client: string;
  scope: string;
  jwksUrl: string;
}

export function provisioningConfig(): ProvisioningConfig | null {
  const issuer = oidcIssuer();
  if (!issuer) return null;
  const audience = process.env.FOURMY_PROVISIONING_AUDIENCE?.trim() || "fourmy";
  return {
    issuer,
    audience,
    client: process.env.FOURMY_PROVISIONING_CLIENT?.trim() || "billing-provisioning",
    scope: `provisioning:${audience}`,
    // Keycloak publie ses clés à cette adresse ; modifiable pour un autre fournisseur.
    jwksUrl: process.env.FOURMY_PROVISIONING_JWKS_URL?.trim() || `${issuer}/protocol/openid-connect/certs`,
  };
}

/** Clés de vérification ; remplaçables par les tests (clés locales). */
export const provisioningDeps: { keys: JWTVerifyGetKey | null } = { keys: null };
let remote: { url: string; keys: JWTVerifyGetKey } | null = null;

function keys(cfg: ProvisioningConfig): JWTVerifyGetKey {
  if (provisioningDeps.keys) return provisioningDeps.keys;
  if (remote?.url !== cfg.jwksUrl) remote = { url: cfg.jwksUrl, keys: createRemoteJWKSet(new URL(cfg.jwksUrl)) };
  return remote.keys;
}

export type TokenCheck = { ok: true } | { ok: false; status: 401 | 403; detail: string };

/** Vérifie l'en-tête `Authorization: Bearer <jeton>` d'un appel de billing. */
export async function checkProvisioningToken(cfg: ProvisioningConfig, authorization: string | undefined): Promise<TokenCheck> {
  const token = authorization?.match(/^Bearer ([\w-]+\.[\w-]+\.[\w-]+)$/)?.[1];
  if (!token) return { ok: false, status: 401, detail: "Jeton de provisioning absent." };
  try {
    const { payload } = await jwtVerify(token, keys(cfg), {
      issuer: cfg.issuer,
      audience: cfg.audience,
      algorithms: ["RS256", "PS256", "ES256"],
      clockTolerance: 30,
    });
    if (payload.azp !== cfg.client) return { ok: false, status: 403, detail: "Client non autorisé pour le provisioning." };
    const scopes = typeof payload.scope === "string" ? payload.scope.split(" ") : [];
    if (!scopes.includes(cfg.scope)) return { ok: false, status: 403, detail: `Portée ${cfg.scope} absente.` };
    return { ok: true };
  } catch (e) {
    if (e instanceof errors.JOSEError) return { ok: false, status: 401, detail: "Jeton de provisioning invalide." };
    throw e;
  }
}
