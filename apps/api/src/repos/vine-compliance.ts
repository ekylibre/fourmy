import { sql } from "drizzle-orm";
import { withFarm, type Database, type Tx } from "@fourmy/db";
import { appellationOfProduct } from "@fourmy/certification-refs";
import { getProcedure, type AppellationCompliance, type CertificationCheck } from "@fourmy/contracts";
import { appellationCompliance, parisDay, type ComplianceIntervention } from "@fourmy/domain";
import { plantingsAt } from "./vine-plantings.js";
import { campaignBounds, vineHarvestSummary } from "./vine-reception.js";
import { toAppellation } from "./vine-interventions.js";

/**
 * Tableau de conformité de l'appellation (lot VI12, GET /vine/compliance) :
 * état de chaque règle CG-n sur une campagne viticole, avec les parcelles et
 * les interventions qui ont déclenché un avertissement, et les échéances
 * déclaratives. Lecture seule ; rien n'y bloque une saisie (V9).
 */

const rows = async <T>(tx: Tx, q: ReturnType<typeof sql>) => (await tx.execute(q)) as unknown as T[];
const textArray = (xs: string[]) => `{${xs.map((x) => `"${x.replace(/"/g, '\\"')}"`).join(",")}}`;

type InterventionRow = { id: string; procedure: string; started_at: string; purposes: string[] | null; vine: { budsPerPlant?: number | null } | null; appellation_check: CertificationCheck | null };

export async function vineCompliance(db: Database, farmId: string, campaign: number): Promise<AppellationCompliance> {
  const { from, to } = campaignBounds(campaign);
  const period = { from: `${campaign - 1}-11-01`, to: `${campaign}-10-31` };
  const computedAt = new Date().toISOString();
  // Plantations à la fin de la campagne, ou aujourd'hui pour la campagne en cours.
  const at = new Date(Math.min(Date.parse(to) - 1, Date.now())).toISOString();

  const base = await withFarm(db, farmId, async (tx) => {
    const plantings = (await plantingsAt(tx, at)).filter((p) => p.status === "planted").map(toAppellation);
    const rules = plantings.map((p) => appellationOfProduct(p.productLabel)).find((a) => !!a) ?? null;
    if (!rules) return null;
    const mine = plantings.filter((p) => appellationOfProduct(p.productLabel) === rules);

    // Interventions réalisées dans la campagne : celles qui portent un constat, ou qui jugent une règle.
    const v = rules.vineyard;
    const c = rules.cellar;
    const procedures = [
      ...v.pruning.procedures,
      ...v.weeding.chemicalProcedures,
      ...c.pumps.procedures,
      ...c.presses.procedures,
      ...c.enrichment.procedures,
      ...c.sulfur.procedures,
      ...rules.distillation.ageing.procedures,
      "first_heating",
      "second_heating",
    ];
    const list = await rows<InterventionRow>(
      tx,
      sql`SELECT i.id::text AS id, i.procedure, i.started_at, i.purposes, i.vine, i.appellation_check FROM interventions i
          WHERE i.status = 'done' AND i.started_at >= ${from}::timestamptz AND i.started_at < ${to}::timestamptz
            AND (i.appellation_check IS NOT NULL OR i.procedure = ANY(${textArray([...new Set(procedures)])}::text[]) OR 'herbicide' = ANY(i.purposes))
          ORDER BY i.started_at`,
    );
    const interventions: ComplianceIntervention[] = list.map((r) => {
      const def = getProcedure(r.procedure);
      return {
        id: r.id,
        procedure: r.procedure,
        harvest: def.shape === "harvest" && def.category === "vine",
        purposes: r.purposes ?? [],
        budsPerPlant: r.vine?.budsPerPlant ?? null,
        findings: r.appellation_check?.findings ?? [],
      };
    });
    const pruningIds = list.filter((r) => v.pruning.procedures.includes(r.procedure)).map((r) => r.id);
    const pruned = pruningIds.length
      ? await rows<{ id: string }>(
          tx,
          sql`SELECT DISTINCT ref_id::text AS id FROM intervention_parameters
              WHERE role = 'target' AND ref_type = 'land_parcel' AND intervention_id IN (${sql.join(pruningIds.map((id) => sql`${id}`), sql`, `)})`,
        )
      : [];
    // CG-6 : dernier comptage des pieds de chaque parcelle dans la campagne.
    const counts = await rows<{ land_parcel_id: string; share: number }>(
      tx,
      sql`SELECT DISTINCT ON (land_parcel_id) land_parcel_id::text AS land_parcel_id, ("values"->>'missing_plants')::float8 / 100 AS share
          FROM cellar_analyses
          WHERE kind = 'maturity' AND land_parcel_id IS NOT NULL AND "values" ? 'missing_plants'
            AND sampled_at >= ${from}::timestamptz AND sampled_at < ${to}::timestamptz
          ORDER BY land_parcel_id, sampled_at DESC`,
    );
    return { rules, plantings: mine, interventions, list, pruned: new Set(pruned.map((r) => r.id)), counts };
  });

  if (!base) return { campaign, period, appellation: null, rules: [], deadlines: [], labels: {}, computedAt };

  // CG-8 : rendement par cru du récapitulatif de vendange.
  const summary = await vineHarvestSummary(db, farmId, campaign);
  const yields = summary.byCru.map((y) => ({
    cru: y.cru,
    level: y.level,
    message: y.message,
    parcelIds: [...new Set(summary.rows.filter((r) => r.cru === y.cru).map((r) => r.landParcelId))],
  }));

  const result = appellationCompliance({
    rules: base.rules,
    campaign,
    today: parisDay(computedAt),
    plantings: base.plantings,
    prunedParcelIds: base.pruned,
    interventions: base.interventions,
    plantCounts: base.counts.map((r) => ({ landParcelId: r.land_parcel_id, missingShare: r.share })),
    yields,
  });

  // Libellés des parcelles et des interventions citées.
  const findings = result.rules.flatMap((r) => r.findings);
  const parcelIds = [...new Set(findings.flatMap((f) => f.refs.parcelIds ?? []))];
  const interventionIds = new Set(findings.flatMap((f) => f.refs.interventionIds ?? []));
  const labels: Record<string, string> = {};
  if (parcelIds.length) {
    const names = await withFarm(db, farmId, (tx) =>
      rows<{ id: string; name: string }>(tx, sql`SELECT id::text AS id, name FROM land_parcels WHERE id IN (${sql.join(parcelIds.map((id) => sql`${id}`), sql`, `)})`),
    );
    for (const n of names) labels[n.id] = n.name;
  }
  for (const r of base.list) {
    if (!interventionIds.has(r.id)) continue;
    const day = parisDay(new Date(r.started_at).toISOString());
    labels[r.id] = `${getProcedure(r.procedure).label} du ${day.split("-").reverse().join("/")}`;
  }

  return { campaign, period, appellation: { id: base.rules.id, label: base.rules.label }, rules: result.rules, deadlines: result.deadlines, labels, computedAt };
}
