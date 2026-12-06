import { z } from "zod";
import { isoDate, isoDateTime, uuid } from "./primitives.js";

/**
 * Chai et réception de vendange (lot VI9, claudedocs/conception_vigne.md
 * §2.6, §2.7, §5.3).
 */

// ---------------------------------------------------------------------------
// Indicateurs d'analyse (§2.7) : liste fermée, avec leur unité et une plage
// plausible. Hors plage : avertissement, jamais de refus.
// ---------------------------------------------------------------------------

type NumberIndicator = {
  kind: "number";
  label: string;
  unit: string | null;
  min: number;
  max: number;
};
type Indicator =
  | NumberIndicator
  | { kind: "health"; label: string; unit: null }
  | { kind: "text"; label: string; unit: null };

export const ANALYSIS_INDICATORS = {
  potential_abv: {
    kind: "number",
    label: "TAV probable",
    unit: "% vol",
    min: 3,
    max: 20,
  },
  abv: { kind: "number", label: "TAV", unit: "% vol", min: 0, max: 90 },
  density: { kind: "number", label: "Densité", unit: null, min: 0.9, max: 1.2 },
  temperature_c: {
    kind: "number",
    label: "Température",
    unit: "°C",
    min: -5,
    max: 45,
  },
  ph: { kind: "number", label: "pH", unit: null, min: 2.5, max: 4.5 },
  total_acidity: {
    kind: "number",
    label: "Acidité totale",
    unit: "g H₂SO₄/l",
    min: 1,
    max: 20,
  },
  volatile_acidity: {
    kind: "number",
    label: "Acidité volatile",
    unit: "meq/l",
    min: 0,
    max: 30,
  },
  malic_acid: {
    kind: "number",
    label: "Acide malique",
    unit: "g/l",
    min: 0,
    max: 15,
  },
  sugar: { kind: "number", label: "Sucres", unit: "g/l", min: 0, max: 350 },
  yan: {
    kind: "number",
    label: "Azote assimilable",
    unit: "mg/l",
    min: 0,
    max: 600,
  },
  so2_free: {
    kind: "number",
    label: "SO₂ libre",
    unit: "mg/l",
    min: 0,
    max: 100,
  },
  so2_total: {
    kind: "number",
    label: "SO₂ total",
    unit: "mg/l",
    min: 0,
    max: 400,
  },
  berry_weight: {
    kind: "number",
    label: "Poids de 100 baies",
    unit: "g",
    min: 50,
    max: 400,
  },
  /** Comptage des pieds au vignoble (R-INT-6, CG-6), sur un contrôle de maturité. */
  missing_plants: {
    kind: "number",
    label: "Pieds morts ou manquants",
    unit: "%",
    min: 0,
    max: 100,
  },
  health_status: { kind: "health", label: "État sanitaire", unit: null },
  tasting: { kind: "text", label: "Dégustation", unit: null },
} as const satisfies Record<string, Indicator>;
export type AnalysisIndicator = keyof typeof ANALYSIS_INDICATORS;
export const analysisIndicator = z.enum(
  Object.keys(ANALYSIS_INDICATORS) as [
    AnalysisIndicator,
    ...AnalysisIndicator[],
  ],
);
export const HEALTH_STATUS_LABELS = {
  healthy: "Sain",
  minor: "Atteinte légère",
  major: "Atteinte forte",
} as const;

/** Valeurs d'une analyse : nombre, état sanitaire ou texte selon l'indicateur. */
export const analysisValues = z
  .record(z.string(), z.union([z.number(), z.string().max(500)]))
  .superRefine((values, ctx) => {
    for (const [key, v] of Object.entries(values)) {
      const def = (ANALYSIS_INDICATORS as Record<string, Indicator>)[key];
      if (!def)
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `Indicateur inconnu : ${key}`,
        });
      else if (
        def.kind === "number" &&
        (typeof v !== "number" || !Number.isFinite(v))
      )
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `${def.label} : un nombre.`,
        });
      else if (
        def.kind === "health" &&
        !(typeof v === "string" && v in HEALTH_STATUS_LABELS)
      )
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `${def.label} : healthy, minor ou major.`,
        });
      else if (def.kind === "text" && typeof v !== "string")
        ctx.addIssue({
          code: "custom",
          path: [key],
          message: `${def.label} : un texte.`,
        });
    }
  });
