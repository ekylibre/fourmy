import { createHmac } from "node:crypto";
import { createChallenge, randomInt, verifySolution, type Challenge, type Payload } from "altcha-lib";
import { deriveKey } from "altcha-lib/algorithms/pbkdf2";
import { isDemo } from "./service.js";

/**
 * ALTCHA sur la connexion de la démo (demo.fourmy.org) : preuve de travail calculée par le
 * navigateur à l'ouverture de la page de connexion, vérifiée ici avant better-auth.
 * Rend coûteuse la connexion scriptée avec les identifiants publics de la démo.
 *
 * Actif seulement en démo (`FOURMY_DEMO=1`) avec un secret `FOURMY_DEMO_ALTCHA_SECRET`
 * d'au moins 32 caractères. Aucun service tiers : défi signé par HMAC, vérification locale.
 *
 * Réglages (mesures du 04/12/2026) : PBKDF2/SHA-256, coût `FOURMY_DEMO_ALTCHA_COST` (1 000),
 * compteur aléatoire 1 000–2 000, soit ≈ 1,5 M itérations : ≈ 0,15 s sur un poste,
 * ≈ 1 s sur un téléphone modeste. Défi valable 20 min.
 */

const ALGORITHM = "PBKDF2/SHA-256";
const COUNTER_MIN = 1_000;
const COUNTER_MAX = 2_000;
const DEFAULT_COST = 1_000;
export const ALTCHA_TTL_MS = 20 * 60_000;
/** Au-delà, les défis les plus anciens sortent du registre (ils ont presque expiré). */
const REGISTRY_MAX = 10_000;

const secret = () => process.env.FOURMY_DEMO_ALTCHA_SECRET ?? "";

export const altchaEnabled = () => isDemo() && secret().length >= 32;

function cost(): number {
  const n = Number(process.env.FOURMY_DEMO_ALTCHA_COST);
  return Number.isInteger(n) && n > 0 ? n : DEFAULT_COST;
}

/** Deux clés tirées d'un seul secret : signature du défi, signature de la clé dérivée (mode déterministe). */
function keys() {
  const s = secret();
  const derive = (label: string) => createHmac("sha256", s).update(label).digest("base64url");
  return { hmacSignatureSecret: derive("altcha-challenge"), hmacKeySignatureSecret: derive("altcha-key") };
}

export async function createDemoChallenge(now = Date.now()): Promise<Challenge> {
  return createChallenge({
    algorithm: ALGORITHM,
    cost: cost(),
    counter: randomInt(COUNTER_MAX, COUNTER_MIN),
    deriveKey,
    expiresAt: new Date(now + ALTCHA_TTL_MS),
    ...keys(),
  });
}

/**
 * Registre anti-rejeu : signature de chaque défi déjà servi, avec son expiration.
 * En mémoire du processus : valable tant que l'API de démo n'a qu'une réplique
 * (stack `stop-first`) ; plusieurs répliques demanderaient un registre partagé (Postgres).
 */
const used = new Map<string, number>();

function remember(signature: string, expiresAt: number, now: number): boolean {
  for (const [sig, exp] of used) if (exp <= now) used.delete(sig);
  if (used.has(signature)) return false;
  while (used.size >= REGISTRY_MAX) used.delete(used.keys().next().value!);
  used.set(signature, expiresAt);
  return true;
}

/** Pour les tests. */
export const resetAltchaRegistry = () => used.clear();

export type AltchaCheck = "ok" | "missing" | "invalid" | "expired" | "replayed";

function decode(b64: string): Payload | null {
  try {
    const p = JSON.parse(Buffer.from(b64, "base64").toString("utf8")) as Payload;
    return p?.challenge?.parameters && p.solution ? p : null;
  } catch {
    return null;
  }
}

/** Vérifie la charge utile du widget (base64 de `{challenge, solution}`) et l'inscrit au registre. */
export async function verifyDemoPayload(b64: string | undefined | null, now = Date.now()): Promise<AltchaCheck> {
  if (!b64) return "missing";
  const payload = b64.length <= 8_192 ? decode(b64) : null;
  if (!payload?.challenge.signature) return "invalid";
  const result = await verifySolution({ challenge: payload.challenge, solution: payload.solution, deriveKey, ...keys() }).catch(
    () => null,
  );
  if (!result) return "invalid";
  if (result.expired) return "expired";
  if (!result.verified) return "invalid";
  const expiresAt = (payload.challenge.parameters.expiresAt ?? 0) * 1000 || now + ALTCHA_TTL_MS;
  return remember(payload.challenge.signature, expiresAt, now) ? "ok" : "replayed";
}
