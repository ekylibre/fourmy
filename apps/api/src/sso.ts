import { decodeJwt } from "jose";

/**
 * Connexion par le compte Ekylibre (Keycloak de la plateforme ; lot L5.1, ADR-14).
 *
 * Un seul émetteur, `FOURMY_OIDC_ISSUER`, sert à la connexion et au provisioning
 * (provisioning/token.ts) ; son realm suit `APP_ENVIRONMENT` (environment.ts). La connexion
 * s'ouvre quand le secret du client `fourmy` est aussi fourni. Fourmy relie le compte par
 * `(fournisseur « ekylibre », sub)` : l'émetteur étant unique, le couple (issuer, sub) est fixé.
 *
 * Seuls les membres du groupe Keycloak `app:fourmy` (posé par billing à la souscription)
 * entrent : sans lui, la connexion échoue sans créer de compte.
 */

/** Fournisseur better-auth (`auth_accounts.provider_id`), partagé avec le provisioning. */
export const SSO_PROVIDER = "ekylibre";
export const SSO_GROUP = "app:fourmy";

export function oidcIssuer(): string | null {
  return process.env.FOURMY_OIDC_ISSUER?.trim().replace(/\/$/, "") || null;
}

export interface SsoConfig {
  issuer: string;
  clientId: string;
  clientSecret: string;
}

export function ssoConfig(): SsoConfig | null {
  const issuer = oidcIssuer();
  const clientSecret = process.env.FOURMY_OIDC_CLIENT_SECRET?.trim();
  if (!issuer || !clientSecret) return null;
  return { issuer, clientId: process.env.FOURMY_OIDC_CLIENT_ID?.trim() || "fourmy", clientSecret };
}

export interface SsoProfile {
  id: string;
  sub: string;
  email: string;
  emailVerified: boolean;
  name: string;
  [key: string]: unknown;
}

/**
 * Profil tiré de l'ID token, déjà vérifié par better-auth (signature, émetteur, audience, nonce)
 * avant cet appel. Null — connexion refusée — sans groupe `app:fourmy` ou sans e-mail vérifié.
 */
export function ssoProfile(idToken: string | undefined): SsoProfile | null {
  if (!idToken) return null;
  const claims = decodeJwt(idToken);
  const groups = Array.isArray(claims.groups) ? claims.groups.map((g) => String(g).replace(/^\//, "")) : [];
  if (!groups.includes(SSO_GROUP)) return null;
  const email = typeof claims.email === "string" ? claims.email.trim().toLowerCase() : "";
  if (!claims.sub || !email || claims.email_verified !== true) return null;
  const name = [claims.name, [claims.given_name, claims.family_name].filter(Boolean).join(" ")].find((n) => typeof n === "string" && n.trim()) as string | undefined;
  return { id: claims.sub, sub: claims.sub, email, emailVerified: true, name: name?.trim() || email.split("@")[0]! };
}
