/**
 * Lecture des valeurs du CVI (claudedocs/conception_vigne.md §3.1) : référence
 * cadastrale, campagne et date de plantation, nombres à virgule, et écarts
 * entre deux CVI pour un réimport (R-CVI-6). Fonctions pures.
 */

export interface CadastralRef {
  /** Code INSEE de la commune, 5 caractères (2A et 2B pour la Corse). */
  insee: string;
  /** Préfixe (ancienne commune absorbée), 3 chiffres ; « 000 » sans préfixe. */
  prefix: string;
  /** Section sur 2 caractères (« 0A », « ZB »), au format de l'IGN. */
  section: string;
  /** Numéro de parcelle sur 4 chiffres. */
  number: string;
  /** Clé normalisée : 17999-000-ZB-0045. */
  key: string;
  /** Identifiant cadastral de l'IGN (14 caractères) : 17999000ZB0045. */
  idu: string;
}

export interface CadastralRefResult {
  ref: CadastralRef | null;
  /** Avertissement de lecture (INSEE différent de la colonne « Code INSEE »…). */
  warning: string | null;
}

const INSEE6 = /^(\d{2}|2A|2B)(\d)(\d{3})$/;
const REST = /^(\d{3})?([0-9A-Z]{1,2}?)(\d{1,4})$/;

/**
 * Référence cadastrale du CVI : « 170999    A0123 », « 170999   ZB0045 ».
 * L'INSEE du CVI a 6 caractères : on retire le 3ᵉ (`170999` → `17999`), comme
 * Ekylibre. Le reste se lit après suppression des espaces : préfixe facultatif
 * sur 3 chiffres, section sur 1 ou 2 caractères, numéro.
 * `inseeColumn`, s'il est donné, est la colonne « Code INSEE » du même CVI :
 * il doit être égal à l'INSEE lu dans la référence.
 */
export function normalizeCadastralRef(raw: string, inseeColumn?: string | null): CadastralRefResult {
  const s = raw.trim().toUpperCase();
  const insee6 = INSEE6.exec(s.slice(0, 6));
  const rest = REST.exec(s.slice(6).replace(/\s+/g, ""));
  if (!insee6 || !rest) return { ref: null, warning: `Référence cadastrale illisible : « ${raw.trim()} »` };
  const insee = `${insee6[1]}${insee6[3]}`;
  const prefix = rest[1] ?? "000";
  const section = rest[2]!.padStart(2, "0");
  const number = rest[3]!.padStart(4, "0");
  if (section === "00") return { ref: null, warning: `Section cadastrale absente : « ${raw.trim()} »` };
  const ref: CadastralRef = {
    insee,
    prefix,
    section,
    number,
    key: `${insee}-${prefix}-${section}-${number}`,
    idu: `${insee}${prefix}${section}${number}`,
  };
  const col = inseeColumn?.trim();
  const warning = col && col !== insee ? `Code INSEE ${col} différent de celui de la référence cadastrale (${insee})` : null;
  return { ref, warning };
}

/** Nombre à virgule décimale du CVI (« 0,4545 ») ; null si vide ou illisible. */
export function parseFrenchDecimal(raw: string | null | undefined): number | null {
  const s = (raw ?? "").trim().replace(/\s/g, "").replace(",", ".");
  if (!s) return null;
  const n = Number(s);
  return Number.isFinite(n) ? n : null;
}

/** Campagne de plantation (« 2006-2007 ») ; null pour `9999`, `9999-9999` ou vide. */
export function parsePlantingCampaign(raw: string | null | undefined): string | null {
  const s = (raw ?? "").trim();
  if (!s || s.startsWith("9999")) return null;
  return /^\d{4}-\d{4}$/.test(s) ? s : null;
}

/**
 * Date de plantation ou de surgreffage (« 15/05/2007 ») en ISO. Quand la
 * campagne est inconnue (`9999`), la date du CVI est une valeur par défaut :
 * on la tient pour inconnue.
 */
