import type {
  Snapshot,
  InterventionHistoryEntry,
  LandParcelVersion,
  LandParcelAt,
  PlaceVersion,
  PlaceAt,
  ContainerVersion,
  ContainerAt,
  Equipment,
  Production,
  ContainerContents,
  DistillationCampaign,
  AppellationCompliance,
  SpiritStock,
  TrackCoverage,
} from "@fourmy/contracts";
import { PROCEDURES, SHAPE_LABELS, TREATMENT_PURPOSE_LABELS, copernicusAttribution } from "@fourmy/contracts";
import type { CropModelAt, CropModelDay, ParcelCropSeries, ParcelCropState, ParcelIndexSeries, ParcelIndicesAt, Vegetation3dAt, VegetationIndex } from "@fourmy/contracts";
import type { Activity, Article, Intervention, PersonCard, PersonSheet, PhytoRegisterEntry, ProcedureCatalogue, StockLevel } from "@fourmy/contracts";

/**
 * Jeu de données de démonstration — anonymisé, inspiré d'une petite ferme
 * viticole (un bâtiment, deux cuves) + une parcelle de grandes cultures.
 * Sert aux mocks MSW et aux écrans avant l'API réelle. Les fixtures issues
 * des vrais exports (agent B) remplaceront ceci dans `fixtures/`.
 */

export const DEMO_FARM_ID = "00000000-0000-7000-8000-000000000001";
const now = "2026-06-15T10:00:00.000Z";

export const demoLandParcels: LandParcelVersion[] = [
  {
    id: "00000000-0000-7000-8000-0000000000a1",
    landParcelId: "00000000-0000-7000-8000-0000000000a0",
    shape: {
      type: "MultiPolygon",
      coordinates: [[[[0.52, 44.84], [0.521, 44.84], [0.521, 44.841], [0.52, 44.841], [0.52, 44.84]]]],
    },
    areaM2: 12500,
    pacIslet: "12",
    viti: { variety: "Merlot", rowSpacingM: 2, plantSpacingM: 1, densityPerHa: 5000 },
    valid: { lower: "2020-01-01T00:00:00.000Z", upper: null },
  },
  {
    id: "00000000-0000-7000-8000-0000000000b1",
    landParcelId: "00000000-0000-7000-8000-0000000000b0",
    shape: {
      type: "MultiPolygon",
      coordinates: [[[[0.53, 44.85], [0.533, 44.85], [0.533, 44.853], [0.53, 44.853], [0.53, 44.85]]]],
    },
    areaM2: 48000,
    pacIslet: "07",
    valid: { lower: "2020-01-01T00:00:00.000Z", upper: null },
  },
];

export const demoProductions: Production[] = [
  {
    id: "00000000-0000-7000-8000-0000000000c1",
    farmId: DEMO_FARM_ID,
    campaignId: "00000000-0000-7000-8000-0000000000d1",
    landParcelId: "00000000-0000-7000-8000-0000000000a0",
    nature: "vine",
    species: "Vitis vinifera",
    activityId: "00000000-0000-7000-8000-0000000000f1",
    createdAt: now,
    updatedAt: now,
  },
];

/** Activité de la parcelle de démonstration (lot C). */
export const demoActivities: Activity[] = [
  {
    id: "00000000-0000-7000-8000-0000000000f1",
    name: "Vignes AOP",
    family: "vine_farming",
    reference: "vine",
    referenceLabel: "Vigne",
    cultivation: "vitis",
    cultivationLabel: "Vigne",
    color: null,
    suspended: false,
    crop: { code: "27001", label: "Vigne", oepp: "VITVI", proposed: true },
    cap: { code: "VRC", proposed: true },
    pictureUrl: null,
    parcelIds: ["00000000-0000-7000-8000-0000000000a0"],
    areaM2: 12_000,
  },
];

export const demoPlaces: PlaceVersion[] = [
  {
    id: "00000000-0000-7000-8000-0000000000e1",
    placeId: "00000000-0000-7000-8000-0000000000e0",
    kind: "building",
    footprint: {
      type: "Polygon",
      coordinates: [[[0.525, 44.845], [0.5255, 44.845], [0.5255, 44.8454], [0.525, 44.8454], [0.525, 44.845]]],
    },
    heightM: 6,
    source: "ign",
    valid: { lower: "2015-01-01T00:00:00.000Z", upper: null },
  },
];

