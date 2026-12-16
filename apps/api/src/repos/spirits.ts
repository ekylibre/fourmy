import { sql } from "drizzle-orm";
import { withFarm, type Database, type Tx } from "@fourmy/db";
import { appellationOfProduct, COGNAC_2022 } from "@fourmy/certification-refs";
import {
  ageAccountLabel,
  type AgeAccountOverride,
  type CellarOperation,
  type DistillationCampaign,
  type DistillationFractionKind,
  type SpiritStock,
  type SpiritStockGroupBy,
  type SpiritStockRow,
} from "@fourmy/contracts";
import { contentAgeAccount, distillationBalance, distillationCampaign, lotAgeAccount, parisDay, pureAlcohol, type AgeAccountRule } from "@fourmy/domain";
import { NotFound } from "../routes/helpers.js";
import { contentsAt } from "./cellar-operations.js";

/**
 * Eaux-de-vie (lot VI11, R-DIS-1, R-DIS-3, R-DIS-4) : stock en alcool pur
 * par compte d'âge, contenant ou emplacement à une date ; campagne de
 * distillation (chauffes par alambic, bilan, date limite) ; compte d'âge
 * imposé à un lot.
 */

const rows = async <T>(tx: Tx, q: ReturnType<typeof sql>) => (await tx.execute(q)) as unknown as T[];
const inList = (ids: string[]) =>
  sql.join(
    ids.map((id) => sql`${id}`),
    sql`, `,
  );
const round = (x: number, d = 3) => Math.round(x * 10 ** d) / 10 ** d;

/** Règle du compte d'âge : celle du Cognac, seule appellation connue (à valider, Q2). */
const AGE_RULE: AgeAccountRule = { changeOn: COGNAC_2022.distillation.ageAccount.changeOn };

/** Stock d'eau-de-vie (lots au stade `spirit`) à une date, regroupé. */
export async function spiritStockAt(db: Database, farmId: string, at: string, groupBy: SpiritStockGroupBy): Promise<SpiritStock> {
  return withFarm(db, farmId, async (tx) => {
    const containers = await rows<{ id: string; name: string; place_id: string | null; place: string | null }>(
      tx,
      // Lieu de la cuve à la date du stock (#230) : celui de sa version d'alors,
      // à défaut (cuve réformée) celui de sa mise en service.
      sql`SELECT DISTINCT c.id::text AS id, c.name, coalesce(v.place_id, c.place_id)::text AS place_id, p.name AS place
          FROM stock_movements m JOIN lots l ON l.id = m.lot_id JOIN containers c ON c.id = m.container_id
          LEFT JOIN container_versions v ON v.container_id = c.id AND v.valid @> ${at}::timestamptz
          LEFT JOIN places p ON p.id = coalesce(v.place_id, c.place_id)
          WHERE l.attrs->>'stage' = 'spirit' AND m.occurred_at <= ${at}::timestamptz`,
    );
    const contents = await contentsAt(
      tx,
      containers.map((c) => c.id),
      at,
    );
    const lotIds = [...new Set([...contents.values()].flat().map((l) => l.lotId))];
    const lots = new Map(
      (lotIds.length
        ? await rows<{ id: string; stage: string | null; vintage: string | null; override: AgeAccountOverride | null }>(
            tx,
            sql`SELECT id::text AS id, attrs->>'stage' AS stage, attrs->>'vintage' AS vintage, attrs->'ageAccountOverride' AS override FROM lots WHERE id IN (${inList(lotIds)})`,
          )
        : []
      ).map((l) => [l.id, l]),
    );
    type Acc = { label: string; volumeL: number; ap: number; accounts: (number | null)[]; containers: Set<string> };
    const groups = new Map<string, Acc>();
    let unknownAlcoholL = 0;
    for (const c of containers) {
      const spirit = (contents.get(c.id) ?? []).filter((l) => l.volumeL > 1e-6 && lots.get(l.lotId)?.stage === "spirit");
      if (!spirit.length) continue;
      const accountOf = (lotId: string) => {
        const l = lots.get(lotId)!;
        return lotAgeAccount({ vintage: l.vintage && /^\d+$/.test(l.vintage) ? Number(l.vintage) : null, override: l.override }, at, AGE_RULE);
      };
      // Un contenu prend le compte le plus jeune de ses lots (assemblage).
      const account = contentAgeAccount(spirit.map((l) => ({ volumeL: l.volumeL, account: accountOf(l.lotId) })));
      const [key, label] =
        groupBy === "container"
          ? [c.id, c.name]
          : groupBy === "place"
            ? [c.place_id ?? "none", c.place ?? "Sans emplacement"]
            : account === null
              ? ["unknown", "Sans millésime"]
              : [String(account), `Compte ${ageAccountLabel(account)}`];
      const g = groups.get(key) ?? { label, volumeL: 0, ap: 0, accounts: [], containers: new Set<string>() };
      for (const l of spirit) {
        g.volumeL += l.volumeL;
        if (l.pureAlcoholL === null) unknownAlcoholL += l.volumeL;
        else g.ap += l.pureAlcoholL;
      }
      g.accounts.push(account);
      g.containers.add(c.id);
      groups.set(key, g);
    }
    const out: SpiritStockRow[] = [...groups].map(([key, g]) => {
      const known = g.accounts.filter((a): a is number => a !== null);
      return {
        key,
        label: g.label,
        volumeL: round(g.volumeL),
        pureAlcoholL: round(g.ap),
        hlPureAlcohol: round(g.ap / 100, 4),
        abv: g.volumeL > 0 ? round((g.ap / g.volumeL) * 100, 2) : null,
        ageAccount: known.length ? Math.min(...known) : null,
        containers: g.containers.size,
      };
    });
    out.sort((a, b) =>
      groupBy === "age_account" ? (a.ageAccount ?? 999) - (b.ageAccount ?? 999) : a.label.localeCompare(b.label, "fr", { numeric: true }),
    );
    const volumeL = round(out.reduce((s, r) => s + r.volumeL, 0));
    const ap = round(out.reduce((s, r) => s + r.pureAlcoholL, 0));
    return { at, groupBy, rows: out, totals: { volumeL, pureAlcoholL: ap, hlPureAlcohol: round(ap / 100, 4) }, unknownAlcoholL: round(unknownAlcoholL) };
  });
}

