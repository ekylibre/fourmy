import { CAP_BORDER_CODES, CAP_IAE_CODES, CAP_SECONDARY_NONE, CAP_CROP_RULES_2026, capCrop, defaultCapPrecision } from "@fourmy/certification-refs";
import { grassAge } from "./grass-age.js";

/**
 * Préparation du brouillon de déclaration PAC depuis l'assolement (lot PA4,
 * claudedocs/conception_pac.md §5). Fonction pure : le dépôt lui passe les
 * îlots de départ, les morceaux de parcelles Fourmy déjà intersectés avec les
 * îlots (PostGIS, Lambert 93), les cultures, couverts et l'historique. Elle
 * décide du reste : parcelles PAC, cultures, numéros, nouveaux îlots.
 *
 * Géométries opaques (`G`) : la fonction ne fait aucun calcul géométrique.
 */

/** Morceau ou surface hors îlot de moins de 50 m² : ignoré (§5 points 2 à 4). */
export const CAP_MIN_PIECE_M2 = 50;
/** Recouvrement mutuel au-delà duquel une parcelle reprend le numéro de la parcelle d'avant. */
export const CAP_SAME_FOOTPRINT = 0.8;
/** Une bordure ou une jachère IAE d'avant est reprise si les parcelles Fourmy en couvrent moins de la moitié. */
export const CAP_IAE_KEPT_BELOW = 0.5;

export type CapPrepareMode = "create" | "update";
export type CapParcelOrigin = "import" | "derived" | "manual";

export interface CapBaseParcel {
  key: string;
  number: number;
  cropCode: string | null;
  precision: string | null;
  seedProduction: boolean;
  iae: boolean;
  noPhyto: boolean;
  attachedNumber: number | null;
  interRow: string | null;
  variety: string | null;
  origin: CapParcelOrigin;
  /** Parcelle Fourmy reliée (une bordure n'en a pas). */
  landParcelId: string | null;
  /** Part de la parcelle couverte par les parcelles Fourmy au 1er juin (0 à 1). */
  coveredShare: number;
}

export interface CapBaseIslet {
  key: string;
  number: number;
  parcels: CapBaseParcel[];
}

export interface CapPiece<G> {
  isletKey: string;
  landParcelId: string;
  areaM2: number;
  geometry: G;
  /** Parcelles de l'îlot qui le recoupent, recouvrement mutuel (min des deux parts). */
  matches: { parcelKey: string; mutual: number }[];
}

export interface CapOutside<G> {
  landParcelId: string;
  areaM2: number;
  geometry: G;
}

export interface CapParcelCrop {
  productionId: string;
  capCode: string | null;
  label: string | null;
}

export interface CapParcelCover {
  /** Code PAC du couvert, `null` s'il n'a pas pu être déduit (mélange, espèce inconnue). */
  code: string | null;
  label: string | null;
  sownOn: string | null;
  destroyedOn: string | null;
}

export interface CapPrepareInput<G> {
  year: number;
  mode: CapPrepareMode;
  /** create : îlots de la déclaration déposée d'avant ; update : îlots du brouillon. */
  islets: CapBaseIslet[];
  pieces: CapPiece<G>[];
  /** Parcelles Fourmy cultivées en N, pour la part hors de tout îlot. */
  outside: CapOutside<G>[];
  /** Culture principale N (en place au 1er juin) par parcelle Fourmy. */
  crops: Readonly<Record<string, CapParcelCrop>>;
  /** Couvert après la culture N (campagne N+1) par parcelle Fourmy. */
  covers: Readonly<Record<string, CapParcelCover>>;
  /** Codes PAC des années passées par parcelle Fourmy. */
  history: Readonly<Record<string, Readonly<Record<number, string | null>>>>;
}

export type CapToCheckCode = "precision" | "crop-changed" | "no-crop" | "cover-code" | "new-islet";

export interface CapToCheck {
  code: CapToCheckCode;
  message: string;
}

export type CapDraftGeometry<G> = { kind: "piece"; geometry: G } | { kind: "copy"; parcelKey: string };

export interface CapDraftParcel<G> {
  isletKey: string;
  number: number;
  cropCode: string | null;
  precision: string | null;
  secondaryCode: string | null;
  seedProduction: boolean;
  iae: boolean;
  noPhyto: boolean;
  attachedNumber: number | null;
  interRow: string | null;
  variety: string | null;
  geometry: CapDraftGeometry<G>;
  /** Parcelle d'avant dont les fragments non lus sont repris (engagements MAEC…). */
  rawFrom: string | null;
  landParcelId: string | null;
  productionId: string | null;
  grassAge: number | null;
  toCheck: CapToCheck[];
}

