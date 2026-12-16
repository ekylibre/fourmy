import { http, HttpResponse } from "msw";
import {
  DEFAULT_TRACK_SETTINGS,
  INTEGRATION_PROVIDERS,
  VEGETATION_INDICES,
  type VegetationIndex,
} from "@fourmy/contracts";
import {
  demoSnapshot,
  demoActivities,
  demoLandParcelsAt,
  demoPlacesAt,
  demoContainersAt,
  demoContainerContents,
  demoTrackCoverage,
  demoMyFarms,
  demoArticles,
  demoInterventions,
  demoInterventionHistory,
  demoPeople,
  demoPersonSheet,
  demoProcedures,
  demoEquipments,
  demoStock,
  demoPhytoRegister,
  DEMO_FARM_ID,
  DEMO_USER_ID,
  demoParcelIndicesAt,
  demoParcelSeries,
  demoCropModel,
  demoParcelCropModel,
  demoVegetation3d,
  demoSpiritStock,
  demoDistillationCampaign,
  demoVineCompliance,
} from "./fixtures.js";

/**
 * Handlers MSW servant les fixtures de démo sur les routes de l'API (§5.1).
 * Permettent aux écrans web, au plan 3D et au mobile d'avancer — et d'être
 * testés — sans l'API réelle. Les écritures renvoient des réponses plausibles.
 */
const base = `/api/v1/farms/${DEMO_FARM_ID}`;
const page = <T>(items: T[]) => HttpResponse.json({ items, nextCursor: null });
const demoIndexParam = (q: URLSearchParams): VegetationIndex => {
  const i = q.get("index") as VegetationIndex | null;
  return i && VEGETATION_INDICES.includes(i) ? i : "ndvi";
};

/** Session simulée (better-auth) : connectée par défaut ; les tests la pilotent. */
let signedIn = true;
export function setMockSignedIn(value: boolean) {
  signedIn = value;
}
/** Mot de passe refusé par la connexion simulée. */
export const MOCK_WRONG_PASSWORD = "mauvais-mot-de-passe";
const demoUser = {
  id: DEMO_USER_ID,
  email: "demo@fourmy.local",
  name: "Démo",
  emailVerified: true,
  image: null,
  createdAt: now(),
  updatedAt: now(),
};
function now() {
  return "2026-06-01T00:00:00.000Z";
}
const demoSession = () => ({
  session: {
    id: "mock-session",
    userId: DEMO_USER_ID,
    token: "mock",
    expiresAt: "2099-01-01T00:00:00.000Z",
    createdAt: now(),
    updatedAt: now(),
  },
  user: demoUser,
});

export const DEMO_HQ_ID = "00000000-0000-7000-8000-00000000f001";
const DEMO_GEOCODE = {
  label: "1 Place Pey Berland 33000 Bordeaux",
  line1: "1 Place Pey Berland",
  postalCode: "33000",
  city: "Bordeaux",
  inseeCode: "33063",
  location: { lat: 44.838168, lon: -0.578803 },
  score: 0.977,
  type: "housenumber",
};
const demoFarmProfile = () => ({
  identity: {
    name: "Ferme de démonstration",
    legalName: null,
    legalForm: null,
    siret: null,
    vatNumber: null,
    nafCode: null,
    pacage: null,
    cvi: null,
    ede: null,
    phone: null,
    email: null,
    legalRep: null,
  },
  certifications: [],
  sites: [
    {
      id: DEMO_HQ_ID,
      name: "Siège",
      isHeadquarters: true,
      address: {
        line1: null,
        line2: null,
        postalCode: null,
        city: null,
        inseeCode: null,
      },
      location: null,
      locationSource: null,
      geocode: null,
      radiusM: 10000,
    },
  ],
  parcelsOutside: null,
  display: { basemap: "ortho", areaUnit: "ha" },
  logoAssetId: null,
  canEdit: true,
});

