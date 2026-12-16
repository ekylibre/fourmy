/**
 * ZNT bâtiments (#222, claudedocs/conception_znt_batiments.md §5) : distance
 * de sécurité à tenir, pendant une pulvérisation, des habitations, des lieux
 * accueillant des personnes vulnérables et des bâtiments que la ferme choisit
 * de protéger (élevage, habitation de l'exploitant). Fonctions pures, testées ;
 * une évolution du texte se fait ici et seulement ici.
 *
 * Distances de sécurité riverains (arrêté du 4 mai 2017 modifié) :
 * - la distance fixée par l'autorisation du produit prévaut, sans réduction ;
 * - sinon 20 m pour les substances les plus dangereuses (CMR 1, perturbateurs
 *   endocriniens), sans réduction ;
 * - sinon 10 m en arboriculture, viticulture, petits fruits (cultures hautes),
 *   5 m pour les autres cultures ;
 * - avec une charte départementale approuvée et du matériel anti-dérive,
 *   10 m → 5 m (3 m à 90 % de réduction de dérive), 5 m → 3 m ;
 * - biocontrôle, substances de base et produits à faible risque : exemptés ;
 * - les lieux accueillant des personnes vulnérables ne bénéficient d'aucune
 *   réduction ; leur distance vient de l'arrêté préfectoral, réglée par la ferme.
 */

/**
 * Tolérance de mesure (m) : une zone réduite coupe la bande par un polygone
 * à segments, à quelques centimètres près ; en deçà, la distance est respectée.
 */
export const ZNT_TOLERANCE_M = 0.5;

export const ZNT_RULES_VERSION = "arrêté du 4 mai 2017 modifié (27/12/2019, 25/01/2022, 14/02/2023)";

/** Catégories : celles de la carte, plus l'habitation de l'exploitant (lieu de la ferme). */
export type ZntCategory = "dwelling" | "farm_dwelling" | "vulnerable" | "livestock" | "other";

export const ZNT_CATEGORY_LABELS: Record<ZntCategory, string> = {
  dwelling: "Habitation",
  farm_dwelling: "Habitation de la ferme",
  vulnerable: "Lieu accueillant des personnes vulnérables",
  livestock: "Bâtiment d'élevage",
  other: "Autre bâtiment",
};

export interface FarmZntProductSettings {
  /** Distance riverains écrite dans l'autorisation du produit (m), non réductible. */
  authorizationM?: number | null;
  /** Le produit contient un perturbateur endocrinien (20 m). */
  endocrine?: boolean;
  /** Distance plus grande voulue par la ferme pour ce produit (m). */
  extraM?: number | null;
}

export interface FarmZntSettings {
  /** Charte départementale approuvée qui s'applique à la ferme. */
  charter: { department: string; approvedOn: string | null } | null;
  /** Habitation de l'exploitant : règle riverains, ou distance fixe choisie par la ferme. */
  farmDwelling: "rule" | number;
  livestockM: number;
  vulnerableM: number;
  otherM: number;
  /** Réglages par produit, par n° AMM. */
  products: Record<string, FarmZntProductSettings>;
  /** Correction du classement « culture haute », par activité. */
  highCropActivities: Record<string, boolean>;
}

export const DEFAULT_ZNT_SETTINGS: FarmZntSettings = {
  charter: null,
  farmDwelling: "rule",
  livestockM: 0,
  vulnerableM: 10,
  otherM: 0,
  products: {},
  highCropActivities: {},
};

/** Réglage complet à partir d'un réglage enregistré (partiel ou vide). */
export function zntSettingsOf(stored: Partial<FarmZntSettings> | null | undefined): FarmZntSettings {
  return { ...DEFAULT_ZNT_SETTINGS, ...(stored ?? {}), products: stored?.products ?? {}, highCropActivities: stored?.highCropActivities ?? {} };
}

/** CMR de catégorie 1 (mentions de danger H340, H350, H360 et leurs variantes). */
export function isCmr1(hazardCodes: string[]): boolean {
  return hazardCodes.some((c) => /^H3(40|50|60)/.test(c.trim()));
}

/** Genres des cultures hautes (arboriculture, viticulture, petits fruits, houblon). */
const HIGH_CROP_GENERA = ["vitis", "malus", "pyrus", "prunus", "cydonia", "juglans", "corylus", "castanea", "olea", "actinidia", "rubus", "ribes", "vaccinium", "humulus", "citrus", "ficus"];

/** Culture haute d'après sa lignée taxonomique ; la correction de la ferme l'emporte. */
export function isHighCrop(lineage: string[] | null, override?: boolean | null): boolean {
  if (override !== undefined && override !== null) return override;
  return (lineage ?? []).some((t) => HIGH_CROP_GENERA.some((g) => t === g || t.startsWith(`${g}_`)));
}

