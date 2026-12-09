import { describe, it, expect } from "vitest";
import { coverInWindow, grassAge, isGrassCapCode, prepareCapDraft, type CapBaseParcel, type CapPrepareInput } from "../src/index.js";

/** Préparation du brouillon PAC (lot PA4) : géométries remplacées par des étiquettes. */
const base = (key: string, number: number, extra: Partial<CapBaseParcel> = {}): CapBaseParcel => ({
  key,
  number,
  cropCode: "BTH",
  precision: "001",
  seedProduction: false,
  iae: false,
  noPhyto: false,
  attachedNumber: null,
  interRow: null,
  variety: null,
  origin: "import",
  landParcelId: null,
  coveredShare: 1,
  ...extra,
});

const input = (over: Partial<CapPrepareInput<string>> = {}): CapPrepareInput<string> => ({
  year: 2027,
  mode: "create",
  islets: [
    { key: "I1", number: 1, parcels: [base("P1", 1), base("P2", 2, { cropCode: "MIS", precision: "002" })] },
    { key: "I2", number: 2, parcels: [base("P3", 1, { cropCode: "PPH", precision: "002" })] },
  ],
  pieces: [
    { isletKey: "I1", landParcelId: "A", areaM2: 50_000, geometry: "A∩I1", matches: [{ parcelKey: "P1", mutual: 0.95 }] },
    { isletKey: "I1", landParcelId: "B", areaM2: 30_000, geometry: "B∩I1", matches: [{ parcelKey: "P2", mutual: 0.9 }] },
    { isletKey: "I2", landParcelId: "C", areaM2: 20_000, geometry: "C∩I2", matches: [{ parcelKey: "P3", mutual: 0.99 }] },
  ],
  outside: [],
  crops: {
    A: { productionId: "pa", capCode: "BTH", label: "Blé" },
    B: { productionId: "pb", capCode: "MIS", label: "Maïs" },
    C: { productionId: "pc", capCode: "PPH", label: "Prairie" },
  },
  covers: {},
  history: {},
  ...over,
});

const parcel = (d: ReturnType<typeof prepareCapDraft<string>>, landParcelId: string) => d.parcels.filter((p) => p.landParcelId === landParcelId);