export const handlers = [
  // Instance ordinaire : pas de démo chargée (bandeau et carte « Démo » absents).
  http.get("*/api/v1/demo", () => new HttpResponse(null, { status: 404 })),
  // Hors recette (APP_ENVIRONMENT absent) : pas de bandeau « Recette ».
  http.get(
    "*/api/v1/environment",
    () => new HttpResponse(null, { status: 404 }),
  ),
  // Connexion par le compte Ekylibre : absente hors plateforme.
  http.get("*/api/v1/sso", () => new HttpResponse(null, { status: 404 })),
  // Données de la ferme (C-12) : réelles hors recette.
  http.get("*/api/v1/farms/:farmId/farm/data", () =>
    HttpResponse.json({ dataMode: "real" }),
  ),
  http.get("*/api/auth/get-session", () =>
    HttpResponse.json(signedIn ? demoSession() : null),
  ),
  http.post("*/api/auth/sign-in/email", async ({ request }) => {
    const body = (await request.json()) as { password?: string };
    if (body.password === MOCK_WRONG_PASSWORD) {
      return HttpResponse.json(
        {
          code: "INVALID_EMAIL_OR_PASSWORD",
          message: "Invalid email or password",
        },
        { status: 401 },
      );
    }
    signedIn = true;
    return HttpResponse.json({
      redirect: false,
      token: "mock",
      user: demoUser,
    });
  }),
  http.post("*/api/auth/sign-out", () => {
    signedIn = false;
    return HttpResponse.json({ success: true });
  }),
  // Synthèse des parcours (tableau de bord) : Traccar inactif dans la démo.
  http.get(`*${base}/tracks/summary`, ({ request }) => {
    const u = new URL(request.url);
    return HttpResponse.json({
      enabled: false,
      from: u.searchParams.get("from"),
      to: u.searchParams.get("to"),
      items: [],
    });
  }),
  http.get(`*${base}/integrations`, () =>
    HttpResponse.json({ providers: INTEGRATION_PROVIDERS, items: [] }),
  ),
  // Propositions des accès externes (lot AM8) : aucune en attente par défaut.
  http.get(`*${base}/proposals`, () =>
    HttpResponse.json({ items: [], pending: 0 }),
  ),
  // Unités reprises des semences (issue #130) : rien à réécrire par défaut.
  http.get(`*${base}/seeds/units`, () => HttpResponse.json({ items: [] })),
  // « Ma ferme » (lot F1) : siège sans point, aucune certification ; les écritures renvoient ce qu'elles reçoivent.
  http.get(`*${base}/farm`, () => HttpResponse.json(demoFarmProfile())),
  http.get(`*${base}/settings/maintenance`, () =>
    HttpResponse.json({ soonHours: 50, soonMonths: 1, notify: [] }),
  ),
  http.get(`*${base}/settings/tracks`, () =>
    HttpResponse.json(DEFAULT_TRACK_SETTINGS),
  ),
  http.put(`*${base}/farm/identity`, async ({ request }) =>
    HttpResponse.json(await request.json()),
  ),
  http.post(`*${base}/farm/certifications`, async ({ request }) =>
    HttpResponse.json(
      { id: crypto.randomUUID(), ...((await request.json()) as object) },
      { status: 201 },
    ),
  ),
  http.put(`*${base}/farm/certifications/:id`, async ({ request, params }) =>
    HttpResponse.json({ id: params.id, ...((await request.json()) as object) }),
  ),
  http.delete(
    `*${base}/farm/certifications/:id`,
    () => new HttpResponse(null, { status: 204 }),
  ),
  http.post(`*${base}/farm/sites`, async ({ request }) =>
    HttpResponse.json(
      {
        id: crypto.randomUUID(),
        isHeadquarters: false,
        ...((await request.json()) as object),
      },
      { status: 201 },
    ),
  ),
  http.put(`*${base}/farm/sites/:id`, async ({ request, params }) =>
    HttpResponse.json({
      id: params.id,
      isHeadquarters: params.id === DEMO_HQ_ID,
      ...((await request.json()) as object),
    }),
  ),
  http.delete(
    `*${base}/farm/sites/:id`,
    () => new HttpResponse(null, { status: 204 }),
  ),
  http.get(`*${base}/geocode`, ({ request }) => {
    const q = new URL(request.url).searchParams.get("q") ?? "";
    return HttpResponse.json(q.trim().length < 3 ? [] : [DEMO_GEOCODE]);
  }),
  http.get(`*${base}/geocode/reverse`, () => HttpResponse.json(DEMO_GEOCODE)),
  // Données IGN (lot F4) : siège sans point, donc rien à précharger.
  http.get(`*${base}/ign/cache`, () =>
    HttpResponse.json({
      settings: {
        layers: ["ortho", "plan"],
        detailMarginM: 200,
        autoRefresh: false,
      },
      plan: null,
      cached: { tiles: 0, bytes: 0 },
      lastJob: null,
      confirmAboveBytes: 2e9,
      canEdit: true,
    }),
  ),
  http.put(`*${base}/settings/ign`, async ({ request }) =>
    HttpResponse.json(await request.json()),
  ),
  // Fertilisants (lot AE) : aucun dans la démo.
  http.get(`*${base}/fertilizers`, () => HttpResponse.json({ items: [] })),
  // Fertilisation azotée (lots AF, AI) : paramètres par défaut, aucun justificatif.
  http.get(`*${base}/fertilization/settings`, () =>
    HttpResponse.json({
      region: "nouvelle-aquitaine",
      campaignStartMmdd: "09-01",
      aplshZone: null,
    }),
  ),
  http.get(`*${base}/fertilization/documents`, () =>
    HttpResponse.json({ items: [] }),
  ),
  http.get(`*${base}/fertilization/record`, ({ request }) => {
    const campaign = Number(
      new URL(request.url).searchParams.get("campaign") ??
        new Date().getFullYear(),
    );
    return HttpResponse.json({
      campaign,
      from: `${campaign - 1}-09-01`,
      to: `${campaign}-09-01`,
      parcels: [],
      toComplete: 0,
      late: 0,
      forced: [],
    });
  }),
  // Cartes de modulation (lot AD) : aucune dans la démo, aucune image à zoner.
  http.get(`*${base}/prescriptions`, () => HttpResponse.json({ items: [] })),
  http.get(`*${base}/land-parcels/:id/modulation-dates`, () =>
    HttpResponse.json({ items: [] }),
  ),
  http.get(`*${base}/members`, () =>
    page([
      {
        userId: DEMO_USER_ID,
        email: demoUser.email,
        name: demoUser.name,
        role: "owner",
        personId: null,
      },
    ]),
  ),
  // Télédétection : Copernicus actif, séries synthétiques, pas d'image.
  http.get(`*${base}/remote-sensing/status`, () =>
    HttpResponse.json({
      enabled: true,
      lastSceneOn: "2026-05-29",
      usage: { month: "2026-06-01", requests: 42, pu: 3.5, budget: 3000 },
    }),
  ),
  http.get(`*${base}/remote-sensing/parcels`, ({ request }) => {
    const q = new URL(request.url).searchParams;
    return HttpResponse.json(
      demoParcelIndicesAt(q.get("at") ?? "2026-06-01", demoIndexParam(q)),
    );
  }),
  http.get(`*${base}/remote-sensing/scenes`, () =>
    HttpResponse.json({ items: [] }),
  ),
  http.get(`*${base}/remote-sensing/anomalies`, () =>
    HttpResponse.json({ items: [] }),
  ),
  // Végétation et météo du plan 3D (lot AA).
  http.get(`*${base}/vegetation3d`, ({ request }) =>
    HttpResponse.json(
      demoVegetation3d(
        new URL(request.url).searchParams.get("at") ?? "2026-06-01",
      ),
    ),
  ),
  http.put(
    `*${base}/land-parcels/:id/rows`,
    () => new HttpResponse(null, { status: 204 }),
  ),
  http.delete(
    `*${base}/land-parcels/:id/rows`,
    () => new HttpResponse(null, { status: 204 }),
  ),
  // Modèle de croissance (lot AB).
  http.get(`*${base}/crop-model`, ({ request }) =>
    HttpResponse.json(
      demoCropModel(
        new URL(request.url).searchParams.get("at") ?? "2026-06-20",
      ),
    ),
  ),
  http.get(`*${base}/land-parcels/:id/crop-model`, ({ request, params }) =>
    HttpResponse.json(
      demoParcelCropModel(
        String(params.id),
        new URL(request.url).searchParams.get("at") ?? "2026-06-20",
      ),
    ),
  ),
  http.put(
    `*${base}/land-parcels/:id/soil`,
    () => new HttpResponse(null, { status: 204 }),
  ),
  http.delete(
    `*${base}/land-parcels/:id/soil`,
    () => new HttpResponse(null, { status: 204 }),
  ),
  http.post(
    `*${base}/remote-sensing/anomalies/dismiss`,
    () => new HttpResponse(null, { status: 204 }),
  ),
  http.get(`*${base}/land-parcels/:id/indices`, ({ request, params }) => {
    const q = new URL(request.url).searchParams;
    return HttpResponse.json(
      demoParcelSeries(
        String(params.id),
        q.get("from") ?? "2025-06-02",
        q.get("to") ?? "2026-06-01",
        demoIndexParam(q),
      ),
    );
  }),
  http.get("*/health", () =>
    HttpResponse.json({ status: "ok", service: "mock" }),
  ),
  // Version du pied de menu (servie par le site en production, par Vite en local).
  http.get("*/version.json", () =>
    HttpResponse.json({
      version: "0.112.1",
      date: "2026-11-13T18:00:00+01:00",
    }),
  ),
  http.get("*/api/v1/me/farms", () =>
    HttpResponse.json({ userId: "mock", items: demoMyFarms }),
  ),
  http.get(`*${base}/snapshot`, () => HttpResponse.json(demoSnapshot)),
  // Vigne (lot VI6) : la ferme de démonstration n'a pas de plantation du CVI.
  http.get(`*${base}/vine/plantings`, () => HttpResponse.json({ items: [] })),
  http.get(`*${base}/vine/parcels`, () => HttpResponse.json({ items: [] })),
  http.get(`*${base}/vine/parcels/:id/summary`, ({ params }) =>
    HttpResponse.json({
      landParcelId: params.id,
      campaign: 2026,
      plantingCount: 0,
      areaM2: 0,
      productiveAreaM2: 0,
      youngAreaM2: 0,
      dominantVariety: null,
      varieties: [],
      meanAgeYears: null,
      meanDensityPerHa: null,
      theoreticalPlants: null,
      areas: {
        parcelM2: null,
        pacM2: null,
        pacYear: null,
        cviM2: 0,
        cadastreM2: null,
      },
      appellation: [],
    }),
  ),
  // Vendanges (lot VI9) : registre, récapitulatif et analyses vides.
  http.get(`*${base}/harvest-receptions`, ({ request }) =>
    HttpResponse.json({
      campaign: Number(
        new URL(request.url).searchParams.get("campaign") ?? 2026,
      ),
      items: [],
    }),
  ),
  // Conformité Cognac (lot VI12) : la campagne 2027 inventée ; les autres sans plantation d'appellation.
  http.get(`*${base}/vine/compliance`, ({ request }) => {
    const campaign = Number(new URL(request.url).searchParams.get("campaign") ?? demoVineCompliance.campaign);
    return HttpResponse.json(
      campaign === demoVineCompliance.campaign
        ? demoVineCompliance
        : { ...demoVineCompliance, campaign, period: { from: `${campaign - 1}-11-01`, to: `${campaign}-10-31` }, appellation: null, rules: [], deadlines: [], labels: {} },
    );
  }),
  http.get(`*${base}/vine/harvest-summary`, ({ request }) =>
    HttpResponse.json({
      campaign: Number(
        new URL(request.url).searchParams.get("campaign") ?? 2026,
      ),
      rows: [],
      byCru: [],
      totals: {
        receptions: 0,
        massKg: 0,
        volumeHl: 0,
        hl10: null,
        hlPureAlcohol: null,
      },
    }),
  ),
  http.get(`*${base}/cellar/analyses`, () => HttpResponse.json({ items: [] })),
  // Eaux-de-vie (lot VI11b) : stock, campagne de distillation, compte d'âge imposé.
  http.get(`*${base}/cellar/stock`, ({ request }) =>
    HttpResponse.json({
      ...demoSpiritStock,
      groupBy: new URL(request.url).searchParams.get("groupBy") ?? "age_account",
    }),
  ),
  http.get(`*${base}/cellar/distillation`, ({ request }) => {
    const campaign = Number(new URL(request.url).searchParams.get("campaign") ?? demoDistillationCampaign.campaign);
    return HttpResponse.json(
      campaign === demoDistillationCampaign.campaign
        ? demoDistillationCampaign
        : {
            ...demoDistillationCampaign,
            campaign,
            from: `${campaign}-08-01`,
            to: `${campaign + 1}-07-31`,
            deadline: `${campaign + 1}-03-31`,
            heatings: [],
            byStill: [],
            balance: {
              firstHeating: { heatings: 0, chargeL: 0, chargePureAlcoholL: 0, brouillisL: 0, brouillisPureAlcoholL: 0 },
              secondHeating: { heatings: 0, chargeL: 0, chargePureAlcoholL: 0, heartsL: 0, heartsPureAlcoholL: 0 },
              byproductPureAlcoholL: 0,
              yield: null,
            },
          },
    );
  }),
  http.patch(`*${base}/lots/:id/age-account`, async ({ params, request }) =>
    HttpResponse.json({ lotId: params.id, ...((await request.json()) as object) }),
  ),
  // Convention de nommage (issue #221) : modèles par défaut, aucun nom à changer.
  http.get(`*${base}/farm/settings/naming`, () =>
    HttpResponse.json({
      fieldCrops: { production: "{parcel} - {activity} - {campaign}" },
      vine: { production: "{parcel} - {activity}", planting: "{production} - {variety} {plantingYear}" },
    }),
  ),
  http.get(`*${base}/farm/settings/naming/preview`, ({ request }) =>
    HttpResponse.json({ sector: new URL(request.url).searchParams.get("sector") ?? "fieldCrops", examples: [], parcels: [], total: 0 }),
  ),
  http.get(`*${base}/farm/settings/vine`, () =>
    HttpResponse.json({
      rateKgPerHl: null,
      productionDelayYears: 2,
      plantedBy: "07-31",
      maxYield: {},
    }),
  ),
  http.get(`*${base}/land-parcels/names`, () =>
    HttpResponse.json({
      items: demoLandParcelsAt.map((p) => ({ id: p.id, name: p.name })),
    }),
  ),
  http.get(`*${base}/land-parcels`, () => page(demoLandParcelsAt)),
  http.get(`*${base}/places`, () => page(demoPlacesAt)),
  // Bâtiments (issue #230) : aucun bâtiment IGN sous le clic, lieu vide.
  http.get(`*${base}/places/identify`, () => HttpResponse.json({ ign: [], places: [], ignUnavailable: false })),
  http.get(`*${base}/places/:id/summary`, ({ params }) =>
    HttpResponse.json({ id: params.id, at: new Date().toISOString(), containers: [], stock: [], children: [], deletable: true }),
  ),
  // Retrait d'un lieu (issue #230) : lieu vide, rien ne bloque.
  http.get(`*${base}/places/:id/retire-preview`, ({ request }) =>
    HttpResponse.json({ on: new URL(request.url).searchParams.get("on"), containers: [], stock: [], suggestedStockPlaceId: null, children: [], blockers: [] }),
  ),
  http.post(`*${base}/places/:id/retire`, () => HttpResponse.json({ moved: 0, retired: 0, transferred: 0, children: 0 })),
  http.post(`*${base}/places`, async ({ request }) => {
    const body = (await request.json()) as { name: string; kind: "building" | "room" | "storage"; parentId?: string | null; ignId?: string | null };
    const id = crypto.randomUUID();
    return HttpResponse.json(
      {
        id,
        name: body.name,
        version: { id: crypto.randomUUID(), placeId: id, kind: body.kind, source: body.ignId ? "ign" : "manual", valid: { lower: new Date().toISOString(), upper: null }, parentId: body.parentId ?? null, ignId: body.ignId ?? null },
        role: null,
        retiredOn: null,
      },
      { status: 201 },
    );
  }),
  http.get(`*${base}/containers`, () => page(demoContainersAt)),
  http.get(`*${base}/containers/:id/contents`, () =>
    HttpResponse.json({ ...demoContainerContents, origins: {} }),
  ),
  // Vinification (lot VI10b) : origine du contenu d'un contenant.
  http.get(`*${base}/containers/:id/composition`, ({ params, request }) => {
    const volumeL = demoContainerContents.volumeL;
    const part = (key: string, label: string, share: number) => ({ key, label, share, volumeL: volumeL * share });
    return HttpResponse.json({
      containerId: params.id,
      at: new URL(request.url).searchParams.get("at") ?? new Date().toISOString(),
      volumeL,
      byVariety: [part("UGNI BLANC B", "UGNI BLANC B", 0.8), part("COLOMBARD B", "COLOMBARD B", 0.2)],
      byCru: [part("Fins Bois", "Fins Bois", 1)],
      byVintage: [part("2026", "2026", 1)],
      byParcel: [],
      unknownShare: 0,
    });
  }),
  // Chai (lot VI8) : écritures des contenants, alambic et pressoir.
  http.post(`*${base}/containers/batch`, () =>
    HttpResponse.json({ items: [] }, { status: 201 }),
  ),
  http.post(`*${base}/containers`, async ({ request }) =>
    HttpResponse.json(
      { ...demoContainersAt[0], ...((await request.json()) as object) },
      { status: 201 },
    ),
  ),
  http.patch(`*${base}/containers/:id`, () =>
    HttpResponse.json(demoContainersAt[0]),
  ),
  http.post(`*${base}/containers/:id/retire`, () =>
    HttpResponse.json(demoContainersAt[0]),
  ),
  // Déplacement daté (issue #230) : la cuve revient avec son nouveau lieu.
  http.post(`*${base}/containers/:id/move`, async ({ request }) => {
    const { placeId } = (await request.json()) as { placeId: string };
    return HttpResponse.json({ ...demoContainersAt[0], placeId, version: { ...demoContainersAt[0]!.version, shape3d: null, placement: "auto" } });
  }),
  http.put(`*${base}/equipments/:id/cellar`, async ({ request }) =>
    HttpResponse.json({ cellar: await request.json() }),
  ),
  // ZNT bâtiments (#222) : réglage, pulvérisateur, bâtiments sensibles.
  http.put(`*${base}/equipments/:id/spraying`, async ({ request }) =>
    HttpResponse.json({ spraying: await request.json() }),
  ),
  http.get(`*${base}/settings/znt`, () =>
    HttpResponse.json({ settings: { charter: null, farmDwelling: "rule", livestockM: 0, vulnerableM: 10, otherM: 0, products: {}, highCropActivities: {} }, isDefault: true, rulesVersion: "arrêté du 4 mai 2017 modifié (27/12/2019, 25/01/2022, 14/02/2023)" }),
  ),
  http.put(`*${base}/settings/znt`, async ({ request }) =>
    HttpResponse.json({ settings: await request.json(), isDefault: false, rulesVersion: "arrêté du 4 mai 2017 modifié (27/12/2019, 25/01/2022, 14/02/2023)" }),
  ),
  http.get(`*${base}/phyto/znt/receptors`, () =>
    HttpResponse.json({
      type: "FeatureCollection",
      features: [
        { type: "Feature", geometry: { type: "Polygon", coordinates: [[[0.5014, 44.8004], [0.5015, 44.8004], [0.5015, 44.8005], [0.5014, 44.8005], [0.5014, 44.8004]]] }, properties: { id: "BAT-DEMO-1", source: "ign_building", category: "dwelling", ignCategory: null, ignored: false, ignUsage: "Résidentiel", name: null, note: null } },
        { type: "Feature", geometry: { type: "Point", coordinates: [0.503, 44.801] }, properties: { id: "ZAI-DEMO-1", source: "ign_activity", category: "vulnerable", ignCategory: null, ignored: false, ignUsage: "Ecole primaire", name: "École du bourg", note: null } },
      ],
      sync: { syncedAt: "2026-12-01T06:00:00Z", items: 2, lastError: null },
    }),
  ),
  http.post(`*${base}/phyto/znt/sync`, () => HttpResponse.json({ items: 2, error: null })),
  http.post(`*${base}/phyto/znt/receptors`, async ({ request }) => HttpResponse.json({ id: crypto.randomUUID(), ...((await request.json()) as object) }, { status: 201 })),
  http.delete(`*${base}/phyto/znt/receptors/:id`, () => new HttpResponse(null, { status: 204 })),
  http.put(`*${base}/phyto/znt/overrides/:ignId`, () => new HttpResponse(null, { status: 204 })),
  http.delete(`*${base}/phyto/znt/overrides/:ignId`, () => new HttpResponse(null, { status: 204 })),
  http.post(`*${base}/phyto/znt/nearby`, () => HttpResponse.json({ type: "FeatureCollection", features: [] })),
  http.get(`*${base}/tracks/coverage`, () =>
    HttpResponse.json(demoTrackCoverage),
  ),
  http.get(`*${base}/articles`, () => page(demoArticles)),
  http.get(`*${base}/stock`, () => page(demoStock)),
  http.get(`*${base}/interventions`, () => page(demoInterventions)),
  http.post(`*${base}/interventions`, async ({ request }) => {
    const body = (await request.json()) as { id: string; procedure: string };
    return HttpResponse.json(
      {
        ...demoInterventions[0],
        id: body.id,
        procedure: body.procedure,
        status: "planned",
      },
      { status: 201 },
    );
  }),
  http.get(`*${base}/interventions/:id`, ({ params }) =>
    HttpResponse.json({
      ...(demoInterventions.find((i) => i.id === params.id) ??
        demoInterventions[0]),
      history: demoInterventionHistory,
    }),
  ),
  http.put(`*${base}/interventions/:id`, () =>
    HttpResponse.json({ intervention: demoInterventions[0], warnings: [] }),
  ),
  http.post(`*${base}/interventions/:id/complete`, () =>
    HttpResponse.json({
      intervention: { ...demoInterventions[0] },
      movements: [],
      warnings: [],
    }),
  ),
  http.post(`*${base}/interventions/:id/cancel`, ({ params }) =>
    HttpResponse.json({
      ...demoInterventions[0],
      id: params.id,
      status: "cancelled",
    }),
  ),
  // Météo (lot 3).
  http.post(`*${base}/weather/intervention`, () =>
    HttpResponse.json({
      weather: {
        source: "open_meteo",
        kind: "observed",
        temperatureC: 14.2,
        humidityPct: 82,
        windKmh: 6.5,
        windMaxKmh: 11,
        precipitationMm: 0,
        fetchedAt: "2026-06-10T09:00:00.000Z",
      },
    }),
  ),
  http.get(`*${base}/weather/stations`, () =>
    HttpResponse.json({
      items: [
        {
          id: "00000000-0000-7000-8000-00000000c001",
          provider: "sencrop",
          name: "Sencrop vigne",
          lat: 44.8,
          lon: 0.5,
          lastMeasureAt: "2026-06-10T12:00:00Z",
          measures: 744,
        },
      ],
    }),
  ),
  http.get(`*${base}/weather/spraying`, () =>
    HttpResponse.json({
      source: "open_meteo",
      latitude: 44.8,
      longitude: 0.5,
      slots: [
        {
          at: "2026-06-10T08:00:00.000Z",
          stepHours: 1,
          level: "stop",
          reasons: ["vent 22 km/h"],
          temperatureC: 15,
          humidityPct: 80,
          windKmh: 22,
          precipitationMm: 0,
        },
        {
          at: "2026-06-10T09:00:00.000Z",
          stepHours: 1,
          level: "go",
          reasons: [],
          temperatureC: 16,
          humidityPct: 82,
          windKmh: 6,
          precipitationMm: 0,
        },
      ],
    }),
  ),
  // Réglementation phyto (lot 2) : par défaut, rien à signaler.
  http.post(`*${base}/phyto/check`, () =>
    HttpResponse.json({
      level: "ok",
      checkedAt: new Date().toISOString(),
      referential: "2026.11.07.1",
      checks: [],
      reason: null,
    }),
  ),
  http.get(`*${base}/interventions/:id/compliance`, () =>
    HttpResponse.json({
      level: "ok",
      checkedAt: new Date().toISOString(),
      referential: "2026.11.07.1",
      checks: [],
      reason: null,
    }),
  ),
  http.get(`*${base}/phyto/ift`, () =>
    HttpResponse.json({
      campaign: 2026,
      total: 0,
      segments: {},
      pendingInterventions: 0,
      parcels: [],
    }),
  ),
  http.get(`*${base}/phyto/parcels/:id/delays`, () =>
    HttpResponse.json({ reentry: null, harvest: null }),
  ),
  http.get(`*${base}/activities`, () =>
    HttpResponse.json({ items: demoActivities }),
  ),
  // Référentiels du ministère (registre phyto réglementaire, lot X).
  http.get(`*${base}/reference/phyto-crops`, () =>
    HttpResponse.json({
      items: [
        { code: "27001", label: "Vigne", oepp: "VITVI", bbchRef: "Vigne" },
        { code: "55501", label: "Maïs", oepp: "ZEAMX", bbchRef: "Maïs" },
        {
          code: "53001",
          label: "Ray Grass",
          oepp: "LOLPE",
          bbchRef: "Graminées",
        },
      ],
    }),
  ),
  http.get(`*${base}/reference/bbch`, ({ request }) =>
    HttpResponse.json({
      items:
        new URL(request.url).searchParams.get("crop") === "27001"
          ? [
              {
                code: "SP_27001_53",
                label: "BBCH 53",
                description: "les inflorescences sont clairement visibles",
              },
              {
                code: "SP_27001_57",
                label: "BBCH 57",
                description:
                  "les inflorescences sont développées ; les fleurs se séparent",
              },
              {
                code: "SP_27001_65",
                label: "BBCH 65",
                description: "pleine floraison : 50 % des capuchons tombés",
              },
            ]
          : [],
    }),
  ),
  http.get(`*${base}/certifications`, () =>
    HttpResponse.json({
      items: [
        {
          id: "00000000-0000-7000-8000-0000000000f9",
          landParcelId: "00000000-0000-7000-8000-0000000000a0",
          kind: "organic",
          level: "certified",
          label: null,
          certifier: "Ecocert",
          reference: null,
          startedOn: "2020-01-01",
          stoppedOn: null,
        },
      ],
    }),
  ),
  http.get(`*${base}/phyto/status`, () =>
    HttpResponse.json({
      referential: {
        phytosanitary: "2026.11.07.1",
        taxonomy: "2026.10.07.1",
        loadedAt: "2026-11-08T11:00:00.000Z",
      },
      water: {
        syncedAt: "2026-11-08T11:05:00.000Z",
        items: 12,
        lastError: null,
      },
      articles: { phyto: 1, linked: 1, withoutAmm: 0, unknownAmm: 0 },
    }),
  ),
  http.get(`*${base}/phyto/articles`, () =>
    HttpResponse.json({
      items: [
        {
          id: demoArticles[0]!.id,
          name: demoArticles[0]!.name,
          unit: "liter",
          amm: "2100001",
          product: { name: "GUILD", state: "authorized", stoppedOn: null },
          hazards: ["SGH07", "SGH09"],
          risks: [
            { code: "H319", phrase: "Provoque une sévère irritation des yeux" },
            {
              code: "H410",
              phrase:
                "Très toxique pour les organismes aquatiques, entraîne des effets néfastes à long terme",
            },
          ],
          reentryDelayHours: 6,
          operatorProtection:
            "Pendant le mélange/chargement : gants en nitrile.",
          restrictedMentions: null,
          mixCodes: [1, 3],
          organic: false,
          biocontrol: false,
        },
      ],
    }),
  ),
  http.get(`*${base}/procedures`, () => HttpResponse.json(demoProcedures)),
  // Itinéraires techniques (lot IT1) : aucun dans la ferme de démonstration.
  http.get(`*${base}/technical-itineraries`, () =>
    HttpResponse.json({ items: [] }),
  ),
  // Temps de travaux (lot IT4) : aucun matériel rattaché au barème.
  http.get(`*${base}/equipments-rates`, () => HttpResponse.json({ items: [] })),
  // Matériels et entretien (lots I à K) : liste résumée, plan vide, aucune échéance.
  http.get(`*${base}/equipments`, () =>
    HttpResponse.json({
      items: demoEquipments.map((e) => ({
        id: e.id,
        name: e.name,
        kind: e.kind,
        state: e.state ?? null,
        brand: null,
        brandId: null,
        model: null,
        serialNumber: null,
        year: null,
        meterUnit: e.kind === "tractor" ? "hours" : null,
        logoAssetId: null,
        logoSource: null,
        lastReading: null,
        tracked: false,
        due: null,
        spraying: null,
        workingWidthM: null,
      })),
    }),
  ),
  http.get(`*${base}/equipments/:id/maintenance`, ({ params, request }) =>
    HttpResponse.json({
      equipmentId: params.id,
      at:
        new URL(request.url).searchParams.get("at") ?? new Date().toISOString(),
      settings: { soonHours: 50, soonMonths: 1 },
      usageNow: null,
      model: null,
      operations: [],
      fluids: [],
      parts: [],
    }),
  ),
  http.get(`*${base}/maintenance/due`, () =>
    HttpResponse.json({ items: [], byEquipment: {} }),
  ),
  http.get(`*${base}/people`, () => page(demoPeople)),
  http.get(`*${base}/people/:id/work`, () =>
    HttpResponse.json({
      at: "2026-06-30",
      periods: {
        week: { from: "2026-06-29", to: "2026-07-06", hours: 4 },
        month: { from: "2026-06-01", to: "2026-07-01", hours: 21.5 },
        campaign: {
          from: "2026-01-01",
          to: "2027-01-01",
          hours: 64,
          label: "Campagne 2026",
        },
        last12: { from: "2025-07-01", to: "2026-07-01", hours: 120 },
      },
      byMonth: [
        "2025-07",
        "2025-08",
        "2025-09",
        "2025-10",
        "2025-11",
        "2025-12",
        "2026-01",
        "2026-02",
        "2026-03",
        "2026-04",
        "2026-05",
        "2026-06",
      ].map((month, i) => ({
        month,
        hours: [12, 9, 14, 6, 0, 0, 2, 4, 8, 12, 16.5, 21.5][i]!,
      })),
      byActivity: [
        {
          activityId: "00000000-0000-7000-8000-000000000701",
          name: "Vigne",
          hours: 52,
        },
        { activityId: null, name: "Sans activité", hours: 12 },
      ],
      byProcedure: [
        { procedure: "spraying", hours: 40 },
        { procedure: "plowing", hours: 24 },
      ],
    }),
  ),
  http.get(`*${base}/people/:id/interventions`, () =>
    HttpResponse.json({
      items: [
        {
          id: "00000000-0000-7000-8000-000000000401",
          date: "2026-06-10",
          procedure: "spraying",
          hours: 3.5,
          parcels: ["Les Rouffiats"],
          equipments: ["Tracteur"],
        },
      ],
      nextCursor: null,
    }),
  ),
  http.get(`*${base}/people/:id`, ({ params }) => {
    const sheet = demoPersonSheet(String(params.id));
    return sheet
      ? HttpResponse.json(sheet)
      : HttpResponse.json(
          { title: "Personne introuvable", status: 404 },
          { status: 404 },
        );
  }),
  // Contrôles HVE et AB (lot CT1) : une parcelle de démo est certifiée AB depuis 2020.
  http.get(`*${base}/control/availability`, () =>
    HttpResponse.json({ hve: false, ab: true }),
  ),
  http.post(`*${base}/control/check`, () => HttpResponse.json({ check: null })),
  // Assolement (lot AS2b) : pas encore d'assolement ; les tests de l'écran posent les leurs.
  http.get(`*${base}/crop-plans`, () => HttpResponse.json([])),
  // Module économique (temps 3) : aucun prix, aucun repère par défaut.
  http.get(`*${base}/crop-plans/:year/eco-context`, ({ params }) =>
    HttpResponse.json({
      year: Number(params.year),
      department: null,
      activities: [],
      labour: null,
    }),
  ),
  http.get(`*${base}/crop-plans/:year/eco-previous`, ({ params }) =>
    HttpResponse.json({
      year: Number(params.year) - 1,
      productions: [],
      works: [],
      articles: {},
    }),
  ),
  http.get(`*${base}/prices/suggestions/articles`, () =>
    HttpResponse.json({ items: [] }),
  ),
  http.get(`*${base}/prices/suggestions/products`, () =>
    HttpResponse.json({ department: null, items: [] }),
  ),
  http.get(`*${base}/prices`, () => HttpResponse.json({ items: [] })),
  http.get(`*${base}/crop-plans/:year`, () =>
    HttpResponse.json({ title: "Introuvable", status: 404 }, { status: 404 }),
  ),
  http.get(`*${base}/settings/certification`, () =>
    HttpResponse.json({
      hveCampaignStartMd: "01-01",
      hveMethod: "campaign",
      hveIftScale: "current",
      hveBeaujolais: null,
      hveLivestock: null,
      rotationYears: 5,
      rotationSameSpeciesMax: 2,
      organicNitrogenPeriod: "calendar",
      abNotifiedOn: null,
      abCommittedOn: null,
    }),
  ),
  http.get(`*${base}/control/ab/seeds`, ({ request }) =>
    HttpResponse.json({
      campaign: Number(new URL(request.url).searchParams.get("campaign")),
      items: [
        {
          articleId: "00000000-0000-7000-8000-0000000000e1",
          name: "Blé Renan",
          organicStatus: "conventional",
          seedTreated: false,
          firstSownOn: "2026-10-20",
          parcels: ["Les Rouffiats"],
        },
      ],
    }),
  ),
  http.get(`*${base}/seed-derogations`, () => HttpResponse.json({ items: [] })),
  http.post(`*${base}/seed-derogations`, async ({ request }) =>
    HttpResponse.json(
      { id: crypto.randomUUID(), ...((await request.json()) as object) },
      { status: 201 },
    ),
  ),
  http.put(
    `*${base}/articles/:id/organic`,
    () => new HttpResponse(null, { status: 204 }),
  ),
  http.get(`*${base}/control/hve/iae`, ({ request }) =>
    HttpResponse.json({
      campaign: Number(new URL(request.url).searchParams.get("campaign")),
      items: [
        {
          id: "00000000-0000-7000-8000-0000000000c1",
          label: "Haie",
          capType: "V4",
          type: "hedge",
          proposed: true,
          validated: false,
          shared: false,
          quantity: 420,
          unit: "m",
          equivalentM2: 8400,
          onArable: true,
        },
      ],
    }),
  ),
  http.put(
    `*${base}/landscape-features/:id/hve`,
    () => new HttpResponse(null, { status: 204 }),
  ),
  http.get(`*${base}/control/hve/questionnaire`, ({ request }) =>
    HttpResponse.json({
      id: null,
      campaign: Number(new URL(request.url).searchParams.get("campaign")),
      answers: {
        biodiversity: {},
        phyto: {},
        fertilization: {},
        irrigation: {},
      },
      updatedAt: null,
    }),
  ),
  http.put(`*${base}/control/hve/questionnaire`, async ({ request }) =>
    HttpResponse.json({
      id: "00000000-0000-7000-8000-0000000000d1",
      campaign: Number(new URL(request.url).searchParams.get("campaign")),
      answers: await request.json(),
      updatedAt: "2026-11-20T10:00:00.000Z",
    }),
  ),
  http.get(`*${base}/control/hve/irrigated`, ({ request }) => {
    const campaign = Number(new URL(request.url).searchParams.get("campaign"));
    return HttpResponse.json({
      campaign,
      period: { from: `${campaign}-01-01`, to: `${campaign}-12-31` },
      irrigations: 2,
      items: [
        {
          id: "00000000-0000-7000-8000-0000000000a0",
          name: "Les Rouffiats",
          productionId: "00000000-0000-7000-8000-0000000000b0",
          crop: "Maïs",
          droughtTolerant: null,
          sownOn: `${campaign}-04-20`,
          waterSaving: null,
          harvested: true,
        },
      ],
    });
  }),
  http.get(`*${base}/control/ab/parcels`, ({ request }) => {
    const campaign = Number(new URL(request.url).searchParams.get("campaign"));
    return HttpResponse.json({
      campaign,
      period: { from: `${campaign}-01-01`, to: `${campaign}-12-31` },
      items: [
        {
          parcelId: "00000000-0000-7000-8000-0000000000a0",
          name: "Les Rouffiats",
          areaM2: 25_000,
          declaredLevel: "certified",
          startedOn: "2020-01-01",
          conversionStart: "2020-01-01",
          resetBy: null,
          status: "AB",
          productions: [
            {
              id: "00000000-0000-7000-8000-0000000000b0",
              label: "Vigne",
              cycle: "perennial",
              sownOn: "2005-03-01",
              harvestOn: `${campaign}-09-20`,
              status: "AB",
            },
          ],
        },
      ],
    });
  }),
  http.get(`*${base}/control/:kind`, ({ request, params }) => {
    const campaign = Number(new URL(request.url).searchParams.get("campaign"));
    return HttpResponse.json({
      kind: params.kind,
      campaign,
      period: { from: `${campaign}-01-01`, to: `${campaign}-12-31` },
      verdict: "ok",
      sections: [
        {
          id: "perimeter",
          label: "Périmètre",
          level: "ok",
          findings: [
            {
              ruleId: "ab.perimeter",
              level: "ok",
              message:
                "1 parcelle(s) en conversion ou certifiée(s) AB, 2,5 ha sur 12 ha.",
              refs: {},
              source: "Règlement (UE) 2018/848, art. 9.2 et 9.7",
            },
          ],
        },
        ...(params.kind === "hve"
          ? [
              {
                id: "phyto",
                label: "Stratégie phytosanitaire",
                level: "warning",
                points: { got: 16, max: 30, min: 10 },
                findings: [
                  {
                    ruleId: "hve.5.1",
                    level: "ok",
                    message: "1 point(s) : herbicide(s) CMR2 : SULTAN.",
                    points: { got: 1, max: 2 },
                    refs: {},
                    source: "Plan de contrôle HVE niveau 3 V4.4 (2024), §5.1",
                  },
                  {
                    ruleId: "hve.5.5",
                    level: "missing",
                    message:
                      "5.5 Surveillance active des bioagresseurs : à déclarer.",
                    points: { got: 0, max: 3 },
                    refs: {},
                    source: "Plan de contrôle HVE niveau 3 V4.4 (2024), §5.5",
                  },
                ],
              },
            ]
          : []),
      ],
      refsVersion: "2026-11-19.1",
      computedAt: "2026-11-19T08:00:00.000Z",
      exportedAt: null,
      changedSinceExport: false,
    });
  }),
  http.get(`*${base}/registers/phyto`, ({ request }) => {
    const url = new URL(request.url);
    if (url.searchParams.get("format") === "csv") {
      return new HttpResponse("Date;Parcelle\r\n2026-06-10;Les Rouffiats\r\n", {
        headers: { "content-type": "text/csv" },
      });
    }
    return HttpResponse.json({
      campaign: Number(url.searchParams.get("campaign")),
      items: demoPhytoRegister,
    });
  }),
];
