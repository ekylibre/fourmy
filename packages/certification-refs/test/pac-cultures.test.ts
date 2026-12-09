import { describe, it, expect } from "vitest";
import {
  BCAE7_ANNEX1_CODES,
  BCAE7_ANNEX2_GRASSLAND_SAU,
  BCAE7_ANNEX2_LEGUMES,
  BCAE7_CATEGORIES,
  BCAE7_NON_ARABLE_CODES,
  BCAE7_NOT_EXPLOITED,
  CAP_BORDER_CODES,
  CAP_CROPS_2026,
  CAP_HEMP_VARIETIES_2026,
  CAP_IAE_CODES,
  CAP_LEGUMES_LIST_2026,
  CAP_TCR_SPECIES_2026,
  RPG_2026,
  RPG_ALERTS_2026,
  capCrop,
  defaultCapPrecision,
  isCapPrecisionAllowed,
  rpgAlert,
} from "../src/index.js";

/**
 * Codes cultures 2026 de Lexicon (`master_crop_production_cap_codes`,
 * année 2026, 143 codes distincts), relevés le 08/12/2026 : la même
 * nomenclature que `lexicon_cap_codes` dans la base de Fourmy.
 */
const LEXICON_2026 = `
AAR ACP AFG AGR AIL AME ANA ARA ARP ART AVH AVP BCA BDH BDP BEF BFS BOR BTA BTH BTN BTP CAC CAE CAG
CAH CAR CBT CCN CEE CEL CHU CHV CID CIT CML CPL CSA CSS CTG CZH CZP EPE EPI FEV FLA FLP FNU FRA FVL
FVP GES GRA HBL HPC JAC JNO LAV LBF LDH LDP LEC LIF LIH LIP LOT LUZ MCR MCS MDI MID MIS MLC MLF MLG
MLO MLT MOH MOT MPC MRS MSW NOS NOX NVT OAG OEI OHR OIG OLI ORH ORP PAG PCH PEP PEV PFR PHF PHI PHS
PME POR POT PPH PPP PPR PRF PRU PSL PTC PTR PVP PVT PWT RDI RIZ SAG SAI SBO SGH SGP SHD SIN SNE SNU
SOG SOJ SPH SPL SRS TAB TBT TCR TOM TRE TRN TRU TTH TTP VES VNL VRC VRG
`.trim().split(/\s+/);

const codes = CAP_CROPS_2026.map((c) => c.code);

describe("Cultures 2026 : notice « Cultures et précisions »", () => {
  it("143 codes uniques de trois lettres, répartis comme dans la notice", () => {
    expect(codes).toHaveLength(143);
    expect(new Set(codes).size).toBe(143);
    for (const c of codes) expect(c).toMatch(/^[A-Z]{3}$/);
    const perList = Object.fromEntries(
      ["1.1", "1.2", "1.3", "1.4", "1.5", "1.6", "1.7", "1.8", "1.9", "1.10", "1.11", "1.12"].map((l) => [
        l,
        CAP_CROPS_2026.filter((c) => c.list === l).length,
      ]),
    );
    expect(perList).toEqual({
      "1.1": 24, "1.2": 10, "1.3": 22, "1.4": 7, "1.5": 4, "1.6": 5,
      "1.7": 7, "1.8": 23, "1.9": 14, "1.10": 9, "1.11": 12, "1.12": 6,
    });
  });

  it("contrôle croisé avec Lexicon 2026 : aucun écart dans un sens ni dans l'autre", () => {
    expect(codes.filter((c) => !LEXICON_2026.includes(c))).toEqual([]);
    expect(LEXICON_2026.filter((c) => !codes.includes(c))).toEqual([]);
  });

  it("précisions à 3 chiffres, uniques et croissantes dans chaque code", () => {
    for (const crop of CAP_CROPS_2026) {
      const ps = crop.precisions.map((x) => x.code);
      for (const x of ps) expect(x, crop.code).toMatch(/^\d{3}$/);
      expect([...ps].sort(), crop.code).toEqual(ps);
      expect(new Set(ps).size, crop.code).toBe(ps.length);
      expect(crop.precisionKind === "list", crop.code).toBe(ps.length > 0);
    }
  });

  it("un code par catégorie de surface et par catégorie écorégime", () => {
    expect(capCrop("BTH")).toMatchObject({ landCategory: "TA", ecoCategory: "cereales-hiver", list: "1.1" });
    expect(capCrop("MIS")).toMatchObject({ ecoCategory: "cereales-printemps" });
    expect(capCrop("CZH")).toMatchObject({ ecoCategory: "oleagineux-hiver" });
    expect(capCrop("TRN")).toMatchObject({ ecoCategory: "oleagineux-printemps" });
    expect(capCrop("BTN")).toMatchObject({ ecoCategory: "plantes-sarclees" });
    expect(capCrop("PTR")).toMatchObject({ ecoCategory: "prairies-jacheres" });
    expect(capCrop("PPH")).toMatchObject({ landCategory: "PP", ecoCategory: "PP" });
    expect(capCrop("VRC")).toMatchObject({ landCategory: "CP", ecoCategory: "CP" });
    expect(capCrop("HBL")).toMatchObject({ landCategory: "CP-TA", ecoCategory: "autres-cultures" });
    expect(capCrop("SNE")).toMatchObject({ landCategory: "NA", ecoCategory: "sans-objet" });
    expect(capCrop("SBO")).toMatchObject({ landCategory: "SB" });
    expect(capCrop("JNO")).toMatchObject({ ecoCategory: "non-prise-en-compte" });
    expect(capCrop("CID")).toMatchObject({ landCategory: "selon-cultures", precisionKind: "inter-row" });
    expect(capCrop(" bor ")).toMatchObject({ landCategory: "selon-parcelle", precisionKind: "attached-parcel" });
    expect(capCrop("XXX")).toBeUndefined();
  });

  it("liste 1.3 : 22 légumineuses, toutes TA et « Protéagineux et légumineuses fourragères »", () => {
    expect(CAP_LEGUMES_LIST_2026).toHaveLength(22);
    for (const c of CAP_LEGUMES_LIST_2026) {
      expect(capCrop(c), c).toMatchObject({ list: "1.3", landCategory: "TA", ecoCategory: "proteagineux-legumineuses" });
    }
    // MPC, MLC (liste 1.4) et MLG (liste 1.5) ont la même catégorie écorégime, hors liste 1.3
    for (const c of ["MPC", "MLC", "MLG"]) {
      expect(capCrop(c)!.ecoCategory).toBe("proteagineux-legumineuses");
      expect(CAP_LEGUMES_LIST_2026).not.toContain(c);
    }
  });

  it("précisions : défaut « récolte en grains », trous de la notice, listes 2.1 et 2.2", () => {
    expect(defaultCapPrecision("BTH")).toBe("001");
    expect(defaultCapPrecision("PPH")).toBeUndefined();
    expect(isCapPrecisionAllowed("BTH", "002")).toBe(true);
    expect(isCapPrecisionAllowed("BTH", "003")).toBe(false);
    expect(isCapPrecisionAllowed("MID", "")).toBe(true);
    expect(isCapPrecisionAllowed("MID", "001")).toBe(false);
    expect(isCapPrecisionAllowed("AAR", "003")).toBe(false);
    expect(isCapPrecisionAllowed("AAR", "013")).toBe(true);
    expect(isCapPrecisionAllowed("CHV", "070")).toBe(false);
    expect(isCapPrecisionAllowed("CHV", "037")).toBe(true);
    expect(isCapPrecisionAllowed("TCR", "011")).toBe(true);
    expect(isCapPrecisionAllowed("BOR", "")).toBe(false);
    expect(isCapPrecisionAllowed("BOR", "3")).toBe(true);
    expect(CAP_HEMP_VARIETIES_2026.size).toBe(123);
    expect(CAP_HEMP_VARIETIES_2026.get("000")).toBe("Autre");
    expect(CAP_TCR_SPECIES_2026.size).toBe(11);
  });

  it("jachères et bordures IAE : coefficient 1,5 pour la jachère mellifère", () => {
    expect(CAP_IAE_CODES).toEqual(["JAC", ...CAP_BORDER_CODES]);
    const jac = capCrop("JAC")!.precisions;
    expect(jac.map((x) => [x.code, x.iaeCoefficient])).toEqual([["001", 1], ["002", 1.5], ["003", 1], ["004", 1], ["005", 1]]);
  });
});

