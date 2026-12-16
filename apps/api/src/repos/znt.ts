import { sql, type SQL } from "drizzle-orm";
import { withFarm, type Database, type Tx } from "@fourmy/db";
import { isHighCrop, isSprayer, ZNT_RULES_VERSION, ZNT_TOLERANCE_M, zntSettingsOf, type DomainCtx, type FarmZntSettings, type ZntCategory } from "@fourmy/domain";
import { expand, fetchReceptors, type Bounds, type IgnReceptor } from "@fourmy/geo-ign";
import type { FarmZntSettingsDto, FarmZntSettingsResponse, ReceptorCategory, ZntOverrideWrite, ZntReceptors, ZntReceptorWrite } from "@fourmy/contracts";
import { NotFound } from "../routes/helpers.js";

/**
 * ZNT bâtiments (#222, claudedocs/conception_znt_batiments.md §4 et §6.1) :
 * bâtiments et lieux sensibles autour des parcelles. Cache de la BD TOPO
 * rechargé par le worker (30 jours) ou à la demande, saisies et corrections
 * de l'exploitant, qui survivent au rechargement.
 */

const rows = async <T>(tx: Tx, q: SQL) => (await tx.execute(q)) as unknown as T[];

/** Marge autour des parcelles : la plus grande ZNT réglable (50 m) et un peu plus. */
export const RECEPTOR_MARGIN_M = 60;

async function audit(tx: Tx, farmId: string, ctx: DomainCtx, entityId: string, action: string, diff: unknown) {
  await tx.execute(sql`
    INSERT INTO audit_log (id, farm_id, actor, origin, entity, entity_id, action, diff, at)
    VALUES (${ctx.newId()}, ${farmId}, ${ctx.actor}, ${ctx.origin}, 'znt_receptor', ${entityId}, ${action}, ${JSON.stringify(diff)}::jsonb, ${ctx.now}::timestamptz)`);
}

/**
 * Îlots de parcelles (parcelles à moins de ~500 m les unes des autres), chacun
 * élargi de la marge : une ferme aux parcelles dispersées sur des dizaines de
 * kilomètres ne charge que les bâtiments autour de ses parcelles.
 */
async function parcelIslands(tx: Tx): Promise<Bounds[]> {
  const list = await rows<{ west: number; south: number; east: number; north: number }>(
    tx,
    sql`SELECT ST_XMin(e) AS west, ST_YMin(e) AS south, ST_XMax(e) AS east, ST_YMax(e) AS north
        FROM (SELECT ST_Extent(shape)::geometry AS e
              FROM (SELECT v.shape, ST_ClusterDBSCAN(v.shape, eps := 0.005, minpoints := 1) OVER () AS cid
                    FROM land_parcel_versions v JOIN land_parcels lp ON lp.id = v.land_parcel_id) c
              GROUP BY cid) x`,
  );
  return list.map((b) => expand(b, RECEPTOR_MARGIN_M));
}

