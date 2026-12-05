import type { Sql } from "postgres";
import { createApp } from "../src/app.js";
import { db } from "../src/db.js";
import { upsertLocalUser } from "../src/users.js";

const app = createApp();
export const TEST_PASSWORD = "mot-de-passe-de-test";

/** Connexion réelle (better-auth) ; renvoie le jeton signé à passer en Bearer. */
export async function signIn(email: string, password = TEST_PASSWORD): Promise<string> {
  const res = await app.request("/api/auth/sign-in/email", {
    method: "POST",
    headers: { "content-type": "application/json" },
    body: JSON.stringify({ email, password }),
  });
  const token = res.headers.get("set-auth-token");
  if (!res.ok || !token) throw new Error(`Connexion impossible pour ${email} (${res.status})`);
  return token;
}

/** Crée une ferme, un utilisateur et son appartenance ; renvoie les en-têtes d'appel. */
export async function setupFarm(sql: Sql, name: string, role: "owner" | "worker" | "reader" = "owner") {
  const farmId = crypto.randomUUID();
  await sql`INSERT INTO farms (id, name) VALUES (${farmId}, ${name})`;
  const member = await addMember(sql, farmId, role);
  return { farmId, ...member };
}

/** Crée un compte local, le rend membre de la ferme et le connecte. */
export async function addMember(sql: Sql, farmId: string, role: "owner" | "worker" | "reader") {
  const email = `${crypto.randomUUID()}@test.fourmy`;
  const userId = await upsertLocalUser(db(), { email, password: TEST_PASSWORD });
  await sql`INSERT INTO memberships (id, farm_id, user_id, role) VALUES (${crypto.randomUUID()}, ${farmId}, ${userId}, ${role})`;
  const token = await signIn(email);
  return {
    userId,
    email,
    headers: { authorization: `Bearer ${token}`, "content-type": "application/json" } as Record<string, string>,
  };
}

/** Nettoyage : la ferme (CASCADE) puis les utilisateurs de test. */
export async function teardown(sql: Sql, farmId: string, userIds: string[]) {
  await sql`DELETE FROM farms WHERE id = ${farmId}`;
  if (userIds.length) await sql`DELETE FROM users WHERE id IN ${sql(userIds)}`;
}

/**
 * Référentiel phytosanitaire présent pour les tests qui contrôlent un
 * traitement : une base vierge (CI) n'a pas de version Lexicon chargée, et le
 * contrôle répond alors « Lexicon non chargé ». Version de test ajoutée si
 * aucune n'existe, jamais retirée : plusieurs fichiers de test tournent en
 * parallèle, et une base de développement garde sa vraie version.
 */
export async function ensurePhytoReferential(sql: Sql): Promise<void> {
  await sql`INSERT INTO lexicon_packages (name, version, source, rows) VALUES ('phytosanitary', 'test-fourmy', 'test', 0) ON CONFLICT DO NOTHING`;
}

/** Membre restreint (`guest`, lot AM1) avec ses droits ; renvoie ses en-têtes d'appel. */
export async function addGuest(sql: Sql, farmId: string, grant: { modules: Record<string, string>; activities: "all" | string[] }) {
  const email = `${crypto.randomUUID()}@test.fourmy`;
  const userId = await upsertLocalUser(db(), { email, password: TEST_PASSWORD });
  await sql`INSERT INTO memberships (id, farm_id, user_id, role, access_grant)
            VALUES (${crypto.randomUUID()}, ${farmId}, ${userId}, 'guest', ${sql.json(grant)})`;
  const token = await signIn(email);
  return { userId, email, headers: { authorization: `Bearer ${token}`, "content-type": "application/json" } as Record<string, string> };
}

/**
 * Verrou de la ferme de démo (GAEC JOULIN, identifiant fixe du jeu) entre fichiers de test : vitest les
 * lance en parallèle sur la même base, et demo-load.integration.test.ts supprime puis recharge cette
 * ferme pendant que sample.integration.test.ts vérifie qu'il n'y touche pas. Verrou consultatif de
 * session sur une connexion dédiée ; renvoie la fonction qui le rend.
 */
export async function holdDemoFarmLock(url: string): Promise<() => Promise<void>> {
  const { default: postgres } = await import("postgres");
  const lock = postgres(url, { max: 1, onnotice: () => {} });
  await lock`SELECT pg_advisory_lock(hashtext('fourmy-test-demo-farm'))`;
  return async () => {
    await lock`SELECT pg_advisory_unlock(hashtext('fourmy-test-demo-farm'))`;
    await lock.end();
  };
}
