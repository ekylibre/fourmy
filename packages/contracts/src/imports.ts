import { z } from "zod";
import { uuid } from "./primitives.js";
import { capFilingDiff } from "./cap.js";

/**
 * Imports de fichiers (claudedocs/conception_import_onboarding.md §7) :
 * suivi d'un import, aperçu de l'analyse, décisions de l'utilisateur.
 * La reprise Ekylibre partage le suivi (`source` = `ekylibre:<base>`).
 */

export const importFormat = z.enum(["daplos", "geofolia", "telepac", "cvi"]);
export type ImportFormat = z.infer<typeof importFormat>;

export const IMPORT_FORMAT_LABELS: Record<ImportFormat, string> = {
  daplos: "EDI DAPLOS",
  geofolia: "Geofolia (export JSON)",
  telepac: "TelePAC (dossier PAC XML)",
  cvi: "CVI (fiche de compte des Douanes, CSV)",
};

/**
 * analyzed → running → completed | failed ; analyzed → discarded ;
 * completed → reverting → reverted. La reprise Ekylibre : running → completed | failed.
 */
export const importRunStatus = z.enum(["analyzed", "running", "completed", "failed", "discarded", "reverting", "reverted"]);
export type ImportRunStatus = z.infer<typeof importRunStatus>;

export const importWarning = z.object({
  level: z.enum(["info", "warning", "blocking"]),
  message: z.string(),
  ref: z.string().optional(),
});
export type ImportWarning = z.infer<typeof importWarning>;

const identity = z.object({
  siret: z.string().nullable(),
  pacage: z.string().nullable(),
  name: z.string().nullable(),
  email: z.string().nullable(),
  address: z
    .object({
      line1: z.string().optional(),
      line2: z.string().optional(),
      postalCode: z.string().optional(),
      city: z.string().optional(),
      country: z.string().optional(),
    })
    .nullable(),
  /** Numéro CVI (casier viticole), lu dans un CVI. */
  cvi: z.string().nullable().optional(),
});

const action = z.enum(["create", "link", "skip"]);

/**
 * Rapprochement avec la ferme (lot IM2) : ce que l'écriture créera, reliera
 * ou laissera de côté. Recalculé à l'écriture (la ferme a pu changer).
 */
export const importReconciliation = z.object({
  parcels: z.object({ create: z.number().int(), link: z.number().int(), skip: z.number().int() }),
  productions: z.object({ create: z.number().int(), link: z.number().int() }),
  /** Cultures des campagnes passées (N-1…N-5) : productions déclarées, sans intervention. */
  history: z.object({ create: z.number().int(), link: z.number().int() }),
  /** Couverts d'interculture (CINE, CIE…) : couverts de la parcelle, pas des productions. */
  covers: z.object({ create: z.number().int(), link: z.number().int(), skip: z.number().int() }),
  /** Îlots et parcelles PAC (TelePAC) ; écarts de surface de plus de 5 % avec la parcelle reliée. */
  capRefs: z.object({
    islets: z.number().int(),
    parcels: z.number().int(),
    areaGaps: z.array(z.object({ name: z.string(), gapPct: z.number() })),
  }),
  /** Dossier telepac déposé alors qu'un brouillon de la campagne existe : écart, le brouillon sera archivé (lot PA7). */
  capDiff: z.object({ year: z.number().int(), diff: capFilingDiff }).nullable().optional(),
  /** Éléments du paysage déclarés (SNA, ZDH). */
  landscape: z.object({
    create: z.number().int(),
    link: z.number().int(),
    byKind: z.array(z.object({ kind: z.string(), count: z.number().int() })),
  }),
  campaigns: z.array(z.number().int()),
  activities: z.array(
    z.object({
      key: z.string(),
      name: z.string(),
      action,
      reference: z.string().nullable(),
      referenceLabel: z.string().nullable(),
      /** Comment la référence a été trouvée : code combiné AgroEDI, code d'espèce, libellé. */
      via: z.enum(["agroedi_crop", "agroedi_species", "cap_code", "label", "existing", "decision"]).nullable(),
      productions: z.number().int(),
    }),
  ),
  articles: z.array(
    z.object({
      key: z.string(),
      name: z.string(),
      kind: z.string(),
      unit: z.string(),
      action,
      /** Article de la ferme relié, ou produit E-Phy reconnu. */
      match: z.string().nullable(),
      via: z.enum(["link", "amm", "name", "decision"]).nullable(),
    }),
  ),
  people: z.array(z.object({ key: z.string(), name: z.string(), action })),
  interventions: z.object({
    create: z.number().int(),
    alreadyImported: z.number().int(),
    skipped: z.array(z.object({ label: z.string(), on: z.string(), reason: z.string() })),
    byProcedure: z.array(z.object({ procedure: z.string(), done: z.number().int(), planned: z.number().int() })),
  }),
  /** CVI (lot VI4) : rattachement des parcelles cadastrales, plantations, activités. */
  vine: z.lazy(() => vineReconciliation).nullable().optional(),
});
export type ImportReconciliation = z.infer<typeof importReconciliation>;