/** Recharge les bâtiments IGN autour des parcelles ; une erreur est notée, l'ancien jeu reste en place. */
export async function syncFarmReceptors(db: Database, farmId: string, fetchImpl: typeof fetch = fetch): Promise<{ items: number; error: string | null }> {
  const islands = await withFarm(db, farmId, parcelIslands);
  if (!islands.length) return { items: 0, error: "Aucune parcelle : rien à charger." };
  const all = {
    west: Math.min(...islands.map((b) => b.west)),
    south: Math.min(...islands.map((b) => b.south)),
    east: Math.max(...islands.map((b) => b.east)),
    north: Math.max(...islands.map((b) => b.north)),
  };
  const box = sql`ST_MakeEnvelope(${all.west}, ${all.south}, ${all.east}, ${all.north}, 4326)`;
  const byId = new Map<string, IgnReceptor>();
  try {
    for (const b of islands) for (const r of await fetchReceptors(b, fetchImpl)) byId.set(r.id, r);
  } catch (e) {
    const error = e instanceof Error ? e.message : String(e);
    await withFarm(db, farmId, (tx) =>
      tx.execute(sql`
        INSERT INTO znt_syncs (farm_id, bounds, items, synced_at, last_error) VALUES (${farmId}, ${box}, 0, now(), ${error})
        ON CONFLICT (farm_id) DO UPDATE SET last_error = excluded.last_error`),
    );
    return { items: 0, error };
  }
  const items = [...byId.values()];
  await withFarm(db, farmId, async (tx) => {
    await tx.execute(sql`DELETE FROM znt_receptors WHERE farm_id = ${farmId} AND source <> 'manual'`);
    // Par paquets : une ferme en bourg compte vite quelques milliers de bâtiments.
    for (let i = 0; i < items.length; i += 500) {
      const batch = items.slice(i, i + 500).map((r) => ({ id: r.id, source: r.source, category: r.category, ignUsage: r.ignUsage, name: r.name, geometry: r.geometry }));
      await tx.execute(sql`
        INSERT INTO znt_receptors (id, farm_id, source, category, ign_usage, name, geom)
        SELECT r->>'id', ${farmId}, r->>'source', r->>'category', r->>'ignUsage', r->>'name',
               ST_Force2D(ST_SetSRID(ST_GeomFromGeoJSON(r->'geometry'), 4326))
        FROM jsonb_array_elements(${JSON.stringify(batch)}::jsonb) r
        ON CONFLICT (farm_id, id) DO NOTHING`);
    }
    await tx.execute(sql`
      INSERT INTO znt_syncs (farm_id, bounds, items, synced_at, last_error) VALUES (${farmId}, ${box}, ${items.length}, now(), NULL)
      ON CONFLICT (farm_id) DO UPDATE SET bounds = excluded.bounds, items = excluded.items, synced_at = now(), last_error = NULL`);
  });
  return { items: items.length, error: null };
}

type ReceptorRow = {
  id: string;
  source: "ign_building" | "ign_activity" | "manual";
  category: ReceptorCategory;
  override: ReceptorCategory | null;
  overridden: boolean;
  ign_usage: string | null;
  name: string | null;
  note: string | null;
  geometry: unknown;
};

/**
 * Récepteurs de la ferme en GeoJSON, corrections appliquées. Les bâtiments
 * IGN « Autre » sans correction sont laissés de côté : ils ne portent pas de
 * ZNT et chargeraient la carte (ils restent reclassables par `includeOther`).
 */
export async function farmReceptors(db: Database, farmId: string, opts: { includeOther?: boolean } = {}): Promise<ZntReceptors> {
  return withFarm(db, farmId, async (tx) => {
    const list = await rows<ReceptorRow>(
      tx,
      sql`SELECT r.id, r.source, r.category, o.category AS override, o.ign_id IS NOT NULL AS overridden,
                 r.ign_usage, r.name, o.note, ST_AsGeoJSON(r.geom, 7)::json AS geometry
          FROM znt_receptors r
          LEFT JOIN znt_receptor_overrides o ON o.farm_id = r.farm_id AND o.ign_id = r.id AND r.source <> 'manual'
          WHERE ${opts.includeOther ? sql`true` : sql`(r.category <> 'other' OR o.ign_id IS NOT NULL)`}
          ORDER BY r.source, r.id`,
    );
    const [sync] = await rows<{ synced_at: string; items: number; last_error: string | null }>(
      tx,
      sql`SELECT to_char(synced_at AT TIME ZONE 'UTC', 'YYYY-MM-DD"T"HH24:MI:SS"Z"') AS synced_at, items, last_error FROM znt_syncs`,
    );
    return {
      type: "FeatureCollection" as const,
      features: list.map((r) => ({
        type: "Feature" as const,
        geometry: r.geometry,
        properties: {
          id: r.id,
          source: r.source,
          category: r.overridden ? (r.override ?? r.category) : r.category,
          ignCategory: r.overridden && r.override !== r.category ? r.category : null,
          ignored: r.overridden && r.override === null,
          ignUsage: r.ign_usage,
          name: r.name,
          note: r.note,
        },
      })),
      sync: sync ? { syncedAt: sync.synced_at, items: sync.items, lastError: sync.last_error } : null,
    };
  });
}