describe("préparation de la déclaration PAC", () => {
  it("îlots repris ; même culture et même emprise : numéro et précision repris, rien à vérifier", () => {
    const d = prepareCapDraft(input());
    expect(d.islets.map((i) => [i.number, i.source, i.filiation])).toEqual([
      [1, { kind: "copy", isletKey: "I1" }, "reference"],
      [2, { kind: "copy", isletKey: "I2" }, "reference"],
    ]);
    expect(parcel(d, "A")[0]).toMatchObject({ isletKey: "I1", number: 1, cropCode: "BTH", precision: "001", productionId: "pa", rawFrom: "P1", toCheck: [] });
    expect(parcel(d, "B")[0]).toMatchObject({ number: 2, precision: "002", geometry: { kind: "piece", geometry: "B∩I1" } });
  });

  it("parcelle Fourmy sur deux îlots : une parcelle PAC dans chacun", () => {
    const d = prepareCapDraft(
      input({ pieces: [...input().pieces, { isletKey: "I2", landParcelId: "A", areaM2: 4_000, geometry: "A∩I2", matches: [{ parcelKey: "P3", mutual: 0.1 }] }] }),
    );
    expect(parcel(d, "A").map((p) => [p.isletKey, p.number])).toEqual([
      ["I1", 1],
      ["I2", 2],
    ]);
  });

  it("morceau de moins de 50 m² ignoré", () => {
    const d = prepareCapDraft(input({ pieces: [...input().pieces, { isletKey: "I2", landParcelId: "A", areaM2: 40, geometry: "x", matches: [] }] }));
    expect(parcel(d, "A")).toHaveLength(1);
  });

  it("découpe faite dans l'assolement : emprises nouvelles, numéros libres", () => {
    const d = prepareCapDraft(
      input({
        pieces: [
          { isletKey: "I1", landParcelId: "A1", areaM2: 25_000, geometry: "A1", matches: [{ parcelKey: "P1", mutual: 0.5 }] },
          { isletKey: "I1", landParcelId: "A2", areaM2: 25_000, geometry: "A2", matches: [{ parcelKey: "P1", mutual: 0.5 }] },
          input().pieces[1]!,
        ],
        crops: { ...input().crops, A1: { productionId: "a1", capCode: "BTH", label: "Blé" }, A2: { productionId: "a2", capCode: "ORH", label: "Orge" } },
      }),
    );
    expect(parcel(d, "B")[0]!.number).toBe(2);
    expect([parcel(d, "A1")[0]!.number, parcel(d, "A2")[0]!.number].sort()).toEqual([1, 3]);
    expect(parcel(d, "A2")[0]!.toCheck.map((t) => t.code)).toContain("precision");
  });

  it("culture changée : précision par défaut, signalée à vérifier", () => {
    const d = prepareCapDraft(input({ crops: { ...input().crops, A: { productionId: "pa", capCode: "MIS", label: "Maïs" } } }));
    const a = parcel(d, "A")[0]!;
    expect(a).toMatchObject({ number: 1, cropCode: "MIS", precision: "001", rawFrom: null });
    expect(a.toCheck.map((t) => t.code)).toEqual(["crop-changed", "precision"]);
  });

  it("parcelle sans culture ou culture sans code PAC : signalée", () => {
    const d = prepareCapDraft(input({ crops: { A: input().crops["A"]!, C: { productionId: "pc", capCode: null, label: "Luzerne porte-graine" } } }));
    expect(parcel(d, "B")[0]).toMatchObject({ cropCode: null, productionId: null, toCheck: [{ code: "no-crop", message: "Parcelle sans culture au 1er juin." }] });
    expect(parcel(d, "C")[0]!.toCheck[0]!.message).toBe("Culture « Luzerne porte-graine » sans code PAC.");
  });

  it("couvert du 15/11 au 15/02 : culture secondaire ; hors fenêtre : A00 ; prairie permanente : aucune", () => {
    const inWindow = prepareCapDraft(input({ covers: { A: { code: "MOT", label: "Moutarde", sownOn: "2027-09-01", destroyedOn: "2028-03-01" } } }));
    expect(parcel(inWindow, "A")[0]!.secondaryCode).toBe("MOT");
    const late = prepareCapDraft(input({ covers: { A: { code: "MOT", label: "Moutarde", sownOn: "2027-11-20", destroyedOn: null } } }));
    expect(parcel(late, "A")[0]!.secondaryCode).toBe("A00");
    const early = prepareCapDraft(input({ covers: { A: { code: "MOT", label: "Moutarde", sownOn: "2027-09-01", destroyedOn: "2028-01-10" } } }));
    expect(parcel(early, "A")[0]!.secondaryCode).toBe("A00");
    const mix = prepareCapDraft(input({ covers: { A: { code: null, label: "Mélange", sownOn: "2027-09-01", destroyedOn: null } } }));
    expect(parcel(mix, "A")[0]).toMatchObject({ secondaryCode: null, toCheck: [{ code: "cover-code" }] });
    expect(parcel(inWindow, "C")[0]!.secondaryCode).toBeNull();
    expect(coverInWindow(2027, { sownOn: "2027-11-15", destroyedOn: "2028-02-15" })).toBe(true);
  });

  it("production hors de tout îlot : nouvel îlot proposé", () => {
    const d = prepareCapDraft(
      input({
        outside: [
          { landParcelId: "D", areaM2: 12_000, geometry: "D" },
          { landParcelId: "A", areaM2: 30, geometry: "reste" },
          { landParcelId: "E", areaM2: 9_000, geometry: "E sans culture" },
        ],
        crops: { ...input().crops, D: { productionId: "pd", capCode: "TRN", label: "Tournesol" } },
      }),
    );
    expect(d.islets).toHaveLength(3);
    expect(d.islets[2]).toMatchObject({ number: 3, filiation: "new", changeReason: "nouvelle surface", source: { kind: "new", geometry: "D", landParcelId: "D" } });
    expect(parcel(d, "D")[0]).toMatchObject({ isletKey: "new:D", number: 1, cropCode: "TRN" });
  });

  it("bordure et jachère IAE reprises de N-1 si l'emprise existe encore", () => {
    const islets = input().islets;
    islets[0]!.parcels.push(
      base("B1", 3, { cropCode: "BOR", precision: null, attachedNumber: 1, iae: true, coveredShare: 0 }),
      base("J1", 4, { cropCode: "JAC", precision: "001", iae: true, noPhyto: true, coveredShare: 0.1 }),
      base("J2", 5, { cropCode: "JAC", precision: "001", iae: true, coveredShare: 0.9 }),
    );
    const d = prepareCapDraft(
      input({
        islets,
        pieces: [...input().pieces, { isletKey: "I1", landParcelId: "J", areaM2: 5_000, geometry: "J", matches: [{ parcelKey: "J2", mutual: 0.92 }] }],
        crops: { ...input().crops, J: { productionId: "pj", capCode: "JAC", label: "Jachère" } },
      }),
    );
    const copies = d.parcels.filter((p) => p.geometry.kind === "copy");
    expect(copies.map((p) => [p.number, p.cropCode, p.attachedNumber, p.noPhyto])).toEqual([
      [3, "BOR", 1, false],
      [4, "JAC", null, true],
    ]);
    // Jachère IAE devenue parcelle Fourmy : reprise avec ses cases.
    expect(parcel(d, "J")[0]).toMatchObject({ number: 5, cropCode: "JAC", iae: true, precision: "001", grassAge: 1 });
  });

  it("bordure devenue parcelle Fourmy, même culture : rattachement repris (lot PA7)", () => {
    const border = base("B1", 3, { cropCode: "BOR", precision: null, attachedNumber: 1 });
    const d = prepareCapDraft(
      input({
        islets: [{ key: "I1", number: 1, parcels: [base("P1", 1), border] }],
        pieces: [
          { isletKey: "I1", landParcelId: "A", areaM2: 50_000, geometry: "A∩I1", matches: [{ parcelKey: "P1", mutual: 0.95 }] },
          { isletKey: "I1", landParcelId: "D", areaM2: 900, geometry: "D∩I1", matches: [{ parcelKey: "B1", mutual: 0.97 }] },
        ],
        crops: { A: { productionId: "pa", capCode: "BTH", label: "Blé" }, D: { productionId: "pd", capCode: "BOR", label: "Bordure" } },
      }),
    );
    expect(parcel(d, "D")[0]).toMatchObject({ number: 3, cropCode: "BOR", attachedNumber: 1 });
  });

  it("mise à jour : seules les parcelles dérivées reliées sont recalculées", () => {
    const d = prepareCapDraft(
      input({
        mode: "update",
        islets: [
          {
            key: "I1",
            number: 1,
            parcels: [
              base("D1", 1, { origin: "derived", landParcelId: "A" }),
              base("M1", 2, { origin: "manual", cropCode: "SNE" }),
              base("B1", 3, { origin: "derived", cropCode: "BOR", precision: null, attachedNumber: 1 }),
            ],
          },
        ],
        pieces: [
          { isletKey: "I1", landParcelId: "A", areaM2: 50_000, geometry: "A", matches: [{ parcelKey: "D1", mutual: 0.97 }] },
          { isletKey: "I1", landParcelId: "B", areaM2: 30_000, geometry: "B", matches: [{ parcelKey: "M1", mutual: 0.9 }] },
        ],
      }),
    );
    expect(d.kept.sort()).toEqual(["B1", "M1"]);
    expect(d.replaced).toEqual(["D1"]);
    expect(d.parcels.map((p) => [p.landParcelId, p.number])).toEqual([
      ["A", 1],
      ["B", 4],
    ]);
    expect(d.parcels[0]!.rawFrom).toBeNull();
  });
});

describe("âge de l'herbe", () => {
  it("prairie de 6 ans : années consécutives en herbe, interrompues par une culture ou une année inconnue", () => {
    const history = { 2021: "BTH", 2022: "PTR", 2023: "PTR", 2024: "PTR", 2025: "PTR", 2026: "PTR" };
    expect(grassAge(2027, "PTR", history)).toBe(6);
    expect(grassAge(2027, "PPH", { 2026: "PTR", 2024: "PTR" })).toBe(2);
    expect(grassAge(2027, "BTH", history)).toBeNull();
    expect([isGrassCapCode("JAC"), isGrassCapCode("SPH"), isGrassCapCode("MIS"), isGrassCapCode(null)]).toEqual([true, true, false, false]);
  });

  it("intégré au brouillon", () => {
    const d = prepareCapDraft(input({ history: { C: { 2026: "PPH", 2025: "PTR", 2024: "PTR", 2023: "PTR", 2022: "PTR" } } }));
    expect(parcel(d, "C")[0]!.grassAge).toBe(6);
    expect(parcel(d, "A")[0]!.grassAge).toBeNull();
  });
});
