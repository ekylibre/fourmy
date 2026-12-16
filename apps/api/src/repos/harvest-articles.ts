import { randomUUID } from "node:crypto";
import { sql } from "drizzle-orm";
import { withFarm, type Database } from "@fourmy/db";
import type { Article, HarvestArticleCreate } from "@fourmy/contracts";
import { matchingHarvestArticle } from "@fourmy/domain";

type Row = { id: string; farmId: string; lexiconRef: string | null; name: string; kind: Article["kind"]; unit: string; createdAt: Date | string; updatedAt: Date | string };

const toArticle = (a: Row): Article => ({
  id: a.id,
  farmId: a.farmId,
  lexiconRef: a.lexiconRef,
  name: a.name,
  kind: a.kind,
  unit: a.unit,
  createdAt: new Date(a.createdAt).toISOString(),
  updatedAt: new Date(a.updatedAt).toISOString(),
});

const COLUMNS = sql`id, farm_id AS "farmId", lexicon_ref AS "lexiconRef", name, kind, unit, created_at AS "createdAt", updated_at AS "updatedAt"`;

/**
 * Produit récolté créé depuis la saisie d'une récolte (issue #225). Un article
 * de récolte de même nom (casse et accents ignorés) est repris tel quel :
 * deux saisies du même blé ne font pas deux articles.
 */
export async function createHarvestArticle(db: Database, farmId: string, w: HarvestArticleCreate): Promise<{ article: Article; created: boolean }> {
  return withFarm(db, farmId, async (tx) => {
    const existing = (await tx.execute(sql`SELECT ${COLUMNS} FROM articles WHERE kind IN ('harvest', 'byproduct')`)) as unknown as Row[];
    const same = matchingHarvestArticle(w.name, existing);
    if (same) return { article: toArticle(same), created: false };
    const [row] = (await tx.execute(sql`
      INSERT INTO articles (id, farm_id, name, kind, unit, custom)
      VALUES (${randomUUID()}, ${farmId}, ${w.name}, ${w.kind}, ${w.unit}, ${JSON.stringify({ source: "harvest" })}::jsonb)
      RETURNING ${COLUMNS}`)) as unknown as Row[];
    return { article: toArticle(row!), created: true };
  });
}