export type AnalysisValues = Partial<
  Record<AnalysisIndicator, number | string>
>;

/** Valeurs hors de leur plage plausible : avertissements (sans refus). */
export function analysisWarnings(
  values: Record<string, number | string>,
): string[] {
  const out: string[] = [];
  for (const [key, v] of Object.entries(values)) {
    const def = (ANALYSIS_INDICATORS as Record<string, Indicator>)[key];
    if (
      def?.kind === "number" &&
      typeof v === "number" &&
      (v < def.min || v > def.max)
    ) {
      out.push(
        `${def.label} de ${v.toLocaleString("fr-FR")}${def.unit ? ` ${def.unit}` : ""} : hors de la plage habituelle (${def.min} à ${def.max}).`,
      );
    }
  }
  return out;
}

export const cellarAnalysisKind = z.enum([
  "maturity",
  "harvest",
  "must",
  "fermentation",
  "wine",
  "spirit",
]);
export type CellarAnalysisKind = z.infer<typeof cellarAnalysisKind>;
export const CELLAR_ANALYSIS_KIND_LABELS: Record<CellarAnalysisKind, string> = {
  maturity: "Maturité",
  harvest: "Vendange",
  must: "Moût",
  fermentation: "Fermentation",
  wine: "Vin",
  spirit: "Eau-de-vie",
};

/** Saisie d'une analyse ou d'un relevé (POST /cellar/analyses). */
export const cellarAnalysisWrite = z
  .object({
    kind: cellarAnalysisKind,
    sampledAt: isoDateTime,
    containerId: uuid.nullable().optional(),
    interventionId: uuid.nullable().optional(),
    /** Contrôle de maturité au vignoble (R-INT-6). */
    landParcelId: uuid.nullable().optional(),
    values: analysisValues.refine((v) => Object.keys(v).length > 0, {
      message: "Au moins une valeur.",
    }),
    lab: z.string().trim().max(120).nullable().optional(),
  })
  .refine((a) => a.kind !== "maturity" || !!a.landParcelId, {
    message: "Un contrôle de maturité porte sur une parcelle.",
    path: ["landParcelId"],
  });
export type CellarAnalysisWrite = z.infer<typeof cellarAnalysisWrite>;

export const cellarAnalysis = z.object({
  id: uuid,
  kind: cellarAnalysisKind,
  sampledAt: isoDateTime,
  containerId: uuid.nullable(),
  interventionId: uuid.nullable(),
  landParcelId: uuid.nullable(),
  values: z.record(z.string(), z.union([z.number(), z.string()])),
  lab: z.string().nullable(),
  createdAt: isoDateTime,
});
export type CellarAnalysis = z.infer<typeof cellarAnalysis>;

// ---------------------------------------------------------------------------
// Réception de vendange (§5.3, R-REC-1 à 6)
// ---------------------------------------------------------------------------

/** Procédures de vendange qui peuvent porter un ticket de réception. */
export const HARVEST_RECEPTION_PROCEDURES = [
  "manual_vine_harvest",
  "mecanical_vine_harvest",
] as const;
export const isHarvestReception = (procedure: string) =>
  (HARVEST_RECEPTION_PROCEDURES as readonly string[]).includes(procedure);

export const harvestDestination = z.object({
  containerId: uuid,
  volumeHl: z.number().positive().max(100_000),
});

/**
 * Ticket saisi. Poids et/ou volume (V8) : l'un manquant est estimé par le
 * taux kg/hl. Les origines sont les cibles de l'intervention (part `share`,
 * proposée au prorata des surfaces) ; les destinations, les cuves et leur
 * volume. L'analyse exige le TAV probable (R-REC-4).
 */
