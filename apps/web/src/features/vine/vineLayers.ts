import type { VineParcelLayer } from "@fourmy/contracts";

/**
 * Couches viticoles de la carte (lot VI6, R-PLT-2) : couleur de chaque
 * parcelle par cépage dominant, âge moyen ou produit dominant, et légende.
 */
export type VineLayerMode = "variety" | "age" | "product";

export const VINE_LAYER_LABELS: Record<VineLayerMode, string> = {
  variety: "Cépage",
  age: "Âge",
  product: "Produit",
};

/** Parcelle sans plantation, quand une couche viticole est affichée. */
export const NO_VINE_COLOR = "#8A948E";

const PALETTE = [
  "#7B2D8E",
  "#D9A21B",
  "#2B7BB9",
  "#C2452D",
  "#3E8E41",
  "#E07B39",
  "#5E4FA2",
  "#A6761D",
  "#1B9E77",
  "#E7298A",
];
const OTHER = "#B5ADA3";

/** Âges moyens (années de vendange) : des jeunes vignes aux vieilles vignes. */
const AGE_BUCKETS: { max: number; label: string; color: string }[] = [
  { max: 3, label: "moins de 3 ans", color: "#C7E9C0" },
  { max: 10, label: "3 à 10 ans", color: "#74C476" },
  { max: 25, label: "10 à 25 ans", color: "#31A354" },
  { max: 40, label: "25 à 40 ans", color: "#006D2C" },
  { max: Infinity, label: "40 ans et plus", color: "#00441B" },
];

const shortProduct = (label: string | null) =>
  (label ?? "Sans produit").replace(
    /^Vin destiné à l'élaboration (de |d')/i,
    "",
  );

/** Valeur de la couche pour une parcelle (catégorie de la légende). */
function valueOf(l: VineParcelLayer, mode: VineLayerMode): string {
  if (mode === "variety") return l.dominantVariety ?? "Inconnu";
  if (mode === "product") return shortProduct(l.dominantProduct);
  if (l.meanAgeYears === null) return "âge inconnu";
  return AGE_BUCKETS.find((b) => l.meanAgeYears! < b.max)!.label;
}

/**
 * Couleurs et légende d'une couche : les catégories les plus étendues
 * prennent les couleurs de la palette, les autres sont regroupées (« autres »).
 */
export function vineLayer(
  layers: VineParcelLayer[],
  mode: VineLayerMode,
): {
  colorOf: Map<string, string>;
  legend: { label: string; color: string; areaM2: number }[];
} {
  const areas = new Map<string, number>();
  for (const l of layers)
    areas.set(valueOf(l, mode), (areas.get(valueOf(l, mode)) ?? 0) + l.areaM2);
  let colors: Map<string, string>;
  if (mode === "age") {
    colors = new Map([
      ...AGE_BUCKETS.map((b) => [b.label, b.color] as const),
      ["âge inconnu", OTHER],
    ]);
  } else {
    const ranked = [...areas].sort((a, b) => b[1] - a[1]).map(([k]) => k);
    colors = new Map(ranked.map((k, i) => [k, PALETTE[i] ?? OTHER]));
  }
  const colorOf = new Map(
    layers.map((l) => [l.landParcelId, colors.get(valueOf(l, mode)) ?? OTHER]),
  );
  const order =
    mode === "age"
      ? [...AGE_BUCKETS.map((b) => b.label), "âge inconnu"]
      : [...areas].sort((a, b) => b[1] - a[1]).map(([k]) => k);
  const legend = order
    .filter((k) => areas.has(k))
    .map((k) => ({
      label: k,
      color: colors.get(k) ?? OTHER,
      areaM2: areas.get(k)!,
    }));
  // Au-delà de la palette : une seule ligne « autres ».
  const kept = legend.filter((x) => x.color !== OTHER || mode === "age");
  const others = legend.filter((x) => x.color === OTHER && mode !== "age");
  return {
    colorOf,
    legend: others.length
      ? [
          ...kept,
          {
            label: `autres (${others.length})`,
            color: OTHER,
            areaM2: others.reduce((s, x) => s + x.areaM2, 0),
          },
        ]
      : kept,
  };
}