export const demoContainers: ContainerVersion[] = [
  {
    id: "00000000-0000-7000-8000-0000000000f1",
    containerId: "00000000-0000-7000-8000-0000000000f0",
    kind: "tank",
    capacityL: 50000,
    shape3d: { x: 2, y: 2, z: 0, radius: 1.5, height: 7 },
    placement: "auto",
    valid: { lower: "2015-01-01T00:00:00.000Z", upper: null },
  },
  {
    id: "00000000-0000-7000-8000-0000000000f3",
    containerId: "00000000-0000-7000-8000-0000000000f2",
    kind: "tank",
    capacityL: 30000,
    shape3d: { x: 6, y: 2, z: 0, radius: 1.2, height: 6 },
    placement: "auto",
    valid: { lower: "2015-01-01T00:00:00.000Z", upper: null },
  },
];

export const demoEquipments: Equipment[] = [
  {
    id: "00000000-0000-7000-8000-000000000101",
    farmId: DEMO_FARM_ID,
    name: "Tracteur Claas Arion 430",
    kind: "tractor",
    state: "available",
    createdAt: now,
    updatedAt: now,
  },
];

const parcelNames = ["Les Rouffiats", "Grande pièce"];
export const demoLandParcelsAt: LandParcelAt[] = demoLandParcels.map((v, i) => ({
  id: v.landParcelId,
  name: parcelNames[i] ?? `Parcelle ${i + 1}`,
  version: v,
}));

export const demoPlacesAt: PlaceAt[] = demoPlaces.map((v) => ({ id: v.placeId, name: "Chai", version: v }));

export const demoContainersAt: ContainerAt[] = demoContainers.map((v, i) => ({
  id: v.containerId,
  placeId: demoPlaces[0]!.placeId,
  name: `Cuve ${i + 1}`,
  version: v,
}));

export const demoSnapshot: Snapshot = {
  at: now,
  landParcels: demoLandParcelsAt,
  productions: demoProductions,
  places: demoPlacesAt,
  containers: demoContainersAt.map((c) => ({ ...c, volumeL: c.version.capacityL * 0.6 })),
  equipments: demoEquipments,
};

export const demoContainerContents: ContainerContents = {
  containerId: "00000000-0000-7000-8000-0000000000f0",
  at: now,
  volumeL: 30000,
  composition: [
    { lotId: "00000000-0000-7000-8000-000000000201", lotCode: "MERLOT-2025", share: 1, attrs: { vintage: 2025, varieties: ["Merlot"] } },
  ],
  lastMovements: [
    { occurredAt: "2025-10-02T08:00:00.000Z", quantityL: 30000, cause: "intervention" },
  ],
};

/** Eaux-de-vie (lot VI11b) : stock par compte d'âge, données inventées. */
export const demoSpiritStock: SpiritStock = {
  at: "2026-12-01T22:59:59.999Z",
  groupBy: "age_account",
  rows: [
    { key: "-1", label: "Compte 00", volumeL: 600, pureAlcoholL: 420, hlPureAlcohol: 4.2, abv: 70, ageAccount: -1, containers: 2 },
    { key: "2", label: "Compte 2", volumeL: 340, pureAlcoholL: 202.3, hlPureAlcohol: 2.023, abv: 59.5, ageAccount: 2, containers: 1 },
  ],
  totals: { volumeL: 940, pureAlcoholL: 622.3, hlPureAlcohol: 6.223 },
  unknownAlcoholL: 0,
};