export const harvestReceptionWrite = z
  .object({
    /** Numéro du ticket ; par défaut « R<année>-<n° d'ordre> ». */
    ticketNo: z.string().trim().min(1).max(30).optional(),
    receivedAt: isoDateTime,
    massKg: z.number().positive().max(10_000_000).optional(),
    volumeHl: z.number().positive().max(100_000).optional(),
    /** Taux retenu (kg de raisin par hl) ; par défaut le réglage de la ferme. */
    rateKgPerHl: z.number().positive().max(1000).optional(),
    harvestMode: z.enum(["manual", "mechanical"]).optional(),
    transport: z
      .object({
        vehicle: z.string().trim().max(60).optional(),
        durationMin: z.number().int().min(0).max(1440).optional(),
        dock: z.string().trim().max(30).optional(),
      })
      .optional(),
    lastLoad: z.boolean().optional(),
    /** Article de vendange des lots créés ; par défaut l'article « Vendange » de la ferme. */
    articleId: uuid.optional(),
    destinations: z.array(harvestDestination).max(20).default([]),
    /** Pressoir (matériel) : programme et heure de début. */
    press: z
      .object({
        equipmentId: uuid,
        program: z.string().trim().max(60).optional(),
        startedAt: isoDateTime.optional(),
      })
      .optional(),
    analysis: analysisValues.refine(
      (v) => typeof v.potential_abv === "number",
      { message: "Le TAV probable est obligatoire.", path: ["potential_abv"] },
    ),
    notes: z.string().trim().max(2000).optional(),
  })
  .refine(
    (r) =>
      r.massKg !== undefined ||
      r.volumeHl !== undefined ||
      r.destinations.length > 0,
    { message: "Poids ou volume : au moins l'un des deux.", path: ["massKg"] },
  );
export type HarvestReceptionWrite = z.input<typeof harvestReceptionWrite>;

/** Origine d'un lot de vendange : plantation (ou parcelle sans plantation) et sa part. */
export const harvestOrigin = z.object({
  landParcelId: uuid,
  plantingId: uuid.nullable(),
  share: z.number().min(0).max(1),
});
export type HarvestOrigin = z.infer<typeof harvestOrigin>;

/** Ticket tel qu'enregistré : quantités complétées, origines et lots. */
export const harvestReception = z.object({
  ticketNo: z.string(),
  receivedAt: isoDateTime,
  massKg: z.number().nullable(),
  volumeHl: z.number().nullable(),
  /** Grandeur calculée par le taux (null : les deux mesurées, ou une seule sans taux). */
  estimated: z.enum(["mass", "volume"]).nullable(),
  rateKgPerHl: z.number().nullable(),
  harvestMode: z.enum(["manual", "mechanical"]),
  transport: z
    .object({
      vehicle: z.string().optional(),
      durationMin: z.number().optional(),
      dock: z.string().optional(),
    })
    .nullable(),
  lastLoad: z.boolean(),
  articleId: uuid.nullable(),
  origins: z.array(harvestOrigin),
  destinations: z.array(harvestDestination.extend({ lotId: uuid.nullable() })),
  press: z
    .object({
      equipmentId: uuid,
      program: z.string().optional(),
      startedAt: z.string().optional(),
    })
    .nullable(),
  analysis: z.record(z.string(), z.union([z.number(), z.string()])),
  notes: z.string().nullable(),
});
export type HarvestReception = z.infer<typeof harvestReception>;

/** Ligne du registre de réception (GET /harvest-receptions). */
export const harvestReceptionRow = harvestReception.extend({
  interventionId: uuid,
  procedure: z.string(),
  status: z.string(),
  parcels: z.array(
    z.object({ landParcelId: uuid, name: z.string(), share: z.number() }),
  ),
  varieties: z.array(z.string()),
  containers: z.array(
    z.object({ containerId: uuid, name: z.string(), volumeHl: z.number() }),
  ),
});
export type HarvestReceptionRow = z.infer<typeof harvestReceptionRow>;

/** Récapitulatif de vendange (R-REC-7, CG-8) : une ligne par parcelle, cépage, produit et cru. */
export const harvestSummaryRow = z.object({
  landParcelId: uuid,
  parcelName: z.string(),
  variety: z.string().nullable(),
  product: z.string().nullable(),
  cru: z.string().nullable(),
  /** Surface en production des plantations vendangées (ha) ; null sans plantation connue. */
  areaHa: z.number().nullable(),
  massKg: z.number(),
  /** Part de la masse estimée par le taux. */
  massEstimatedKg: z.number(),
  volumeHl: z.number(),
  volumeEstimatedHl: z.number(),
  /** Volume ramené à 10 % vol : volume × TAV probable / 10. */
  hl10: z.number().nullable(),
  /** Hectolitres d'alcool pur : volume × TAV probable / 100. */
  hlPureAlcohol: z.number().nullable(),
  yieldHl10PerHa: z.number().nullable(),
});
export type HarvestSummaryRow = z.infer<typeof harvestSummaryRow>;