export function parsePlantedOn(raw: string | null | undefined, campaign: string | null): string | null {
  if (campaign === null) return null;
  const m = /^(\d{2})\/(\d{2})\/(\d{4})$/.exec((raw ?? "").trim());
  if (!m) return null;
  const iso = `${m[3]}-${m[2]}-${m[1]}`;
  const d = new Date(`${iso}T00:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== iso ? null : iso;
}

/** Écartement en centimètres (« 110 ») ; null si vide ou nul. */
export function parseSpacingCm(raw: string | null | undefined): number | null {
  const n = parseFrenchDecimal(raw);
  return n && n > 0 ? Math.round(n) : null;
}

// ---------------------------------------------------------------------------
// Réimport (R-CVI-6)
// ---------------------------------------------------------------------------

/** Clé d'une plantation d'un CVI : référence cadastrale normalisée et numéro d'ordre. */
export const plantingKey = (p: { cadastralRef: string; orderNo: string }) => `${p.cadastralRef}#${p.orderNo}`;

export interface CviDiff<T> {
  added: T[];
  /** Plantations de la ferme absentes du nouveau CVI : arrachées, à confirmer. */
  missing: T[];
  /** Plantations présentes des deux côtés dont au moins un champ comparé a changé. */
  updated: { before: T; after: T; fields: string[] }[];
  unchanged: T[];
}

/**
 * Écarts entre les plantations de la ferme (`existing`) et celles d'un CVI
 * plus récent (`incoming`), sur les champs `fields`. Rien n'est appliqué ici.
 */
export function cviDiff<T extends { cadastralRef: string; orderNo: string }>(
  existing: T[],
  incoming: T[],
  fields: (keyof T & string)[],
): CviDiff<T> {
  const before = new Map(existing.map((p) => [plantingKey(p), p]));
  const seen = new Set<string>();
  const diff: CviDiff<T> = { added: [], missing: [], updated: [], unchanged: [] };
  for (const after of incoming) {
    const key = plantingKey(after);
    seen.add(key);
    const prev = before.get(key);
    if (!prev) {
      diff.added.push(after);
      continue;
    }
    const changed = fields.filter((f) => !sameValue(prev[f], after[f]));
    if (changed.length) diff.updated.push({ before: prev, after, fields: changed });
    else diff.unchanged.push(after);
  }
  for (const [key, p] of before) if (!seen.has(key)) diff.missing.push(p);
  return diff;
}

function sameValue(a: unknown, b: unknown): boolean {
  if (typeof a === "number" && typeof b === "number") return Math.abs(a - b) < 1e-6;
  return (a ?? null) === (b ?? null);
}

// ---------------------------------------------------------------------------
// Cru (Q15)
// ---------------------------------------------------------------------------

/**
 * Dénominations géographiques complémentaires du Cognac (cahier des charges,
 * chapitre H), de la plus longue à la plus courte pour que « Petite Fine
 * Champagne » ne soit pas lue « Fine Champagne ».
 */
const CRUS = [
  "Grande Fine Champagne",
  "Petite Fine Champagne",
  "Grande Champagne",
  "Petite Champagne",
  "Fine Champagne",
  "Bois à terroirs",
  "Bois ordinaires",
  "Borderies",
  "Fins Bois",
  "Bons Bois",
];

const fold = (s: string) => s.normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();

/**
 * Cru lu dans le libellé produit du CVI : le premier nommé. « Cognac Petite
 * Champagne ou Petite Fine Champagne » → « Petite Champagne ». Null si le
 * libellé n'en nomme aucun (Cognac sans cru, Pineau, vin).
 */
export function cruOfProduct(productLabel: string | null | undefined): string | null {
  if (!productLabel) return null;
  const label = fold(productLabel);
  let best: { cru: string; at: number } | null = null;
  for (const cru of CRUS) {
    const at = label.indexOf(fold(cru));
    if (at >= 0 && (!best || at < best.at)) best = { cru, at };
  }
  return best?.cru ?? null;
}
