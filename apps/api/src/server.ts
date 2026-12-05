import { serve } from "@hono/node-server";
import { sql } from "drizzle-orm";
import { createApp } from "./app.js";
import { db } from "./db.js";
import { assertEnvironmentOrExit } from "./environment.js";
import { syncDeclaredClients } from "./external/declared-clients.js";
import { recoverJobs } from "./provisioning/jobs.js";

// Recette ou production (APP_ENVIRONMENT) : cohérence vérifiée avant de servir quoi que ce soit.
assertEnvironmentOrExit();

const port = Number(process.env.PORT ?? 3000);
serve({ fetch: createApp().fetch, port }, (info) =>
  console.log(`Fourmy API sur http://localhost:${info.port}`),
);

// Le référentiel Lexicon (productions de référence, images, E-Phy, taxonomie)
// n'est chargé que par le worker ou `fourmy-lexicon-sync` : le signaler s'il
// manque, sinon activités sans image, références « inconnues », contrôle phyto faux.
db()
  .execute(sql`SELECT name FROM lexicon_packages`)
  .then((r) => {
    const loaded = new Set((r as unknown as { name: string }[]).map((x) => x.name));
    const missing = ["phytosanitary", "taxonomy", "productions", "agricultural_pictures"].filter((n) => !loaded.has(n));
    if (missing.length > 0) {
      console.warn(
        `⚠ Référentiel Lexicon non chargé (${missing.join(", ")}) : lancer le worker ou \`corepack pnpm --filter @fourmy/lexicon sync\`.`,
      );
    }
  })
  .catch((e: unknown) => console.warn(`⚠ Référentiel Lexicon : vérification impossible (${e instanceof Error ? e.message : String(e)}).`));

// Applications OAuth déclarées d'avance (FOURMY_OAUTH_CLIENTS, lot AM5).
syncDeclaredClients(db())
  .then((n) => n && console.log(`Applications OAuth déclarées : ${n}.`))
  .catch((e: unknown) => console.error(`⚠ FOURMY_OAUTH_CLIENTS : ${e instanceof Error ? e.message : String(e)}`));

// Opérations de provisioning coupées par l'arrêt précédent (une seule API : replicas 1).
recoverJobs(db())
  .then((n) => n && console.warn(`Provisioning : ${n} opération(s) interrompue(s) marquée(s) en échec.`))
  .catch((e: unknown) => console.error(`⚠ Provisioning : reprise impossible (${e instanceof Error ? e.message : String(e)}).`));
