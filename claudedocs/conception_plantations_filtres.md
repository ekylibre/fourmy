# Conception : plantations, filtres, colonnes et tri (#255)

Ce document part des besoins de `besoins_plantations_filtres.md` (F1 à F7, C1 à C3, T1 à T4, NF1 à NF4). Tout se passe dans le web : aucun changement d'API, de contrat ou de base.

## Vue d'ensemble

```
PlantingsPage (Vigne › Plantations)                PlantingsTab (fiche parcelle)
 ├─ usePlantingFilters()  ← URL : q, vue, cepage, annee, densite
 ├─ useSort("tri")        ← URL : tri                        useSort("tri")
 ├─ useColumns("vine-plantings")                             useColumns("parcel-plantings")
 ├─ <PlantingsFilters/>  MultiSelect + 2 RangeSlider
 ├─ tuiles ← filterPlantings(all, filtres sauf vue)
 └─ <PlantingsTable rows=sortRows(shown) columns sort/>  ←── même tableau, même tri
```

## D1. Tri commun : `app/sort.ts` et `components/SortableTh.tsx`

Ce sont les deux briques réutilisables du besoin T4.

```ts
// app/sort.ts
export type SortDir = "asc" | "desc";
export interface SortState { key: string; dir: SortDir }
export type SortValue = string | number | null;

/** Accesseur de tri d'une colonne : texte (ordre français) ou nombre ; null = inconnu. */
export interface SortDef<T> { key: string; kind: "text" | "number"; value: (row: T) => SortValue | SortValue[] }

/** Tri stable ; les inconnus (null) vont en fin de liste dans les deux sens (T3). */
export function sortRows<T>(rows: T[], defs: SortDef<T>[], state: SortState | null): T[];

/** Tri dans l'adresse : ?tri=annee (croissant), ?tri=-annee (décroissant), absent = ordre de l'API. */
export function useSort(param = "tri"): { state: SortState | null; cycle: (key: string) => void };
```

