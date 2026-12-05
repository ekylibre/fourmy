import { sql } from "drizzle-orm";
import { withFarm, type Database, type Tx } from "@fourmy/db";
import { vineCampaignOf } from "@fourmy/domain";

type Exec = Pick<Tx, "execute">;
const rows = async <T>(q: Exec, s: ReturnType<typeof sql>) => (await q.execute(s)) as unknown as T[];

/**
 * Saison viticole (lot VI3, claudedocs/conception_vigne.md §2.3) : les
 * productions de vigne d'une campagne couvrent la saison de leur activité
 * (1er novembre N-1 → 31 octobre N) et sont reconduites d'une campagne à
 * l'autre par `fourmy_ensure_vine_productions` (migration 0092). Sans
 * activité viticole, rien n'est fait. `carry = false` : les dates seulement
 * (plan de culture : ce que l'utilisateur a retiré ne revient pas).
 */
export async function ensureVineProductions(tx: Exec, farmId: string, year: number, carry = true): Promise<number> {
  const [r] = await rows<{ n: number }>(tx, sql`SELECT fourmy_ensure_vine_productions(${farmId}::uuid, ${year}::int, ${carry}) AS n`);
  return r?.n ?? 0;
}

/**
 * Campagnes `years` (celles d'un import) et toutes les suivantes jusqu'à la
 * campagne viticole en cours : la reconduction se fait d'année en année, sans
 * trou. Dix campagnes au plus.
 */
export async function ensureVineSeason(tx: Exec, farmId: string, years: number[] = [], now: Date = new Date()): Promise<number> {
  const current = vineCampaignOf(now.toISOString());
  const from = Math.max(Math.min(current, ...years), current - 9);
  let n = 0;
  for (let y = from; y <= Math.max(current, ...years); y++) n += await ensureVineProductions(tx, farmId, y);
  return n;
}

/**
 * Tâche du worker : chaque ferme qui a une activité viticole a sa campagne
 * viticole en cours (dès le 1er novembre, la campagne de l'année suivante).
 */
export async function ensureVineSeasonAllFarms(db: Database, now = new Date()): Promise<{ farms: number; created: number }> {
  const farms = await rows<{ farm_id: string }>(db, sql`SELECT farm_id FROM fourmy_vine_farms()`);
  let created = 0;
  for (const f of farms) {
    try {
      created += await withFarm(db, f.farm_id, (tx) => ensureVineSeason(tx, f.farm_id, [], now));
    } catch (e) {
      // Ferme supprimée entre la liste et son traitement (clé étrangère) : rien à préparer, on passe.
      const code = (e as { code?: string; cause?: { code?: string } }).cause?.code ?? (e as { code?: string }).code;
      if (code !== "23503") throw e;
    }
  }
  return { farms: farms.length, created };
}
