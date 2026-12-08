import type { MultiPolygon, Point, Polygon, Position } from "geojson";
import type { BundleCapDeclaration, CapRaw } from "./model.js";

/**
 * Écrivain du dossier PAC au format d'échange telepac (« Echanges-producteur »),
 * lot PA3 — claudedocs/conception_pac.md §8.1. Fonction pure : le modèle porte
 * déjà les coordonnées Lambert 93 ; l'écrivain ne projette rien.
 *
 * - éléments dans l'ordre du vrai export ; ce que Fourmy ne lit pas (`CapRaw`)
 *   est réinséré à sa place d'origine, attributs inconnus compris ;
 * - GML 2 (`gml:coordinates`), coordonnées au millimètre comme l'export telepac
 *   (la conception prévoyait 2 décimales : 3 gardent les coordonnées d'origine
 *   à l'identique) ;
 * - ISO-8859-1 ; un caractère hors Latin-1 est remplacé et signalé.
 */

export type CapGeometry = Polygon | MultiPolygon | Point;

export interface CapExportParcel {
  number: number;
  cropCode: string | null;
  precision: string | null;
  secondaryCode: string | null;
  seedProduction: boolean;
  iae: boolean;
  noPhyto: boolean;
  /** Bordure : numéro de la parcelle de rattachement, écrit dans `precision`. */
  attachedNumber: number | null;
  interRow: string | null;
  /** Surface admissible ; absente du fichier pour un brouillon (telepac la calcule). */
  declaredAreaM2: number | null;
  /** Lambert 93. */
  geometry: MultiPolygon | Polygon | null;
  raw?: Partial<{ parcel: CapRaw; descriptif: CapRaw; culture: CapRaw }>;
}

export interface CapExportIslet {
  number: number;
  reference: string | null;
  commune: string | null;
  /** Lambert 93. */
  geometry: MultiPolygon | Polygon | null;
  raw?: CapRaw;
  parcels: CapExportParcel[];
}

export interface CapExportLandscapeItem {
  kind: "sna" | "zdh";
  ref: string | null;
  creationRef: string | null;
  category: string | null;
  type: string | null;
  widthM: number | null;
  density: string | null;
  /** Lambert 93. */
  geometry: CapGeometry;
  raw?: CapRaw;
}

export interface CapExportModel {
  year: number;
  pacage: string | null;
  xsd: string | null;
  raw?: Partial<{ producer: CapRaw; rpg: CapRaw }>;
  islets: CapExportIslet[];
  landscape: CapExportLandscapeItem[];
}

export interface TelepacFile {
  bytes: Uint8Array;
  /** Remarques d'écriture : caractères remplacés, valeurs non écrites. */
  warnings: string[];
}

const NS = "urn:x-telepac:fr.gouv.agriculture.telepac:echange-producteur";
const GML = "http://www.opengis.net/gml";
/** Schéma d'échange par défaut ; à confirmer sur le XSD de la campagne (PA6). */
export const defaultTelepacXsd = (year: number) => `Echanges-producteur-export-${year}-V1`;

/** Modèle d'export tiré d'une déclaration lue (réexport tel quel, aller-retour). */
export function capExportModel(decl: BundleCapDeclaration): CapExportModel {
  return {
    year: decl.year,
    pacage: decl.pacage,
    xsd: decl.xsd,
    raw: decl.raw,
    islets: decl.islets.map((i) => ({
      number: i.number,
      reference: i.reference,
      commune: i.commune,
      geometry: i.shapeL93,
      raw: i.raw,
      parcels: i.parcels.map((p) => ({
        number: p.number,
        cropCode: p.cropCode,
        precision: p.precision,
        secondaryCode: p.secondaryCode,
        seedProduction: p.seedProduction,
        iae: p.iae,
        noPhyto: p.noPhyto,
        attachedNumber: p.attachedNumber,
        interRow: p.interRow,
        declaredAreaM2: p.declaredAreaM2,
        geometry: p.shapeL93,
        raw: p.raw,
      })),
    })),
    landscape: decl.landscape.map((l) => ({
      kind: l.kind,
      ref: l.ref,
      creationRef: l.creationRef,
      category: l.category,
      type: l.type,
      widthM: l.widthM,
      density: l.density,
      geometry: l.geometryL93,
      raw: l.raw,
    })),
  };
}

const ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" };
const esc = (v: string) => v.replace(/[&<>"]/g, (c) => ESCAPES[c]!);

/** Attributs d'origine, mis à jour par le modèle (`undefined` : inchangé ; `null` : retiré). */
function attrs(base: Record<string, string> | undefined, set: [string, string | null | undefined][]): string {
  const out: Record<string, string> = { ...(base ?? {}) };
  for (const [k, v] of set) {
    if (v === null) delete out[k];
    else if (v !== undefined) out[k] = v;
  }
  return Object.entries(out)
    .map(([k, v]) => ` ${k}="${esc(v)}"`)
    .join("");
}

/**
 * Enfants lus (dans l'ordre du modèle) et fragments non lus réinsérés à leur
 * place : un fragment suit autant d'éléments lus qu'il en suivait à la lecture.
 */
function children(read: string[], raw: CapRaw | undefined): string[] {
  const unread = [...(raw?.unread ?? [])].sort((a, b) => a.at - b.at);
  const out: string[] = [];
  let r = 0;
  unread.forEach((u, i) => {
    const before = u.at - i;
    while (r < before && r < read.length) out.push(read[r++]!);
    out.push(u.xml);
  });
  while (r < read.length) out.push(read[r++]!);
  return out;
}

const el = (tag: string, attributes: string, kids: string[]) =>
  kids.length ? `<${tag}${attributes}>\n${kids.join("\n")}\n</${tag}>` : `<${tag}${attributes}/>`;
const leaf = (tag: string, v: string | number | null | undefined) => (v === null || v === undefined ? [] : [`<${tag}>${esc(String(v))}</${tag}>`]);

/** Nombre sans zéros inutiles (surfaces en ares, largeurs en mètres). */
const decimal = (v: number) => String(Number(v.toFixed(2)));
const coords = (ring: Position[]) => ring.map(([x, y]) => `${x!.toFixed(3)},${y!.toFixed(3)}`).join(" ");

function gmlPolygon(rings: Position[][]): string {
  const [outer, ...holes] = rings;
  const ring = (r: Position[]) => `<gml:LinearRing><gml:coordinates>${coords(r)}</gml:coordinates></gml:LinearRing>`;
  return `<gml:Polygon><gml:outerBoundaryIs>${ring(outer!)}</gml:outerBoundaryIs>${holes
    .map((h) => `<gml:innerBoundaryIs>${ring(h)}</gml:innerBoundaryIs>`)
    .join("")}</gml:Polygon>`;
}

/** `geometrie` en GML 2 ; un multipolygone d'une seule partie s'écrit en polygone, comme telepac. */
function geometrie(g: CapGeometry | null): string[] {
  if (!g) return [];
  let inner: string;
  if (g.type === "Point") inner = `<gml:Point><gml:coordinates>${coords([g.coordinates])}</gml:coordinates></gml:Point>`;
  else if (g.type === "Polygon") inner = gmlPolygon(g.coordinates);
  else if (g.coordinates.length === 1) inner = gmlPolygon(g.coordinates[0]!);
  else inner = `<gml:MultiPolygon>${g.coordinates.map((p) => `<gml:polygonMember>${gmlPolygon(p)}</gml:polygonMember>`).join("")}</gml:MultiPolygon>`;
  return [`<geometrie>${inner}</geometrie>`];
}

const BORDER_CODES = new Set(["BOR", "BTA", "BFS"]);

function parcelXml(p: CapExportParcel, warnings: string[], islet: number): string {
  const raw = p.raw ?? {};
  const cultureAttrs = raw.culture?.attrs ?? {};
  // Engagement « sans phyto » : seulement sous le nom d'attribut lu dans le fichier (non publié).
  const phytoKeys = Object.keys(cultureAttrs).filter((k) => /phyto/i.test(k));
  if (p.noPhyto && !phytoKeys.length) warnings.push(`Parcelle ${islet}/${p.number} : engagement « sans produit phytosanitaire » non écrit (attribut telepac inconnu).`);
  const flag = (key: string, v: boolean): [string, string | undefined] => [key, key in cultureAttrs || v ? String(v) : undefined];
  const border = p.cropCode !== null && BORDER_CODES.has(p.cropCode);
  const precision = border ? (p.attachedNumber === null ? null : String(p.attachedNumber)) : p.precision;
  const culture = el(
    "culture-principale",
    attrs(cultureAttrs, [
      flag("production-semences", p.seedProduction),
      ["culture-secondaire", p.secondaryCode ?? undefined],
      flag("declare-IAE", p.iae),
      ["inter-rang", p.interRow ?? undefined],
      ...phytoKeys.map((k): [string, string] => [k, String(p.noPhyto)]),
    ]),
    children([...leaf("code-culture", p.cropCode), ...leaf("precision", precision)], raw.culture),
  );
  const descriptif = el(
    "descriptif-parcelle",
    attrs(raw.descriptif?.attrs, [["numero-parcelle", String(p.number)]]),
    children([culture], raw.descriptif),
  );
  return el(
    "parcelle",
    attrs(raw.parcel?.attrs, []),
    children(
      [descriptif, ...geometrie(p.geometry), ...leaf("surface-admissible", p.declaredAreaM2 === null ? null : decimal(p.declaredAreaM2 / 100))],
      raw.parcel,
    ),
  );
}

function isletXml(i: CapExportIslet, warnings: string[]): string {
  const parcels = i.parcels.map((p) => parcelXml(p, warnings, i.number));
  return el(
    "ilot",
    attrs(i.raw?.attrs, [
      ["numero-ilot-reference", i.reference ?? undefined],
      ["numero-ilot", String(i.number)],
    ]),
    children([...leaf("commune", i.commune), ...geometrie(i.geometry), ...(parcels.length ? [el("parcelles", "", parcels)] : [])], i.raw),
  );
}

function landscapeXml(l: CapExportLandscapeItem): string {
  if (l.kind === "zdh") {
    return el("zdh-declaree", attrs(l.raw?.attrs, []), children([...leaf("numeroZdh", l.ref), ...leaf("densiteVegetation", l.density), ...geometrie(l.geometry)], l.raw));
  }
  return el(
    "sna-declaree",
    attrs(l.raw?.attrs, []),
    children(
      [
        ...leaf("numeroSna", l.ref),
        ...leaf("numeroSnacreationTas", l.creationRef),
        ...leaf("categorieSna", l.category),
        ...leaf("typeSna", l.type),
        ...leaf("largeur", l.widthM === null ? null : decimal(l.widthM)),
        ...geometrie(l.geometry),
      ],
      l.raw,
    ),
  );
}

/** Remplacements des caractères hors Latin-1 les plus courants ; les autres perdent leur accent, sinon « ? ». */
const LATIN1_FALLBACK: Record<string, string> = {
  "œ": "oe",
  "Œ": "OE",
  "‘": "'",
  "’": "'",
  "“": '"',
  "”": '"',
  "–": "-",
  "—": "-",
  "…": "...",
  "€": "EUR",
};

/** Caractère écrit tel quel : ASCII ou Latin-1 imprimable (0x80-0x9F se relisent en windows-1252). */
const latin1Safe = (c: string) => {
  const code = c.codePointAt(0)!;
  return code < 0x80 || (code > 0x9f && code <= 0xff);
};

function latin1(xml: string, warnings: string[]): Uint8Array {
  const replaced = new Set<string>();
  let out = "";
  for (const ch of xml) {
    if (latin1Safe(ch)) {
      out += ch;
      continue;
    }
    replaced.add(ch);
    const plain = ch.normalize("NFD").replace(/[̀-ͯ]/g, "");
    out += LATIN1_FALLBACK[ch] ?? (plain && [...plain].every(latin1Safe) ? plain : "?");
  }
  if (replaced.size) warnings.push(`Caractères hors Latin-1 remplacés : ${[...replaced].join(" ")}.`);
  return Uint8Array.from(out, (c) => c.charCodeAt(0));
}

export function writeTelepac(model: CapExportModel): TelepacFile {
  const warnings: string[] = [];
  const raw = model.raw ?? {};
  const rpg = el(
    "rpg",
    attrs(raw.rpg?.attrs, []),
    children(
      [
        ...model.islets.map((i) => isletXml(i, warnings)),
        ...model.landscape.filter((l) => l.kind === "sna").map(landscapeXml),
        ...model.landscape.filter((l) => l.kind === "zdh").map(landscapeXml),
      ],
      raw.rpg,
    ),
  );
  const producer = el(
    "producteur",
    attrs(raw.producer?.attrs, [
      ["numero-pacage", model.pacage ?? undefined],
      ["campagne", raw.producer?.attrs?.["campagne"] ?? "Courante"],
      ["fichier-xsd", model.xsd ?? defaultTelepacXsd(model.year)],
    ]),
    children([rpg], raw.producer),
  );
  const xml = `<?xml version="1.0" encoding="ISO-8859-1"?>\n<producteurs xmlns="${NS}" xmlns:gml="${GML}">\n${producer}\n</producteurs>\n`;
  return { bytes: latin1(xml, warnings), warnings };
}
