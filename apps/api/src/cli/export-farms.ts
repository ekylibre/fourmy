#!/usr/bin/env node
import { sql } from "drizzle-orm";
import { db } from "../db.js";
import { getJob, pendingJobs, startJob } from "../provisioning/jobs.js";

/**
 * Export nocturne de chaque ferme (C-21, R2), lancé par le crochet d'ek-backup
 * (`/etc/restic/pre.d/fourmy-farm-export.sh`) avant restic, dans le conteneur de l'API :
 *
 *   node apps/api/dist/cli/export-farms.js
 *
 * Toute ferme qui porte des données (pas `empty`) est exportée au format fourmy-farm/1 dans
 * `FOURMY_EXPORTS_DIR/<farm_id>/` (gardé 7 jours) ; restic emporte le volume, ek-sonde publie
 * `ek_farm_export_timestamp`. Une ferme à la fois. Sortie 1 si une ferme a échoué.
 */
const farms = (await db().execute(sql`SELECT id FROM farms WHERE data_mode <> 'empty' ORDER BY id`)) as unknown as { id: string }[];
let failed = 0;
for (const { id } of farms) {
  const jobId = await startJob(db(), id, "export", { nightly: true });
  await Promise.all([...pendingJobs]);
  const job = await getJob(db(), jobId);
  const file = job?.result as { size?: number } | null;
  if (job?.state === "done") console.log(`ferme ${id} : ${file?.size ?? 0} octets`);
  else {
    failed++;
    console.error(`ferme ${id} : ÉCHEC ${job?.error ?? "inconnu"}`);
  }
}
console.log(`${farms.length - failed}/${farms.length} ferme(s) exportée(s).`);
process.exit(failed ? 1 : 0);
