import { z } from "zod";
import { isoDateTime, uuid } from "./primitives.js";
import {
  interventionTarget,
  interventionInput,
  interventionOutput,
  interventionTool,
  interventionDoer,
  workPeriod,
  staffing,
  interventionCrew,
  vineBlock,
} from "./entities/interventions.js";
import { treatmentPurpose } from "./procedures.js";
import { harvestReceptionWrite } from "./cellar.js";

/**
 * Protocole de synchronisation mobile (ADR-13), au format WatermelonDB :
 * `pull` renvoie les changements depuis `lastPulledAt` ; `push` applique les
 * interventions saisies hors-ligne, idempotentes par identifiant client
 * (UUID v7). Enregistrements **plats** (snake_case), proches du schéma local
 * de zero-mobile ; instants en millisecondes (WatermelonDB).
 */

/** Collections synchronisées (pull) ; seules les interventions et les relevés remontent (push). */
export const syncCollection = z.enum([
  "land_parcels",
  "articles",
  "equipments",
  "people",
  "places",
  "containers",
  "interventions",
  "meter_readings",
  "vine_plantings",
]);
export type SyncCollection = z.infer<typeof syncCollection>;

/**
 * Collections tirées seulement à la demande (`?collections=vine_plantings`,
 * lot VI13) : une version mobile qui ne connaît pas la table ne la reçoit
 * pas (WatermelonDB refuse une table inconnue).
 */
export const SYNC_OPT_IN_COLLECTIONS = ["vine_plantings"] as const satisfies readonly SyncCollection[];
export type SyncOptInCollection = (typeof SYNC_OPT_IN_COLLECTIONS)[number];

/** Jeu de changements WatermelonDB pour une collection. */
const changeSet = z.object({
  created: z.array(z.record(z.string(), z.unknown())),
  updated: z.array(z.record(z.string(), z.unknown())),
  deleted: z.array(z.string()),
});
export type ChangeSet = z.infer<typeof changeSet>;

export const syncChanges = z.partialRecord(syncCollection, changeSet);
export type SyncChanges = z.infer<typeof syncChanges>;

// --- Enregistrements tirés (pull) -------------------------------------------

/** Parcelle (version courante), prête pour la carte mobile. */
export const syncLandParcel = z.object({
  id: uuid,
  name: z.string(),
  geometry_geojson: z.string(),
  /** Tracé SVG (PostGIS ST_AsSVG), pour l'aperçu dans le détail. */
  shape_svg: z.string(),
  area_hectares: z.number(),
  valid_from: z.number(),
  valid_to: z.number().nullable(),
  updated_at_server: z.number(),
});

export const syncArticle = z.object({
  id: uuid,
  name: z.string(),
  kind: z.string(),
  unit: z.string(),
  amm: z.string().nullable(),
  /**
   * Semence (lot SE5) : grains par dose et PMG de la fiche, pour proposer les
   * unités de semis (grains/m², kg/ha, doses/ha). Absent : saisie dans l'unité de l'article.
   */
  seed: z
    .object({ grains_per_dose: z.number().nullable(), tgw_g: z.number().nullable(), tgw_origin: z.string().nullable(), species: z.string().nullable(), is_mixture: z.boolean() })
    .nullable()
    .optional(),
  updated_at_server: z.number(),
});

export const syncEquipment = z.object({
  id: uuid,
  name: z.string(),
  kind: z.string(),
  state: z.string().nullable(),
  brand: z.string().nullable(),
  model: z.string().nullable(),
  /** `hours` : compteur d'heures ; null : pas de compteur. */
  meter_unit: z.string().nullable(),
  updated_at_server: z.number(),
});

/** Relevé de compteur (365 derniers jours au premier pull). */
export const syncMeterReading = z.object({
  id: uuid,
  equipment_id: uuid,
  read_at: z.number(),
  value: z.number(),
  origin: z.string(),
  correction: z.string().nullable(),
  updated_at_server: z.number(),
});

export const syncPerson = z.object({
  id: uuid,
  name: z.string(),
  /** Rôle libre retiré (lot P5) : toujours null, gardé pour le schéma mobile v5. */
  role: z.string().nullable(),
  first_name: z.string().nullable(),
  last_name: z.string().nullable(),
  /** Photo : GET /farms/:farm/people/:id/photo?v=<photo_hash>. Jamais de coordonnées dans la synchro. */
  photo_hash: z.string().nullable(),
  certiphyto_status: z.enum(["none", "valid", "expiring", "expired"]),
  active: z.boolean(),
  /** Compte rattaché : le mobile propose la personne de l'utilisateur connecté. */
  user_id: uuid.nullable(),
  updated_at_server: z.number(),
});

/** Lieu (bâtiment, stockage) : destination possible d'une récolte. */
export const syncPlace = z.object({ id: uuid, name: z.string(), updated_at_server: z.number() });

/** Contenant en service (cuve, fût…) : destination possible d'une vendange. */
export const syncContainer = z.object({
  id: uuid,
  name: z.string(),
  place_id: uuid.nullable(),
  capacity_l: z.number().nullable(),
  /** Nature (lot VI13) : `tank`, `vat`, `cask`, `barrel`, `silo` ; null sans version en service. */
  kind: z.string().nullable(),
  updated_at_server: z.number(),
});

