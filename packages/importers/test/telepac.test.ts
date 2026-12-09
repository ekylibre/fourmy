import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { analyzeFile, buildPreview, decodeXml, ImportFileError, readTelepac, SNA_TYPES } from "../src/index.js";

/** Jeu anonymisé tiré d'un dossier PAC réel (scripts/anonymize-telepac.mjs). */
const fixture = new Uint8Array(readFileSync(join(import.meta.dirname, "fixtures", "telepac-pilote.xml")));
const bundle = readTelepac(fixture, "Dossier-PAC-2026.xml");

describe("lecteur TelePAC", () => {
  it("est enregistré ; identité du demandeur et campagne du schéma d'échange", () => {
    const a = analyzeFile("Dossier-PAC-2026.xml", fixture);
    expect(a.format).toBe("telepac");
    expect(bundle.campaigns).toEqual([2026]);
    expect(bundle.farm).toEqual({ siret: "40000000000003", pacage: "040000003", name: "GAEC PILOTE TEST", email: "pilote@exemple.test", address: null });
    expect(buildPreview(a, { fileName: "x.xml", farmSiret: "40000000000003", decisions: {} }).farm.siretMatches).toBe(true);
  });

  it("îlots et parcelles PAC : code culture, surface admissible (ares → m²), contours", () => {
    const islets = bundle.capRefs.filter((r) => r.kind === "islet");
    const parcels = bundle.capRefs.filter((r) => r.kind === "parcel");
    expect(islets).toHaveLength(4);
    expect(parcels).toHaveLength(16);
    for (const p of parcels) {
      expect(p.ref).toMatch(/^\d{12}\/\d+$/);
      expect(p.shape?.type).toBe("MultiPolygon");
    }
    expect(parcels.some((p) => p.capCode && p.admissibleAreaM2 && p.admissibleAreaM2 % 100 === 0)).toBe(true);
    // Une parcelle Fourmy proposée par parcelle PAC (créée seulement si la ferme n'en a pas à cet endroit).
    expect(bundle.parcels).toHaveLength(16);
    expect(bundle.parcels.every((p) => p.sourceIds["telepac.parcel"]?.startsWith("2026:"))).toBe(true);
  });

  it("vigne : précision de la culture et inter-rang (lot VI3)", () => {
    const xml = new TextDecoder("latin1").decode(fixture).replace(
      /(<culture-principale[^>]*)>(\s*)<code-culture>MIS<\/code-culture>\s*<precision>\d+<\/precision>/,
      '$1 inter-rang="004">$2<code-culture>VRC</code-culture><precision>001</precision>',
    );
    const b = readTelepac(Uint8Array.from(xml, (c) => c.charCodeAt(0)), "Dossier-PAC-2026.xml");
    const vine = b.parcels.find((p) => p.crop.capCode === "VRC")!;
    expect(vine.crop).toMatchObject({ capPrecision: "001", capInterRow: "004" });
    expect(b.capRefs.find((r) => r.kind === "parcel" && r.capCode === "VRC")!.attrs).toMatchObject({ precision: "001", interRow: "004" });
    expect(bundle.parcels.find((p) => p.crop.capCode === "MIS")!.crop).toMatchObject({ capPrecision: "002", capInterRow: null });
  });
  it("SNA et ZDH : type, largeur, surface ; arbres isolés en points", () => {
    expect(bundle.landscape).toHaveLength(135);
    const byKind = bundle.landscape.reduce<Record<string, number>>((acc, l) => ((acc[String(l.attrs.kind)] = (acc[String(l.attrs.kind)] ?? 0) + 1), acc), {});
    expect(byKind).toMatchObject({ hedge: 48, tree: 54, tree_row: 20, hedge_densification: 6 });
    expect(bundle.landscape.filter((l) => l.capType === "V1").every((l) => l.geometry.type === "Point")).toBe(true);
    const hedge = bundle.landscape.find((l) => l.capType === "V4")!;
    expect(hedge.widthM).toBeGreaterThan(0);
    expect(hedge.areaM2).toBeGreaterThan(0);
    expect(SNA_TYPES.V4!.kind).toBe("hedge");
    // A1 n'a pas de correspondance : « autre élément », signalé.
    expect(bundle.landscape.find((l) => l.capType === "A1")?.attrs.kind).toBe("other");
    expect(bundle.warnings.some((w) => /A1/.test(w.message))).toBe(true);
  });

  it("chaque SNA déclarée devient un élément, avec ou sans numeroSna", () => {
    const declared = new TextDecoder("latin1").decode(fixture).match(/<sna-declaree>/g)!.length;
    const snas = bundle.landscape.filter((l) => l.source === "telepac.sna");
    expect(snas).toHaveLength(declared);
    // La seule SNA du jeu créée dans la campagne : une haie V4 de 5,08 ares.
    expect(snas.filter((l) => l.capType === "V4" && l.areaM2 === 508)).toHaveLength(1);
  });

  it("références des SNA : non vides, distinctes, stables d'une lecture à l'autre", () => {
    const refs = (b: typeof bundle) => b.landscape.filter((l) => l.source === "telepac.sna").map((l) => l.ref);
    expect(refs(bundle).every(Boolean)).toBe(true);
    expect(new Set(refs(bundle)).size).toBe(refs(bundle).length);
    expect(refs(readTelepac(fixture, "Dossier-PAC-2026.xml"))).toEqual(refs(bundle));
  });

  it("effectifs animaux : mentionnés, non importés", () => {
    expect(bundle.notImported).toEqual([{ kind: "animals", label: "Animaux déclarés (AV)", count: 1000 }]);
  });

  it("encodage déclaré (ISO-8859-1 ou UTF-8) ; XML illisible refusé", () => {
    expect(decodeXml(new Uint8Array(Buffer.from('<?xml version="1.0" encoding="ISO-8859-1"?><a>é</a>', "latin1")))).toContain("é");
    expect(decodeXml(new Uint8Array(Buffer.from('<?xml version="1.0" encoding="UTF-8"?><a>é</a>', "utf8")))).toContain("é");
    expect(() => readTelepac(new Uint8Array(Buffer.from("<producteurs><producteur>")), "x.xml")).toThrow(ImportFileError);
    expect(() => readTelepac(new Uint8Array(Buffer.from("<producteurs/>")), "x.xml")).toThrow(/producteur/);
  });
});