/** Rattachement d'une parcelle cadastrale (claudedocs/conception_vigne.md §3.3). */
export const vineMatchStatus = z.enum(["sure", "ambiguous", "orphan", "unknown"]);
/** Ce que l'import fera : rattacher, créer la parcelle (forme cadastrale), ou plantations sans parcelle. */
export const vineParcelAction = z.enum(["attach", "create", "detach"]);

export const vineReconciliation = z.object({
  /** Parcelles cadastrales du CVI. */
  parcels: z.array(
    z.object({
      idu: z.string(),
      cadastralRef: z.string(),
      label: z.string(),
      locality: z.string().nullable(),
      status: vineMatchStatus,
      action: vineParcelAction,
      /** Parcelle de la ferme (rattachement), ou nom de la parcelle à créer. */
      landParcelId: uuid.nullable(),
      name: z.string().nullable(),
      candidates: z.array(z.object({ landParcelId: uuid, name: z.string(), coverage: z.number() })),
      plantings: z.number().int(),
      areas: z.object({ cviM2: z.number(), cadastralM2: z.number().nullable(), contenanceCviM2: z.number().nullable() }),
    }),
  ),
  counts: z.object({
    sure: z.number().int(),
    ambiguous: z.number().int(),
    orphan: z.number().int(),
    unknown: z.number().int(),
  }),
  /** Parcelles de la ferme : surface plantée au CVI rattachée, surface de la parcelle, écart. */
  landParcels: z.array(z.object({ landParcelId: uuid, name: z.string(), cviM2: z.number(), parcelM2: z.number(), gapPct: z.number() })),
  /** Parcelles de la ferme en vigne cette campagne sans plantation du CVI. */
  vineWithoutCvi: z.array(z.object({ landParcelId: uuid, name: z.string(), areaM2: z.number() })),
  plantings: z.object({
    create: z.number().int(),
    update: z.number().int(),
    unchanged: z.number().int(),
    /** Plantations de la ferme absentes du CVI : arrachées seulement si l'utilisateur donne une date. */
    missing: z.array(z.object({ key: z.string(), label: z.string(), areaM2: z.number(), grubOn: z.string().nullable() })),
  }),
  /** Activités viticoles par groupe de produit (Q10) et productions à créer. */
  activities: z.array(z.object({ group: z.string(), name: z.string(), action: z.enum(["create", "link"]), productions: z.number().int() })),
  campaign: z.number().int(),
});
export type VineReconciliation = z.infer<typeof vineReconciliation>;

/**
 * Carte du rapprochement d'un CVI (lot VI5) : formes cadastrales des
 * parcelles du CVI (statut et action en propriétés) et parcelles actuelles
 * de la ferme, en GeoJSON WGS 84.
 */
const geoFeature = <P extends z.ZodTypeAny>(properties: P) =>
  z.object({ type: z.literal("Feature"), geometry: z.object({ type: z.string(), coordinates: z.array(z.unknown()) }), properties });
export const vineMapView = z.object({
  cadastral: z.array(geoFeature(z.object({ idu: z.string(), label: z.string(), status: vineMatchStatus, action: vineParcelAction, landParcelId: uuid.nullable() }))),
  parcels: z.array(geoFeature(z.object({ id: uuid, name: z.string() }))),
});
export type VineMapView = z.infer<typeof vineMapView>;

/**
 * Aperçu d'un fichier analysé : ce que le fichier contient (comptes,
 * opérations) et les avertissements. `reconciliation` (création ou lien des
 * parcelles, activités proposées, articles rapprochés…) arrive avec le
 * rapprochement (lot IM2) ; `null` tant que le format n'est pas lu.
 */