/**
 * Plantation de vigne en place (lot VI13), pour choisir les rangs travaillés
 * (`plantingIds` d'une cible) et proposer les parts d'une vendange. Tirée
 * seulement à la demande (`SYNC_OPT_IN_COLLECTIONS`). Une plantation arrachée,
 * ou qui n'est plus rattachée à une parcelle, arrive dans `deleted`.
 */
export const syncVinePlanting = z.object({
  id: uuid,
  land_parcel_id: uuid,
  variety_label: z.string(),
  color: z.string().nullable(),
  area_m2: z.number(),
  /** AAAA-MM-JJ ; null : date inconnue. */
  planted_on: z.string().nullable(),
  density_per_ha: z.number().nullable(),
  first_production_campaign: z.number().nullable(),
  product_label: z.string().nullable(),
  cru: z.string().nullable(),
  updated_at_server: z.number(),
});

export const syncInterventionPulled = z.object({
  id: uuid,
  procedure: z.string(),
  status: z.enum(["planned", "done", "cancelled"]),
  started_at: z.number().nullable(),
  stopped_at: z.number().nullable(),
  origin: z.string(),
  client_id: z.string().nullable(),
  /**
   * Corps structuré sérialisé : périodes, cibles, intrants, sorties, matériels,
   * personnes, motifs ; vigne (lot VI13) : options, yeux par pied, ticket de réception.
   */
  body_json: z.string(),
  updated_at_server: z.number(),
});

export const syncPullQuery = z.object({
  lastPulledAt: isoDateTime.optional(),
  /** Collections à la demande, séparées par des virgules (`vine_plantings`). */
  collections: z.string().optional(),
});

export const syncPullResponse = z.object({
  changes: syncChanges,
  /** Instant du serveur au début du pull : prochain `lastPulledAt`. */
  timestamp: isoDateTime,
});
export type SyncPullResponse = z.infer<typeof syncPullResponse>;

// --- Enregistrements poussés (push) -----------------------------------------

/** Intervention saisie sur le mobile. `id` = UUID client, clé d'idempotence. */
export const syncInterventionPushed = z.object({
  id: uuid,
  procedure: z.string().min(1),
  status: z.enum(["planned", "done"]),
  periods: z.array(workPeriod).default([]),
  targets: z.array(interventionTarget).default([]),
  inputs: z.array(interventionInput).default([]),
  outputs: z.array(interventionOutput).default([]),
  tools: z.array(interventionTool).default([]),
  doers: z.array(interventionDoer).default([]),
  purposes: z.array(treatmentPurpose).default([]),
  notes: z.string().max(2000).optional(),
  /**
   * Attelages (FR-ATT-8), facultatifs : sans eux, le mode est libre. Une
   * version mobile qui ne les connaît pas ne peut pas modifier une
   * intervention en mode attelage (refus dans `failed`).
   */
  staffing: staffing.optional(),
  crews: z.array(interventionCrew).optional(),
  /** Vigne (lot VI13) : options de la procédure (mode de taille, zone désherbée…). */
  options: z.array(z.string().max(40)).max(20).optional(),
  /** Vigne : yeux francs laissés par pied à la taille (CG-4). */
  vine: vineBlock.optional(),
  /**
   * Vendange (lot VI13) : ticket de réception saisi hors ligne. Les lots de
   * vendange naissent à la synchro, une seule fois (re-push sans effet).
   */
  reception: harvestReceptionWrite.optional(),
});
export type SyncInterventionPushed = z.infer<typeof syncInterventionPushed>;

/** Relevé saisi sur le mobile. `id` = UUID client, clé d'idempotence. */
export const syncMeterReadingPushed = z.object({
  id: uuid,
  equipment_id: uuid,
  /** Instant en millisecondes (WatermelonDB) ou ISO-8601. */
  read_at: z.union([z.number(), isoDateTime]),
  value: z.number().min(0),
  correction: z.enum(["fix", "replacement"]).nullable().optional(),
  correction_reason: z.string().max(500).nullable().optional(),
  note: z.string().max(500).nullable().optional(),
});

export const syncPushRequest = z.object({
  changes: z.object({
    interventions: z.object({
      created: z.array(z.record(z.string(), z.unknown())).default([]),
      updated: z.array(z.record(z.string(), z.unknown())).default([]),
      deleted: z.array(z.string()).default([]),
    }),
    /** Relevés saisis hors ligne (création seulement, idempotents par `id`). */
    meter_readings: z
      .object({
        created: z.array(z.record(z.string(), z.unknown())).default([]),
        updated: z.array(z.record(z.string(), z.unknown())).default([]),
        deleted: z.array(z.string()).default([]),
      })
      .optional(),
  }),
  lastPulledAt: isoDateTime,
});
export type SyncPushRequest = z.infer<typeof syncPushRequest>;

/**
 * Résultat par intervention (zero-mobile tient un état de synchro par
 * intervention) : appliquées (ou déjà présentes), échouées avec motif.
 */
export const syncPushResult = z.object({
  applied: z.array(z.object({ id: uuid, outcome: z.enum(["created", "completed", "unchanged"]) })),
  failed: z.array(z.object({ id: z.string(), error: z.string() })),
});
export type SyncPushResult = z.infer<typeof syncPushResult>;
