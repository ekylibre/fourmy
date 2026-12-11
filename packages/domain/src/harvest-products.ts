/**
 * Produits récoltés (issue #225) : une ferme qui n'a rien importé n'a aucun
 * article de récolte, et une récolte en demande un. Le formulaire propose
 * donc le produit d'après l'activité des parcelles récoltées, et le crée au
 * besoin ; le serveur réutilise un article de même nom plutôt que d'en
 * créer un second.
 */

/** Natures qu'une saisie de récolte peut créer. */
export const HARVEST_ARTICLE_KINDS = ["harvest", "byproduct"] as const;
export type HarvestArticleKind = (typeof HARVEST_ARTICLE_KINDS)[number];

/** Unités proposées pour un produit récolté (codes enregistrés, libellés par `unitLabel`). */
export const HARVEST_UNITS = ["ton", "quintal", "kilogram", "hectoliter", "liter", "unity"] as const;

/** Ce qu'il faut savoir d'une activité pour nommer sa récolte. */
export interface HarvestActivity {
  name: string;
  family: string;
  referenceLabel: string | null;
  cultivationLabel: string | null;
}

export interface HarvestProductSuggestion {
  name: string;
  kind: HarvestArticleKind;
  unit: string;
  /** Activité d'où vient la proposition (affichée à l'utilisateur). */
  activityName: string;
}

/** Clé de comparaison des noms d'articles : casse, accents et espaces ignorés. */
export function articleNameKey(name: string): string {
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\s+/g, " ")
    .trim();
}

/** Unité par défaut : le kilo pour le raisin (pesé à la vendange), la tonne sinon. */
export function defaultHarvestUnit(family: string): string {
  return family === "vine_farming" ? "kilogram" : "ton";
}

/** Nom du produit récolté d'une activité : sa production de référence, sinon sa culture, sinon son nom. */
export function harvestProductName(a: HarvestActivity): string {
  return (a.referenceLabel ?? a.cultivationLabel ?? a.name).trim();
}

/**
 * Produits proposés pour les activités des parcelles récoltées, dans l'ordre
 * donné (la plus représentée d'abord), sans doublon de nom.
 */
export function harvestProductSuggestions(activities: HarvestActivity[]): HarvestProductSuggestion[] {
  const seen = new Set<string>();
  const out: HarvestProductSuggestion[] = [];
  for (const a of activities) {
    const name = harvestProductName(a);
    const key = articleNameKey(name);
    if (!key || seen.has(key)) continue;
    seen.add(key);
    out.push({ name, kind: "harvest", unit: defaultHarvestUnit(a.family), activityName: a.name });
  }
  return out;
}

/** Article existant qui répond à une proposition (même nom, nature de récolte), s'il y en a un. */
export function matchingHarvestArticle<T extends { id: string; name: string; kind: string }>(
  name: string,
  articles: readonly T[],
): T | undefined {
  const key = articleNameKey(name);
  return articles.find((a) => (HARVEST_ARTICLE_KINDS as readonly string[]).includes(a.kind) && articleNameKey(a.name) === key);
}