export const harvestSummary = z.object({
  campaign: z.number().int(),
  rows: z.array(harvestSummaryRow),
  /** Par cru (CG-8 : rendement calculé par cru) ; maximum de la campagne et dépassement. */
  byCru: z.array(
    z.object({
      cru: z.string().nullable(),
      areaHa: z.number(),
      hl10: z.number().nullable(),
      yieldHl10PerHa: z.number().nullable(),
      maxHlPerHa: z.number().nullable(),
      /** Butoir absolu du cahier des charges (160 hl/ha à 10 % vol). */
      ceilingHlPerHa: z.number(),
      level: z.enum(["ok", "warning"]),
      message: z.string().nullable(),
    }),
  ),
  totals: z.object({
    receptions: z.number().int(),
    massKg: z.number(),
    volumeHl: z.number(),
    hl10: z.number().nullable(),
    hlPureAlcohol: z.number().nullable(),
  }),
});
export type HarvestSummary = z.infer<typeof harvestSummary>;

// ---------------------------------------------------------------------------
// Opérations de chai (lot VI10, §3.4 et §5.4) : vinification
// ---------------------------------------------------------------------------

/** Opération du domaine par procédure de la forme `cellar`. */
export const CELLAR_OPERATIONS = {
  grape_pressing: "press",
  must_settling: "transfer",
  fermentation: "ferment",
  partial_wine_transfer: "transfer",
  complete_wine_transfer: "transfer",
  wine_blending: "transfer",
  enological_addition: "addition",
  cellar_inventory: "inventory",
  bulk_delivery: "delivery",
  // Eaux-de-vie et distillation (lot VI11).
  spirit_casking: "transfer",
  spirit_reduction: "reduce",
  first_heating: "distill",
  second_heating: "distill",
} as const satisfies Record<string, string>;
export type CellarOperationKind =
  (typeof CELLAR_OPERATIONS)[keyof typeof CELLAR_OPERATIONS];
export const cellarOperationOf = (
  procedure: string,
): CellarOperationKind | null =>
  (CELLAR_OPERATIONS as Record<string, CellarOperationKind>)[procedure] ?? null;

/**
 * Contenant source : un volume prélevé (l), ou tout son contenu sans volume.
 * À la distillation, le TAV de la charge (`abv`) donne son alcool pur quand
 * celui du contenu n'est pas connu (vin sorti de fermentation).
 */
export const cellarSource = z.object({
  containerId: uuid,
  volumeL: z.number().positive().max(10_000_000).optional(),
  abv: z.number().min(0).max(100).optional(),
});
export const cellarDestination = z.object({
  containerId: uuid,
  volumeL: z.number().positive().max(10_000_000),
});
/** Inventaire : volume mesuré (l) et, au besoin, TAV mesuré. */
export const cellarMeasure = z.object({
  containerId: uuid,
  volumeL: z.number().min(0).max(10_000_000),
  abv: z.number().min(0).max(100).optional(),
});

// ---------------------------------------------------------------------------
// Distillation (lot VI11, §3.4, §5.4, R-DIS-1)
// ---------------------------------------------------------------------------

/** Fractions d'une chauffe. */
export const distillationFractionKind = z.enum([
  "brouillis",
  "heads",
  "hearts",
  "seconds",
  "tails",
]);
export type DistillationFractionKind = z.infer<
  typeof distillationFractionKind
>;
export const DISTILLATION_FRACTION_LABELS: Record<
  DistillationFractionKind,
  string
> = {
  brouillis: "Brouillis",
  heads: "Têtes",
  hearts: "Cœur (eau-de-vie)",
  seconds: "Secondes",
  tails: "Queues",
};
/** Fractions admises par chauffe : la première donne le brouillis, la bonne chauffe le cœur. */
export const FRACTIONS_BY_HEATING: Record<
  string,
  readonly DistillationFractionKind[]
> = {
  first_heating: ["brouillis", "heads", "tails"],
  second_heating: ["heads", "hearts", "seconds", "tails"],
};
/** Stade du lot créé par une fraction gardée en contenant. */
export const FRACTION_STAGE: Record<
  DistillationFractionKind,
  "brouillis" | "spirit" | "fraction"
> = {
  brouillis: "brouillis",
  hearts: "spirit",
  heads: "fraction",
  seconds: "fraction",
  tails: "fraction",
};