/** Campagne de distillation du millésime 2025, données inventées. */
export const demoDistillationCampaign: DistillationCampaign = {
  campaign: 2025,
  from: "2025-08-01",
  to: "2026-07-31",
  deadline: "2026-03-31",
  heatings: [
    {
      interventionId: "00000000-0000-7000-8000-0000000000e1",
      procedure: "first_heating",
      at: "2025-11-20T07:00:00.000Z",
      stillIds: ["00000000-0000-7000-8000-000000000105"],
      stillNames: ["Alambic 1"],
      chargeL: 2300,
      chargePureAlcoholL: 207,
      outputPureAlcoholL: 197.1,
      fractions: [{ kind: "brouillis", volumeL: 730, abv: 27, pureAlcoholL: 197.1, containerId: null }],
      late: false,
    },
    {
      interventionId: "00000000-0000-7000-8000-0000000000e2",
      procedure: "second_heating",
      at: "2026-04-02T07:00:00.000Z",
      stillIds: ["00000000-0000-7000-8000-000000000105"],
      stillNames: ["Alambic 1"],
      chargeL: 730,
      chargePureAlcoholL: 197.1,
      outputPureAlcoholL: 140,
      fractions: [{ kind: "hearts", volumeL: 200, abv: 70, pureAlcoholL: 140, containerId: null }],
      late: true,
    },
  ],
  balance: {
    firstHeating: { heatings: 1, chargeL: 2300, chargePureAlcoholL: 207, brouillisL: 730, brouillisPureAlcoholL: 197.1 },
    secondHeating: { heatings: 1, chargeL: 730, chargePureAlcoholL: 197.1, heartsL: 200, heartsPureAlcoholL: 140 },
    byproductPureAlcoholL: 0,
    yield: 0.6763,
  },
  byStill: [{ stillId: "00000000-0000-7000-8000-000000000105", name: "Alambic 1", heatings: 2, chargeL: 3030, outputPureAlcoholL: 337.1 }],
};

export const demoTrackCoverage: TrackCoverage = {
  equipmentId: "00000000-0000-7000-8000-000000000101",
  byParcel: [
    { landParcelId: "00000000-0000-7000-8000-0000000000b0", parcelName: "Grande pièce", durationS: 5400, areaM2: 48000 },
  ],
};

// --- Ajouts pour l'interface web (agent E) ---------------------------------


export const DEMO_USER_ID = "00000000-0000-7000-8000-00000000de00";
export const demoMyFarms = [{ id: DEMO_FARM_ID, name: "Ferme de démonstration", role: "owner" as const }];

export const demoArticles: Article[] = [
  {
    id: "00000000-0000-7000-8000-000000000301",
    farmId: DEMO_FARM_ID,
    lexiconRef: null,
    name: "Fongicide X",
    kind: "phyto",
    unit: "liter",
    amm: "2100001",
    createdAt: now,
    updatedAt: now,
  },
  {
    id: "00000000-0000-7000-8000-000000000302",
    farmId: DEMO_FARM_ID,
    lexiconRef: null,
    name: "Raisin",
    kind: "harvest",
    unit: "liter",
    createdAt: now,
    updatedAt: now,
  },
];

const personCardDefaults = {
  photo: null,
  certiphyto: { status: "none" as const, validUntil: null },
  monthHours: null,
  lastIntervention: null,
};

/** Équipe de la démo : Camille (sans compte, intervenante) et le compte de démonstration. */
export const demoPeople: PersonCard[] = [
  {
    id: "00000000-0000-7000-8000-000000000601",
    farmId: DEMO_FARM_ID,
    name: "Camille",
    userId: null,
    active: true,
    createdAt: now,
    updatedAt: now,
    firstName: null,
    lastName: null,
    account: { status: "none", role: null },
    ...personCardDefaults,
    certiphyto: { status: "expiring", validUntil: "2026-08-15" },
  },
  {
    id: "00000000-0000-7000-8000-000000000602",
    farmId: DEMO_FARM_ID,
    name: "Dominique Martin",
    userId: DEMO_USER_ID,
    active: true,
    createdAt: now,
    updatedAt: now,
    firstName: "Dominique",
    lastName: "Martin",
    account: { status: "active", role: "owner" },
    ...personCardDefaults,
  },
];

/** Fiche d'une personne de la démo, vue par le responsable (coordonnées fictives). */
export function demoPersonSheet(id: string): PersonSheet | null {
  const p = demoPeople.find((x) => x.id === id);
  if (!p) return null;
  return {
    ...p,
    certiphyto: { status: p.certiphyto.status, category: p.certiphyto.validUntil ? "operateur" : null, number: p.certiphyto.validUntil ? "OP-0001" : null, validUntil: p.certiphyto.validUntil },
    external: { ekylibre: false },
    canEditContact: true,
    private: {
      email: "camille@exemple.test",
      mobile: "06 00 00 00 00",
      address: { line1: "1 chemin des Vignes", line2: null, postalCode: "33000", city: "Bordeaux", country: "FR" },
      birthDate: null,
      contract: { type: "seasonal", startedOn: "2026-04-01", endedOn: null },
    },
  };
}

