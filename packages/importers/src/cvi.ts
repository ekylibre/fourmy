import {
  cruOfProduct,
  normalizeCadastralRef,
  parseFrenchDecimal,
  parsePlantedOn,
  parsePlantingCampaign,
  parseSpacingCm,
} from "@fourmy/domain";
import { corruptFile } from "./errors.js";
import { emptyBundle, type BundleVinePlanting, type BundleWarning, type ImportBundle } from "./model.js";

/**
 * Lecteur du CVI (claudedocs/conception_vigne.md §4.1) : la « fiche de
 * compte » du portail des Douanes, en CSV séparé par des points-virgules.
 * Une ligne = une plantation. Les colonnes se lisent par leur **nom** (sans
 * accents ni casse), pas par leur position : une colonne ajoutée par les
 * Douanes ne casse pas la lecture, une colonne inconnue est ignorée. Pur :
 * ni base ni réseau (le cadastre se cherche dans l'API).
 */

/** Clés internes → en-têtes du fichier, normalisés par `headerKey`. */
const COLUMNS = {
  cvi: "numero d'exploitation",
  name: "raison sociale de l'exploitation",
  siret: "siret de l'exploitation",
  cadastralRef: "reference cadastrale de la parcelle",
  cadastralArea: "contenance cadastrale de la parcelle",
  insee: "code insee de la commune",
  commune: "libelle de la commune",
  locality: "lieu-dit",
  orderNo: "numero d'ordre de la plantation sur la parcelle",
  area: "superficie de la plantation",
  plantedOn: "date de plantation ou surgreffage",
  campaign: "campagne de plantation",
  varietyCode: "code du cepage",
  varietyLabel: "libelle cepage",
  color: "couleur du cepage",
  rootstockCode: "code du porte-greffe",
  rootstockLabel: "libelle du porte-greffe",
  productCode: "code du produit",
  productLabel: "libelle du produit",
  plantSpacing: "ecart entre les pieds de vigne",
  rowSpacing: "ecart entre les rangs de vigne",
  motive: "motif d'encepagement",
  office: "service gestionnaire",
} as const;
type Column = keyof typeof COLUMNS;

/** Colonnes sans lesquelles une plantation n'a pas de sens. */
const REQUIRED: Column[] = ["cadastralRef", "orderNo", "area", "varietyLabel"];

