import { sql } from "drizzle-orm";
import { withFarm, type Database, type Tx } from "@fourmy/db";
import { DomainError, vineCampaignOf, type DomainCtx } from "@fourmy/domain";
import type { NameMode, RenamePreview, RenamePreviewPlanting, RenamePreviewProduction, RenameResult } from "@fourmy/contracts";
import { NotFound } from "../routes/helpers.js";

/**
 * Renommer une parcelle, une culture ou une plantation, lot RN2 (issue #221,
 * claudedocs/conception_renommage_parcelles.md §4). Les noms par défaut sont
 * calculés par la base (migration 0101) ; l'aperçu et l'application passent
 * par les mêmes fonctions. L'application recalcule les noms des lignes
 * cochées : elle ne reçoit pas les noms proposés, un aperçu périmé ne peut
 * donc pas écrire un nom faux. Chaque nom changé laisse une ligne dans
 * audit_log ; tout se fait dans une seule transaction.
 */

const rows = async <T>(tx: Tx, q: ReturnType<typeof sql>) => (await tx.execute(q)) as unknown as T[];

/** Littéral de tableau PostgreSQL (éléments entre guillemets, échappés). */
const pgArray = (values: readonly string[]) => `{${values.map((v) => `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`).join(",")}}`;

type Entity = "land_parcel" | "production" | "vine_planting";

async function audit(tx: Tx, farmId: string, ctx: DomainCtx, entity: Entity, id: string, from: string | null, to: string | null, mode?: NameMode) {
  await tx.execute(sql`
    INSERT INTO audit_log (id, farm_id, actor, origin, entity, entity_id, action, diff)
    VALUES (${ctx.newId()}, ${farmId}, ${ctx.actor}, ${ctx.origin}, ${entity}, ${id}, 'rename',
            ${JSON.stringify({ from, to, ...(mode ? { mode } : {}) })}::jsonb)`);
}

interface ProductionRow {
  id: string;
  name: string;
  name_mode: NameMode;
  year: number;
  activity: string | null;
  sector: "vine" | "fieldCrops";
}

interface PlantingRow {
  id: string;
  name: string | null;
  name_mode: NameMode;
  variety: string;
}

/** Campagne en cours d'une filière, à une date (saison viticole au 1er novembre). */
function currentCampaign(sector: ProductionRow["sector"], today: string): number {
  return sector === "vine" ? vineCampaignOf(today) : Number(today.slice(0, 4));
}

async function parcelOf(tx: Tx, id: string): Promise<{ id: string; name: string }> {
  const [p] = await rows<{ id: string; name: string }>(tx, sql`SELECT id, name FROM land_parcels WHERE id = ${id}`);
  if (!p) throw new NotFound("Parcelle introuvable.");
  return p;
}

/** Cultures d'une parcelle, par campagne décroissante puis dans l'ordre de semis. */
async function productionsOf(tx: Tx, parcelId: string): Promise<ProductionRow[]> {
  return rows<ProductionRow>(
    tx,
    sql`SELECT p.id, p.name, p.name_mode, c.year, a.name AS activity, fourmy_naming_sector(p.activity_id, p.nature) AS sector
        FROM productions p JOIN campaigns c ON c.id = p.campaign_id LEFT JOIN activities a ON a.id = p.activity_id
        WHERE p.land_parcel_id = ${parcelId}
        ORDER BY c.year DESC, coalesce(p.planted_on, p.started_on) NULLS LAST, p.created_at, p.id`,
  );
}

/** Plantations en place sur une parcelle (version en cours). */
async function plantingsOn(tx: Tx, parcelId: string): Promise<PlantingRow[]> {
  return rows<PlantingRow>(
    tx,
    sql`SELECT pl.id, pl.name, pl.name_mode, v.variety_label AS variety
        FROM vine_plantings pl JOIN vine_planting_versions v ON v.planting_id = pl.id AND upper_inf(v.valid)
        WHERE v.land_parcel_id = ${parcelId} AND v.status = 'planted'
        ORDER BY v.planted_on NULLS LAST, pl.cadastral_ref, pl.order_no`,
  );
}