export const demoInterventions: Intervention[] = [
  {
    id: "00000000-0000-7000-8000-000000000401",
    farmId: DEMO_FARM_ID,
    procedure: "spraying",
    status: "done",
    startedAt: "2026-06-10T08:00:00.000Z",
    stoppedAt: "2026-06-10T09:00:00.000Z",
    periods: [{ startedAt: "2026-06-10T08:00:00.000Z", stoppedAt: "2026-06-10T09:00:00.000Z" }],
    targets: [{ kind: "land_parcel", id: "00000000-0000-7000-8000-0000000000a0" }],
    inputs: [{ articleId: "00000000-0000-7000-8000-000000000301", quantity: 2, per: "hectare", unit: "liter" }],
    outputs: [],
    tools: [],
    doers: [{ personId: "00000000-0000-7000-8000-000000000601" }],
    staffing: "free",
    crews: [],
    purposes: ["fungicide"],
    notes: null,
    spraying: { volumeLPerHa: 150, split: "full" },
    origin: "mobile",
    clientId: "00000000-0000-7000-8000-000000000401",
    createdAt: now,
    updatedAt: now,
  },
];

/** Historique de l'intervention de démo : saisie puis réalisée sur mobile. */
export const demoInterventionHistory: InterventionHistoryEntry[] = [
  {
    id: "00000000-0000-7000-8000-000000000701",
    at: "2026-06-10T09:05:00.000Z",
    action: "completed",
    actor: DEMO_USER_ID,
    actorName: "Camille",
    origin: "mobile",
    reason: null,
    changes: null,
  },
];

/** Catalogue des procédures ; la pulvérisation est l'habitude de la ferme de démo. */
export const demoProcedures: ProcedureCatalogue = {
  shapes: SHAPE_LABELS,
  purposes: TREATMENT_PURPOSE_LABELS,
  items: PROCEDURES.map((p) =>
    p.code === "spraying"
      ? { ...p, usage: 1, suggestions: { tools: [], inputs: ["00000000-0000-7000-8000-000000000301"], doers: ["00000000-0000-7000-8000-000000000601"] } }
      : { ...p, usage: 0, suggestions: { tools: [], inputs: [], doers: [] } },
  ),
};

export const demoStock: StockLevel[] = [
  {
    articleId: "00000000-0000-7000-8000-000000000301",
    articleName: "Fongicide X",
    articleKind: "phyto",
    lotId: "00000000-0000-7000-8000-000000000501",
    lotCode: "LOT-A",
    placeId: "00000000-0000-7000-8000-0000000000e0",
    containerId: null,
    quantity: 18,
    unit: "liter",
  },
  {
    articleId: "00000000-0000-7000-8000-000000000302",
    articleName: "Raisin",
    articleKind: "harvest",
    lotId: "00000000-0000-7000-8000-000000000502",
    lotCode: "LOT-B",
    placeId: null,
    containerId: "00000000-0000-7000-8000-0000000000f0",
    quantity: -5,
    unit: "liter",
  },
];

export const demoPhytoRegister: PhytoRegisterEntry[] = [
  {
    interventionId: "00000000-0000-7000-8000-000000000401",
    doneOn: "2026-06-10T09:00:00.000Z",
    parcelName: "Les Rouffiats",
    areaM2: 12500,
    crop: "Merlot",
    productName: "Fongicide X",
    amm: "2100001",
    quantity: 2,
    unit: "liter_per_hectare",
    applicators: ["Camille"],
  },
];

// --- Télédétection (démo, données synthétiques) ------------------------------

/** NDVI synthétique d'une culture d'été : sol nu, levée en mai, pic fin juin, récolte fin août. */
function demoNdvi(date: string): number {
  const doy = Math.floor((Date.parse(`${date}T00:00:00Z`) - Date.UTC(Number(date.slice(0, 4)), 0, 1)) / 86_400_000);
  const grow = 1 / (1 + Math.exp(-(doy - 160) / 8));
  const senesce = 1 / (1 + Math.exp((doy - 215) / 7));
  return Math.round((0.2 + 0.6 * grow * senesce) * 1000) / 1000;
}