export const importPreview = z.object({
  format: importFormat,
  fileName: z.string(),
  /** Le format a un lecteur : sans lui, le fichier est reconnu mais pas lu. */
  readable: z.boolean(),
  producedBy: z.string().nullable(),
  exportedAt: z.string().nullable(),
  campaigns: z.array(z.number().int()),
  farm: z.object({
    /** Identité lue dans le fichier. */
    identity,
    /** SIRET du fichier = SIRET de la ferme ; null si l'un des deux manque. */
    siretMatches: z.boolean().nullable(),
  }),
  counts: z.object({
    /** Parcelles (terres) et productions (cultures, dont secondaires). */
    parcels: z.number().int(),
    productions: z.number().int(),
    areaHa: z.number(),
    history: z.number().int(),
    articles: z.number().int(),
    people: z.number().int(),
    workUnits: z.number().int(),
    capIslets: z.number().int(),
    capParcels: z.number().int(),
    landscape: z.number().int(),
    /** Plantations de vigne (CVI) et leur surface. */
    vinePlantings: z.number().int().default(0),
    vineAreaHa: z.number().default(0),
  }),
  /** Opérations par code AEE et procédure Fourmy proposée. */
  operations: z.array(
    z.object({
      code: z.string().nullable(),
      label: z.string(),
      procedure: z.string(),
      done: z.number().int(),
      planned: z.number().int(),
    }),
  ),
  notImported: z.array(z.object({ kind: z.string(), label: z.string(), count: z.number().int() })),
  warnings: z.array(importWarning),
  reconciliation: importReconciliation.nullable(),
});
export type ImportPreview = z.infer<typeof importPreview>;

/**
 * Décisions de l'utilisateur, indexées par clés source (elles survivent au
 * recalcul du rapprochement). Les sections s'étoffent avec les lots IM2 à IM4.
 */
export const importDecisions = z
  .object({
    /** « Ce fichier concerne bien ma ferme » malgré un SIRET différent. */
    confirmSiret: z.boolean().optional(),
    /** Cultures → activités : nom choisi, référence Lexicon, fusion avec une autre clé. */
    activities: z
      .record(z.string(), z.object({ name: z.string().trim().min(1).max(120).optional(), reference: z.string().max(80).nullable().optional(), mergeInto: z.string().optional() }))
      .optional(),
    /** Articles : article existant, ou création (avec son unité). */
    articles: z
      .record(z.string(), z.object({ articleId: uuid.optional(), create: z.boolean().optional(), unit: z.string().max(40).optional() }))
      .optional(),
    /** Personnes : personne existante, création ou rien. */
    people: z.record(z.string(), z.object({ personId: uuid.optional(), create: z.boolean().optional(), skip: z.boolean().optional() })).optional(),
    /** CVI (lot VI4) : « ce fichier concerne bien ma ferme » malgré un numéro CVI différent. */
    confirmCvi: z.boolean().optional(),
    /** CVI : rattachement choisi par parcelle cadastrale (IDU), dates d'arrachage, activités par groupe de produit. */
    vine: z
      .object({
        parcels: z.record(z.string(), z.object({ action: vineParcelAction, landParcelId: uuid.optional(), name: z.string().trim().min(1).max(120).optional() })).optional(),
        grub: z.record(z.string(), z.string().regex(/^\d{4}-\d{2}-\d{2}$/)).optional(),
        activities: z.record(z.string(), z.object({ activityId: uuid.optional(), name: z.string().trim().min(1).max(120).optional() })).optional(),
      })
      .strict()
      .optional(),
  })
  .strict();
export type ImportDecisions = z.infer<typeof importDecisions>;

export const importFileView = z.object({
  name: z.string(),
  size: z.number().int(),
  sha256: z.string(),
  uploadedAt: z.string(),
  expiresAt: z.string(),
});

export const importRunView = z.object({
  id: uuid,
  /** `file:<format>` pour un fichier, `ekylibre:<base>` pour une reprise. */
  source: z.string(),
  format: importFormat.nullable(),
  status: importRunStatus,
  startedAt: z.string(),
  finishedAt: z.string().nullable(),
  file: importFileView.nullable(),
  preview: importPreview.nullable(),
  decisions: importDecisions,
  report: z.unknown().nullable(),
});
export type ImportRunView = z.infer<typeof importRunView>;