/** Culture de vigne en place aujourd'hui sur la parcelle : celle sous laquelle se rangent les plantations. */
async function vineProductionOf(tx: Tx, parcelId: string, today: string): Promise<string | null> {
  const [r] = await rows<{ id: string | null }>(tx, sql`SELECT fourmy_vine_production_at(${parcelId}, ${today}::date) AS id`);
  return r?.id ?? null;
}

/**
 * Noms proposés des cultures d'une campagne, dans l'ordre de semis : les
 * cultures renommées ne comptent pas dans les doublons sous leur ancien nom,
 * et les noms déjà proposés comptent.
 */
async function proposeProductions(tx: Tx, group: ProductionRow[], parcelName: string | null): Promise<Map<string, string>> {
  const exclude = pgArray(group.map((p) => p.id));
  const taken: string[] = [];
  const out = new Map<string, string>();
  for (const p of group) {
    const [r] = await rows<{ n: string }>(
      tx,
      sql`SELECT fourmy_production_default_name_of(${p.id}, ${exclude}::uuid[], ${pgArray(taken)}::text[], ${parcelName}) AS n`,
    );
    out.set(p.id, r!.n);
    taken.push(r!.n);
  }
  return out;
}

const byYear = (productions: ProductionRow[]) => {
  const groups = new Map<number, ProductionRow[]>();
  for (const p of productions) groups.set(p.year, [...(groups.get(p.year) ?? []), p]);
  return groups;
};

const duplicates = (names: (string | null)[]) => {
  const seen = new Map<string, number>();
  for (const n of names) if (n) seen.set(n, (seen.get(n) ?? 0) + 1);
  return (n: string | null) => !!n && (seen.get(n) ?? 0) > 1;
};

async function plantingPreview(
  tx: Tx,
  plantings: PlantingRow[],
  productionId: string | null,
  productionName: string | null,
  parcelName: string | null,
): Promise<RenamePreviewPlanting[]> {
  const out: RenamePreviewPlanting[] = [];
  for (const pl of plantings) {
    const [r] = await rows<{ n: string | null }>(tx, sql`SELECT fourmy_planting_default_name(${pl.id}, ${productionName}, ${parcelName}) AS n`);
    out.push({ id: pl.id, from: pl.name, to: r!.n, mode: pl.name_mode, checked: pl.name_mode === "default", productionId, variety: pl.variety });
  }
  return out;
}

// --- Aperçus -----------------------------------------------------------------------

/** Aperçu du renommage d'une parcelle : ses cultures par campagne, ses plantations en place. */
export function parcelRenamePreview(db: Database, farmId: string, parcelId: string, name: string, today: string): Promise<RenamePreview> {
  return withFarm(db, farmId, async (tx) => {
    const parcel = await parcelOf(tx, parcelId);
    const productions = await productionsOf(tx, parcelId);
    const campaigns: RenamePreview["campaigns"] = [];
    for (const [year, group] of byYear(productions)) {
      const names = await proposeProductions(tx, group, name);
      const dup = duplicates([...names.values()]);
      campaigns.push({
        year,
        current: group.some((p) => year === currentCampaign(p.sector, today)),
        productions: group.map((p): RenamePreviewProduction => ({
          id: p.id,
          from: p.name,
          to: names.get(p.id)!,
          mode: p.name_mode,
          checked: p.name_mode === "default" && year >= currentCampaign(p.sector, today),
          activity: p.activity,
          duplicate: dup(names.get(p.id)!),
        })),
      });
    }
    // Plantations : sous la culture de vigne en place, avec son nom proposé si elle est cochée.
    const vine = await vineProductionOf(tx, parcelId, today);
    const vineLine = campaigns.flatMap((c) => c.productions).find((p) => p.id === vine);
    const vineName = vineLine ? (vineLine.checked ? vineLine.to : vineLine.from) : null;
    const plantings = await plantingPreview(tx, await plantingsOn(tx, parcelId), vine, vineName, name);
    return { parcel: { id: parcel.id, from: parcel.name, to: name }, campaigns, plantings };
  });
}

