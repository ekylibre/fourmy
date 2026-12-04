import type { Sql } from "postgres";
import type { DemoFixture } from "@fourmy/db";

/**
 * Section `upserts` du jeu de démo (retours de test de demo.fourmy.org) :
 * lignes rapprochées par une clé autre que `id`, que le chargeur générique
 * (`loadFixtureIn`, upsert par `id`) ne sait pas prendre.
 *
 *  - `farm_sites` (clé farm_id + is_headquarters) : le déclencheur
 *    `farms_create_hq` pose un siège vide à la création de la ferme, qui ne se
 *    supprime pas et ne se double pas (index farm_sites_one_hq) : le jeu le
 *    **complète** (adresse, position…) ;
 *  - `parcel_soils` (clé land_parcel_id) : une fiche sol par parcelle, sans `id`.
 *
 * Seules les colonnes fournies sont écrites : une ligne existante garde le
 * reste ; une ligne absente est insérée, ses autres colonnes prenant leur
 * valeur par défaut (et un `id` neuf si la table en a un).
 */
export class DemoUpsertError extends Error {}

const NAME = /^[a-z_][a-z0-9_]*$/;
/** Seules tables admises : le chargeur écrit avec un rôle propriétaire, un jeu ne doit pas viser autre chose. */
const ALLOWED = new Set(["farm_sites", "parcel_soils"]);

export async function applyUpserts(tx: Sql, fixture: DemoFixture): Promise<Record<string, number>> {
  const done: Record<string, number> = {};
  for (const [table, rows] of Object.entries(fixture.upserts ?? {})) {
    const key = fixture.meta.upserts?.[table]?.key;
    if (!ALLOWED.has(table)) throw new DemoUpsertError(`upserts : table non admise (${table})`);
    if (!NAME.test(table) || !key?.length || !key.every((k) => NAME.test(k))) throw new DemoUpsertError(`upserts : table ou clé invalide (${table})`);
    if (!rows.length) {
      done[table] = 0;
      continue;
    }
    const given = [...new Set(rows.flatMap((r) => Object.keys(r)))];
    if (!given.every((c) => NAME.test(c)) || !key.every((k) => given.includes(k))) throw new DemoUpsertError(`upserts : colonnes invalides (${table})`);
    const cols = given.filter((c) => !key.includes(c));
    const [idCol] = await tx<{ hasId: boolean }[]>`
      SELECT EXISTS (SELECT 1 FROM information_schema.columns
                     WHERE table_schema = 'public' AND table_name = ${table} AND column_name = 'id') AS "hasId"`;
    const hasId = idCol?.hasId === true;
    const q = (c: string) => `"${c}"`;
    const match = key.map((k) => `t.${q(k)} IS NOT DISTINCT FROM j.${q(k)}`).join(" AND ");
    const source = `json_populate_recordset(NULL::${table}, $1::text::json) j`;
    const json = JSON.stringify(rows);
    if (cols.length) {
      await tx.unsafe(`UPDATE ${table} t SET ${cols.map((c) => `${q(c)} = j.${q(c)}`).join(", ")} FROM ${source} WHERE ${match}`, [json]);
    }
    const insertCols = [...(hasId && !given.includes("id") ? ["id"] : []), ...given];
    const values = insertCols.map((c) => (c === "id" && !given.includes("id") ? "gen_random_uuid()" : `j.${q(c)}`));
    await tx.unsafe(
      `INSERT INTO ${table} (${insertCols.map(q).join(", ")})
       SELECT ${values.join(", ")} FROM ${source} WHERE NOT EXISTS (SELECT 1 FROM ${table} t WHERE ${match})`,
      [json],
    );
    // Contrôle : chaque ligne annoncée est en base sous sa clé.
    const [{ n }] = (await tx.unsafe(`SELECT count(*)::int AS n FROM ${source} WHERE EXISTS (SELECT 1 FROM ${table} t WHERE ${match})`, [json])) as unknown as [{ n: number }];
    done[table] = n;
  }
  return done;
}