/** Saisie d'un lieu sensible (école absente de l'IGN, maison neuve…). */
export async function addReceptor(db: Database, farmId: string, ctx: DomainCtx, body: ZntReceptorWrite): Promise<{ id: string }> {
  return withFarm(db, farmId, async (tx) => {
    const id = ctx.newId();
    await tx.execute(sql`
      INSERT INTO znt_receptors (id, farm_id, source, category, name, geom, created_by)
      VALUES (${id}, ${farmId}, 'manual', ${body.category}, ${body.name ?? null},
              ST_SetSRID(ST_GeomFromGeoJSON(${JSON.stringify(body.geometry)}), 4326), ${ctx.actor})`);
    await audit(tx, farmId, ctx, id, "created", body);
    return { id };
  });
}

/** Retire une saisie ; un objet IGN ne se supprime pas, il s'ignore (correction). */
export async function deleteReceptor(db: Database, farmId: string, ctx: DomainCtx, id: string): Promise<void> {
  await withFarm(db, farmId, async (tx) => {
    const gone = await rows<{ category: string; name: string | null }>(
      tx,
      sql`DELETE FROM znt_receptors WHERE id = ${id} AND source = 'manual' RETURNING category, name`,
    );
    if (!gone.length) throw new NotFound(`Lieu saisi ${id} introuvable.`);
    await audit(tx, farmId, ctx, id, "deleted", gone[0]);
  });
}

/** Reclasse ou ignore un objet IGN ; la correction survit au rechargement. */
export async function putOverride(db: Database, farmId: string, ctx: DomainCtx, ignId: string, body: ZntOverrideWrite): Promise<void> {
  await withFarm(db, farmId, async (tx) => {
    const [r] = await rows<{ category: string }>(tx, sql`SELECT category FROM znt_receptors WHERE id = ${ignId} AND source <> 'manual'`);
    if (!r) throw new NotFound(`Bâtiment IGN ${ignId} introuvable.`);
    await tx.execute(sql`
      INSERT INTO znt_receptor_overrides (farm_id, ign_id, category, note, updated_by, updated_at)
      VALUES (${farmId}, ${ignId}, ${body.category}, ${body.note ?? null}, ${ctx.actor}, ${ctx.now}::timestamptz)
      ON CONFLICT (farm_id, ign_id) DO UPDATE SET category = excluded.category, note = excluded.note,
        updated_by = excluded.updated_by, updated_at = excluded.updated_at`);
    // Un identifiant IGN n'est pas un uuid : la correction est journalisée sous la ferme.
    await audit(tx, farmId, ctx, farmId, "overridden", { ignId, from: r.category, to: body.category, note: body.note ?? null });
  });
}

/** Revient au classement IGN. */
export async function deleteOverride(db: Database, farmId: string, ctx: DomainCtx, ignId: string): Promise<void> {
  await withFarm(db, farmId, async (tx) => {
    const gone = await rows<{ category: string | null }>(tx, sql`DELETE FROM znt_receptor_overrides WHERE ign_id = ${ignId} RETURNING category`);
    if (!gone.length) throw new NotFound(`Aucune correction pour ${ignId}.`);
    await audit(tx, farmId, ctx, farmId, "override_removed", { ignId, ...gone[0] });
  });
}

// ---------------------------------------------------------------------------
// Réglage de la ferme (GET/PUT /settings/znt)
// ---------------------------------------------------------------------------

/** Réglage ZNT complet de la ferme (défauts du domaine pour ce qui n'est pas réglé). */
export async function zntSettingsTx(tx: Tx): Promise<{ settings: FarmZntSettings; isDefault: boolean }> {
  const [s] = await rows<{ znt: Partial<FarmZntSettings> | null }>(tx, sql`SELECT znt FROM farm_settings`);
  const stored = s?.znt ?? {};
  return { settings: zntSettingsOf(stored), isDefault: Object.keys(stored).length === 0 };
}

export async function getZntSettings(db: Database, farmId: string): Promise<FarmZntSettingsResponse> {
  return withFarm(db, farmId, async (tx) => ({ ...(await zntSettingsTx(tx)), rulesVersion: ZNT_RULES_VERSION }));
}

