import { describe, expect, it } from "vitest";
import { COGNAC_2022 } from "@fourmy/certification-refs";
import type { ControlFinding } from "@fourmy/contracts";
import { appellationCompliance, type AppellationPlanting, type ComplianceInput, type ComplianceIntervention } from "../src/index.js";

/**
 * Tableau de conformité Cognac (lot VI12) : une ferme inventée avec une
 * infraction par règle donne un avertissement par règle ; sans saisie, les
 * règles sont non évaluables, ou respectées pour une interdiction.
 */
const COGNAC = "Vin destiné à l'élaboration de Cognac Fins Bois";
const p = (over: Partial<AppellationPlanting>): AppellationPlanting => ({
  id: "p1",
  landParcelId: "A",
  varietyLabel: "UGNI BLANC B",
  areaM2: 10_000,
  densityPerHa: 3333,
  rowSpacingCm: 300,
  plantedOn: "2012-04-10",
  productLabel: COGNAC,
  firstProductionCampaign: 2014,
  ...over,
});
const stored = (code: string): ControlFinding => ({ ruleId: `cognac.${code}`, level: "warning", message: `Cognac : ${code}.`, refs: {}, source: "CDC" });
const i = (id: string, procedure: string, codes: string[], over: Partial<ComplianceIntervention> = {}): ComplianceIntervention => ({
  id,
  procedure,
  harvest: false,
  purposes: [],
  budsPerPlant: null,
  findings: codes.map(stored),
  ...over,
});

const base = (over: Partial<ComplianceInput> = {}): ComplianceInput => ({
  rules: COGNAC_2022,
  campaign: 2027,
  today: "2027-04-20",
  plantings: [p({})],
  prunedParcelIds: new Set(["A"]),
  interventions: [],
  plantCounts: [],
  yields: [],
  ...over,
});

const state = (r: ReturnType<typeof appellationCompliance>) => Object.fromEntries(r.rules.map((x) => [x.code, x.state]));