/** En-tête comparable : sans accents, minuscules, espaces simples, apostrophe droite. */
export const headerKey = (s: string) =>
  s
    .normalize("NFD")
    .replace(/\p{Diacritic}/gu, "")
    .replace(/[’`]/g, "'")
    .toLowerCase()
    .replace(/\s+/g, " ")
    .trim();

/** Texte du fichier : UTF-8 (avec ou sans BOM), sinon Windows-1252. */
export function decodeCvi(bytes: Uint8Array): string {
  let text: string;
  try {
    text = new TextDecoder("utf-8", { fatal: true }).decode(bytes);
  } catch {
    text = new TextDecoder("windows-1252").decode(bytes);
  }
  return text.replace(/^\uFEFF/, "");
}

/** Lignes d'un CSV `;` ; guillemets doubles gérés (champ cité, `""` échappé). */
export function parseCsv(text: string, sep = ";"): string[][] {
  const out: string[][] = [];
  let row: string[] = [];
  let field = "";
  let quoted = false;
  for (let i = 0; i < text.length; i++) {
    const c = text[i]!;
    if (quoted) {
      if (c === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (c === '"') quoted = false;
      else field += c;
    } else if (c === '"' && field === "") quoted = true;
    else if (c === sep) {
      row.push(field);
      field = "";
    } else if (c === "\n" || c === "\r") {
      if (c === "\r" && text[i + 1] === "\n") i++;
      row.push(field);
      out.push(row);
      row = [];
      field = "";
    } else field += c;
  }
  if (field !== "" || row.length) {
    row.push(field);
    out.push(row);
  }
  return out.filter((r) => r.some((f) => f.trim() !== ""));
}

/** Les en-têtes ressemblent-ils à ceux d'un CVI ? (reconnaissance du format) */
export function looksLikeCviHeader(firstLine: string): boolean {
  const h = headerKey(firstLine);
  return h.includes(COLUMNS.cadastralRef) && h.includes(COLUMNS.orderNo) && h.includes("cepage");
}

const clean = (s: string | undefined) => {
  const v = (s ?? "").replace(/\s+/g, " ").trim();
  return v === "" ? null : v;
};

/**
 * Horodatage d'un nom de fichier du portail (« 2026_12_04_184400_Donnees_… »),
 * à l'heure de Paris ; null s'il n'y en a pas.
 */
function exportedAtOf(fileName: string): string | null {
  const m = /(20\d{2})_(\d{2})_(\d{2})_(\d{2})(\d{2})(\d{2})/.exec(fileName);
  if (!m) return null;
  const local = `${m[1]}-${m[2]}-${m[3]}T${m[4]}:${m[5]}:${m[6]}`;
  return Number.isNaN(new Date(`${local}Z`).getTime()) ? null : local;
}

export function readCvi(bytes: Uint8Array, fileName: string): ImportBundle {
  const rows = parseCsv(decodeCvi(bytes));
  const header = rows[0];
  if (!header || !looksLikeCviHeader(header.join(";"))) throw corruptFile(fileName, "en-têtes du CVI introuvables.");
  const index = new Map(header.map((h, i) => [headerKey(h), i]));
  const at = Object.fromEntries((Object.keys(COLUMNS) as Column[]).map((k) => [k, index.get(COLUMNS[k])])) as Record<Column, number | undefined>;
  const missing = REQUIRED.filter((k) => at[k] === undefined);
  if (missing.length) throw corruptFile(fileName, `colonnes absentes : ${missing.map((k) => `« ${COLUMNS[k]} »`).join(", ")}.`);

  const bundle = emptyBundle("cvi");
  bundle.producedBy = "CVI (Douanes)";
  bundle.exportedAt = exportedAtOf(fileName);
  const warnings: BundleWarning[] = [];
  const get = (r: string[], k: Column) => (at[k] === undefined ? null : clean(r[at[k]!]));
  const identities = { cvi: new Set<string>(), siret: new Set<string>(), name: new Set<string>() };
  const seen = new Set<string>();

  rows.slice(1).forEach((r, i) => {
    const line = i + 2;
    const cvi = get(r, "cvi");
    const siret = get(r, "siret");
    const name = get(r, "name");
    if (cvi) identities.cvi.add(cvi);
    if (siret) identities.siret.add(siret);
    if (name) identities.name.add(name);

    const rawRef = get(r, "cadastralRef");
    const { ref, warning } = normalizeCadastralRef(rawRef ?? "", get(r, "insee"));
    if (!ref) {
      warnings.push({ level: "warning", message: `Ligne ${line} ignorée : ${warning ?? "référence cadastrale absente"}.`, ref: `line:${line}` });
      return;
    }
    if (warning) warnings.push({ level: "warning", message: `Ligne ${line} : ${warning}.`, ref: ref.key });
    const areaHa = parseFrenchDecimal(get(r, "area"));
    const varietyLabel = get(r, "varietyLabel");
    const orderNo = get(r, "orderNo");
    if (!areaHa || areaHa <= 0 || !varietyLabel || !orderNo) {
      warnings.push({ level: "warning", message: `Ligne ${line} ignorée : surface, cépage ou numéro d'ordre absent.`, ref: ref.key });
      return;
    }
    const key = `${ref.key}#${orderNo}`;
    if (seen.has(key)) {
      warnings.push({ level: "warning", message: `Ligne ${line} ignorée : plantation ${orderNo} de la parcelle ${ref.key} déjà lue.`, ref: ref.key });
      return;
    }
    seen.add(key);
    const campaign = parsePlantingCampaign(get(r, "campaign"));
    const productLabel = get(r, "productLabel");
    const cadastralHa = parseFrenchDecimal(get(r, "cadastralArea"));
    const p: BundleVinePlanting = {
      line,
      cadastralRef: ref.key,
      idu: ref.idu,
      insee: ref.insee,
      prefix: ref.prefix,
      section: ref.section,
      number: ref.number,
      cadastralAreaM2: cadastralHa === null ? null : Math.round(cadastralHa * 10_000 * 100) / 100,
      commune: get(r, "commune"),
      locality: get(r, "locality"),
      orderNo,
      areaM2: Math.round(areaHa * 10_000 * 100) / 100,
      plantedOn: parsePlantedOn(get(r, "plantedOn"), campaign),
      plantingCampaign: campaign,
      varietyCode: get(r, "varietyCode"),
      varietyLabel,
      color: get(r, "color"),
      rootstockCode: get(r, "rootstockCode"),
      rootstockLabel: get(r, "rootstockLabel"),
      productCode: get(r, "productCode"),
      productLabel,
      cru: cruOfProduct(productLabel),
      plantSpacingCm: parseSpacingCm(get(r, "plantSpacing")),
      rowSpacingCm: parseSpacingCm(get(r, "rowSpacing")),
      motive: get(r, "motive"),
      office: get(r, "office"),
    };
    if (campaign === null) warnings.push({ level: "info", message: `Ligne ${line} : année de plantation inconnue au CVI (9999).`, ref: key });
    bundle.vinePlantings.push(p);
  });

  if (!bundle.vinePlantings.length) throw corruptFile(fileName, "aucune plantation lisible.");
  for (const [k, label] of [["cvi", "numéros CVI"], ["siret", "SIRET"]] as const) {
    if (identities[k].size > 1) warnings.push({ level: "warning", message: `Le fichier mélange plusieurs ${label} : ${[...identities[k]].join(", ")}.` });
  }
  const one = (s: Set<string>) => (s.size === 1 ? [...s][0]! : null);
  const siret = one(identities.siret);
  const cvi = one(identities.cvi);
  bundle.farm = {
    siret: siret && /^\d{14}$/.test(siret) ? siret : null,
    pacage: null,
    name: one(identities.name),
    email: null,
    address: null,
    cvi: cvi && /^[0-9A-Z]{10}$/.test(cvi) ? cvi : null,
  };

  // Contrôle de cohérence (R-CVI-5) : plantations d'une parcelle ≤ sa contenance (1 % de tolérance).
  const byRef = new Map<string, { area: number; cadastral: number | null }>();
  for (const p of bundle.vinePlantings) {
    const cur = byRef.get(p.cadastralRef) ?? { area: 0, cadastral: p.cadastralAreaM2 };
    cur.area += p.areaM2;
    byRef.set(p.cadastralRef, cur);
  }
  for (const [ref, { area, cadastral }] of byRef) {
    if (cadastral && area > cadastral * 1.01) {
      warnings.push({ level: "warning", message: `Parcelle ${ref} : ${(area / 10_000).toFixed(4)} ha plantés pour une contenance de ${(cadastral / 10_000).toFixed(4)} ha.`, ref });
    }
  }
  for (const p of bundle.vinePlantings) {
    if (p.rowSpacingCm && (p.rowSpacingCm < 80 || p.rowSpacingCm > 500)) {
      warnings.push({ level: "warning", message: `Ligne ${p.line} : écart entre rangs de ${p.rowSpacingCm} cm, peu plausible.`, ref: p.cadastralRef });
    }
    if (p.plantSpacingCm && (p.plantSpacingCm < 50 || p.plantSpacingCm > 300)) {
      warnings.push({ level: "warning", message: `Ligne ${p.line} : écart entre pieds de ${p.plantSpacingCm} cm, peu plausible.`, ref: p.cadastralRef });
    }
  }

  // Campagnes : celle de l'export (année de vendange suivante à partir du 1er novembre, V10).
  if (bundle.exportedAt) {
    const y = Number(bundle.exportedAt.slice(0, 4));
    bundle.campaigns = [bundle.exportedAt.slice(5, 10) >= "11-01" ? y + 1 : y];
  }
  bundle.warnings = warnings;
  return bundle;
}
