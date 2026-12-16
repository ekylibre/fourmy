import { Hono } from "hono";
import { sql } from "drizzle-orm";
import { withFarm } from "@fourmy/db";
import { harvestArticleCreate, type Article } from "@fourmy/contracts";
import type { Env } from "../context.js";
import { db } from "../db.js";
import { createHarvestArticle } from "../repos/harvest-articles.js";
import { BadRequest, problem } from "./helpers.js";

const KINDS = ["phyto", "fertilizer", "seed", "harvest", "wine", "must", "spirit", "byproduct", "part", "fluid", "other"];

/** Catalogue d'articles de la ferme (intrants, sorties), filtrable par nature. */
export const articleRoutes = new Hono<Env>().get("/articles", async (c) => {
  const kind = c.req.query("kind");
  if (kind && !KINDS.includes(kind)) throw new BadRequest(`kind : ${KINDS.join(", ")}`);
  const items = await withFarm(db(), c.get("farmId"), async (tx) =>
    (await tx.execute(sql`
      SELECT id, farm_id AS "farmId", lexicon_ref AS "lexiconRef", name, kind, unit, amm,
             created_at AS "createdAt", updated_at AS "updatedAt"
      FROM articles ${kind ? sql`WHERE kind = ${kind}` : sql``}
      ORDER BY name`)) as unknown as Article[],
  );
  return c.json({
    items: items.map((a) => ({
      ...a,
      amm: a.amm ?? undefined,
      createdAt: new Date(a.createdAt).toISOString(),
      updatedAt: new Date(a.updatedAt).toISOString(),
    })),
    nextCursor: null,
  });
})
  /**
   * Produit récolté créé à la saisie d'une récolte (issue #225) : ouvert à qui
   * saisit les interventions (le compte en lecture seule est refusé en amont).
   * 201 à la création, 200 quand un article de même nom est repris.
   */
  .post("/articles/harvest", async (c) => {
    const parsed = harvestArticleCreate.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return problem(c, 400, "Corps invalide", parsed.error.issues.map((i) => `${i.path.join(".")} : ${i.message}`).join(" "));
    const { article, created } = await createHarvestArticle(db(), c.get("farmId"), parsed.data);
    return c.json(article, created ? 201 : 200);
  });
