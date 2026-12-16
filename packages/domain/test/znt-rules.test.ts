import { describe, it, expect } from "vitest";
import {
  checkTreatment,
  DEFAULT_ZNT_SETTINGS,
  isCmr1,
  isHighCrop,
  receptorZnt,
  zntSettingsOf,
  type FarmZntSettings,
  type ParcelContext,
  type PhytoProductRef,
  type TreatmentCheckInput,
  type ZntInput,
} from "../src/index.js";

/** ZNT bâtiments (#222) : règles de distance et indicateur du contrôle. Données inventées. */

const VINE = ["vitis", "vitaceae", "plant", "bioproduct"];
const MAIZE = ["zea_mays", "zea", "poaceae", "plant", "bioproduct"];
const charter: FarmZntSettings = { ...DEFAULT_ZNT_SETTINGS, charter: { department: "de la Charente", approvedOn: "2022-06-01" } };
const input = (patch: Partial<ZntInput> = {}): ZntInput => ({
  product: { amm: "9999001", hazardCodes: [], exempt: false },
  highCrop: true,
  driftReductionPct: null,
  settings: DEFAULT_ZNT_SETTINGS,
  ...patch,
});
const of = (list: ReturnType<typeof receptorZnt>, category: string) => list.find((d) => d.category === category);

describe("receptorZnt : distances riverains", () => {
  it("10 m en culture haute, 5 m en culture basse, sans mention dans l'autorisation", () => {
    expect(of(receptorZnt(input()), "dwelling")).toMatchObject({ distanceM: 10, reduced: false, reason: "10 m (culture haute, sans mention dans l'autorisation)" });
    expect(of(receptorZnt(input({ highCrop: false })), "dwelling")?.distanceM).toBe(5);
  });

  it("charte et matériel anti-dérive : 10 → 5 m (66 %), 10 → 3 m (90 %), 5 → 3 m", () => {
    expect(of(receptorZnt(input({ settings: charter, driftReductionPct: 66 })), "dwelling")).toMatchObject({
      distanceM: 5,
      reduced: true,
      reason: "10 m (culture haute, sans mention dans l'autorisation), réduite à 5 m (charte de la Charente, pulvérisateur à 66 %)",
    });
    expect(of(receptorZnt(input({ settings: charter, driftReductionPct: 90 })), "dwelling")?.distanceM).toBe(3);
    expect(of(receptorZnt(input({ settings: charter, driftReductionPct: 75, highCrop: false })), "dwelling")?.distanceM).toBe(3);
  });

  it("pas de réduction sans charte ou sans matériel", () => {
    expect(of(receptorZnt(input({ driftReductionPct: 90 })), "dwelling")?.distanceM).toBe(10);
    expect(of(receptorZnt(input({ settings: charter })), "dwelling")?.distanceM).toBe(10);
  });

  it("CMR 1 et perturbateur endocrinien : 20 m, jamais réduits", () => {
    const cmr = receptorZnt(input({ product: { amm: "9999002", hazardCodes: ["H350"], exempt: false }, settings: charter, driftReductionPct: 90 }));
    expect(of(cmr, "dwelling")).toMatchObject({ distanceM: 20, reduced: false, reason: "20 m (produit CMR 1, sans réduction possible)" });
    const pe = { ...charter, products: { "9999001": { endocrine: true } } };
    expect(of(receptorZnt(input({ settings: pe, driftReductionPct: 90 })), "dwelling")?.distanceM).toBe(20);
  });

  it("distance de l'autorisation : prioritaire, non réductible", () => {
    const own = { ...charter, products: { "9999001": { authorizationM: 50 } } };
    expect(of(receptorZnt(input({ settings: own, driftReductionPct: 90 })), "dwelling")).toMatchObject({ distanceM: 50, reason: "50 m (distance de l'autorisation du produit)" });
  });

  it("biocontrôle exempté des riverains ; les lieux vulnérables gardent leur distance", () => {
    const list = receptorZnt(input({ product: { amm: "9999003", hazardCodes: [], exempt: true } }));
    expect(of(list, "dwelling")).toBeUndefined();
    expect(of(list, "vulnerable")?.distanceM).toBe(10);
  });

  it("lieux vulnérables jamais réduits, au moins la distance riverains de base", () => {
    expect(of(receptorZnt(input({ settings: charter, driftReductionPct: 90 })), "vulnerable")).toMatchObject({ distanceM: 10, reduced: false });
    const cmr = receptorZnt(input({ product: { amm: "x", hazardCodes: ["H360FD"], exempt: false } }));
    expect(of(cmr, "vulnerable")?.distanceM).toBe(20);
  });

  it("habitation de la ferme, élevage, autres : réglage de la ferme ; 0 = pas de ZNT", () => {
    expect(of(receptorZnt(input()), "farm_dwelling")?.distanceM).toBe(10);
    expect(of(receptorZnt(input()), "livestock")).toBeUndefined();
    const s = { ...DEFAULT_ZNT_SETTINGS, farmDwelling: 2 as const, livestockM: 50 };
    expect(of(receptorZnt(input({ settings: s })), "farm_dwelling")?.distanceM).toBe(2);
    expect(of(receptorZnt(input({ settings: s })), "livestock")?.distanceM).toBe(50);
  });

  it("distance plus grande voulue par la ferme pour un produit", () => {
    const s = { ...DEFAULT_ZNT_SETTINGS, products: { "9999001": { extraM: 15 } } };
    expect(of(receptorZnt(input({ settings: s })), "dwelling")).toMatchObject({ distanceM: 15, reason: "15 m (distance choisie par la ferme pour ce produit)" });
  });
});