/** Enregistre le réglage ; null : retour aux valeurs par défaut. */
export async function putZntSettings(db: Database, farmId: string, ctx: DomainCtx, body: FarmZntSettingsDto | null): Promise<FarmZntSettingsResponse> {
  return withFarm(db, farmId, async (tx) => {
    const before = await zntSettingsTx(tx);
    await tx.execute(sql`
      INSERT INTO farm_settings (farm_id, znt) VALUES (${farmId}, ${JSON.stringify(body ?? {})}::jsonb)
      ON CONFLICT (farm_id) DO UPDATE SET znt = excluded.znt, updated_at = now()`);
    await tx.execute(sql`
      INSERT INTO audit_log (id, farm_id, actor, origin, entity, entity_id, action, diff, at)
      VALUES (${ctx.newId()}, ${farmId}, ${ctx.actor}, ${ctx.origin}, 'farm_settings', ${farmId}, 'update_znt',
              ${JSON.stringify({ before: before.isDefault ? null : before.settings, after: body })}::jsonb, ${ctx.now}::timestamptz)`);
    return { ...(await zntSettingsTx(tx)), rulesVersion: ZNT_RULES_VERSION };
  });
}

// ---------------------------------------------------------------------------
// Contexte du contrôle phyto (checkCompliance)
// ---------------------------------------------------------------------------

export type NearReceptor = { category: ZntCategory; distanceM: number; label: string | null };

/**
 * Zone traitée d'une cible à la date : zone de travail, sinon la parcelle.
 * Même règle que la ZNT eau (`parcelContext`).
 */
export function treatedZoneSql(target: { id: string; workingZone?: unknown }, at: string): SQL {
  const zone = target.workingZone ? JSON.stringify(target.workingZone) : null;
  return zone
    ? sql`ST_SetSRID(ST_GeomFromGeoJSON(${zone}), 4326)`
    : sql`(SELECT shape FROM land_parcel_versions WHERE land_parcel_id = ${target.id} AND valid @> ${at}::timestamptz LIMIT 1)`;
}

/**
 * Récepteurs d'une ferme à la date, corrections appliquées, en une sous-requête :
 * objets IGN (sauf ignorés et sauf ceux recouverts à plus de 50 % par un
 * bâtiment de la ferme, qui les remplace, D4), saisies, et bâtiments de la
 * ferme dont l'usage porte une ZNT (habitation, élevage).
 */
export function receptorsAtSql(at: string): SQL {
  return sql`(
    SELECT coalesce(o.category, r.category) AS category, coalesce(r.name, r.ign_usage) AS label, r.geom
    FROM znt_receptors r
    LEFT JOIN znt_receptor_overrides o ON o.farm_id = r.farm_id AND o.ign_id = r.id AND r.source <> 'manual'
    WHERE NOT (o.ign_id IS NOT NULL AND o.category IS NULL)
      AND NOT (r.source = 'ign_building' AND EXISTS (
        SELECT 1 FROM place_versions pv JOIN places p ON p.id = pv.place_id
        WHERE pv.kind = 'building' AND pv.footprint IS NOT NULL AND pv.valid @> ${at}::timestamptz
          AND pv.footprint && r.geom
          AND ST_Area(ST_Intersection(pv.footprint, r.geom)::geography) > 0.5 * ST_Area(r.geom::geography)))
    UNION ALL
    SELECT CASE pv.usage WHEN 'dwelling' THEN 'farm_dwelling' ELSE 'livestock' END, p.name, pv.footprint
    FROM places p JOIN place_versions pv ON pv.place_id = p.id
    WHERE pv.usage IN ('dwelling', 'livestock') AND pv.footprint IS NOT NULL AND pv.valid @> ${at}::timestamptz
  )`;
}

/** Bâtiment le plus proche de la zone traitée, par catégorie, à moins de 60 m. */
export async function nearestReceptors(tx: Tx, target: { id: string; workingZone?: unknown }, at: string): Promise<NearReceptor[]> {
  return rows<NearReceptor>(
    tx,
    sql`WITH z AS (SELECT ${treatedZoneSql(target, at)} AS g)
        SELECT DISTINCT ON (c.category) c.category, c.label, ST_Distance(c.geom::geography, z.g::geography)::float8 AS "distanceM"
        FROM ${receptorsAtSql(at)} c, z
        WHERE z.g IS NOT NULL
          -- Préfiltre sur l'index (≈ 100 m), puis distance exacte en géographie.
          AND c.geom && ST_Expand(z.g, 0.0013)
          AND ST_DWithin(c.geom::geography, z.g::geography, ${RECEPTOR_MARGIN_M})
        ORDER BY c.category, ST_Distance(c.geom::geography, z.g::geography)`,
  );
}