export interface ZntProduct {
  amm: string;
  hazardCodes: string[];
  /** Biocontrôle, substance de base ou faible risque : exempté de distance riverains. */
  exempt: boolean;
}

export interface ZntDistance {
  category: ZntCategory;
  distanceM: number;
  /** Distance abaissée par la charte et le matériel. */
  reduced: boolean;
  /** D'où vient la distance, en clair. */
  reason: string;
}

export interface ZntInput {
  product: ZntProduct;
  highCrop: boolean;
  /** Réduction de dérive du pulvérisateur (%), null si aucune ou inconnue. */
  driftReductionPct: number | null;
  settings: FarmZntSettings;
}

/** Distance riverains, réduction comprise. */
function riverains(input: ZntInput): { distanceM: number; base: number; reduced: boolean; reason: string } {
  const { product, highCrop, driftReductionPct, settings } = input;
  const own = settings.products[product.amm] ?? {};
  if (own.authorizationM !== undefined && own.authorizationM !== null) {
    return { distanceM: own.authorizationM, base: own.authorizationM, reduced: false, reason: `${own.authorizationM} m (distance de l'autorisation du produit)` };
  }
  if (isCmr1(product.hazardCodes) || own.endocrine) {
    const why = isCmr1(product.hazardCodes) ? "produit CMR 1" : "perturbateur endocrinien";
    return { distanceM: 20, base: 20, reduced: false, reason: `20 m (${why}, sans réduction possible)` };
  }
  if (product.exempt) return { distanceM: 0, base: 0, reduced: false, reason: "aucune (biocontrôle, substance de base ou faible risque)" };
  const base = highCrop ? 10 : 5;
  const crop = highCrop ? "culture haute" : "culture basse";
  const reason = `${base} m (${crop}, sans mention dans l'autorisation)`;
  if (!settings.charter || !driftReductionPct || driftReductionPct < 66) return { distanceM: base, base, reduced: false, reason };
  const reducedTo = base === 10 ? (driftReductionPct >= 90 ? 3 : 5) : 3;
  return {
    distanceM: reducedTo,
    base,
    reduced: true,
    reason: `${reason}, réduite à ${reducedTo} m (charte ${settings.charter.department}, pulvérisateur à ${driftReductionPct} %)`,
  };
}

/** Distances à tenir pour un produit, par catégorie ; les catégories sans ZNT sont omises. */
export function receptorZnt(input: ZntInput): ZntDistance[] {
  const { settings, product } = input;
  const extra = settings.products[product.amm]?.extraM ?? null;
  const withExtra = (d: ZntDistance): ZntDistance =>
    extra !== null && extra > d.distanceM ? { ...d, distanceM: extra, reduced: false, reason: `${extra} m (distance choisie par la ferme pour ce produit)` } : d;
  const r = riverains(input);
  const out: ZntDistance[] = [{ category: "dwelling", distanceM: r.distanceM, reduced: r.reduced, reason: r.reason }];
  out.push(
    settings.farmDwelling === "rule"
      ? { category: "farm_dwelling", distanceM: r.distanceM, reduced: r.reduced, reason: r.reason }
      : { category: "farm_dwelling", distanceM: settings.farmDwelling, reduced: false, reason: `${settings.farmDwelling} m (réglage de la ferme)` },
  );
  // Lieux vulnérables : jamais réduits, au moins la distance riverains de base.
  const vulnerable = Math.max(settings.vulnerableM, r.base);
  out.push({
    category: "vulnerable",
    distanceM: vulnerable,
    reduced: false,
    reason: vulnerable === settings.vulnerableM ? `${vulnerable} m (lieu vulnérable, réglage de la ferme, sans réduction)` : `${vulnerable} m (lieu vulnérable, sans réduction)`,
  });
  out.push({ category: "livestock", distanceM: settings.livestockM, reduced: false, reason: `${settings.livestockM} m (bâtiment d'élevage, réglage de la ferme)` });
  out.push({ category: "other", distanceM: settings.otherM, reduced: false, reason: `${settings.otherM} m (réglage de la ferme)` });
  return out.map(withExtra).filter((d) => d.distanceM > 0);
}

/** Distance la plus exigeante par catégorie, sur plusieurs calculs (parcelles, produits). */
export function strictestZnt(lists: ZntDistance[][]): ZntDistance[] {
  const best = new Map<ZntCategory, ZntDistance>();
  for (const d of lists.flat()) {
    const cur = best.get(d.category);
    if (!cur || d.distanceM > cur.distanceM) best.set(d.category, d);
  }
  return [...best.values()];
}