describe("classements", () => {
  it("culture haute d'après la lignée, corrigeable", () => {
    expect(isHighCrop(VINE)).toBe(true);
    expect(isHighCrop(["malus_domestica", "malus", "rosaceae"])).toBe(true);
    expect(isHighCrop(MAIZE)).toBe(false);
    expect(isHighCrop(null)).toBe(false);
    expect(isHighCrop(MAIZE, true)).toBe(true);
    expect(isHighCrop(VINE, false)).toBe(false);
  });

  it("CMR 1 par les mentions de danger", () => {
    expect(isCmr1(["H340"])).toBe(true);
    expect(isCmr1(["H302", "H360Fd"])).toBe(true);
    expect(isCmr1(["H341", "H351", "H361d"])).toBe(false);
  });

  it("réglage enregistré partiel complété par les défauts", () => {
    expect(zntSettingsOf({ livestockM: 20 })).toEqual({ ...DEFAULT_ZNT_SETTINGS, livestockM: 20 });
    expect(zntSettingsOf(null)).toEqual(DEFAULT_ZNT_SETTINGS);
  });
});

describe("checkTreatment : indicateur znt_buildings", () => {
  const product: PhytoProductRef = { amm: "9999001", name: "FONGI TEST", state: "authorized", startedOn: "2015-01-01", stoppedOn: null, reentryDelayHours: null, natures: ["Fongicide"] };
  const parcel = (patch: Partial<ParcelContext> = {}): ParcelContext => ({
    id: "p1",
    name: "Vigne du bourg",
    treatedHa: 1.2,
    lineage: VINE,
    cultivationLabel: "Vigne",
    waterLoaded: true,
    waterDistanceM: null,
    waterName: null,
    previousApplications: 0,
    nextHarvestAt: null,
    receptorsLoaded: true,
    receptors: [{ category: "dwelling", distanceM: 7.2, label: null }],
    ...patch,
  });
  const check = (patch: Partial<TreatmentCheckInput> = {}, parcels = [parcel()]) =>
    checkTreatment({
      at: "2025-06-10T08:00:00.000Z",
      article: { name: "Fongi test", amm: "9999001", unit: "Litre" },
      dose: { quantity: 1, per: "hectare" },
      product,
      usages: [
        { id: "u", cropLabel: "Vigne", species: ["vitis"], targetLabel: "Mildiou", doseQuantity: 2, doseUnitLabel: "L/ha", preHarvestDelayDays: null, applicationsCount: null, untreatedBufferAquatic: null, state: "authorized", decisionDate: null, isDerogation: false, derogationStartedOn: null, derogationStoppedOn: null },
      ],
      cropsets: {},
      parcels,
      znt: { settings: DEFAULT_ZNT_SETTINGS, driftReductionPct: null },
      ...patch,
    });
  const ind = (c: ReturnType<typeof check>) => c.indicators.find((i) => i.code === "znt_buildings");

  it("Z1 : habitation à 7 m d'une vigne, ZNT de 10 m : alerte enregistrable", () => {
    const c = check();
    expect(ind(c)).toEqual({
      code: "znt_buildings",
      level: "warning",
      message: "ZNT bâtiments non respectée : Habitation à 7 m de Vigne du bourg, ZNT de 10 m (10 m (culture haute, sans mention dans l'autorisation)). Réduisez la zone travaillée.",
    });
    expect(c.level).toBe("warning");
    expect(c.receptorZnt?.find((z) => z.category === "dwelling")?.distanceM).toBe(10);
  });

  it("Z2 : charte et pulvérisateur à 66 % : 5 m, respectée", () => {
    const c = check({ znt: { settings: charter, driftReductionPct: 66 } });
    expect(ind(c)?.level).toBe("ok");
    expect(ind(c)?.message).toMatch(/^ZNT riverains de 5 m respectée/);
  });

  it("Z3 : produit CMR 1 : 20 m malgré la charte", () => {
    const c = check({ product: { ...product, hazardCodes: ["H350"] }, znt: { settings: charter, driftReductionPct: 90 } });
    expect(ind(c)?.level).toBe("warning");
    expect(ind(c)?.message).toMatch(/ZNT de 20 m/);
  });

  it("Z11 : bâtiments non chargés : distance non vérifiée", () => {
    const c = check({}, [parcel({ receptorsLoaded: false, receptors: [] })]);
    expect(ind(c)).toMatchObject({ level: "info", message: "ZNT bâtiments : bâtiments IGN non chargés autour de la ferme, distance non vérifiée." });
  });

  it("aucun indicateur quand le contexte n'est pas fourni (appelants anciens)", () => {
    expect(ind(check({ znt: undefined }))).toBeUndefined();
    expect(ind(check({}, [parcel({ receptorsLoaded: undefined, receptors: undefined })]))).toBeUndefined();
  });

  it("culture basse : 5 m, l'habitation à 7 m est hors ZNT", () => {
    const c = check({}, [parcel({ lineage: MAIZE, highCrop: undefined })]);
    expect(ind(c)?.level).toBe("ok");
  });
});