type ToolRef = { equipmentId: string };
export type ZntCheckBody = {
  targets: readonly { id: string; kind: string; workingZone?: unknown }[];
  inputs: readonly { equipmentId?: string }[];
  tools?: readonly ToolRef[];
  staffing?: string;
  crews?: readonly { tools: readonly ToolRef[] }[];
};

/**
 * Ce que le contrôle phyto doit savoir pour la ZNT bâtiments : réglage de la
 * ferme, bâtiments chargés ou non, récepteurs proches de chaque parcelle,
 * réduction de dérive du pulvérisateur de chaque produit.
 */
export async function zntCheckContext(tx: Tx, body: ZntCheckBody, at: string) {
  const { settings } = await zntSettingsTx(tx);
  const [s] = await rows<{ loaded: boolean }>(tx, sql`SELECT EXISTS (SELECT 1 FROM znt_syncs WHERE last_error IS NULL OR items > 0) AS loaded`);
  const receptors = new Map<string, NearReceptor[]>();
  for (const t of body.targets.filter((t) => t.kind === "land_parcel")) receptors.set(t.id, await nearestReceptors(tx, t, at));
  // Pulvérisateurs : celui du produit, sinon les matériels de l'intervention.
  const toolIds = [...(body.tools ?? []), ...(body.staffing === "crews" ? (body.crews ?? []).flatMap((c) => c.tools) : [])].map((t) => t.equipmentId);
  const ids = [...new Set([...toolIds, ...body.inputs.map((i) => i.equipmentId).filter((x): x is string => !!x)])];
  const equipment = ids.length
    ? await rows<{ id: string; kind: string; template: string | null; drift: number | null }>(
        tx,
        sql`SELECT id, kind, avatar->>'template' AS template, (spraying->>'driftReductionPct')::int AS drift
            FROM equipments WHERE id = ANY(${`{${ids.join(",")}}`}::uuid[])`,
      )
    : [];
  const byId = new Map(equipment.map((e) => [e.id, e]));
  const sprayerTools = toolIds.map((id) => byId.get(id)).filter((e) => e && isSprayer({ kind: e.kind, avatarTemplate: e.template }));
  /** Réduction de dérive retenue : la plus faible des pulvérisateurs en cause (aucune si l'un n'en a pas). */
  const driftFor = (input: { equipmentId?: string }): number | null => {
    const list = input.equipmentId ? [byId.get(input.equipmentId)].filter(Boolean) : sprayerTools;
    if (!list.length || list.some((e) => !e!.drift)) return null;
    return Math.min(...list.map((e) => e!.drift!));
  };
  return {
    settings,
    loaded: s?.loaded ?? false,
    receptors,
    driftFor,
    highCrop: (lineage: string[] | null, activityId: string | null) => isHighCrop(lineage, activityId ? settings.highCropActivities[activityId] : undefined),
  };
}

// ---------------------------------------------------------------------------
// Bandes de ZNT et zone travaillée réduite (lot ZB3, conception §6.2)
// ---------------------------------------------------------------------------

type ZntWidth = { category: ZntCategory; distanceM: number };

/** La réduction coupe un peu au-delà de la ZNT : la zone gardée repasse le contrôle (tolérance ZNT_TOLERANCE_M). */
const CUT_MARGIN_M = 0.2;

/** Distances par catégorie en table SQL (VALUES), pour joindre aux récepteurs. */
function widthsSql(widths: ZntWidth[]): SQL {
  return sql`(VALUES ${sql.join(widths.map((w) => sql`(${w.category}::text, ${w.distanceM}::float8)`), sql`, `)}) AS d(category, distance_m)`;
}

/**
 * Bande bâtiments d'une zone (géométrie SQL) : la partie de la zone à moins
 * de sa ZNT d'un bâtiment, et les bâtiments en cause (GeoJSON).
 */
