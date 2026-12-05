import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it } from "vitest";
import { analyzeFile, buildPreview, detectFormat, parseCsv, readCvi } from "../src/index.js";

/** CVI inventé (fixtures/gen-vine-fixtures.mjs) : aucune donnée réelle. */
const NAME = "2026_12_04_184400_Donnees_foncier_fiche_de_compte.csv";
const bytes = new Uint8Array(readFileSync(join(import.meta.dirname, "fixtures", "cvi-synthetique.csv")));
const enc = (s: string) => new TextEncoder().encode(s);

describe("CVI : reconnaissance", () => {
  it("reconnaît la fiche de compte, avec ou sans BOM, et refuse un CSV quelconque", () => {
    expect(detectFormat(NAME, bytes)).toBe("cvi");
    expect(detectFormat("x.csv", new Uint8Array([0xef, 0xbb, 0xbf, ...bytes]))).toBe("cvi");
    expect(() => detectFormat("x.csv", enc("nom;prenom\nA;B\n"))).toThrow();
  });
  it("reconnaît un CVI en Windows-1252", () => {
    const latin1 = Uint8Array.from(new TextDecoder().decode(bytes), (c) => (c.charCodeAt(0) < 256 ? c.charCodeAt(0) : 63));
    expect(detectFormat("x.csv", latin1)).toBe("cvi");
    expect(readCvi(latin1, "x.csv").vinePlantings[0]!.rootstockLabel).toBe("RESSEGUIER SÉLECTION BIROLLEAU 1");
  });
});

describe("CVI : lecture", () => {
  const b = readCvi(bytes, NAME);
  const byKey = new Map(b.vinePlantings.map((p) => [`${p.cadastralRef}#${p.orderNo}`, p]));

  it("lit l'identité et la date d'export", () => {
    expect(b.format).toBe("cvi");
    expect(b.farm).toMatchObject({ cvi: "9999900001", siret: "00000000000018", name: "SCEA DU VIGNOBLE FICTIF", pacage: null });
    expect(b.exportedAt).toBe("2026-12-04T18:44:00");
    expect(b.campaigns).toEqual([2027]);
  });

  it("une plantation par ligne valide, plusieurs par parcelle", () => {
    expect(b.vinePlantings).toHaveLength(12);
    expect([...byKey.keys()].filter((k) => k.startsWith("17999-000-0A-0001"))).toHaveLength(3);
  });

  it("normalise les références : section sur 1 ou 2 lettres, préfixe", () => {
    const zb = byKey.get("17999-000-ZB-0045#00001")!;
    expect(zb).toMatchObject({ idu: "17999000ZB0045", insee: "17999", prefix: "000", section: "ZB", number: "0045" });
    expect(byKey.get("17999-000-0A-0001#00001")!.idu).toBe("179990000A0001");
    expect(byKey.get("16999-012-AB-0007#00001")!.prefix).toBe("012");
  });

  it("lit surfaces, dates, cépage, porte-greffe, produit, cru, écartements", () => {
    const p = byKey.get("17999-000-0A-0001#00001")!;
    expect(p).toMatchObject({
      areaM2: 5000,
      cadastralAreaM2: 12000,
      plantedOn: "2007-05-15",
      plantingCampaign: "2006-2007",
      varietyCode: "1631",
      varietyLabel: "UGNI BLANC B",
      color: "Blanc",
      rootstockCode: "9982",
      cru: "Petite Champagne",
      plantSpacingCm: 110,
      rowSpacingCm: 300,
      commune: "VIGNEFICTIVE",
      locality: "LES GRANDS CHAMPS",
    });
    expect(byKey.get("17999-000-0A-0001#00002")!).toMatchObject({ rootstockCode: null, rootstockLabel: null });
    expect(byKey.get("16999-012-AB-0007#00002")!).toMatchObject({ productLabel: "Pineau des Charentes blanc", cru: null });
    expect(byKey.get("16999-012-AB-0007#00003")!).toMatchObject({ color: "Noir", productLabel: "CHARENTAIS ROUGE" });
  });

  it("campagne 9999 : année et date inconnues, signalées", () => {
    expect(byKey.get("17999-000-0C-0102#00001")!).toMatchObject({ plantingCampaign: null, plantedOn: null });
    expect(b.warnings.some((w) => w.level === "info" && w.message.includes("9999"))).toBe(true);
  });

  it("avertit sans bloquer : ligne illisible, cépage absent, doublon, contenance dépassée", () => {
    const msgs = b.warnings.map((w) => w.message);
    expect(msgs.some((m) => m.includes("illisible"))).toBe(true);
    expect(msgs.some((m) => m.includes("cépage ou numéro d'ordre absent"))).toBe(true);
    expect(msgs.some((m) => m.includes("déjà lue"))).toBe(true);
    expect(msgs.some((m) => m.startsWith("Parcelle 16999-000-0D-0300"))).toBe(true);
    expect(b.warnings.every((w) => w.level !== "blocking")).toBe(true);
  });

  it("lit les colonnes par leur nom, quel que soit leur ordre", () => {
    const rows = parseCsv(new TextDecoder().decode(bytes));
    const swapped = rows.map((r) => [r[9]!, ...r.slice(0, 9), ...r.slice(10)].join(";")).join("\n");
    const again = readCvi(enc(swapped), NAME);
    expect(again.vinePlantings.map((p) => p.areaM2)).toEqual(b.vinePlantings.map((p) => p.areaM2));
  });

  it("refuse un fichier sans colonne obligatoire ou sans plantation", () => {
    const header = new TextDecoder().decode(bytes).split("\r\n")[0]!;
    expect(() => readCvi(enc(header.replace("Superficie de la plantation", "Autre") + "\n"), "x.csv")).toThrow(/colonnes absentes/);
    expect(() => readCvi(enc(header + "\n"), "x.csv")).toThrow(/aucune plantation/);
  });
});

describe("CVI : aperçu", () => {
  it("compte les plantations et bloque l'écriture tant que VI4 n'est pas livré", () => {
    const preview = buildPreview(analyzeFile(NAME, bytes), { fileName: NAME, farmSiret: "00000000000018", decisions: {} });
    expect(preview.readable).toBe(true);
    expect(preview.counts.vinePlantings).toBe(12);
    expect(preview.counts.vineAreaHa).toBe(5.3);
    expect(preview.farm.siretMatches).toBe(true);
    expect(preview.warnings.some((w) => w.level === "blocking" && w.ref === "cvi")).toBe(true);
  });
});