- **Texte** : `Intl.Collator("fr", { sensitivity: "base", numeric: true })`. Les accents et la casse sont ignorés, et les nombres dans le texte sont triés dans l'ordre naturel (« A 2 » avant « A 10 »).
- **Valeur composée** : un tableau, comparé élément par élément. Il sert au cadastre (préfixe, section, numéro, n° d'ordre).
- **`cycle(key)`** suit T1 : une autre colonne donne `asc`, puis `asc` passe à `desc`, puis `desc` revient à aucun tri.
  - L'écriture se fait par `setSearchParams(fn, { replace: true })`, qui garde les autres paramètres (`at`, `tab`…).
  - Une clé inconnue dans l'adresse est ignorée (état `null`).

```tsx
// components/SortableTh.tsx
<SortableTh sortKey="annee" sort={sort} ta="right">Année</SortableTh>
```

- Il rend un `Table.Th` avec `aria-sort="ascending" | "descending" | "none"`. Le contenu est un `UnstyledButton` (focus et Entrée au clavier, NF1) avec une icône lucide : `ArrowUp`, `ArrowDown`, ou `ChevronsUpDown` estompée quand la colonne n'est pas triée.
- Le nom accessible du bouton est son libellé, par exemple « Année ». L'état est porté par `aria-sort`.

## D2. Colonnes des plantations : `features/vine/plantingColumns.ts`

Ce fichier est la source unique des colonnes : clé, libellé, obligation, accesseur de tri.

| Clé | Libellé | Obligatoire | Tri | Valeur |
|---|---|---|---|---|
| `cadastre` | Cadastre | oui | texte | `[préfixe, section, numéro, n° d'ordre]` |
| `parcelle` | Parcelle | — | texte | nom de la parcelle, ou null (page seulement) |
| `cepage` | Cépage | oui | texte | `varietyLabel` |
| `portegreffe` | Porte-greffe | — | texte | `rootstockLabel` |
| `annee` | Année | — | nombre | année de `plantedOn` |
| `age` | Âge | — | nombre | campagne − année |
| `ecartements` | Écartements | — | nombre | `rowSpacingCm × plantSpacingCm` (surface par pied) |
| `densite` | Densité | — | nombre | `densityPerHa` |
| `surface` | Surface | — | nombre | `areaM2` |
| `produit` | Produit | — | texte | `productShort(productLabel)` |
| `production` | Production | — | nombre | `firstProductionCampaign` (null si inconnue) |
| `actions` | — | toujours rendue | — | hors `ColumnDef` |

- Cette table donne `PLANTING_COLUMNS: ColumnDef[]`. Le tableau de la fiche parcelle filtre la colonne `parcelle`.
- Elle donne aussi `plantingSortDefs(ctx: { campaign, parcelName })`, car l'âge dépend de la campagne et la parcelle du nom chargé.
- L'âge se trie dans l'ordre inverse de l'année. C'est voulu : les deux colonnes restent triables séparément, comme le demande T2.

## D3. `PlantingsTable` : colonnes et tri reçus de l'appelant

```ts
PlantingsTable({ farmId, plantings, day, editable, columns: Columns, sort: Sort, showParcel? })
```

- Chaque `Table.Th` et chaque `Table.Td` est rendu seulement si `columns.visible(key)`. Les en-têtes triables deviennent des `SortableTh`.
- Le tableau trie lui-même : `sortRows(plantings, plantingSortDefs(ctx), sort.state)`, mémoïsé. L'appelant passe les lignes déjà filtrées.
- C'est l'appelant qui place le `ColumnPicker` (C1) :
  - sur la page, à droite de la barre de recherche ;
  - sur la fiche parcelle, dans un `Group justify="flex-end"` au-dessus du tableau.
- Les clés de stockage sont `vine-plantings` et `parcel-plantings` (C3).

## D4. Filtres : `features/vine/plantingFilters.ts` (pur) et `usePlantingFilters`

```ts
export interface PlantingFilters {
  q: string;
  view: "all" | "young" | "detached";
  varieties: string[];                  // vide = tous
  years: [number, number] | null;       // null = toute la plage
  density: [number, number] | null;
}
export interface Bounds { varieties: { label: string; count: number }[]; years: [number, number] | null; density: [number, number] | null }

export function plantingBounds(all: VinePlanting[]): Bounds;
/** Ramène un filtre lu dans l'adresse dans les bornes du jour (F7) ; une plage qui couvre tout devient null. */
export function clampFilters(f: PlantingFilters, b: Bounds): PlantingFilters;
/** Applique les filtres ; `ignoreView` pour les tuiles (F5). Renvoie aussi le nombre d'inconnues exclues (Q2). */
export function filterPlantings(all, f, ctx: { campaign, parcelName }, opts?: { ignoreView?: boolean }):
  { rows: VinePlanting[]; unknownYears: number; unknownDensity: number };
```

- **Règle Q2** : `years === null` laisse tout passer, y compris les plantations sans date. Sinon, une plantation sans date est exclue et comptée dans `unknownYears`. La même règle vaut pour la densité.
- **Bornes de densité** : arrondies à la centaine, le min vers le bas et le max vers le haut (pas de 100, F3). Les bornes d'année sont en années entières.
- **Une seule valeur, ou aucune** (par exemple, toutes les plantations de 2007) : `RangeSlider` est remplacé par un texte « 2007 », car il n'y a rien à filtrer.

### Adresse (F7, Q4)

| Paramètre | Exemple | Absent |
|---|---|---|
| `q` | `q=ugni` | pas de recherche |
| `vue` | `vue=jeunes` \| `vue=sans-parcelle` | Toutes |
| `cepage` (répété) | `cepage=UGNI%20BLANC%20B&cepage=COLOMBARD%20B` | tous les cépages |
| `annee` | `annee=2000-2010` | toute la plage |
| `densite` | `densite=3000-3500` | toute la plage |
| `tri` | `tri=-surface` | ordre de l'API |

- `usePlantingFilters(bounds)` lit l'adresse, applique `clampFilters` et renvoie `{ filters, set(patch), clear() }`.
  - Les écritures se font avec `replace: true`, donc sans une entrée d'historique par frappe.
  - Le retour arrière vers la page retrouve l'adresse, et donc les filtres.
  - `clear()` efface `q`, `vue`, `cepage`, `annee` et `densite`, mais garde `at` et `tri`.
- **Curseurs** : la valeur affichée pendant le glissement est un état local, synchronisé sur l'adresse. L'adresse n'est écrite qu'à `onChangeEnd`, ce qui évite une écriture d'URL par pixel.
- **Recherche** : écrite à chaque frappe (`replace`). La liste reste petite (quelques centaines de lignes au plus), donc aucun délai n'est nécessaire.

## D5. `PlantingsFilters.tsx` (page seulement)

Ce composant est placé sous la barre de recherche, dans un `Paper withBorder p="xs"` étiqueté `aria-label="Filtres des plantations"`. Il contient une `SimpleGrid cols={{ base: 1, sm: 3 }}` :

1. **`MultiSelect`** « Cépages » : données `label (count)`, `searchable`, `clearable`, `hidePickedOptions`.
2. **`RangeSlider`** « Année de plantation » :
   - `min` et `max` aux bornes, `step=1`, `minRange=0` ;
   - `thumbFromLabel="Année de plantation, de"` et `thumbToLabel="Année de plantation, à"` (NF1) ;
   - au-dessus, la valeur en clair « de 1998 à 2015 » ;
   - en dessous, si besoin : « 3 plantations sans date exclues ».
3. **`RangeSlider`** « Densité (pieds/ha) » : `step=100`, libellé « de 3 000 à 3 500 p/ha », même règle pour les plantations sans densité.

- Le bouton **Effacer les filtres** (F6) est un `Button variant="subtle" size="compact-xs"`, affiché seulement si un filtre est actif.
- `RangeSlider` gère déjà le clavier (flèches, Début et Fin).

## D6. Tuiles et barre d'état (F5)

- `base = filterPlantings(all, filters, ctx, { ignoreView: true }).rows` sert au calcul des 4 tuiles.
- `shown = filterPlantings(all, filters, ctx).rows` sert au tableau.
- **Un filtre est actif** si `q` est non vide, si des cépages sont choisis, ou si une plage n'est pas null.
  - Sous les tuiles, un `Text size="sm"` affiche « Sur 12 plantations filtrées, sur 87. » avec l'`Anchor` **Tout afficher**, qui appelle `clear()` et remet aussi `vue`.
  - Quand aucun filtre n'est actif, cette barre n'est pas affichée et les tuiles restent comme aujourd'hui.
- L'alerte « plantation(s) sans date » reste calculée sur toute la ferme (`all`), car c'est un défaut de données, pas une vue.

## D7. Tests

- **`test/planting-sort.test.ts`**, pour `sortRows` (unitaire) :
  - texte dans l'ordre français (accents et casse) ;
  - nombres ;
  - inconnus en fin de liste dans les deux sens ;
  - cadastre dans l'ordre naturel (A 2 avant A 10) ;
  - tri stable.
- **`test/planting-filters.test.ts`**, pour `plantingBounds`, `clampFilters` et `filterPlantings` :
  - règle Q2 et compte des exclues ;
  - `ignoreView` ;
  - une plage qui couvre tout devient null.
- **`test/vine-plantings.test.tsx`**, avec un jeu de 5 plantations (3 cépages, 4 années dont une inconnue, 2 densités) :
  - un filtre cépage réduit la liste et les tuiles, puis « Tout afficher » rend tout ;
  - curseur Année au clavier (flèche sur la poignée « de ») : la plantation sans date sort et « 1 plantation sans date exclue » s'affiche ;
  - le clic sur « Année » donne `aria-sort="ascending"`, un 2ᵉ clic `descending`, un 3ᵉ `none`, et l'inconnue reste dernière dans les deux sens ;
  - une colonne masquée reste masquée après un nouveau rendu (même `localStorage`) ;
  - en ouvrant `?cepage=…&annee=…&tri=-surface`, les filtres et le tri sont restitués.
- **Fiche parcelle** : on masque Porte-greffe, puis on ouvre la page Vigne › Plantations, où Porte-greffe reste visible (C3).

## D8. Documentation

- **FY-30** (`doc/support/vigne/FY-30-plantations-et-cvi.md`) : nouvelle section « Trouver une plantation », qui couvre les filtres, la règle des dates inconnues, les colonnes, le tri, et le lien à partager ; mise à jour de `verifie_le`.

## Lots

| Lot | Contenu | Commit |
|---|---|---|
| PF1 | `sort.ts`, `SortableTh`, `plantingColumns.ts`, et `PlantingsTable` avec colonnes et tri sur la page et la fiche parcelle ; tests de tri | `feat(vigne): plantations, colonnes affichées et tri par colonne` (Public: oui) |
| PF2 | `plantingFilters.ts`, `usePlantingFilters`, `PlantingsFilters`, les tuiles, et l'adresse ; tests des filtres et de la page | `feat(vigne): plantations filtrées par cépage, année et densité` (Public: oui) |
| PF3 | FY-30, et documents de besoins, de conception et de plan | `docs(vigne): fiche FY-30, filtres, colonnes et tri des plantations` (Public: non) |

Les trois lots vont sur une seule branche, `feat/plantations-filtres-255`, avec une seule PR, `Refs #255`.

## Risques

- **`RangeSlider` en jsdom** : la souris n'y est pas fiable. Les tests passent donc par le clavier, sur la poignée nommée par `thumbFromLabel`.
- **Deux `useSearchParams` qui écrivent en même temps** (la frise et les filtres) : chaque écriture passe par la fonction `(p) => new URLSearchParams(p)…`, comme `useAt`, pour ne pas écraser l'autre.
- **Les clés de colonnes deviennent un engagement** (localStorage) : il ne faudra pas les renommer ensuite.