/** NDRE et NDMI synthétiques, déduits du NDVI (ordres de grandeur mesurés chez Pierre). */
function demoIndex(index: VegetationIndex, date: string): number {
  const v = demoNdvi(date);
  const out = index === "ndvi" ? v : index === "ndre" ? 0.04 + 0.75 * v : -0.35 + 0.85 * v;
  return Math.round(out * 1000) / 1000;
}

const isoAdd = (iso: string, days: number) => new Date(Date.parse(`${iso}T00:00:00Z`) + days * 86_400_000).toISOString().slice(0, 10);

/** Valeurs à une date : chaque parcelle a sa dernière mesure exploitable 3 jours avant (aucune image dans la démo). */
export function demoParcelIndicesAt(at: string, index: VegetationIndex = "ndvi"): ParcelIndicesAt {
  const date = isoAdd(at, -3);
  return {
    at,
    index,
    items: demoLandParcelsAt.map((p, i) => {
      const mean = Math.round((demoIndex(index, date) - i * 0.03) * 1000) / 1000;
      return { parcelId: p.id, versionId: p.version.id, status: "ok", date, ageDays: 3, mean, p10: mean - 0.08, p50: mean, p90: mean + 0.06, validRatio: 0.97, parcelPixels: 400 + i * 50 };
    }),
    images: [],
    attribution: copernicusAttribution([Number(date.slice(0, 4))]),
  };
}

/** Série d'une parcelle : un passage tous les 5 jours, un sur trois nuageux. */
export function demoParcelSeries(parcelId: string, from: string, to: string, index: VegetationIndex = "ndvi"): ParcelIndexSeries {
  const points: ParcelIndexSeries["points"] = [];
  for (let d = from, k = 0; d <= to; d = isoAdd(d, 5), k++) {
    const usable = k % 3 !== 1;
    const mean = usable ? demoIndex(index, d) : Math.round(demoIndex(index, d) * 0.4 * 1000) / 1000;
    points.push({ date: d, mean, p10: mean - 0.08, p90: mean + 0.06, validRatio: usable ? 0.95 : 0.35, usable });
  }
  const smoothed: ParcelIndexSeries["smoothed"] = [];
  const usable = points.filter((p) => p.usable);
  for (let d = usable[0]?.date ?? to; usable.length && d <= usable[usable.length - 1]!.date; d = isoAdd(d, 1)) smoothed.push({ date: d, value: demoIndex(index, d) });
  return {
    parcelId,
    index,
    from,
    to,
    parcelPixels: 640,
    tooSmall: false,
    points,
    smoothed,
    reference: smoothed.map((p) => ({ date: p.date, median: Math.round(demoIndex(index, isoAdd(p.date, -9)) * 950) / 1000, years: 2 })),
    referenceYears: [Number(from.slice(0, 4)) - 2, Number(from.slice(0, 4)) - 1],
    interventions: [{ id: "demo-semis", procedure: "sowing", at: `${to.slice(0, 4)}-04-12` }],
    attribution: copernicusAttribution([Number(from.slice(0, 4)), Number(to.slice(0, 4))]),
  };
}

/** Végétation du plan 3D (démo) : la vigne en feuilles, la grande culture en croissance ; temps éclairci. */
export function demoVegetation3d(at: string): Vegetation3dAt {
  return {
    at,
    parcels: demoLandParcelsAt.map((p, i) => ({
      parcelId: p.id,
      species: i === 0 ? "Malbec" : "zea_mays",
      nature: i === 0 ? "vine" : "field_crop",
      rows: { bearingDeg: 35 + i * 40, spacingM: i === 0 ? 2 : 0.75, auto: true },
      canopy: { phase: "growing", heightM: i === 0 ? 1.6 : 1.9, density: 0.8, ndvi: demoNdvi(at), observedOn: isoAdd(at, -3), source: "ndvi" },
    })),
    weather: { day: at, source: "open_meteo", kind: "observed", icon: "02d", precipitationMm: 0, precipitation48hMm: 0, temperatureMinC: 11, temperatureMaxC: 24, windMaxKmh: 18 },
  };
}

// --- Modèle de croissance (démo, lot AB) ---------------------------------------