describe("lecteur TelePAC : déclaration complète (lot PA2)", () => {
  const decl = bundle.capDeclaration!;
  const parcels = decl.islets.flatMap((i) => i.parcels);

  it("campagne, PACAGE, schéma ; 4 îlots, 16 parcelles, 129 SNA, 6 ZDH", () => {
    expect(decl).toMatchObject({ year: 2026, pacage: "040000003", xsd: "Echanges-producteur-export-2026-V1" });
    expect(decl.islets).toHaveLength(4);
    expect(parcels).toHaveLength(16);
    expect(decl.landscape.filter((l) => l.kind === "sna")).toHaveLength(129);
    expect(decl.landscape.filter((l) => l.kind === "zdh")).toHaveLength(6);
    for (const i of decl.islets) expect(i.reference).toMatch(/^\d{12}$/);
  });

  it("attributs des parcelles jusqu'ici ignorés : culture secondaire, semences, IAE", () => {
    const first = decl.islets.find((i) => i.number === 9)!.parcels[0]!;
    expect(first).toMatchObject({ number: 1, key: "9/1", cropCode: "PTR", secondaryCode: "A00", seedProduction: false, iae: false, declaredAreaM2: 81000 });
    expect(parcels.find((p) => p.cropCode === "MIS")!.precision).toBe("002");
  });

  it("coordonnées Lambert 93 d'origine gardées à côté du WGS 84", () => {
    const p = parcels[0]!;
    const [x, y] = p.shapeL93!.coordinates[0]![0]![0]!;
    expect(x).toBeGreaterThan(100_000);
    expect(y).toBeGreaterThan(6_000_000);
    const [lon, lat] = p.shape!.coordinates[0]![0]![0]!;
    expect(Math.abs(lon!)).toBeLessThan(10);
    expect(lat).toBeGreaterThan(41);
    expect(decl.landscape.every((l) => l.geometryL93.type === l.geometry.type)).toBe(true);
  });

  it("fragments XML non lus : demandeur, effectifs et demandes d'aides ; MAEC des parcelles ; SNA", () => {
    const producer = decl.raw.producer.unread.map((u) => u.xml);
    expect(producer.some((x) => x.startsWith("<demandeur") && x.includes("<siret>40000000000003</siret>"))).toBe(true);
    expect(producer.some((x) => x.startsWith("<effectifs-animaux"))).toBe(true);
    expect(producer.some((x) => x.startsWith("<demandes-aides-pilier1-et-AR"))).toBe(true);
    expect(decl.raw.producer.attrs["numero-pacage"]).toBe("040000003");
    // Les 6 parcelles engagées en MAEC gardent leur élément, et rien n'est perdu ailleurs.
    const maec = parcels.filter((p) => p.raw.descriptif.unread.some((u) => u.xml.startsWith("<engagements-maec")));
    expect(maec).toHaveLength(6);
    expect(parcels.every((p) => p.raw.culture.unread.every((u) => !u.xml.startsWith("<code-culture")))).toBe(true);
    expect(parcels[0]!.raw.culture.unread.map((u) => u.xml)).toContain("<retournement-pp>false</retournement-pp>");
    const sna = decl.landscape.find((l) => l.kind === "sna")!;
    expect(sna.raw.unread.some((u) => u.xml.startsWith("<surfaceGraphique>"))).toBe(true);
    expect(sna.raw.unread.some((u) => u.xml.startsWith("<typeSna>"))).toBe(false);
  });

  it("bordure : la précision est le numéro de la parcelle de rattachement", () => {
    const xml = new TextDecoder("latin1").decode(fixture).replace(
      /<code-culture>MIS<\/code-culture>\s*<precision>\d+<\/precision>/,
      "<code-culture>BOR</code-culture><precision>3</precision>",
    );
    const b = readTelepac(Uint8Array.from(xml, (c) => c.charCodeAt(0)), "Dossier-PAC-2026.xml");
    const border = b.capDeclaration!.islets.flatMap((i) => i.parcels).find((p) => p.cropCode === "BOR")!;
    expect(border).toMatchObject({ attachedNumber: 3, precision: null });
    expect(border.raw.culture.unread.some((u) => u.xml.startsWith("<precision>"))).toBe(false);
  });
});