/**
 * Fraction d'une chauffe : volume (l) et TAV mesurés, donc son alcool pur.
 * Gardée dans un contenant (cuve de brouillis, fût, cuve de secondes à
 * recycler), elle y devient un lot enfant ; sans contenant, elle est écartée.
 */
export const distillationFraction = z.object({
  kind: distillationFractionKind,
  volumeL: z.number().positive().max(10_000_000),
  abv: z.number().min(0).max(100),
  containerId: uuid.nullable().optional(),
});
export type DistillationFraction = z.infer<typeof distillationFraction>;

/**
 * Opération saisie (bloc `cellar` d'une intervention de chai). Les pertes
 * (lies, bourbes, évaporation) valent par défaut la différence entre le
 * volume prélevé et celui des destinations ; saisies, elles doivent s'y
 * accorder à 0,5 % près.
 */
export const cellarOperationWrite = z.object({
  /** Instant de l'opération ; par défaut la fin de l'intervention. */
  at: isoDateTime.optional(),
  sources: z.array(cellarSource).max(20).default([]),
  destinations: z.array(cellarDestination).max(20).default([]),
  lossL: z.number().min(0).max(10_000_000).optional(),
  /** Pressurage : masse de marc (kg), pour mémoire. */
  pomaceKg: z.number().min(0).max(10_000_000).optional(),
  measured: z.array(cellarMeasure).max(50).default([]),
  /** Contenants traités sans mouvement de volume (fermentation, ajout) ; contenants réduits. */
  containers: z.array(uuid).max(50).default([]),
  analysis: analysisValues.optional(),
  /** Chauffe : fractions sorties de l'alambic. */
  fractions: z.array(distillationFraction).max(20).default([]),
  /** Réduction : eau ajoutée (l), ou TAV visé (l'eau s'en déduit). */
  waterL: z.number().positive().max(10_000_000).optional(),
  targetAbv: z.number().positive().max(100).optional(),
});
export type CellarOperationWrite = z.input<typeof cellarOperationWrite>;

/** Opération enregistrée : volumes résolus, lots créés (pressurage), lots passés en vin (fermentation). */
export const cellarOperation = z.object({
  at: isoDateTime.nullable(),
  sources: z.array(
    cellarSource.extend({ volumeL: z.number().nullable().optional() }),
  ),
  destinations: z.array(
    cellarDestination.extend({ lotId: uuid.nullable().optional() }),
  ),
  lossL: z.number().nullable(),
  pomaceKg: z.number().nullable().optional(),
  measured: z.array(cellarMeasure),
  containers: z.array(uuid),
  analysis: z
    .record(z.string(), z.union([z.number(), z.string()]))
    .nullable()
    .optional(),
  /** Lots passés du stade moût au stade vin. */
  fermentedLotIds: z.array(uuid).optional(),
  /** Chauffe : fractions et lots créés. */
  fractions: z
    .array(distillationFraction.extend({ lotId: uuid.nullable().optional() }))
    .optional(),
  /** Réduction : eau ajoutée (l), résolue à la réalisation, et TAV visé. */
  waterL: z.number().nullable().optional(),
  targetAbv: z.number().nullable().optional(),
  /** Chauffe réalisée : charge et alcool pur entré, alcool pur sorti (litres). */
  balance: z
    .object({
      chargeL: z.number(),
      chargePureAlcoholL: z.number(),
      outputPureAlcoholL: z.number(),
    })
    .nullable()
    .optional(),
});
export type CellarOperation = z.infer<typeof cellarOperation>;

// ---------------------------------------------------------------------------
// Eaux-de-vie : stock en alcool pur, compte d'âge, bilan de distillation (VI11)
// ---------------------------------------------------------------------------

/** Compte d'âge : -1 pour le compte 00, puis 0, 1, 2… */
export const ageAccountLabel = (account: number): string =>
  account < 0 ? "00" : String(account);

/** Compte d'âge imposé à un lot : sa valeur à une date, qui avance ensuite chaque année. */
export const ageAccountOverride = z.object({
  account: z.number().int().min(-1).max(100),
  asOf: isoDate,
});
export type AgeAccountOverride = z.infer<typeof ageAccountOverride>;
/** PATCH /lots/:id/age-account : null rend le calcul par millésime. */
export const ageAccountOverrideWrite = z.object({
  override: ageAccountOverride.nullable(),
});

