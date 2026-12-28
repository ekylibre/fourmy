import { describe, expect, it } from "vitest";
import type { ContainerContents } from "@fourmy/contracts";
import { beforeHeating, flowIssues, heatingFlow, type FractionRow } from "../src/features/cellar/heatingFlow";
import { heatingPreview } from "../src/features/interventions/DistillationFields";

/**
 * Calcul unique de la chauffe (claudedocs/conception_schema_distillation.md,
 * D1 à D6) : parts, avant et après, rattachement des refus et alertes.
 * Données inventées.
 */
const WINE = "00000000-0000-7000-8000-0000000000e1";
const BROUILLIS = "00000000-0000-7000-8000-0000000000e2";
const contents = (containerId: string, volumeL: number, abv: number | null): ContainerContents => ({
  containerId,
  at: "2026-12-01T07:59:59.000Z",
  volumeL,
  pureAlcoholL: abv === null ? null : (volumeL * abv) / 100,
  abv,
  composition: [],
  lastMovements: [],
});
const before = new Map([
  [WINE, contents(WINE, 20_000, 10)],
  [BROUILLIS, contents(BROUILLIS, 1_000, 30)],
]);
const containers = [
  { id: WINE, name: "Cuve vin", capacityL: 20_000 },
  { id: BROUILLIS, name: "Cuve brouillis", capacityL: 2_000 },
];
const still = { id: "s1", name: "Alambic", boilerHl: 30, chargeHl: 25, firstHeatingOnly: false };
const fraction = (kind: FractionRow["kind"], volumeL: number | string, abv: number | string, containerId: string | null = null): FractionRow => ({ kind, volumeL, abv, containerId });

const first = (fractions: FractionRow[], chargeL: number | string = 2_500) =>
  heatingFlow({ procedure: "first_heating", sources: [{ containerId: WINE, volumeL: chargeL }], fractions, before, containers, stills: [still] });