describe("tableau de conformité Cognac", () => {
  it("une infraction par règle : seize avertissements, chacun relié à ce qui l'a déclenché", () => {
    const r = appellationCompliance(
      base({
        plantings: [
          p({}),
          // CG-1 : cépage non admis ; CG-2 : densité trop faible (plantée après 2009).
          p({ id: "p2", landParcelId: "B", varietyLabel: "MERLOT N", areaM2: 1000 }),
          p({ id: "p3", landParcelId: "C", densityPerHa: 2000, plantedOn: "2015-03-01" }),
        ],
        // CG-3 : B et C sans taille.
        prunedParcelIds: new Set(["A"]),
        // CG-6 : 30 % de manquants sur A (au plus 35 % au-delà de 2 900 pieds/ha) et 25 % sur C (au plus 20 %).
        plantCounts: [
          { landParcelId: "A", missingShare: 0.3 },
          { landParcelId: "C", missingShare: 0.25 },
        ],
        // CG-8 : rendement dépassé.
        yields: [{ cru: "Fins Bois", level: "warning", message: "Cognac : 170 hl/ha à 10 % vol en Fins Bois.", parcelIds: ["A"] }],
        interventions: [
          i("t", "vine_pruning", ["CG-4"], { budsPerPlant: 30 }),
          i("h", "mecanical_vine_harvest", ["CG-5", "CG-9"], { harvest: true }),
          i("w", "vine_chemical_weeding", ["CG-7"]),
          i("e", "enological_addition", ["CG-10"]),
          i("c1", "first_heating", ["CG-11", "CG-12", "CG-13"]),
          i("c2", "second_heating", ["CG-14", "CG-15"]),
          i("f", "spirit_casking", ["CG-16"]),
        ],
      }),
    );
    expect(r.rules.map((x) => x.code)).toEqual(Array.from({ length: 16 }, (_, k) => `CG-${k + 1}`));
    expect(r.rules.filter((x) => x.state === "warning")).toHaveLength(16);
    const byCode = new Map(r.rules.map((x) => [x.code, x]));
    expect(byCode.get("CG-3")!.findings[0]!.refs.parcelIds).toEqual(["B", "C"]);
    expect(byCode.get("CG-6")!.findings).toHaveLength(1);
    expect(byCode.get("CG-6")!.findings[0]!.refs.parcelIds).toEqual(["C"]);
    expect(byCode.get("CG-8")!.findings[0]!.refs.parcelIds).toEqual(["A"]);
    expect(byCode.get("CG-9")!.findings[0]!.refs.interventionIds).toEqual(["h"]);
    expect(byCode.get("CG-13")!.findings[0]!.refs.interventionIds).toEqual(["c1"]);
    expect(byCode.get("CG-16")!.source).toContain("Élevage");
    expect(byCode.get("CG-8")!.source).toContain("Rendements");
  });

  it("sans saisie : règles de saisie non évaluables, interdictions respectées", () => {
    const r = appellationCompliance(base());
    expect(state(r)).toMatchObject({
      "CG-1": "ok",
      "CG-2": "ok",
      "CG-3": "ok",
      "CG-4": "unknown",
      "CG-5": "unknown",
      "CG-6": "unknown",
      "CG-7": "ok",
      "CG-8": "unknown",
      "CG-10": "ok",
      "CG-12": "unknown",
      "CG-16": "unknown",
    });
    expect(r.rules.find((x) => x.code === "CG-12")!.note).toBe("Aucune chauffe dans la campagne.");
    expect(r.rules.find((x) => x.code === "CG-7")!.note).toBe("Aucun désherbage chimique saisi.");
  });

  it("saisies sans constat : règles respectées ; une taille sans yeux par pied ne juge pas CG-4", () => {
    const r = appellationCompliance(
      base({
        interventions: [i("t", "vine_pruning", []), i("c", "second_heating", [])],
        plantCounts: [{ landParcelId: "A", missingShare: 0.1 }],
        yields: [{ cru: null, level: "ok", message: null, parcelIds: ["A"] }],
      }),
    );
    expect(state(r)).toMatchObject({ "CG-4": "unknown", "CG-6": "ok", "CG-8": "ok", "CG-12": "ok", "CG-14": "ok", "CG-11": "unknown" });
    expect(r.rules.find((x) => x.code === "CG-14")!.note).toBe("1 saisie contrôlée.");
  });

  it("jeune vigne : pas de taille exigée avant la production ; mesure transitoire de CG-2 sans avertissement", () => {
    const r = appellationCompliance(
      base({
        plantings: [p({ landParcelId: "J", firstProductionCampaign: 2028 }), p({ id: "old", landParcelId: "A", densityPerHa: 2000, plantedOn: "2005-01-01" })],
        prunedParcelIds: new Set(["A"]),
      }),
    );
    expect(state(r)).toMatchObject({ "CG-2": "ok", "CG-3": "ok" });
    expect(r.rules.find((x) => x.code === "CG-2")!.findings[0]!.level).toBe("ok");
  });

  it("sans plantation : règles du vignoble non évaluables", () => {
    const r = appellationCompliance(base({ plantings: [], prunedParcelIds: new Set() }));
    expect(state(r)).toMatchObject({ "CG-1": "unknown", "CG-2": "unknown", "CG-3": "unknown", "CG-6": "unknown" });
  });

  it("plantations en production sans parcelle : CG-3 non évaluable, la note invite à les rattacher", () => {
    const r = appellationCompliance(base({ plantings: [p({ landParcelId: null }), p({ id: "p2", landParcelId: null })], prunedParcelIds: new Set() }));
    expect(r.rules.find((x) => x.code === "CG-3")).toMatchObject({
      state: "unknown",
      note: "Aucune parcelle en production dans la campagne. 2 plantations en production ne sont rattachées à aucune parcelle : rattachez-les pour juger la taille.",
    });
  });

  it("échéances de la campagne 2027 : jours restants au 20 avril 2027", () => {
    const { deadlines } = appellationCompliance(base());
    expect(deadlines.map((d) => [d.id, d.due, d.daysLeft])).toEqual([
      ["reserve_release", "2027-04-23", 3],
      ["claim", "2027-05-01", 11],
      ["assignment", "2027-07-01", 72],
    ]);
    expect(deadlines[1]!.label).toBe("Déclaration de revendication de la récolte 2026, en volume d'alcool pur");
  });
});