export interface CapDraftIslet<G> {
  key: string;
  number: number;
  /** copy : îlot de départ repris tel quel ; new : nouvel îlot proposé. */
  source: { kind: "copy"; isletKey: string } | { kind: "new"; geometry: G; landParcelId: string };
  filiation: "reference" | "new";
  changeReason: string | null;
  toCheck: CapToCheck[];
}

export interface CapDraft<G> {
  islets: CapDraftIslet<G>[];
  parcels: CapDraftParcel<G>[];
  /** update : parcelles du brouillon gardées telles quelles (manuelles, importées, bordures). */
  kept: string[];
  /** update : parcelles dérivées remplacées. */
  replaced: string[];
}

const BORDERS = new Set(CAP_BORDER_CODES);
const IAE = new Set(CAP_IAE_CODES);
const isIaeLike = (p: CapBaseParcel) => (p.cropCode !== null && BORDERS.has(p.cropCode)) || (p.iae && p.cropCode !== null && IAE.has(p.cropCode));

/** Culture secondaire déclarable : la principale est une terre arable (notice, R p.23). */
function onArableLand(code: string | null): boolean {
  const category = code ? capCrop(code)?.landCategory : undefined;
  return category === "TA" || category === "CP-TA";
}

/** Couvert présent du 15/11 de N au 15/02 de N+1 (BCAE 7, CAP_CROP_RULES_2026). */
export function coverInWindow(year: number, cover: Pick<CapParcelCover, "sownOn" | "destroyedOn">): boolean {
  const { from, to } = CAP_CROP_RULES_2026.secondaryCropWindow;
  if (!cover.sownOn || cover.sownOn > `${year}-${from}`) return false;
  return !cover.destroyedOn || cover.destroyedOn >= `${year + 1}-${to}`;
}