/** Aperçu du renommage d'une culture (nom donné, ou retour au nom par défaut) et de ses plantations. */
export function productionRenamePreview(db: Database, farmId: string, productionId: string, name: string | null, today: string): Promise<RenamePreview> {
  return withFarm(db, farmId, async (tx) => {
    const [p] = await rows<ProductionRow & { land_parcel_id: string }>(
      tx,
      sql`SELECT p.id, p.name, p.name_mode, c.year, a.name AS activity, p.land_parcel_id,
                 fourmy_naming_sector(p.activity_id, p.nature) AS sector
          FROM productions p JOIN campaigns c ON c.id = p.campaign_id LEFT JOIN activities a ON a.id = p.activity_id
          WHERE p.id = ${productionId}`,
    );
    if (!p) throw new NotFound("Culture introuvable.");
    const to = name ?? (await rows<{ n: string }>(tx, sql`SELECT fourmy_production_default_name_of(${p.id}) AS n`))[0]!.n;
    const line: RenamePreviewProduction = {
      id: p.id,
      from: p.name,
      to,
      mode: name === null ? "default" : "manual",
      checked: true,
      activity: p.activity,
      duplicate: false,
    };
    const isVine = (await vineProductionOf(tx, p.land_parcel_id, today)) === p.id;
    const plantings = isVine ? await plantingPreview(tx, await plantingsOn(tx, p.land_parcel_id), p.id, to, null) : [];
    return { parcel: null, campaigns: [{ year: p.year, current: p.year === currentCampaign(p.sector, today), productions: [line] }], plantings };
  });
}

// --- Application -------------------------------------------------------------------

function unknownIds(wanted: string[], known: Set<string>, what: string) {
  const unknown = wanted.filter((id) => !known.has(id));
  if (unknown.length) throw new DomainError(`${what} n'appartient pas à cet élément : ${unknown.join(", ")}.`);
}

/** Recalcule et écrit les noms par défaut des plantations cochées. */
async function applyPlantings(tx: Tx, farmId: string, ctx: DomainCtx, plantings: PlantingRow[], ids: string[]): Promise<number> {
  unknownIds(ids, new Set(plantings.map((p) => p.id)), "Une plantation");
  let n = 0;
  for (const pl of plantings.filter((p) => ids.includes(p.id))) {
    const [r] = await rows<{ n: string | null }>(tx, sql`SELECT fourmy_planting_default_name(${pl.id}) AS n`);
    if (!r?.n) continue;
    await tx.execute(sql`UPDATE vine_plantings SET name = ${r.n}, name_mode = 'default', updated_at = now() WHERE id = ${pl.id}`);
    if (r.n !== pl.name || pl.name_mode !== "default") {
      await audit(tx, farmId, ctx, "vine_planting", pl.id, pl.name, r.n, "default");
      n++;
    }
  }
  return n;
}

