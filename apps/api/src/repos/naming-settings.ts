import { sql } from "drizzle-orm";
import { withFarm, type Database, type Tx } from "@fourmy/db";
import { vineCampaignOf, type DomainCtx } from "@fourmy/domain";
import { NAMING_SECTORS, type NamingApply, type NamingPreview, type NamingPreviewQuery, type NamingSector, type NamingSettings, type RenameResult } from "@fourmy/contracts";

/**
 * Convention de nommage de la ferme, lot RN6 (issue #221,
 * claudedocs/conception_renommage_parcelles.md §4.4). Les modèles par défaut
 * et le rendu restent dans la base (migrations 0101, 0103) : ce module lit la
 * convention complétée, l'enregistre, et propose ou applique les noms par
 * défaut d'une filière entière par `fourmy_naming_proposals`, en une passe.
 * Les noms saisis à la main ne sont jamais touchés (D7).
 */

const rows = async <T>(tx: Tx, q: ReturnType<typeof sql>) => (await tx.execute(q)) as unknown as T[];

/** Littéral de tableau PostgreSQL : éléments entre guillemets, échappés ; null → NULL. */
const pgArray = (values: readonly (string | null)[]) =>
  `{${values.map((v) => (v === null ? "NULL" : `"${v.replace(/\\/g, "\\\\").replace(/"/g, '\\"')}"`)).join(",")}}`;

interface Proposal {
  kind: "production" | "planting";
  id: string;
  parcel_id: string;
  parcel_name: string;
  year: number | null;
  from_name: string | null;
  to_name: string;
  label: string | null;
}

/** Convention complétée des modèles par défaut. */
export async function getNamingSettings(db: Database, farmId: string): Promise<NamingSettings> {
  return withFarm(db, farmId, (tx) => readSettings(tx, farmId));
}

async function readSettings(tx: Tx, farmId: string): Promise<NamingSettings> {
  const [r] = await rows<{ f: string; v: string; p: string }>(
    tx,
    sql`SELECT fourmy_naming_template(${farmId}, 'fieldCrops', 'production') AS f,
               fourmy_naming_template(${farmId}, 'vine', 'production') AS v,
               fourmy_naming_template(${farmId}, 'vine', 'planting') AS p`,
  );
  return { fieldCrops: { production: r!.f }, vine: { production: r!.v, planting: r!.p } };
}

/** Enregistre la convention, sans toucher aux noms : l'application est un geste à part (F32). */
export async function putNamingSettings(db: Database, farmId: string, ctx: DomainCtx, body: NamingSettings): Promise<NamingSettings> {
  return withFarm(db, farmId, async (tx) => {
    const before = await readSettings(tx, farmId);
    await tx.execute(sql`
      INSERT INTO farm_settings (farm_id, naming) VALUES (${farmId}, ${JSON.stringify(body)}::jsonb)
      ON CONFLICT (farm_id) DO UPDATE SET naming = excluded.naming, updated_at = now()`);
    await tx.execute(sql`
      INSERT INTO audit_log (id, farm_id, actor, origin, entity, entity_id, action, diff)
      VALUES (${ctx.newId()}, ${farmId}, ${ctx.actor}, ${ctx.origin}, 'farm_settings', ${farmId}, 'naming',
              ${JSON.stringify({ from: before, to: body })}::jsonb)`);
    return readSettings(tx, farmId);
  });
}

const proposals = (tx: Tx, farmId: string, sector: NamingSector, production: string | null, planting: string | null) =>
  rows<Proposal>(tx, sql`SELECT * FROM fourmy_naming_proposals(${farmId}, ${sector}, ${production}, ${planting})`);

