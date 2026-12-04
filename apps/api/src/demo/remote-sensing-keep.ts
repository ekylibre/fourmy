import type { Sql } from "postgres";

/**
 * Télédétection conservée d'un chargement de la démo à l'autre (retours de
 * test, conception_retours_demo_fourmy.md §3.1). Le chargeur supprime la
 * ferme en cascade chaque nuit : sans précaution, le compteur mensuel de
 * requêtes Copernicus (`remote_sensing_usage`) repartirait de zéro — le budget
 * ne bornerait plus rien — et la synchro retéléchargerait tout l'historique
 * d'images. Les parcelles et leurs versions gardent leurs identifiants d'un
 * jeu à l'autre (UUID v5 de demo-data) : les lignes restent rattachables.
 *
 * Copie côté serveur (tables temporaires, détruites à la fin de la
 * transaction) : les images ne transitent pas par le processus Node.
 */

/** Tables gardées, dans l'ordre de réinsertion, avec ce qui les rattache à une parcelle. */
const KEPT: { table: string; parcel?: "land_parcel_id" | "land_parcel_version_id" }[] = [
  { table: "remote_sensing_usage" },
  { table: "satellite_scenes" },
  { table: "satellite_images" },
  { table: "parcel_indices", parcel: "land_parcel_version_id" },
  { table: "parcel_index_cursors", parcel: "land_parcel_version_id" },
  { table: "remote_sensing_dismissals", parcel: "land_parcel_id" },
];

export type KeptRemoteSensing = {
  /** Lignes mises de côté puis remises, par table. */
  rows: Record<string, number>;
  /** Lignes écartées (parcelle ou version absente du nouveau jeu). */
  dropped: number;
  /** Taille des images mises de côté (octets). */
  imageBytes: number;
};

/** Avant la suppression de la ferme : copie de ses lignes de télédétection. */
export async function setAsideRemoteSensing(tx: Sql, farmId: string): Promise<{ imageBytes: number }> {
  // CREATE TABLE … AS n'accepte pas de paramètre lié : identifiant vérifié puis écrit en littéral.
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(farmId)) throw new Error(`ferme invalide : ${farmId}`);
  for (const { table } of KEPT) {
    await tx.unsafe(`CREATE TEMP TABLE keep_${table} ON COMMIT DROP AS SELECT * FROM ${table} WHERE farm_id = '${farmId}'`);
  }
  const [row] = await tx<{ bytes: string }[]>`SELECT coalesce(sum(octet_length(png)), 0)::text AS bytes FROM keep_satellite_images`;
  return { imageBytes: Number(row?.bytes ?? 0) };
}

/** Après le chargement du nouveau jeu : réinsertion de ce qui se rattache encore. */
export async function restoreRemoteSensing(tx: Sql, imageBytes: number): Promise<KeptRemoteSensing> {
  const rows: Record<string, number> = {};
  let dropped = 0;
  for (const { table, parcel } of KEPT) {
    const target = parcel === "land_parcel_version_id" ? "land_parcel_versions" : "land_parcels";
    const where = parcel ? `WHERE EXISTS (SELECT 1 FROM ${target} p WHERE p.id = k.${parcel})` : "";
    const inserted = await tx.unsafe(`INSERT INTO ${table} SELECT k.* FROM keep_${table} k ${where} ON CONFLICT DO NOTHING`);
    const [{ n }] = await tx.unsafe(`SELECT count(*)::int AS n FROM keep_${table}`) as unknown as [{ n: number }];
    rows[table] = inserted.count;
    dropped += n - inserted.count;
  }
  return { rows, dropped, imageBytes };
}
