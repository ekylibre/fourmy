#!/usr/bin/env node
/**
 * Fixtures vigne INVENTÉES (claudedocs/workflow_vigne.md, lot VI2) :
 * un CVI au format de la fiche de compte des Douanes et le cadastre qui va
 * avec. Aucune donnée réelle : communes fictives (INSEE 17999 et 16999, qui
 * n'existent pas), exploitation, numéros et lieux-dits inventés, parcelles
 * dessinées en plein océan Atlantique. Rejouable :
 *
 *   node packages/importers/test/fixtures/gen-vine-fixtures.mjs
 *
 * Cas couverts : plusieurs plantations par parcelle, campagne 9999,
 * porte-greffe vide, section sur 1 ou 2 lettres, préfixe de commune
 * absorbée, jeunes vignes plantées avant et après le 31 juillet, Pineau et
 * vin rouge, plantations au-delà de la contenance, ligne illisible, ligne sans
 * cépage, doublon, et une référence inconnue du cadastre.
 */
import { writeFileSync } from "node:fs";
import { join } from "node:path";

const dir = import.meta.dirname;

const HEADER = [
  "Numéro d'exploitation",
  "Raison sociale de l'exploitation",
  "SIRET de l'exploitation",
  "Référence cadastrale de la parcelle",
  "Contenance cadastrale de la parcelle",
  "Code INSEE de la commune",
  "Libellé de la commune",
  "Lieu-dit",
  "Numéro d'ordre de la plantation sur la parcelle",
  "Superficie de la plantation",
  "Date de plantation ou surgreffage",
  "Campagne de plantation",
  "Code du cépage",
  "Libellé cépage",
  "Couleur du cépage",
  "Code du porte-greffe",
  "Libellé du porte-greffe",
  "Code du produit",
  "Libellé du produit",
  "Écart entre les pieds de vigne",
  "Écart entre les rangs de vigne",
  "Motif d'encépagement",
  "Service gestionnaire",
];

const FARM = ["9999900001", "SCEA DU VIGNOBLE FICTIF", "00000000000018"];
const OFFICE = "Service de viticulture fictif";
const COGNAC_PC = ["9Z001A", "Vin destiné à l'élaboration de Cognac Petite Champagne ou Petite Fine Champagne"];
const COGNAC = ["9Z002A", "Vin destiné à l'élaboration de Cognac ou EDV de Cognac ou EDV des Charentes"];
const PINEAU = ["9Z003A", "Pineau des Charentes blanc"];
const ROUGE = ["9Z004A", "CHARENTAIS ROUGE"];
const UGNI = ["1631", "UGNI BLANC B", "Blanc"];
const COLOMBARD = ["1640", "COLOMBARD B", "Blanc"];
const MERLOT = ["1960", "MERLOT N", "Noir"];
const RSB1 = ["9982", "RESSEGUIER SÉLECTION BIROLLEAU 1"];
const R333 = ["9917", "333 ÉCOLE DE MONTPELLIER"];
const NONE = ["", ""];

const communes = { "17999": "VIGNEFICTIVE", "16999": "SAINT-FICTIF-DU-NE" };

/**
 * Parcelles cadastrales : référence telle que le CVI l'écrit, IDU de l'IGN,
 * contenance (ha), et position de la parcelle (carré de ~100 m × côté, en
 * mer au large de la côte atlantique). `known: false` : inconnue du cadastre.
 */
const parcels = [
  { raw: "170999    A0001", idu: "17999000" + "0A0001", ha: 1.2, at: [-3.0, 45.5], side: 110, locality: "LES GRANDS CHAMPS" },
  { raw: "170999   ZB0045", idu: "17999000ZB0045", ha: 0.9, at: [-3.0015, 45.5], side: 95, locality: "LES GRANDS CHAMPS" },
  { raw: "170999    C0102", idu: "17999000" + "0C0102", ha: 0.5, at: [-3.0, 45.502], side: 70, locality: "LE PUITS" },
  { raw: "160999 012 AB0007", idu: "16999012AB0007", ha: 2.0, at: [-3.01, 45.51], side: 140, locality: "CHEZ FICTIF" },
  { raw: "160999    D0300", idu: "16999000" + "0D0300", ha: 0.3, at: [-3.02, 45.52], side: 55, locality: "LA BUTTE" },
  { raw: "170999    E0010", idu: "17999000" + "0E0010", ha: 0.4, at: [-3.03, 45.5], side: 60, locality: "LE MOULIN", known: false },
];

const fr = (n) => String(n).replace(".", ",");
const line = (p, order, ha, date, campaign, variety, rootstock, product, spacing, motive) => [
  ...FARM,
  p.raw,
  fr(p.ha),
  p.raw.slice(0, 2) + p.raw.slice(3, 6),
  communes[p.raw.slice(0, 2) + p.raw.slice(3, 6)],
  p.locality,
  order,
  fr(ha),
  date,
  campaign,
  variety[0],
  variety[1],
  variety[2],
  rootstock[0],
  rootstock[1],
  product[0],
  product[1],
  spacing[0],
  spacing[1],
  motive,
  OFFICE,
];

