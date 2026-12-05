import type { Sql } from "postgres";

/** Format des fixtures produites par @fourmy/migrator-ekylibre (exportFixture). */
export interface FixtureFile {
  meta: {
    label: string;
    description: string;
    exportedAt: string;
    expected: { counts: Record<string, number>; phytoRowsByYear: Record<string, number> };
  };
  tables: Record<string, Record<string, unknown>[]>;
}

/**
 * Charge une fixture dans la base, table par table dans l'ordre du fichier
 * (dépendances d'abord). `json_populate_recordset` relit les géométries en
 * EWKT et les intervalles `tstzrange` en texte.
 *
 * Upsert : une fixture régénérée **remplace** la précédente (toutes les
 * colonnes), sans suppression préalable — deux suites de tests peuvent donc
 * charger la même fixture en parallèle. À exécuter avec un rôle propriétaire.
 *
 * Les lignes filles des interventions de la fixture (périodes, paramètres)
 * qui n'y figurent plus sont supprimées : sans cela, une fixture régénérée
 * avec d'autres identifiants laissait les anciennes périodes à côté des
 * nouvelles (périodes en double, constaté le 2026-11-08). Les interventions
 * qui ne viennent pas de la fixture (saisies des tests) ne sont pas touchées.
 */
/** Tables filles réécrites avec leur intervention (identifiants propres à la fixture). */
// Attelages en dernier : leur suppression emporte les lignes qui leur restent rattachées.
const CHILDREN_OF_INTERVENTIONS = ["intervention_periods", "intervention_parameters", "intervention_crews"] as const;

export async function loadFixture(sql: Sql, fixture: FixtureFile): Promise<void> {
  await sql.begin((tx) => loadFixtureIn(tx as unknown as Sql, fixture));
  await analyzeFixture(sql, fixture);
}

/**
 * Corps de `loadFixture` dans une transaction ouverte par l'appelant (chargeur
 * de démo : suppression de la ferme, fixture, comptes et positions d'un bloc).
 */
export async function loadFixtureIn(tx: Sql, fixture: FixtureFile): Promise<void> {
  for (const [table, given] of Object.entries(fixture.tables)) {
    // json_populate_recordset ignore les valeurs par défaut : une fixture
    // antérieure aux attelages (0022) déclare ses moyens en mode libre.
    // Fixture antérieure à la fiche personne (0045) : identifiants externes vides.
    // Fixture antérieure aux imports de fichiers (0062) : interventions saisies
    // (stock suivi, heures connues), productions non déclarées.
    // Fixture antérieure aux contrôles HVE/AB (0067) : productions en plein champ,
    // éléments du paysage non mitoyens.
    // Fixture antérieure au provisioning (0093) : ferme active, données réelles.
    const rows =
      table === "farms"
        ? given.map((r) => ({ status: "active", data_mode: "real", ...r }))
        : table === "interventions"
        ? given.map((r) => ({ staffing: "free", affects_stock: true, period_precision: "time", ...r }))
        : table === "people"
          ? given.map((r) => (r.external_ids ? r : { ...r, external_ids: {} }))
          : table === "productions"
            ? given.map((r) => ({ declared: false, cultivation_mode: "open_field", ...r }))
            : table === "farm_landscape_features"
              ? given.map((r) => ({ hve_shared: false, ...r }))
              : given;
    if (!/^[a-z_]+$/.test(table)) throw new Error(`table invalide : ${table}`);
    if (rows.length === 0) continue;
    const cols = await tx<{ c: string }[]>`
      SELECT column_name AS c FROM information_schema.columns
      WHERE table_schema = 'public' AND table_name = ${table} AND column_name <> 'id'
      ORDER BY ordinal_position`;
    const set = cols.map(({ c }) => `"${c}" = EXCLUDED."${c}"`).join(", ");
    await tx.unsafe(
      `INSERT INTO ${table} SELECT * FROM json_populate_recordset(NULL::${table}, $1::text::json)
       ON CONFLICT (id) DO UPDATE SET ${set}`,
      [JSON.stringify(rows)],
    );
  }
  // Fixture antérieure aux activités (migration 0011) : activités déduites des productions.
  for (const farm of fixture.tables.farms ?? []) await tx`SELECT fourmy_ensure_activities(${farm.id as string})`;
  // Fixture antérieure aux matériels (migration 0017) : compteur d'heures des
  // tracteurs et automoteurs, comme la migration l'a posé sur les matériels existants.
  const equipments = fixture.tables.equipments ?? [];
  if (equipments.length && !equipments.some((r) => "meter_unit" in r)) {
    await tx`UPDATE equipments SET meter_unit = 'hours'
             WHERE id = ANY(${equipments.map((r) => r.id as string)}::uuid[]) AND meter_unit IS NULL
               AND kind IN ('tractor', 'self_propelled_equipment')`;
  }
  const interventionIds = (fixture.tables.interventions ?? []).map((r) => r.id as string);
  if (interventionIds.length) {
    for (const child of CHILDREN_OF_INTERVENTIONS) {
      const keep = (fixture.tables[child] ?? []).map((r) => r.id as string);
      await tx.unsafe(
        `DELETE FROM ${child} WHERE intervention_id = ANY($1::uuid[]) AND NOT (id = ANY($2::uuid[]))`,
        [interventionIds, keep] as never[],
      );
    }
  }
}

/** Statistiques des tables chargées. */
export async function analyzeFixture(sql: Sql, fixture: FixtureFile): Promise<void> {
  // Statistiques à jour : sans elles, juste après un chargement massif, le
  // planificateur choisit des plans désastreux pour les vues sous RLS
  // (mesuré : > 5 s au lieu de quelques dizaines de ms).
  for (const table of Object.keys(fixture.tables)) {
    await sql.unsafe(`ANALYZE ${table}`);
  }
}