describe("heatingFlow", () => {
  it("parts du volume et de l'alcool pur, cuves avant et après, TAV après mélange", () => {
    const flow = first([fraction("brouillis", 800, 28, BROUILLIS), fraction("heads", 25, 70), fraction("tails", 400, 5)]);
    expect(flow.charges).toHaveLength(1);
    expect(flow.charges[0]).toMatchObject({ name: "Cuve vin", before: { volumeL: 20_000, abv: 10, fill: 1 }, after: { volumeL: 17_500, abv: 10, fill: 0.875 } });
    expect(flow.still).toMatchObject({ names: ["Alambic"], declaredL: 2_500, chargeL: 2_500, load: 1 });
    const brouillis = flow.fractions.find((f) => f.kind === "brouillis")!;
    expect(brouillis.shareOfCharge).toBeCloseTo(0.32);
    expect(brouillis.pureAlcoholL).toBeCloseTo(224);
    expect(brouillis.shareOfPureAlcohol).toBeCloseTo(224 / 250);
    // 1 000 l à 30 % + 800 l à 28 % = 1 800 l à (300 + 224) / 1 800 = 29,11 %.
    expect(brouillis.tank).toMatchObject({ name: "Cuve brouillis", before: { volumeL: 1_000, fill: 0.5 }, after: { volumeL: 1_800, fill: 0.9 } });
    expect(brouillis.tank!.after.abv).toBeCloseTo(29.11, 2);
    expect(flow.fractions.find((f) => f.kind === "heads")!.tank).toBeNull(); // écartée
    expect(flow.balance).toMatchObject({ chargeL: 2_500, chargePureAlcoholL: 250, outputL: 1_225 });
    expect(flow.balance.lossL).toBeCloseTo(1_275);
    expect(flow.balance.yield).toBeCloseTo((224 + 17.5 + 20) / 250);
  });

  it("fractions dans l'ordre d'écoulement : têtes, brouillis ou cœur, secondes, queues", () => {
    const flow = first([fraction("brouillis", "", ""), fraction("heads", "", ""), fraction("tails", "", "")]);
    expect(flow.fractions.map((f) => f.kind)).toEqual(["heads", "brouillis", "tails"]);
    expect(flow.fractions.map((f) => f.row)).toEqual([1, 0, 2]);
    expect(flow.fractions[0]).toMatchObject({ volumeL: null, abv: null, shareOfCharge: null, pureAlcoholL: null });
  });

  it("charge « tout le contenu » ; TAV inconnu : alcool pur et parts inconnus", () => {
    const all = first([fraction("brouillis", 800, 28)], "");
    expect(all.balance.chargeL).toBe(20_000);
    expect(all.charges[0]!.after.volumeL).toBe(0);
    const unknown = heatingFlow({
      procedure: "first_heating",
      sources: [{ containerId: WINE, volumeL: 2_500 }],
      fractions: [fraction("brouillis", 800, 28)],
      before: new Map([[WINE, contents(WINE, 20_000, null)]]),
      containers,
      stills: [],
    });
    expect(unknown.balance.chargePureAlcoholL).toBeNull();
    const typed = heatingFlow({
      procedure: "first_heating",
      sources: [{ containerId: WINE, volumeL: 2_500, abv: 10 }],
      fractions: [],
      before: new Map([[WINE, contents(WINE, 20_000, null)]]),
      containers,
      stills: [],
    });
    expect(typed.charges[0]).toMatchObject({ before: { abv: 10 }, after: { abv: 10 } }); // TAV saisi sur la charge
    expect(unknown.fractions[0]!.shareOfPureAlcohol).toBeNull();
    expect(unknown.fractions[0]!.shareOfCharge).toBeCloseTo(0.32);
    expect(unknown.still).toMatchObject({ names: [], declaredL: null, load: null });
  });

  it("chaque refus et alerte est rattaché à sa carte (D6)", () => {
    const back = first([fraction("brouillis", 800, 28, WINE)]);
    expect(back.fractions[0]!.issues).toEqual([{ level: "error", message: "Une fraction ne peut pas retourner dans un contenant de la charge." }]);
    expect(back.charges[0]!.issues).toHaveLength(1);

    const same = first([fraction("brouillis", 800, 28, BROUILLIS), fraction("tails", 100, 5, BROUILLIS)]);
    expect(same.fractions.filter((f) => f.issues.some((i) => i.message.startsWith("Deux fractions")))).toHaveLength(2);

    const twice = heatingFlow({ procedure: "first_heating", sources: [{ containerId: WINE, volumeL: 100 }, { containerId: WINE, volumeL: 100 }], fractions: [], before, containers, stills: [] });
    expect(twice.charges).toHaveLength(1);
    expect(twice.charges[0]!.issues[0]!.message).toBe("Un même contenant est choisi deux fois dans la charge.");

    const over = first([fraction("brouillis", 3_000, 28)]);
    expect(over.balance.issues.map((i) => i.level)).toEqual(["error", "warning"]);

    const big = first([], 3_000);
    expect(big.still.issues).toEqual([{ level: "warning", message: "Charge de 30 hl : Alambic est déclaré pour 25 hl." }]);
  });

  it("une cuve de sortie qui déborde porte l'alerte", () => {
    const flow = first([fraction("brouillis", 1_200, 28, BROUILLIS)]);
    const message = /^Cuve brouillis : 2\s200 l après la chauffe, au-delà de sa capacité \(2\s000 l\)\.$/u;
    expect(flow.fractions[0]!.tank!.issues).toEqual([{ level: "warning", message: expect.stringMatching(message) }]);
    expect(flowIssues(flow).warnings).toContainEqual(expect.stringMatching(message));
  });

  it("heatingPreview reste la même vue : totaux, refus et alertes", () => {
    const fractions = [fraction("brouillis", 800, 28, WINE), fraction("heads", 25, 70)];
    const p = heatingPreview("first_heating", [{ containerId: WINE, volumeL: 2_500 }], fractions, before, [still]);
    expect(p).toMatchObject({ chargeL: 2_500, chargePureAlcoholL: 250, outputL: 825 });
    expect(p.errors).toEqual(["Une fraction ne peut pas retourner dans un contenant de la charge."]);
    expect(p.warnings).toEqual([]);
  });

  it("instant « avant la chauffe » : une seconde avant son début", () => {
    expect(beforeHeating("2026-12-01T08:00:00.000Z")).toBe("2026-12-01T07:59:59.000Z");
    expect(beforeHeating("pas une date")).toBeNull();
  });
});