/** Renomme une parcelle (sans nouvelle version de forme), puis les cultures et plantations cochées. */
export function renameParcel(
  db: Database,
  farmId: string,
  ctx: DomainCtx,
  parcelId: string,
  input: { name: string; productions: string[]; plantings: string[] },
): Promise<RenameResult> {
  return withFarm(db, farmId, async (tx) => {
    const parcel = await parcelOf(tx, parcelId);
    const productions = await productionsOf(tx, parcelId);
    const plantings = await plantingsOn(tx, parcelId);
    unknownIds(input.productions, new Set(productions.map((p) => p.id)), "Une culture");
    unknownIds(input.plantings, new Set(plantings.map((p) => p.id)), "Une plantation");
    let renamed = 0;
    if (parcel.name !== input.name) {
      await tx.execute(sql`UPDATE land_parcels SET name = ${input.name}, updated_at = now() WHERE id = ${parcelId}`);
      await audit(tx, farmId, ctx, "land_parcel", parcelId, parcel.name, input.name);
      renamed++;
    }
    const checked = new Set(input.productions);
    for (const group of byYear(productions.filter((p) => checked.has(p.id))).values()) {
      // La parcelle a déjà son nouveau nom en base.
      const names = await proposeProductions(tx, group, null);
      for (const p of group) {
        const to = names.get(p.id)!;
        await tx.execute(sql`UPDATE productions SET name = ${to}, name_mode = 'default', updated_at = now() WHERE id = ${p.id}`);
        if (to !== p.name || p.name_mode !== "default") {
          await audit(tx, farmId, ctx, "production", p.id, p.name, to, "default");
          renamed++;
        }
      }
    }
    // Les plantations partent du nom de la culture, déjà écrit.
    renamed += await applyPlantings(tx, farmId, ctx, plantings, input.plantings);
    return { renamed };
  });
}

/** Renomme une culture (null : retour au nom par défaut), puis ses plantations cochées. */
export function renameProduction(
  db: Database,
  farmId: string,
  ctx: DomainCtx,
  productionId: string,
  input: { name: string | null; plantings: string[] },
  today: string,
): Promise<RenameResult> {
  return withFarm(db, farmId, async (tx) => {
    const [p] = await rows<{ id: string; name: string; name_mode: NameMode; land_parcel_id: string }>(
      tx,
      sql`SELECT id, name, name_mode, land_parcel_id FROM productions WHERE id = ${productionId}`,
    );
    if (!p) throw new NotFound("Culture introuvable.");
    const mode: NameMode = input.name === null ? "default" : "manual";
    const to = input.name ?? (await rows<{ n: string }>(tx, sql`SELECT fourmy_production_default_name_of(${p.id}) AS n`))[0]!.n;
    let renamed = 0;
    await tx.execute(sql`UPDATE productions SET name = ${to}, name_mode = ${mode}, updated_at = now() WHERE id = ${p.id}`);
    if (to !== p.name || mode !== p.name_mode) {
      await audit(tx, farmId, ctx, "production", p.id, p.name, to, mode);
      renamed++;
    }
    const isVine = (await vineProductionOf(tx, p.land_parcel_id, today)) === p.id;
    const plantings = isVine ? await plantingsOn(tx, p.land_parcel_id) : [];
    renamed += await applyPlantings(tx, farmId, ctx, plantings, input.plantings);
    return { renamed };
  });
}

/** Renomme une plantation (null : retour au nom par défaut). */
export function renamePlanting(db: Database, farmId: string, ctx: DomainCtx, plantingId: string, name: string | null): Promise<RenameResult> {
  return withFarm(db, farmId, async (tx) => {
    const [pl] = await rows<{ id: string; name: string | null; name_mode: NameMode }>(
      tx,
      sql`SELECT id, name, name_mode FROM vine_plantings WHERE id = ${plantingId}`,
    );
    if (!pl) throw new NotFound("Plantation introuvable.");
    const mode: NameMode = name === null ? "default" : "manual";
    const to = name ?? (await rows<{ n: string | null }>(tx, sql`SELECT fourmy_planting_default_name(${pl.id}) AS n`))[0]!.n;
    if (to === null) throw new DomainError("La plantation n'est rattachée à aucune parcelle : pas de nom par défaut.");
    await tx.execute(sql`UPDATE vine_plantings SET name = ${to}, name_mode = ${mode}, updated_at = now() WHERE id = ${pl.id}`);
    if (to === pl.name && mode === pl.name_mode) return { renamed: 0 };
    await audit(tx, farmId, ctx, "vine_planting", pl.id, pl.name, to, mode);
    return { renamed: 1 };
  });
}