export async function buildingsBand(tx: Tx, zone: SQL, at: string, widths: ZntWidth[]): Promise<{ band: unknown; receptors: { type: "FeatureCollection"; features: unknown[] } }> {
  const useful = widths.filter((w) => w.distanceM > 0);
  if (!useful.length) return { band: null, receptors: { type: "FeatureCollection", features: [] } };
  const [r] = await rows<{ band: unknown; receptors: { category: string; label: string | null; distance_m: number; geometry: unknown }[] | null }>(
    tx,
    sql`WITH u AS (SELECT ${zone} AS g),
             c AS (SELECT r.category, r.label, r.geom, d.distance_m
                   FROM ${receptorsAtSql(at)} r JOIN ${widthsSql(useful)} USING (category), u
                   WHERE u.g IS NOT NULL AND r.geom && ST_Expand(u.g, 0.0013)
                     AND ST_DWithin(r.geom::geography, u.g::geography, d.distance_m - ${ZNT_TOLERANCE_M}::float8)),
             b AS (SELECT ST_Union(ST_Buffer(c.geom::geography, c.distance_m)::geometry) AS g FROM c)
        SELECT (SELECT ST_AsGeoJSON(x.g, 7)::json
                FROM u, b, LATERAL (SELECT ST_CollectionExtract(ST_Intersection(u.g, b.g), 3) AS g) x
                WHERE b.g IS NOT NULL AND NOT ST_IsEmpty(x.g)) AS band,
               (SELECT json_agg(json_build_object('category', c.category, 'label', c.label, 'distance_m', c.distance_m, 'geometry', ST_AsGeoJSON(c.geom, 7)::json)) FROM c) AS receptors`,
  );
  return {
    band: r?.band ?? null,
    receptors: {
      type: "FeatureCollection",
      features: (r?.receptors ?? []).map(({ geometry, distance_m, ...p }) => ({ type: "Feature", geometry, properties: { ...p, zntM: distance_m } })),
    },
  };
}

export interface ZntReduceTarget {
  id: string;
  kind: string;
  workingZone?: unknown;
}

/**
 * Zone travaillée réduite de chaque parcelle : zone (de travail, sinon la
 * parcelle à la date) moins la bande d'eau (hors fossés) et les bandes des
 * bâtiments. Les miettes de moins de 1 m² sont retirées ; `zone` est null
 * quand rien n'est retiré.
 */
export async function reduceZonesTx(tx: Tx, targets: readonly ZntReduceTarget[], at: string, waterM: number | null, widths: ZntWidth[]) {
  const useful = widths.filter((w) => w.distanceM > 0);
  const out: { parcelId: string; zone: unknown; areaM2: number; removedM2: number; fromM2: number }[] = [];
  for (const t of targets.filter((t) => t.kind === "land_parcel")) {
    const [r] = await rows<{ zone: unknown; area: number | null; from_area: number | null }>(
      tx,
      sql`WITH z AS (SELECT ST_MakeValid(${treatedZoneSql(t, at)}) AS g),
               bands AS (
                 SELECT ST_Buffer(w.geom::geography, ${waterM ?? 0}::float8 + ${CUT_MARGIN_M}::float8)::geometry AS g
                 FROM water_items w, z
                 WHERE ${waterM ?? 0}::float8 > 0 AND NOT w.ditch AND w.geom && ST_Expand(z.g, 0.002)
                   AND ST_DWithin(w.geom::geography, z.g::geography, ${waterM ?? 0}::float8)
                 ${
                   useful.length
                     ? sql`UNION ALL
                 SELECT ST_Buffer(r.geom::geography, d.distance_m + ${CUT_MARGIN_M}::float8)::geometry
                 FROM ${receptorsAtSql(at)} r JOIN ${widthsSql(useful)} USING (category), z
                 WHERE r.geom && ST_Expand(z.g, 0.0013) AND ST_DWithin(r.geom::geography, z.g::geography, d.distance_m)`
                     : sql``
                 }),
               cut AS (SELECT CASE WHEN (SELECT count(*) FROM bands) = 0 THEN NULL
                                   ELSE ST_CollectionExtract(ST_Difference(z.g, (SELECT ST_Union(g) FROM bands)), 3) END AS g FROM z),
               kept AS (SELECT ST_Multi(ST_Union(d.geom)) AS g
                        FROM cut, LATERAL ST_Dump(cut.g) d
                        WHERE ST_Area(d.geom::geography) >= 1)
          SELECT CASE WHEN cut.g IS NULL THEN NULL ELSE ST_AsGeoJSON(coalesce(kept.g, 'MULTIPOLYGON EMPTY'::geometry), 7)::json END AS zone,
                 CASE WHEN cut.g IS NULL THEN NULL ELSE coalesce(ST_Area(kept.g::geography), 0) END AS area,
                 (SELECT ST_Area(g::geography) FROM z) AS from_area
          FROM cut, kept`,
    );
    const fromM2 = Math.round(r?.from_area ?? 0);
    const areaM2 = r?.zone ? Math.round(r.area ?? 0) : fromM2;
    // Rien de retiré (moins de 1 m²) : la zone d'origine reste.
    const removed = fromM2 - areaM2;
    out.push({ parcelId: t.id, zone: removed >= 1 ? r!.zone : null, areaM2: removed >= 1 ? areaM2 : fromM2, removedM2: Math.max(0, removed >= 1 ? removed : 0), fromM2 });
  }
  return out;
}

