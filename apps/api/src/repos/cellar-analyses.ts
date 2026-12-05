import { sql } from "drizzle-orm";
import { withFarm, type Database } from "@fourmy/db";
import { analysisWarnings, type CellarAnalysis, type CellarAnalysisKind, type CellarAnalysisWrite } from "@fourmy/contracts";
import type { DomainCtx } from "@fourmy/domain";
import { BadRequest } from "../routes/helpers.js";

/**
 * Analyses et relevés de chai (lot VI9, claudedocs/conception_vigne.md
 * §2.6) : maturité au vignoble, vendange, moût, fermentation, vin, eau-de-vie.
 * Une valeur hors de sa plage plausible avertit sans bloquer.
 */

type Row = {
  id: string;
  kind: CellarAnalysisKind;
  sampled_at: Date | string;
  container_id: string | null;
  intervention_id: string | null;
  land_parcel_id: string | null;
  values: Record<string, number | string>;
  lab: string | null;
  created_at: Date | string;
};
const iso = (d: Date | string) => new Date(d).toISOString();
const toAnalysis = (r: Row): CellarAnalysis => ({
  id: r.id,
  kind: r.kind,
  sampledAt: iso(r.sampled_at),
  containerId: r.container_id,
  interventionId: r.intervention_id,
  landParcelId: r.land_parcel_id,
  values: r.values,
  lab: r.lab,
  createdAt: iso(r.created_at),
});

export interface AnalysisQuery {
  containerId?: string;
  interventionId?: string;
  landParcelId?: string;
  kind?: CellarAnalysisKind;
  from?: string;
  to?: string;
}

export async function listAnalyses(db: Database, farmId: string, q: AnalysisQuery): Promise<CellarAnalysis[]> {
  return withFarm(db, farmId, async (tx) => {
    const r = (await tx.execute(sql`
      SELECT id, kind, sampled_at, container_id, intervention_id, land_parcel_id, "values", lab, created_at FROM cellar_analyses
      WHERE true
        ${q.containerId ? sql`AND container_id = ${q.containerId}` : sql``}
        ${q.interventionId ? sql`AND intervention_id = ${q.interventionId}` : sql``}
        ${q.landParcelId ? sql`AND land_parcel_id = ${q.landParcelId}` : sql``}
        ${q.kind ? sql`AND kind = ${q.kind}` : sql``}
        ${q.from ? sql`AND sampled_at >= ${q.from}::timestamptz` : sql``}
        ${q.to ? sql`AND sampled_at <= ${q.to}::timestamptz` : sql``}
      ORDER BY sampled_at DESC LIMIT 1000`)) as unknown as Row[];
    return r.map(toAnalysis);
  });
}

export async function createAnalysis(db: Database, farmId: string, ctx: DomainCtx, input: CellarAnalysisWrite): Promise<{ analysis: CellarAnalysis; warnings: string[] }> {
  return withFarm(db, farmId, async (tx) => {
    const exists = async (table: string, id: string | null | undefined, label: string) => {
      if (!id) return;
      const found = (await tx.execute(sql`SELECT 1 FROM ${sql.raw(table)} WHERE id = ${id}`)) as unknown[];
      if (!found.length) throw new BadRequest(`${label} introuvable.`);
    };
    await exists("containers", input.containerId, "Contenant");
    await exists("interventions", input.interventionId, "Intervention");
    await exists("land_parcels", input.landParcelId, "Parcelle");
    const id = ctx.newId();
    const [r] = (await tx.execute(sql`
      INSERT INTO cellar_analyses (id, farm_id, container_id, intervention_id, land_parcel_id, sampled_at, kind, "values", lab)
      VALUES (${id}, ${farmId}, ${input.containerId ?? null}, ${input.interventionId ?? null}, ${input.landParcelId ?? null},
              ${input.sampledAt}::timestamptz, ${input.kind}, ${JSON.stringify(input.values)}::jsonb, ${input.lab ?? null})
      RETURNING id, kind, sampled_at, container_id, intervention_id, land_parcel_id, "values", lab, created_at`)) as unknown as Row[];
    return { analysis: toAnalysis(r!), warnings: analysisWarnings(input.values as Record<string, number | string>) };
  });
}