describe("BCAE 7 et nomenclature 2026", () => {
  it("tous les codes de l'annexe 4, de l'annexe 1 et des listes de la BCAE 7 sont connus", () => {
    const bcae7 = [
      ...BCAE7_CATEGORIES.flatMap((c) => c.codes),
      ...BCAE7_ANNEX1_CODES,
      ...BCAE7_NON_ARABLE_CODES,
      ...BCAE7_NOT_EXPLOITED,
      ...BCAE7_ANNEX2_GRASSLAND_SAU,
    ];
    expect(bcae7.filter((c) => !capCrop(c))).toEqual([]);
  });

  it("légumineuses de l'exemption = liste 1.3 de la notice (MLC et MPC retirés)", () => {
    expect(BCAE7_ANNEX2_LEGUMES).toEqual(CAP_LEGUMES_LIST_2026);
    expect(BCAE7_ANNEX2_LEGUMES).not.toContain("MLC");
    expect(BCAE7_ANNEX2_LEGUMES).not.toContain("MPC");
  });

  it("les codes que la BCAE 7 tient pour non arables ne sont pas des TA dans la notice, sauf la jachère sanitaire", () => {
    const taInNonArable = BCAE7_NON_ARABLE_CODES.filter((c) => capCrop(c)!.landCategory === "TA");
    expect(taInNonArable.sort()).toEqual(["JNO"]);
  });
});

describe("RPG 2026 : alertes graphiques et seuils", () => {
  it("27 alertes, numéros uniques, codes telepac, pages 34 à 48", () => {
    expect(RPG_ALERTS_2026).toHaveLength(27);
    expect(new Set(RPG_ALERTS_2026.map((a) => a.number)).size).toBe(27);
    for (const a of RPG_ALERTS_2026) {
      expect(a.code, a.label).toMatch(/^([A-Z]{2}\d{2}b?|610)$/);
      expect(a.page).toBeGreaterThanOrEqual(34);
      expect(a.page).toBeLessThanOrEqual(48);
    }
    expect(RPG_ALERTS_2026.filter((a) => a.level === "blocking")).toHaveLength(15);
  });

  it("seuils de 50 m² des chevauchements et de la couverture", () => {
    for (const code of ["IP03", "IP14", "IP04"]) {
      const alert = RPG_ALERTS_2026.find((a) => a.code === code)!;
      expect(alert.level).toBe("blocking");
      expect(alert.thresholdM2).toBe(RPG_2026.overlapToleranceM2);
    }
    expect(rpgAlert(737)).toMatchObject({ code: "RP03", level: "info", thresholdM2: 50 });
    expect(RPG_2026.landscape.hedgeMaxWidthM).toBe(20);
    expect(RPG_2026.landscape.groveMaxM2).toBe(5000);
  });
});
