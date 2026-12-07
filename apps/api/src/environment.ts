/**
 * Environnement de la plateforme Ekylibre (`APP_ENVIRONMENT`) : recette ou production.
 *
 * Une seule variable, vérifiée au démarrage de l'API et du worker (conception du staging, C-6) :
 * - absente ou vide : installation libre (développement, auto-hébergement), rien ne change ;
 * - `staging` : recette des clients en test ; bandeau « Recette » dans l'interface et expéditeur
 *   (`FOURMY_SMTP_FROM`) obligatoirement en `@ekylibre-dev.com` ;
 * - `production` : production hébergée ; un expéditeur en `@ekylibre-dev.com` est refusé.
 *
 * Toute autre valeur arrête le processus : une faute de frappe ne doit pas faire tourner une
 * recette comme une production, ni l'inverse.
 *
 * En recette, `ZAMMAD_HELP_URL` (formulaire Zammad ou `mailto:` du support de recette) donne le lien
 * d'aide du bandeau et de la page de connexion (S9) ; une autre forme qu'`https:` ou `mailto:` est
 * ignorée.
 *
 * Le realm Keycloak (`FOURMY_OIDC_ISSUER`, connexion et provisioning) suit aussi l'environnement :
 * `ekylibre-dev` en recette, `ekylibre-farm` en production (C-7). Un autre realm arrête le processus.
 */

export type AppEnvironment = "" | "staging" | "production";

const KNOWN = ["staging", "production"] as const;
export const STAGING_DOMAIN = "ekylibre-dev.com";

export class EnvironmentMismatch extends Error {}

/** Realm Keycloak de chaque environnement de la plateforme. */
export const PLATFORM_REALMS = { staging: "ekylibre-dev", production: "ekylibre-farm" } as const;

/** Le realm de l'émetteur doit être celui de l'environnement ; libre hors plateforme. */
export function checkIssuer(environment: AppEnvironment, issuer: string | undefined): void {
  const iss = (issuer ?? "").trim().replace(/\/$/, "");
  if (!environment || !iss) return;
  const realm = PLATFORM_REALMS[environment];
  if (!iss.endsWith(`/realms/${realm}`)) {
    throw new EnvironmentMismatch(`${environment === "staging" ? "Recette" : "Production"} : FOURMY_OIDC_ISSUER doit viser le realm ${realm}.`);
  }
}

/** Domaine d'une adresse, avec ou sans nom affiché (`Fourmy <noreply@exemple.fr>`). */
function senderDomain(sender: string): string {
  const match = /<([^>]+)>/.exec(sender);
  const address = (match?.[1] ?? sender).trim();
  const at = address.lastIndexOf("@");
  return at < 0 ? "" : address.slice(at + 1).toLowerCase();
}

/** Valide l'environnement et l'expéditeur ; renvoie l'environnement normalisé ("" si libre). */
export function checkEnvironment(environment: string | undefined, sender: string | undefined): AppEnvironment {
  const env = (environment ?? "").trim().toLowerCase();
  if (!env) return "";
  if (!(KNOWN as readonly string[]).includes(env)) {
    throw new EnvironmentMismatch(
      `APP_ENVIRONMENT=${JSON.stringify(environment)} inconnu : valeurs admises ${KNOWN.join(", ")} (ou vide).`,
    );
  }
  const from = sender ?? "";
  const domain = senderDomain(from);
  if (env === "staging" && from && domain !== STAGING_DOMAIN) {
    throw new EnvironmentMismatch(`Recette : FOURMY_SMTP_FROM doit être une adresse @${STAGING_DOMAIN}.`);
  }
  if (env === "production" && domain === STAGING_DOMAIN) {
    throw new EnvironmentMismatch(`Production : FOURMY_SMTP_FROM ne peut pas être une adresse @${STAGING_DOMAIN}.`);
  }
  return env as AppEnvironment;
}

/** Environnement du processus, lu dans `process.env` (lève si incohérent). */
export function appEnvironment(): AppEnvironment {
  const env = checkEnvironment(process.env.APP_ENVIRONMENT, process.env.FOURMY_SMTP_FROM);
  checkIssuer(env, process.env.FOURMY_OIDC_ISSUER);
  return env;
}

/** Lien d'aide de la recette (`ZAMMAD_HELP_URL`), ou null s'il est absent ou d'une forme refusée. */
export function helpUrl(value: string | undefined = process.env.ZAMMAD_HELP_URL): string | null {
  const url = (value ?? "").trim();
  if (/^mailto:[^\s@<>"]+@[^\s@<>"]+$/i.test(url)) return url;
  try {
    return new URL(url).protocol === "https:" ? url : null;
  } catch {
    return null;
  }
}

/** Au démarrage : message clair et arrêt si la configuration est incohérente. */
export function assertEnvironmentOrExit(): AppEnvironment {
  try {
    return appEnvironment();
  } catch (e) {
    console.error(`✖ ${e instanceof Error ? e.message : String(e)}`);
    process.exit(1);
  }
}
