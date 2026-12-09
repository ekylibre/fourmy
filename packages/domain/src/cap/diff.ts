/**
 * Retour après dépôt (lot PA7, claudedocs/conception_pac.md §6) : écart entre
 * le brouillon préparé dans Fourmy et la déclaration déposée dans telepac,
 * montré à l'aperçu du réimport puis gardé avec le brouillon archivé.
 *
 * Les îlots se reconnaissent à leur numéro, les parcelles à « îlot.parcelle » :
 * telepac garde les numéros du fichier importé. Une surface change quand
 * l'écart dépasse 1 % de la surface du brouillon.
 */

export interface CapDiffParcel {
  number: number;
  cropCode: string | null;
  precision: string | null;
  areaM2: number;
}

export interface CapDiffIslet {
  number: number;
  parcels: CapDiffParcel[];
}

export interface CapDeclarationDiff {
  islets: { added: number[]; removed: number[] };
  parcels: {
    /** « îlot.parcelle » présentes dans la déposée seulement. */
    added: string[];
    /** « îlot.parcelle » présentes dans le brouillon seulement. */
    removed: string[];
    cropChanged: { ref: string; from: string; to: string }[];
    areaChanged: { ref: string; fromM2: number; toM2: number; gapPct: number }[];
  };
  empty: boolean;
}

/** Seuil d'écart de surface, en part de la surface du brouillon. */
export const CAP_DIFF_AREA_GAP = 0.01;

const crop = (p: CapDiffParcel) => `${p.cropCode ?? "?"}${p.precision ? `/${p.precision}` : ""}`;

export function capDeclarationDiff(draft: CapDiffIslet[], filed: CapDiffIslet[]): CapDeclarationDiff {
  const draftIslets = new Set(draft.map((i) => i.number));
  const filedIslets = new Set(filed.map((i) => i.number));
  const parcels = (islets: CapDiffIslet[]) => new Map(islets.flatMap((i) => i.parcels.map((p) => [`${i.number}.${p.number}`, p] as const)));
  const before = parcels(draft);
  const after = parcels(filed);
  const byRef = (a: string, b: string) => a.localeCompare(b, "fr", { numeric: true });

  const diff: CapDeclarationDiff = {
    islets: {
      added: [...filedIslets].filter((n) => !draftIslets.has(n)).sort((a, b) => a - b),
      removed: [...draftIslets].filter((n) => !filedIslets.has(n)).sort((a, b) => a - b),
    },
    parcels: {
      added: [...after.keys()].filter((k) => !before.has(k)).sort(byRef),
      removed: [...before.keys()].filter((k) => !after.has(k)).sort(byRef),
      cropChanged: [],
      areaChanged: [],
    },
    empty: false,
  };
  for (const [ref, b] of [...before].sort(([x], [y]) => byRef(x, y))) {
    const a = after.get(ref);
    if (!a) continue;
    if (crop(a) !== crop(b)) diff.parcels.cropChanged.push({ ref, from: crop(b), to: crop(a) });
    const gap = b.areaM2 > 0 ? Math.abs(a.areaM2 - b.areaM2) / b.areaM2 : a.areaM2 > 0 ? 1 : 0;
    if (gap > CAP_DIFF_AREA_GAP) {
      diff.parcels.areaChanged.push({ ref, fromM2: Math.round(b.areaM2), toM2: Math.round(a.areaM2), gapPct: Math.round(gap * 1000) / 10 });
    }
  }
  diff.empty =
    !diff.islets.added.length &&
    !diff.islets.removed.length &&
    !diff.parcels.added.length &&
    !diff.parcels.removed.length &&
    !diff.parcels.cropChanged.length &&
    !diff.parcels.areaChanged.length;
  return diff;
}

type Ring = number[][];

const ringArea = (ring: Ring) => {
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += (ring[j]![0]! + ring[i]![0]!) * (ring[j]![1]! - ring[i]![1]!);
  return Math.abs(s) / 2;
};

/** Surface plane (coordonnées en mètres, Lambert 93) d'un polygone ou multipolygone GeoJSON, trous déduits. */
export function planarAreaM2(geometry: { type: string; coordinates: unknown } | null): number {
  if (!geometry) return 0;
  const polygon = (rings: Ring[]) => rings.reduce((sum, r, k) => sum + (k === 0 ? ringArea(r) : -ringArea(r)), 0);
  if (geometry.type === "Polygon") return polygon(geometry.coordinates as Ring[]);
  if (geometry.type === "MultiPolygon") return (geometry.coordinates as Ring[][]).reduce((s, p) => s + polygon(p), 0);
  return 0;
}