export const spiritStockGroupBy = z.enum(["age_account", "container", "place"]);
export type SpiritStockGroupBy = z.infer<typeof spiritStockGroupBy>;

/** Ligne du stock d'eau-de-vie (GET /cellar/stock). */
export const spiritStockRow = z.object({
  key: z.string(),
  label: z.string(),
  volumeL: z.number(),
  pureAlcoholL: z.number(),
  /** Hectolitres d'alcool pur. */
  hlPureAlcohol: z.number(),
  abv: z.number().nullable(),
  /** Compte d'âge du groupe (le plus jeune) ; null sans millésime connu. */
  ageAccount: z.number().nullable(),
  containers: z.number().int(),
});
export type SpiritStockRow = z.infer<typeof spiritStockRow>;
export const spiritStock = z.object({
  at: isoDateTime,
  groupBy: spiritStockGroupBy,
  rows: z.array(spiritStockRow),
  totals: z.object({
    volumeL: z.number(),
    pureAlcoholL: z.number(),
    hlPureAlcohol: z.number(),
  }),
  /** Eau-de-vie dont l'alcool pur n'est pas connu (litres), comptée à part. */
  unknownAlcoholL: z.number(),
});
export type SpiritStock = z.infer<typeof spiritStock>;

/** Chauffe d'une campagne de distillation (GET /cellar/distillation). */
export const distillationHeating = z.object({
  interventionId: uuid,
  procedure: z.string(),
  at: isoDateTime,
  stillIds: z.array(uuid),
  stillNames: z.array(z.string()),
  chargeL: z.number(),
  chargePureAlcoholL: z.number(),
  outputPureAlcoholL: z.number(),
  fractions: z.array(
    z.object({
      kind: distillationFractionKind,
      volumeL: z.number(),
      abv: z.number(),
      pureAlcoholL: z.number(),
      containerId: uuid.nullable(),
    }),
  ),
  /** Après la date limite de la campagne (CG-12). */
  late: z.boolean(),
});
export type DistillationHeating = z.infer<typeof distillationHeating>;

export const distillationBalance = z.object({
  /** Première chauffe : charge (vin, recyclages compris). */
  firstHeating: z.object({
    heatings: z.number().int(),
    chargeL: z.number(),
    chargePureAlcoholL: z.number(),
    brouillisL: z.number(),
    brouillisPureAlcoholL: z.number(),
  }),
  secondHeating: z.object({
    heatings: z.number().int(),
    chargeL: z.number(),
    chargePureAlcoholL: z.number(),
    heartsL: z.number(),
    heartsPureAlcoholL: z.number(),
  }),
  /** Alcool pur des têtes, secondes et queues (toutes chauffes). */
  byproductPureAlcoholL: z.number(),
  /** Eau-de-vie (cœur) / alcool pur des premières chauffes ; null sans première chauffe. */
  yield: z.number().nullable(),
});
export type DistillationBalance = z.infer<typeof distillationBalance>;

export const distillationCampaign = z.object({
  /** Millésime distillé : campagne du 1er août au 31 juillet suivant. */
  campaign: z.number().int(),
  from: z.string(),
  to: z.string(),
  /** Date limite de distillation (CG-12) ; null sans appellation. */
  deadline: z.string().nullable(),
  heatings: z.array(distillationHeating),
  balance: distillationBalance,
  byStill: z.array(
    z.object({
      stillId: z.string().nullable(),
      name: z.string(),
      heatings: z.number().int(),
      chargeL: z.number(),
      outputPureAlcoholL: z.number(),
    }),
  ),
});
export type DistillationCampaign = z.infer<typeof distillationCampaign>;

/** Composition d'un contenu, remontée jusqu'aux lots de vendange (GET /containers/:id/composition). */
export const compositionPart = z.object({
  key: z.string(),
  label: z.string(),
  share: z.number(),
  volumeL: z.number(),
});
export type CompositionPart = z.infer<typeof compositionPart>;
export const containerComposition = z.object({
  containerId: uuid,
  at: isoDateTime,
  volumeL: z.number(),
  byVariety: z.array(compositionPart),
  byCru: z.array(compositionPart),
  byVintage: z.array(compositionPart),
  byParcel: z.array(compositionPart),
  /** Part dont l'origine viticole n'est pas connue (achat, reprise, lot sans origine). */
  unknownShare: z.number(),
});
export type ContainerComposition = z.infer<typeof containerComposition>;