/** Maïs semé le 7 avril, 13 °Cj par jour : stades datés, réserve qui baisse l'été. */
function demoMaize(parcelId: string, parcelName: string, at: string): { state: ParcelCropState; days: CropModelDay[] } {
  const year = at.slice(0, 4);
  const sownOn = `${year}-04-07`;
  const stages = [
    ["emergence", "Levée", 100],
    ["v6", "6 feuilles", 380],
    ["v10", "10 feuilles", 580],
    ["flowering", "Floraison", 950],
    ["maturity", "Maturité physiologique", 1850],
    ["harvestable", "Récoltable (grain)", 2050],
  ] as const;
  const days: CropModelDay[] = [];
  for (let i = 0; i < 175; i++) {
    const date = isoAdd(sownOn, i);
    const reserve = Math.max(0.1, 1 - Math.max(0, i - 40) * 0.008);
    days.push({ date, basis: date <= at ? "observed" : "forecast", gdd: i * 13, reserve, ks: reserve < 0.45 ? reserve / 0.45 : 1, rainMm: i % 9 === 0 ? 12 : 0, etcMm: 4, irrigationMm: 0, appliedMm: 0 });
  }
  const dated = stages.map(([code, label, gdd]) => {
    const on = isoAdd(sownOn, Math.ceil(gdd / 13));
    return { code, label, gdd, on, basis: on <= at ? ("observed" as const) : ("forecast" as const) };
  });
  const today = days.filter((d) => d.date <= at).at(-1);
  const reached = dated.filter((s) => s.on <= at).at(-1);
  return {
    state: {
      parcelId,
      parcelName,
      species: "zea_mays",
      model: "maize",
      modelLabel: "Maïs",
      sownOn,
      endedOn: null,
      stage: reached ? { code: reached.code, label: reached.label } : null,
      next: dated.find((s) => s.on > at) ?? null,
      gdd: today?.gdd ?? null,
      stages: dated,
      soil: { tawMm: 100, irrigated: false, auto: true },
      waterSupply: "rainfed",
      water: today
        ? {
            reserve: today.reserve,
            tawMm: 100,
            ks: today.ks,
            stressBelow: 0.45,
            stressDays: days.filter((d) => d.date <= at && d.ks < 1).length,
            floweringStressDays: 0,
            irrigationMm: 0,
            appliedMm: 0,
            appliedDays: 0,
            lastAppliedOn: null,
          }
        : null,
      weatherUntil: isoAdd(at, 15),
    },
    days,
  };
}

export function demoCropModel(at: string): CropModelAt {
  const items = demoLandParcelsAt.slice(1).map((p) => demoMaize(p.id, p.name, at).state);
  return {
    at,
    items,
    alerts: items.flatMap((s) => {
      const flowering = s.stages.find((x) => x.code === "flowering")!;
      return flowering.on! > at && flowering.on! <= isoAdd(at, 10)
        ? [{ parcelId: s.parcelId, parcelName: s.parcelName, kind: "flowering_soon" as const, on: flowering.on, text: `vers le ${flowering.on!.slice(8, 10)}/${flowering.on!.slice(5, 7)}` }]
        : [];
    }),
    weatherMissing: false,
  };
}

export function demoParcelCropModel(parcelId: string, at: string): ParcelCropSeries {
  const parcel = demoLandParcelsAt.find((p) => p.id === parcelId);
  const { state, days } = demoMaize(parcelId, parcel?.name ?? "Parcelle", at);
  return { at, state, days, reason: null };
}

/**
 * Tableau de conformité Cognac de la campagne 2027 (lot VI12), données
 * inventées : une parcelle sans taille (CG-3), une chauffe hors délai
 * (CG-12), le reste respecté ou non évaluable.
 */
