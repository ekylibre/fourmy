import { rm } from "node:fs/promises";
import { join } from "node:path";
import type { Sql } from "postgres";
import { SSO_PROVIDER } from "../sso.js";
import { exportsDir } from "./export.js";

/**
 * Purge d'une ferme de billing (R5 ; docs/provisioning.md) : la ferme et toutes ses données
 * (cascade), ses exports, et les comptes qui n'existaient que pour elle — titulaires et membres
 * venus du compte Ekylibre qui n'ont plus aucune ferme ni accès. Refusée sauf ferme suspendue.
 * La ligne de l'opération (`provisioning_jobs`, sans clé étrangère) reste comme trace.
 */

export class PurgeRefused extends Error {}

export async function purgeFarm(sql: Sql, farmId: string): Promise<{ purged: true; users_removed: number }> {
  const removed = await sql.begin(async (t) => {
    const tx = t as unknown as Sql;
    await tx`SELECT pg_advisory_xact_lock(hashtext(${`farm-data:${farmId}`}))`;
    const [farm] = await tx<{ status: string }[]>`
      SELECT f.status FROM farms f JOIN provisioning_accounts p ON p.farm_id = f.id WHERE f.id = ${farmId} FOR UPDATE OF f`;
    if (!farm) throw new PurgeRefused("Ferme introuvable.");
    if (farm.status !== "suspended") throw new PurgeRefused("Seule une ferme suspendue peut être purgée.");
    const users = (await tx<{ user_id: string }[]>`
      SELECT user_id FROM memberships WHERE farm_id = ${farmId}
      UNION SELECT user_id FROM farm_accesses WHERE farm_id = ${farmId} AND user_id IS NOT NULL`).map((r) => r.user_id);
    await tx`DELETE FROM farms WHERE id = ${farmId}`;
    if (!users.length) return 0;
    const gone = await tx`
      DELETE FROM users u WHERE u.id IN ${tx(users)}
        AND EXISTS (SELECT 1 FROM auth_accounts a WHERE a.user_id = u.id AND a.provider_id = ${SSO_PROVIDER})
        AND NOT EXISTS (SELECT 1 FROM memberships m WHERE m.user_id = u.id)
        AND NOT EXISTS (SELECT 1 FROM farm_accesses x WHERE x.user_id = u.id)
      RETURNING u.id`;
    return gone.length;
  });
  await rm(join(exportsDir(), farmId), { recursive: true, force: true });
  return { purged: true, users_removed: removed };
}
