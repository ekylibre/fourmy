/**
 * Code source de la version qui tourne (AGPL-3.0, article 13) : toute personne qui utilise Fourmy à
 * distance doit pouvoir l'obtenir. Une version modifiée hébergée règle `FOURMY_SOURCE_URL` sur son
 * propre dépôt ; `FOURMY_COMMIT` vise le commit déployé.
 */
export const LICENSE = "AGPL-3.0-only";
export const DEFAULT_SOURCE_URL = "https://github.com/ekylibre/fourmy";

const FORGE = /^https:\/\/(github\.com|gitlab\.com|codeberg\.org)\/[^/]+\/[^/]+$/;

/** Adresse du code source ; sur GitHub, GitLab ou Codeberg, celle du commit déployé s'il est connu. */
export function sourceUrl(env: NodeJS.ProcessEnv = process.env): string {
  const base = (env.FOURMY_SOURCE_URL?.trim() || DEFAULT_SOURCE_URL).replace(/\/+$/, "");
  const commit = env.FOURMY_COMMIT?.trim().slice(0, 12);
  return commit && /^[0-9a-f]{7,40}$/i.test(commit) && FORGE.test(base) ? `${base}/tree/${commit}` : base;
}

/** Réponse publique de `/api/v1/source`. */
export function sourceInfo(env: NodeJS.ProcessEnv = process.env) {
  return { license: LICENSE, url: sourceUrl(env), version: env.FOURMY_VERSION ?? "dev" };
}