/** Aperçu d'un modèle pour une filière : exemples et noms par défaut qui changeraient, par parcelle. */
export async function namingPreview(db: Database, farmId: string, q: NamingPreviewQuery, today: string): Promise<NamingPreview> {
  return withFarm(db, farmId, async (tx) => {
    // Lecture seule : la fonction calcule, n'écrit rien.
    const list = await proposals(tx, farmId, q.sector, q.production ?? null, q.planting ?? null);
    const current = q.sector === "vine" ? vineCampaignOf(today) : Number(today.slice(0, 4));
    const parcels = new Map<string, NamingPreview["parcels"][number]>();
    for (const p of list) {
      let e = parcels.get(p.parcel_id);
      if (!e) parcels.set(p.parcel_id, (e = { id: p.parcel_id, name: p.parcel_name, campaigns: [], plantings: [] }));
      if (p.kind === "planting") {
        e.plantings.push({ id: p.id, from: p.from_name, to: p.to_name, mode: "default", checked: true, productionId: null, variety: p.label ?? "" });
        continue;
      }
      let c = e.campaigns.find((x) => x.year === p.year);
      if (!c) e.campaigns.push((c = { year: p.year!, current: p.year === current, productions: [] }));
      c.productions.push({ id: p.id, from: p.from_name ?? "", to: p.to_name, mode: "default", checked: p.year! >= current, activity: p.label, duplicate: false });
    }
    for (const e of parcels.values()) e.campaigns.sort((a, b) => b.year - a.year);
    // Exemples (F27) : les premiers noms qui changent, sinon le modèle rendu sur des cultures de la filière.
    const examples = list.slice(0, 3).map((p) => ({ from: p.from_name, to: p.to_name }));
    if (!examples.length) {
      examples.push(
        ...(await rows<{ from: string; to: string }>(
          tx,
          sql`SELECT p.name AS "from", fourmy_production_default_name_of(p.id, '{}', '{}', NULL, ${q.production ?? null}) AS "to"
              FROM productions p JOIN campaigns c ON c.id = p.campaign_id
              WHERE fourmy_naming_sector(p.activity_id, p.nature) = ${q.sector}
              ORDER BY c.year DESC, p.created_at LIMIT 3`,
        )),
      );
    }
    return {
      sector: q.sector,
      examples,
      parcels: [...parcels.values()].sort((a, b) => a.name.localeCompare(b.name, "fr", { numeric: true })),
      total: list.length,
    };
  });
}

/**
 * Applique la convention enregistrée aux lignes cochées. Les noms sont
 * recalculés ici, pas reçus : un aperçu périmé n'écrit pas de nom faux, et
 * une ligne qui ne change plus est ignorée. Mise à jour et journal en une
 * requête chacun (N4).
 */
export async function applyNaming(db: Database, farmId: string, ctx: DomainCtx, body: NamingApply): Promise<RenameResult> {
  const wanted = new Set([...(body.productions ?? []), ...(body.plantings ?? [])]);
  if (!wanted.size) return { renamed: 0 };
  return withFarm(db, farmId, async (tx) => {
    const chosen: Proposal[] = [];
    for (const sector of NAMING_SECTORS) for (const p of await proposals(tx, farmId, sector, null, null)) if (wanted.has(p.id)) chosen.push(p);
    if (!chosen.length) return { renamed: 0 };
    for (const [kind, table] of [["production", "productions"], ["planting", "vine_plantings"]] as const) {
      const list = chosen.filter((p) => p.kind === kind);
      if (!list.length) continue;
      await tx.execute(sql`
        UPDATE ${sql.raw(table)} t SET name = x.name
        FROM unnest(${pgArray(list.map((p) => p.id))}::uuid[], ${pgArray(list.map((p) => p.to_name))}::text[]) AS x(id, name)
        WHERE t.id = x.id AND t.name_mode = 'default'`);
    }
    await tx.execute(sql`
      INSERT INTO audit_log (id, farm_id, actor, origin, entity, entity_id, action, diff)
      SELECT x.id, ${farmId}, ${ctx.actor}, ${ctx.origin}, x.entity, x.entity_id, 'rename',
             jsonb_build_object('from', x.from_name, 'to', x.to_name, 'mode', 'default', 'convention', true)
      FROM unnest(${pgArray(chosen.map(() => ctx.newId()))}::uuid[],
                  ${pgArray(chosen.map((p) => (p.kind === "production" ? "production" : "vine_planting")))}::text[],
                  ${pgArray(chosen.map((p) => p.id))}::uuid[],
                  ${pgArray(chosen.map((p) => p.from_name))}::text[],
                  ${pgArray(chosen.map((p) => p.to_name))}::text[]) AS x(id, entity, entity_id, from_name, to_name)`);
    return { renamed: chosen.length };
  });
}
