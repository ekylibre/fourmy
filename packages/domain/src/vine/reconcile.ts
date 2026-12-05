/**
 * Rapprochement CVI × parcelles (claudedocs/conception_vigne.md §3.3) :
 * chaque parcelle cadastrale du CVI est rattachée à une parcelle de la ferme,
 * signalée ambiguë ou orpheline. Fonctions pures : les surfaces communes sont
 * calculées par PostGIS (API), en m² sur l'ellipsoïde.
 */

export interface VineMatchThresholds {
  /** Une parcelle de la ferme qui couvre au moins cette part de la parcelle cadastrale : rattachement sûr. */
  sureCoverage: number;
  /** La surface plantée (CVI) tient dans la surface commune à cette tolérance près : rattachement sûr. */
  cviFitTolerance: number;
  /** Part de la parcelle cadastrale à partir de laquelle une parcelle de la ferme est candidate. */
  candidateCoverage: number;
  /** Écart de surface (CVI, cadastre, parcelle) au-delà duquel on avertit. */
  areaGapWarn: number;
}

export const DEFAULT_VINE_MATCH: VineMatchThresholds = { sureCoverage: 0.8, cviFitTolerance: 0.1, candidateCoverage: 0.2, areaGapWarn: 0.1 };

export interface CadastralOverlap {
  landParcelId: string;
  /** Surface commune avec la parcelle cadastrale (m²). */
  overlapM2: number;
}

export interface CadastralCandidateInput {
  idu: string;
  /** Surface de la forme cadastrale (m²) ; null si l'IGN ne connaît pas la référence. */
  shapeAreaM2: number | null;
  /** Surface plantée au CVI sur cette parcelle cadastrale (somme des plantations, m²). */
  cviAreaM2: number;
  overlaps: CadastralOverlap[];
}

/**
 * - `sure` : une parcelle de la ferme couvre la parcelle cadastrale, ou la surface plantée tient dans leur surface commune ;
 * - `ambiguous` : une ou plusieurs parcelles candidates, aucune certaine (on propose la plus grande) ;
 * - `orphan` : aucune parcelle de la ferme ne la recouvre assez (on propose de créer la parcelle) ;
 * - `unknown` : référence inconnue du cadastre (pas de forme).
 */
export type VineMatchStatus = "sure" | "ambiguous" | "orphan" | "unknown";

export interface CadastralMatch {
  idu: string;
  status: VineMatchStatus;
  /** Parcelle proposée ; null pour une orpheline ou une référence inconnue. */
  proposed: string | null;
  /** Candidates, de la plus couvrante à la moins couvrante ; `coverage` = part de la parcelle cadastrale. */
  candidates: (CadastralOverlap & { coverage: number })[];
}

/** Rattachement d'une parcelle cadastrale (§3.3, étape 2). */
export function matchCadastral(c: CadastralCandidateInput, t: VineMatchThresholds = DEFAULT_VINE_MATCH): CadastralMatch {
  if (!c.shapeAreaM2 || c.shapeAreaM2 <= 0) return { idu: c.idu, status: "unknown", proposed: null, candidates: [] };
  const area = c.shapeAreaM2;
  const candidates = c.overlaps
    .map((o) => ({ ...o, coverage: o.overlapM2 / area }))
    .filter((o) => o.coverage >= t.candidateCoverage || o.overlapM2 >= c.cviAreaM2 / (1 + t.cviFitTolerance))
    .sort((a, b) => b.overlapM2 - a.overlapM2 || a.landParcelId.localeCompare(b.landParcelId));
  const [best, second] = candidates;
  if (!best) return { idu: c.idu, status: "orphan", proposed: null, candidates };
  const fits = c.cviAreaM2 > 0 && c.cviAreaM2 <= best.overlapM2 * (1 + t.cviFitTolerance);
  const sure = (best.coverage >= t.sureCoverage || fits) && !(second && second.coverage >= t.candidateCoverage && !fits);
  return { idu: c.idu, status: sure ? "sure" : "ambiguous", proposed: best.landParcelId, candidates };
}

/** Écart relatif entre deux surfaces (par rapport à la plus grande) ; 0 si l'une manque. */
export function areaGap(a: number | null | undefined, b: number | null | undefined): number {
  if (!a || !b) return 0;
  return Math.abs(a - b) / Math.max(a, b);
}

const titleCase = (s: string) =>
  s
    .toLowerCase()
    .replace(/(^|[\s'-])(\p{L})/gu, (_, sep: string, ch: string) => sep + ch.toUpperCase())
    .replace(/\b(De|Du|Des|La|Le|Les|Et|Sur|Sous|Aux?)\b/g, (w, _1, offset: number) => (offset === 0 ? w : w.toLowerCase()));

/**
 * Noms des parcelles à créer (R-RAP-5) : le lieu-dit (en casse de titre),
 * complété du cépage s'il est déjà pris, puis d'un numéro. `taken` : noms déjà
 * utilisés dans la ferme (comparés sans casse).
 */
export function proposeParcelNames(
  items: { key: string; locality: string | null; variety: string | null; fallback: string }[],
  taken: Iterable<string> = [],
): Map<string, string> {
  const used = new Set([...taken].map((n) => n.toLowerCase()));
  const out = new Map<string, string>();
  const claim = (n: string) => {
    used.add(n.toLowerCase());
    return n;
  };
  for (const it of items) {
    const base = it.locality ? titleCase(it.locality) : it.fallback;
    const variety = it.variety ? titleCase(it.variety.replace(/\s+[BNGR]S?$/, "")) : null;
    const tries = [base, ...(variety ? [`${base} – ${variety}`] : [])];
    let name = tries.find((n) => !used.has(n.toLowerCase()));
    for (let i = 2; !name; i++) if (!used.has(`${base} ${i}`.toLowerCase())) name = `${base} ${i}`;
    out.set(it.key, claim(name.slice(0, 120)));
  }
  return out;
}

/** Groupe de produit d'une plantation (Q10) : une activité par groupe par défaut. */
export type VineProductGroup = "cognac" | "pineau" | "wine";

export function productGroupOf(productLabel: string | null | undefined): VineProductGroup {
  const l = (productLabel ?? "").normalize("NFD").replace(/\p{Diacritic}/gu, "").toLowerCase();
  if (/pineau/.test(l)) return "pineau";
  if (/cognac|\bedv\b|eaux?-de-vie/.test(l)) return "cognac";
  return "wine";
}

export const VINE_PRODUCT_GROUP_LABELS: Record<VineProductGroup, string> = {
  cognac: "Vigne Cognac",
  pineau: "Vigne Pineau",
  wine: "Vigne vin",
};