export function prepareCapDraft<G>(input: CapPrepareInput<G>): CapDraft<G> {
  const { year } = input;
  const islets: CapDraftIslet<G>[] = input.islets.map((i) => ({
    key: i.key,
    number: i.number,
    source: { kind: "copy", isletKey: i.key },
    filiation: "reference",
    changeReason: null,
    toCheck: [],
  }));
  const parcels: CapDraftParcel<G>[] = [];
  const kept: string[] = [];
  const replaced: string[] = [];
  const used = new Map<string, Set<number>>(input.islets.map((i) => [i.key, new Set<number>()]));
  const take = (isletKey: string, n: number) => used.get(isletKey)!.add(n);

  // Parcelles de départ : en mise à jour, seules les dérivées reliées à une parcelle Fourmy sont recalculées.
  const candidates = new Map<string, CapBaseParcel>();
  for (const islet of input.islets) {
    for (const p of islet.parcels) {
      const recomputed = input.mode === "create" ? !isIaeLike(p) : p.origin === "derived" && p.landParcelId !== null;
      if (recomputed) {
        candidates.set(p.key, p);
        if (input.mode === "update") replaced.push(p.key);
        continue;
      }
      if (input.mode === "update") {
        kept.push(p.key);
        take(islet.key, p.number);
        continue;
      }
      // Création : bordure ou jachère IAE reprise si son emprise n'est pas reprise par une parcelle Fourmy.
      if (p.coveredShare < CAP_IAE_KEPT_BELOW) {
        take(islet.key, p.number);
        parcels.push({
          isletKey: islet.key,
          number: p.number,
          cropCode: p.cropCode,
          precision: p.precision,
          secondaryCode: null,
          seedProduction: p.seedProduction,
          iae: p.iae,
          noPhyto: p.noPhyto,
          attachedNumber: p.attachedNumber,
          interRow: p.interRow,
          variety: p.variety,
          geometry: { kind: "copy", parcelKey: p.key },
          rawFrom: p.key,
          landParcelId: null,
          productionId: null,
          grassAge: null,
          toCheck: [],
        });
      } else candidates.set(p.key, p);
    }
  }

  // Morceaux retenus, appariés à la parcelle d'avant de même emprise (meilleur recouvrement d'abord).
  const pieces = input.pieces.filter((p) => p.areaM2 > CAP_MIN_PIECE_M2 && used.has(p.isletKey));
  const best = (p: CapPiece<G>) => Math.max(0, ...p.matches.filter((m) => candidates.has(m.parcelKey)).map((m) => m.mutual));
  const order = [...pieces].sort((a, b) => best(b) - best(a));
  const matchedBy = new Map<CapPiece<G>, CapBaseParcel>();
  const claimed = new Set<string>();
  for (const piece of order) {
    const m = [...piece.matches]
      .filter((x) => x.mutual >= CAP_SAME_FOOTPRINT && candidates.has(x.parcelKey) && !claimed.has(x.parcelKey))
      .sort((a, b) => b.mutual - a.mutual)[0];
    if (!m) continue;
    const previous = candidates.get(m.parcelKey)!;
    if (used.get(piece.isletKey)!.has(previous.number)) continue;
    claimed.add(m.parcelKey);
    matchedBy.set(piece, previous);
    take(piece.isletKey, previous.number);
  }

  const derive = (isletKey: string, landParcelId: string, geometry: G, previous: CapBaseParcel | undefined, number: number): CapDraftParcel<G> => {
    const crop = input.crops[landParcelId];
    const code = crop?.capCode ?? null;
    const toCheck: CapToCheck[] = [];
    const same = previous && previous.cropCode === code && code !== null;
    let precision: string | null = null;
    if (!code) toCheck.push({ code: "no-crop", message: crop ? `Culture « ${crop.label ?? "?"} » sans code PAC.` : "Parcelle sans culture au 1er juin." });
    else if (same) precision = previous.precision;
    else {
      precision = defaultCapPrecision(code) ?? null;
      if (previous?.cropCode) toCheck.push({ code: "crop-changed", message: `Culture changée : ${previous.cropCode} → ${code}.` });
      const kind = capCrop(code)?.precisionKind;
      if (kind && kind !== "none" && kind !== "attached-parcel") toCheck.push({ code: "precision", message: `Précision de ${code} à vérifier.` });
    }
    let secondaryCode: string | null = null;
    if (onArableLand(code)) {
      const cover = input.covers[landParcelId];
      if (cover && coverInWindow(year, cover)) {
        secondaryCode = cover.code;
        if (!cover.code) toCheck.push({ code: "cover-code", message: `Couvert « ${cover.label ?? "?"} » : code PAC de la culture secondaire à choisir.` });
      } else secondaryCode = CAP_SECONDARY_NONE;
    }
    return {
      isletKey,
      number,
      cropCode: code,
      precision,
      secondaryCode,
      seedProduction: same ? previous.seedProduction : false,
      iae: same ? previous.iae : false,
      noPhyto: same ? previous.noPhyto : false,
      attachedNumber: same ? previous.attachedNumber : null,
      interRow: same ? previous.interRow : null,
      variety: same ? previous.variety : null,
      geometry: { kind: "piece", geometry },
      rawFrom: same && input.mode === "create" ? previous.key : null,
      landParcelId,
      productionId: crop?.productionId ?? null,
      grassAge: grassAge(year, code, input.history[landParcelId] ?? {}),
      toCheck,
    };
  };

  const nextFree = (isletKey: string) => {
    const set = used.get(isletKey)!;
    let n = 1;
    while (set.has(n)) n++;
    set.add(n);
    return n;
  };
  // Ordre stable : îlot, puis parcelle Fourmy.
  for (const piece of [...pieces].sort((a, b) => a.isletKey.localeCompare(b.isletKey) || a.landParcelId.localeCompare(b.landParcelId))) {
    const previous = matchedBy.get(piece);
    const number = previous ? previous.number : nextFree(piece.isletKey);
    parcels.push(derive(piece.isletKey, piece.landParcelId, piece.geometry, previous, number));
  }

  // Productions hors de tout îlot : un nouvel îlot proposé par parcelle Fourmy.
  let isletNumber = Math.max(0, ...input.islets.map((i) => i.number));
  for (const o of input.outside) {
    if (o.areaM2 <= CAP_MIN_PIECE_M2 || !input.crops[o.landParcelId]) continue;
    const key = `new:${o.landParcelId}`;
    islets.push({
      key,
      number: ++isletNumber,
      source: { kind: "new", geometry: o.geometry, landParcelId: o.landParcelId },
      filiation: "new",
      changeReason: "nouvelle surface",
      toCheck: [{ code: "new-islet", message: "Nouvel îlot proposé : à accepter, ou à rattacher à un îlot existant." }],
    });
    used.set(key, new Set([1]));
    parcels.push(derive(key, o.landParcelId, o.geometry, undefined, 1));
  }

  return { islets, parcels, kept, replaced };
}
