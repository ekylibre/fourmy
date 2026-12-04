#!/usr/bin/env node
import { parseArgs } from "node:util";
import { reloadDemo } from "../demo/service.js";

/**
 * Charge la démo unifiée GAEC JOULIN (ekylibre/demo-data) dans la base
 * (`DATABASE_URL`, rôle propriétaire) — remplace la ferme de démo existante.
 *
 *   pnpm --filter @fourmy/api demo:load                       # dernière version publiée
 *   pnpm --filter @fourmy/api demo:load --ref 2026.12.0       # une étiquette
 *   pnpm --filter @fourmy/api demo:load --path ../demo-data   # un clone local
 *   … --today 2027-04-15                                      # comme si l'on était ce jour-là
 *
 * Clé d'API de Duke (Aiffel) : `FOURMY_DEMO_API_KEY` (fmy_…), sinon aucune.
 * Copernicus de la démo : `FOURMY_DEMO_COPERNICUS_CLIENT_ID` et `_SECRET`, sinon aucun.
 */
const { values } = parseArgs({
  options: { ref: { type: "string" }, path: { type: "string" }, today: { type: "string" } },
});
if (values.today && !/^\d{4}-\d{2}-\d{2}$/.test(values.today)) throw new Error("--today attend AAAA-MM-JJ");
const now = values.today ? new Date(`${values.today}T12:00:00+01:00`) : undefined;

const status = await reloadDemo({ ref: values.ref, path: values.path, now });
if (status.state !== "done" || !status.result) {
  console.error(`Échec du chargement de la démo (${status.ref}) : ${status.error}`);
  process.exit(1);
}
const r = status.result;
console.log(`Démo ${r.version} (${r.ref}) chargée : ferme ${r.farmId}, jour ${r.today} (décalage ${r.delta} an(s)), ` +
  `${r.counts.interventions} interventions dont ${r.planned} prévues, ${r.counts.positions ?? 0} positions.`);
console.log(`Comptes : ${r.accounts.join(", ")} ; clé de Duke : ${r.apiKey ? "posée" : "absente (FOURMY_DEMO_API_KEY)"}.`);
const rs = r.remoteSensing;
console.log(`Télédétection gardée : ${Object.values(rs.rows).reduce((a, b) => a + b, 0)} lignes, ${(rs.imageBytes / 1e6).toFixed(1)} Mo d'images, ${rs.dropped} écartée(s).`);
const a = status.after;
if (a) {
  console.log(`Copernicus : ${a.copernicus === null ? "non configuré (FOURMY_DEMO_COPERNICUS_CLIENT_ID/_SECRET)" : a.copernicus ? "intégration posée" : "échec"} ; ` +
    `préchargement IGN : ${a.ignJob ? `tâche ${a.ignJob.slice(0, 8)}` : "aucun (pas de siège placé, ou tâche en cours)"}.`);
  for (const e of a.errors) console.warn(`Après le chargement : ${e}`);
}
process.exit(0);