/** Campagne de distillation d'un millésime : chauffes réalisées, bilan, par alambic, date limite (CG-12). */
export async function distillationCampaignOf(db: Database, farmId: string, campaign: number): Promise<DistillationCampaign> {
  return withFarm(db, farmId, async (tx) => {
    const labels = await rows<{ product_label: string | null }>(tx, sql`SELECT DISTINCT product_label FROM vine_planting_versions`);
    const rules = labels.map((l) => appellationOfProduct(l.product_label)).find((a) => !!a) ?? null;
    const { from, to, deadline } = distillationCampaign(campaign, rules?.distillation.deadline.monthDay ?? null);
    const list = await rows<{ id: string; procedure: string; at: string; cellar: CellarOperation | null; stills: { id: string; name: string }[] }>(
      tx,
      sql`SELECT i.id::text AS id, i.procedure, coalesce((i.cellar->>'at')::timestamptz, i.stopped_at) AS at, i.cellar,
                 coalesce((SELECT jsonb_agg(jsonb_build_object('id', e.id, 'name', e.name) ORDER BY e.name)
                           FROM intervention_parameters p JOIN equipments e ON e.id = p.ref_id
                           WHERE p.intervention_id = i.id AND p.role = 'tool' AND p.ref_type = 'equipment' AND e.cellar ? 'still'
                             AND jsonb_typeof(e.cellar->'still') = 'object'), '[]'::jsonb) AS stills
          FROM interventions i
          WHERE i.status = 'done' AND i.procedure IN ('first_heating', 'second_heating')
            AND coalesce((i.cellar->>'at')::timestamptz, i.stopped_at) >= (${from}::date)::timestamp AT TIME ZONE 'Europe/Paris'
            AND coalesce((i.cellar->>'at')::timestamptz, i.stopped_at) < (${to}::date + 1)::timestamp AT TIME ZONE 'Europe/Paris'
          ORDER BY 3`,
    );
    const heatings = list.map((h) => {
      const fractions = (h.cellar?.fractions ?? []).map((f) => ({
        kind: f.kind as DistillationFractionKind,
        volumeL: f.volumeL,
        abv: f.abv,
        pureAlcoholL: pureAlcohol(f.volumeL, f.abv),
        containerId: f.containerId ?? null,
      }));
      const b = h.cellar?.balance;
      const at = new Date(h.at).toISOString();
      return {
        interventionId: h.id,
        procedure: h.procedure,
        at,
        stillIds: h.stills.map((s) => s.id),
        stillNames: h.stills.map((s) => s.name),
        chargeL: b?.chargeL ?? 0,
        chargePureAlcoholL: b?.chargePureAlcoholL ?? 0,
        outputPureAlcoholL: b?.outputPureAlcoholL ?? round(fractions.reduce((s, f) => s + f.pureAlcoholL, 0)),
        fractions,
        late: deadline !== null && parisDay(at) > deadline,
      };
    });
    const records = heatings.map((h) => ({
      procedure: h.procedure,
      stillKey: h.stillIds[0] ?? null,
      chargeL: h.chargeL,
      chargePureAlcoholL: h.chargePureAlcoholL,
      fractions: h.fractions,
    }));
    const byStill = new Map<string, { stillId: string | null; name: string; heatings: number; chargeL: number; outputPureAlcoholL: number }>();
    for (const h of heatings) {
      const key = h.stillIds[0] ?? "none";
      const s = byStill.get(key) ?? { stillId: h.stillIds[0] ?? null, name: h.stillNames[0] ?? "Alambic non renseigné", heatings: 0, chargeL: 0, outputPureAlcoholL: 0 };
      s.heatings += 1;
      s.chargeL = round(s.chargeL + h.chargeL);
      s.outputPureAlcoholL = round(s.outputPureAlcoholL + h.outputPureAlcoholL);
      byStill.set(key, s);
    }
    return { campaign, from, to, deadline, heatings, balance: distillationBalance(records), byStill: [...byStill.values()] };
  });
}

/** Compte d'âge imposé à un lot d'eau-de-vie (ou retour au calcul par millésime). */
export async function setAgeAccountOverride(db: Database, farmId: string, lotId: string, override: AgeAccountOverride | null): Promise<{ lotId: string; override: AgeAccountOverride | null }> {
  return withFarm(db, farmId, async (tx) => {
    const r = await rows<{ id: string }>(
      tx,
      override
        ? sql`UPDATE lots SET attrs = coalesce(attrs, '{}'::jsonb) || jsonb_build_object('ageAccountOverride', ${JSON.stringify(override)}::jsonb), updated_at = now() WHERE id = ${lotId} RETURNING id`
        : sql`UPDATE lots SET attrs = attrs - 'ageAccountOverride', updated_at = now() WHERE id = ${lotId} RETURNING id`,
    );
    if (!r.length) throw new NotFound(`Lot ${lotId} introuvable.`);
    return { lotId, override };
  });
}