const [A, ZB, C, AB, D, E] = parcels;
const rows = [
  line(A, "00001", 0.5, "15/05/2007", "2006-2007", UGNI, RSB1, COGNAC_PC, ["110", "300"], "Replantation OCM 2007"),
  line(A, "00002", 0.45, "01/03/1986", "1985-1986", UGNI, NONE, COGNAC_PC, ["130", "300"], "Plantation OCM 2007"),
  line(A, "00003", 0.2, "20/04/2015", "2014-2015", COLOMBARD, R333, COGNAC_PC, ["110", "300"], "Plantation nouvelle"),
  line(ZB, "00001", 0.6, "01/03/1972", "1971-1972", UGNI, NONE, COGNAC_PC, ["130", "300"], "Plantation OCM 2007"),
  line(ZB, "00002", 0.3, "10/05/2025", "2024-2025", UGNI, RSB1, COGNAC_PC, ["110", "300"], "Replantation anticipée"),
  // Campagne 9999 : date fictive au CVI, année inconnue.
  line(C, "00001", 0.5, "01/03/1963", "9999-9999", UGNI, NONE, COGNAC, ["120", "300"], "Plantation OCM 2007"),
  // Préfixe de commune absorbée (012) ; jeune vigne plantée après le 31 juillet.
  line(AB, "00001", 1.2, "05/09/2025", "2025-2026", UGNI, RSB1, COGNAC, ["110", "300"], "Plantation nouvelle"),
  line(AB, "00002", 0.5, "12/04/2010", "2009-2010", COLOMBARD, R333, PINEAU, ["125", "250"], "Replantation"),
  line(AB, "00003", 0.3, "02/05/2012", "2011-2012", MERLOT, R333, ROUGE, ["120", "250"], "Replantation"),
  // Plantations au-delà de la contenance (0,3 ha).
  line(D, "00001", 0.25, "01/03/1990", "1989-1990", UGNI, NONE, COGNAC, ["110", "300"], "Plantation OCM 2007"),
  line(D, "00002", 0.1, "01/03/1995", "1994-1995", UGNI, NONE, COGNAC, ["110", "300"], "Plantation OCM 2007"),
  // Référence inconnue du cadastre (parcelle renumérotée).
  line(E, "00001", 0.4, "01/03/2000", "1999-2000", UGNI, RSB1, COGNAC, ["110", "300"], "Replantation"),
];
// Lignes à rejeter : référence illisible, cépage absent, doublon.
const bad = line({ ...A, raw: "XX" }, "00001", 0.1, "01/03/2000", "1999-2000", UGNI, NONE, COGNAC, ["110", "300"], "Replantation");
const noVariety = line(C, "00002", 0.1, "01/03/2000", "1999-2000", ["", "", ""], NONE, COGNAC, ["110", "300"], "Replantation");
const duplicate = rows[0];

const csv = [HEADER, ...rows, bad, noVariety, duplicate].map((r) => r.join(";")).join("\r\n") + "\r\n";
writeFileSync(join(dir, "cvi-synthetique.csv"), csv, "utf8");

/** Carré de `side` mètres autour de `at` (lon, lat), en MultiPolygon WGS 84. */
function square([lon, lat], side) {
  const dLat = side / 2 / 111_320;
  const dLon = side / 2 / (111_320 * Math.cos((lat * Math.PI) / 180));
  const r = (v) => Math.round(v * 1e8) / 1e8;
  return {
    type: "MultiPolygon",
    coordinates: [[[[r(lon - dLon), r(lat - dLat)], [r(lon + dLon), r(lat - dLat)], [r(lon + dLon), r(lat + dLat)], [r(lon - dLon), r(lat + dLat)], [r(lon - dLon), r(lat - dLat)]]]],
  };
}

const cadastre = {};
for (const p of parcels) {
  if (p.known === false) continue;
  const insee = p.idu.slice(0, 5);
  cadastre[p.idu] = {
    type: "Feature",
    geometry: square(p.at, p.side),
    properties: {
      idu: p.idu,
      code_insee: insee,
      nom_com: communes[insee],
      com_abs: p.idu.slice(5, 8),
      section: p.idu.slice(8, 10),
      numero: p.idu.slice(10, 14),
      contenance: Math.round(p.ha * 10_000),
    },
  };
}
writeFileSync(join(dir, "cadastre-synthetique.json"), JSON.stringify(cadastre, null, 1) + "\n", "utf8");
console.log(`cvi-synthetique.csv : ${rows.length + 3} lignes ; cadastre-synthetique.json : ${Object.keys(cadastre).length} parcelles`);