const COMPLIANCE_RULES: [string, string, string, "ok" | "warning" | "unknown", string | null][] = [
  ["CG-1", "Cépages admis ; folignan limité à 10 % de l'encépagement", "Import du CVI, fiche de la parcelle", "ok", "3 plantations contrôlées."],
  ["CG-2", "Densité d'au moins 2 200 pieds/ha ; écartement d'au plus 3,50 m", "Import du CVI, plantation", "ok", "3 plantations contrôlées."],
  ["CG-3", "Taille obligatoire chaque année", "Parcelle sans taille dans la campagne", "warning", null],
  ["CG-4", "Au plus 80 000 yeux francs par hectare", "Taille, avec les yeux par pied", "unknown", "Aucune taille avec le nombre d'yeux par pied."],
  ["CG-5", "Entrée en production des jeunes vignes", "Vendange d'une plantation pas encore en production", "unknown", "Aucune vendange saisie."],
  ["CG-6", "Pieds morts ou manquants limités selon la densité", "Comptage des pieds (contrôle de maturité)", "unknown", "Aucun comptage des pieds dans la campagne."],
  ["CG-7", "Désherbage chimique du rang seulement", "Traitement herbicide, désherbage chimique", "ok", "Aucun désherbage chimique saisi."],
  ["CG-8", "Rendement annuel maximal, calculé par cru", "Récapitulatif de vendange", "unknown", "Aucune vendange réceptionnée dans la campagne."],
  ["CG-9", "Ni pompe centrifuge à palettes pour la vendange, ni presse continue", "Vendange, pressurage (type du matériel)", "unknown", "Aucune vendange ni pressurage saisi."],
  ["CG-10", "Aucun enrichissement ; pas de SO₂ pendant les fermentations", "Ajout d'intrants en cuve", "ok", "Aucun ajout d'intrant en cuve saisi."],
  ["CG-11", "Vin à distiller de 7 à 12 % vol, acidité volatile limitée", "Première chauffe (analyse de la cuve)", "ok", "2 saisies contrôlées."],
  ["CG-12", "Distillation terminée le 31 mars qui suit la vendange", "Chauffe", "warning", null],
  ["CG-13", "Alambic charentais : chaudière et charge limitées", "Chauffe (fiche de l'alambic)", "ok", "3 saisies contrôlées."],
  ["CG-14", "Eau-de-vie à 73,7 % vol au plus", "Bonne chauffe", "ok", "1 saisie contrôlée."],
  ["CG-15", "Têtes et secondes d'un autre cru : 8 % de la charge au plus", "Chauffe qui recycle un autre cru", "ok", "3 saisies contrôlées."],
  ["CG-16", "Vieillissement en chêne, commencé à temps", "Entonnage", "unknown", "Aucun entonnage dans la campagne."],
];
const CDC_SOURCE = "Cahier des charges de l'AOC « Cognac » (NOR AGRT2226500A)";
const COMPLIANCE_PARCEL = "00000000-0000-7000-8000-0000000000a0";
const COMPLIANCE_HEATING = "00000000-0000-7000-8000-000000000401";
export const demoVineCompliance: AppellationCompliance = {
  campaign: 2027,
  period: { from: "2026-11-01", to: "2027-10-31" },
  appellation: { id: "cognac", label: "Cognac" },
  rules: COMPLIANCE_RULES.map(([code, label, where, state, note]) => ({
    code,
    label,
    where,
    state,
    note,
    findings:
      code === "CG-3"
        ? [{ ruleId: "cognac.CG-3", level: "warning", message: "Cognac : 1 parcelle(s) sans taille enregistrée pour la campagne 2027.", refs: { parcelIds: [COMPLIANCE_PARCEL] }, source: CDC_SOURCE }]
        : code === "CG-12"
          ? [
              {
                ruleId: "cognac.CG-12",
                level: "warning",
                message: "Cognac : chauffe du 2027-04-03 : la distillation du millésime 2025 doit être terminée le 2026-03-31.",
                refs: { interventionIds: [COMPLIANCE_HEATING] },
                source: CDC_SOURCE,
              },
            ]
          : [],
    source: `${CDC_SOURCE}, ${code}`,
  })),
  deadlines: [
    { id: "reserve_release", label: "Libération de la réserve climatique individuelle", due: "2027-04-23", daysLeft: 138, source: CDC_SOURCE },
    { id: "claim", label: "Déclaration de revendication de la récolte 2026, en volume d'alcool pur", due: "2027-05-01", daysLeft: 146, source: CDC_SOURCE },
    { id: "assignment", label: "Déclaration d'affectation des parcelles, pour la récolte suivante", due: "2027-07-01", daysLeft: 207, source: CDC_SOURCE },
  ],
  labels: { [COMPLIANCE_PARCEL]: "Parcelle sans taille", [COMPLIANCE_HEATING]: "Bonne chauffe du 03/04/2027" },
  computedAt: "2026-12-06T10:00:00Z",
};
