import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { analyzeFile, capExportModel, readTelepac, writeTelepac, type CapExportModel } from "../src/index.js";

/** Écrivain telepac (lot PA3) : aller-retour sur le jeu anonymisé, détection, encodage. */
const fixture = new Uint8Array(readFileSync(join(import.meta.dirname, "fixtures", "telepac-pilote.xml")));
const original = readTelepac(fixture, "Dossier-PAC-2026.xml");
const model = () => capExportModel(structuredClone(original.capDeclaration!));
const latin1 = (b: Uint8Array) => Buffer.from(b).toString("latin1");

describe("écrivain telepac", () => {
  it("aller-retour : le dossier réécrit se relit à l'identique (géométries, attributs, SNA, ZDH, fragments)", () => {
    const { bytes, warnings } = writeTelepac(model());
    expect(warnings).toEqual([]);
    const again = readTelepac(bytes, "Dossier-PAC-2026.xml");
    expect(again).toEqual(original);
    // Stable : réécrire la relecture donne les mêmes octets.
    expect(writeTelepac(capExportModel(again.capDeclaration!)).bytes).toEqual(bytes);
  });

  it("forme du fichier : en-tête, espaces de noms, ordre des éléments, coordonnées au millimètre", () => {
    const xml = latin1(writeTelepac(model()).bytes);
    expect(xml.startsWith('<?xml version="1.0" encoding="ISO-8859-1"?>\n<producteurs xmlns="urn:x-telepac:fr.gouv.agriculture.telepac:echange-producteur" xmlns:gml="http://www.opengis.net/gml">')).toBe(true);
    expect(xml).toContain('<producteur numero-pacage="040000003" campagne="Courante" fichier-xsd="Echanges-producteur-export-2026-V1">');
    const order = ["<demandeur", "<rpg", "<ilot", "<sna-declaree", "<zdh-declaree", "</rpg>", "<effectifs-animaux", "<demandes-aides-pilier1-et-AR"];
    const at = order.map((t) => xml.indexOf(t));
    expect(at.every((p) => p >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    const parcel = xml.slice(xml.indexOf("<parcelle>"), xml.indexOf("</parcelle>"));
    expect(parcel.indexOf("<descriptif-parcelle")).toBeLessThan(parcel.indexOf("<geometrie>"));
    expect(parcel.indexOf("<geometrie>")).toBeLessThan(parcel.indexOf("<surface-admissible>810</surface-admissible>"));
    expect(parcel).toContain('culture-secondaire="A00" accident-culture="false" declare-IAE="false"');
    expect(xml).toContain("<gml:coordinates>559022.803,6560665.966 ");
    expect(xml).toContain('<engagements-maec surface-cible="false"/>');
    expect(xml).toContain("<largeur>6.4</largeur>");
  });

  it("est reconnu comme un dossier telepac", () => {
    expect(analyzeFile("export.xml", writeTelepac(model()).bytes).format).toBe("telepac");
  });

  it("modèle modifié : culture, bordure, IAE, multipolygone, sans fragments d'origine", () => {
    const m: CapExportModel = model();
    const islet = m.islets[0]!;
    const [a, b] = islet.parcels;
    Object.assign(a!, { cropCode: "BOR", precision: null, attachedNumber: 2, iae: true, raw: undefined });
    const square = (x: number) => [[[x, 6560000], [x + 10, 6560000], [x + 10, 6560010], [x, 6560010], [x, 6560000]]];
    b!.geometry = { type: "MultiPolygon", coordinates: [square(559000), square(559100)] };
    const back = readTelepac(writeTelepac(m).bytes, "x-2026.xml").capDeclaration!;
    const [ra, rb] = back.islets[0]!.parcels;
    expect(ra).toMatchObject({ cropCode: "BOR", attachedNumber: 2, precision: null, iae: true, seedProduction: false });
    expect(rb!.shapeL93!.coordinates).toHaveLength(2);
    expect(back.islets).toHaveLength(original.capDeclaration!.islets.length);
  });

  it("encodage : accents gardés, caractères hors Latin-1 remplacés et signalés", () => {
    const m = model();
    const producer = m.raw!.producer!;
    producer.unread = producer.unread.map((u) => ({ ...u, xml: u.xml.replace("GAEC PILOTE TEST", "GAEC L’ÉTÉ D’ŒUVRE Łódź") }));
    const { bytes, warnings } = writeTelepac(m);
    expect(readTelepac(bytes, "x-2026.xml").farm.name).toBe("GAEC L'ÉTÉ D'OEUVRE ?ódz");
    expect(warnings).toEqual(["Caractères hors Latin-1 remplacés : ’ Œ Ł ź."]);
  });

  it("déclaration sans fragments d'origine : en-tête et schéma par défaut", () => {
    const m = model();
    delete m.raw;
    m.xsd = null;
    const xml = latin1(writeTelepac(m).bytes);
    expect(xml).toContain('<producteur numero-pacage="040000003" campagne="Courante" fichier-xsd="Echanges-producteur-export-2026-V1">');
    expect(readTelepac(writeTelepac(m).bytes, "x.xml").capDeclaration!.islets).toHaveLength(4);
  });
});