export async function reduceZones(db: Database, farmId: string, body: { at: string; targets: ZntReduceTarget[]; zntWaterM: number | null; receptorZnt: ZntWidth[] }) {
  return withFarm(db, farmId, async (tx) => ({ targets: await reduceZonesTx(tx, body.targets, body.at, body.zntWaterM, body.receptorZnt) }));
}

/** Union des zones traitées d'une saisie (zones de travail, sinon parcelles à la date). */
export function targetsUnionSql(targets: readonly ZntReduceTarget[], at: string): SQL | null {
  const parcels = targets.filter((t) => t.kind === "land_parcel");
  if (!parcels.length) return null;
  return sql`(SELECT ST_Union(g) FROM unnest(ARRAY[${sql.join(parcels.map((t) => treatedZoneSql(t, at)), sql`, `)}]::geometry[]) AS g)`;
}

/** Bande bâtiments d'une saisie en cours (carte du formulaire). */
/** Riverains montrés sur la carte de saisie (retour de recette du 16/12). */
export const NEARBY_CATEGORIES = ["dwelling", "farm_dwelling", "vulnerable"] as const;

/**
 * Habitations et lieux vulnérables à moins de `withinM` mètres des cibles
 * d'une saisie, avec leur distance arrondie au mètre : la carte les montre
 * qu'ils soient ou non dans la ZNT.
 */
export async function draftNearbyReceptors(db: Database, farmId: string, targets: readonly ZntReduceTarget[], at: string, withinM: number) {
  const zone = targetsUnionSql(targets, at);
  const empty = { type: "FeatureCollection" as const, features: [] as unknown[] };
  if (!zone) return empty;
  const found = await withFarm(db, farmId, (tx) =>
    rows<{ category: string; label: string | null; distance_m: number; geometry: unknown }>(
      tx,
      sql`WITH u AS (SELECT ${zone} AS g)
          SELECT r.category, r.label, round(ST_Distance(r.geom::geography, u.g::geography))::int AS distance_m, ST_AsGeoJSON(r.geom, 7)::json AS geometry
          FROM ${receptorsAtSql(at)} r, u
          WHERE u.g IS NOT NULL AND r.category IN (${sql.join(NEARBY_CATEGORIES.map((c) => sql`${c}`), sql`, `)})
            AND r.geom && ST_Expand(u.g, ${withinM / 50_000}::float8)
            AND ST_DWithin(r.geom::geography, u.g::geography, ${withinM}::float8)
          ORDER BY 3
          LIMIT 300`,
    ),
  );
  return { type: "FeatureCollection" as const, features: found.map(({ geometry, distance_m, ...p }) => ({ type: "Feature", geometry, properties: { ...p, distanceM: distance_m } })) };
}

export async function draftBuildingsBand(db: Database, farmId: string, targets: readonly ZntReduceTarget[], at: string, widths: ZntWidth[]) {
  const zone = targetsUnionSql(targets, at);
  if (!zone) return null;
  return withFarm(db, farmId, (tx) => buildingsBand(tx, zone, at, widths));
}
