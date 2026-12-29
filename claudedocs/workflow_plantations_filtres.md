# Plan : plantations, filtres, colonnes et tri (#255)

Sources : `besoins_plantations_filtres.md` et `conception_plantations_filtres.md` (D1 à D8).

- **Branche :** `feat/plantations-filtres-255`, créée depuis `main` à jour.
- **PR :** une seule, `Refs #255`, poussée après accord.
- **Périmètre :** web seulement ; ni migration, ni API, ni contrat.

## Ordre et dépendances

```
PF1 (tri commun + colonnes) ──► PF2 (filtres, tuiles, adresse) ──► PF3 (docs) ──► vérification navigateur ──► PR
```

PF2 dépend de PF1, parce que la page passe au tableau les colonnes et le tri créés en PF1. PF3 décrit ce que font PF1 et PF2.

## PF1. Colonnes affichées et tri par colonne

| # | Tâche | Fichier |
|---|---|---|
| 1.1 | `sortRows`, `useSort`, types (D1) ; `Intl.Collator("fr", { sensitivity: "base", numeric: true })` ; inconnus en fin de liste ; valeurs composées | `apps/web/src/app/sort.ts` (nouveau) |
| 1.2 | `SortableTh` : `Table.Th` + `UnstyledButton`, `aria-sort`, icônes `ArrowUp` / `ArrowDown` / `ChevronsUpDown` | `apps/web/src/components/SortableTh.tsx` (nouveau) |
| 1.3 | `PLANTING_COLUMNS` et `plantingSortDefs(ctx)` (D2) ; clé de cadastre composée | `apps/web/src/features/vine/plantingColumns.ts` (nouveau) |
| 1.4 | `PlantingsTable` reçoit `columns` et `sort`, rend les colonnes visibles et trie les lignes de façon mémoïsée (D3) | `features/vine/PlantingsTable.tsx` |
| 1.5 | Page : `useColumns("vine-plantings")`, `useSort()`, `ColumnPicker` à droite de la recherche | `features/vine/PlantingsPage.tsx` |
| 1.6 | Fiche parcelle : `useColumns("parcel-plantings")` sans la colonne Parcelle, `useSort()`, `ColumnPicker` au-dessus du tableau | `features/vine/PlantingsTab.tsx` |
| 1.7 | Tests unitaires du tri : ordre français, nombres, inconnus en fin de liste dans les deux sens, cadastre A 2 < A 10, tri stable, cycle asc → desc → aucun | `apps/web/test/planting-sort.test.ts` (nouveau) |
| 1.8 | Tests de la page : `aria-sort` sur 3 clics avec l'inconnue en dernier ; colonne masquée gardée au rendu suivant ; séparation entre page et fiche parcelle (C3) | `apps/web/test/vine-plantings.test.tsx` |

**Contrôle PF1 :**
- les tests web passent (`NODE_OPTIONS=--no-experimental-webstorage`) ;
- `pnpm --filter @fourmy/web typecheck` est propre ;
- le lint n'a pas d'avertissement nouveau.

**Commit :** `feat(vigne): plantations, colonnes affichées et tri par colonne` (Public: oui, Refs #255).

## PF2. Filtres cépage, année et densité

| # | Tâche | Fichier |
|---|---|---|
| 2.1 | Types `PlantingFilters` et `Bounds` ; `plantingBounds` (densité arrondie à la centaine), `clampFilters`, `filterPlantings` avec `ignoreView` et compte des inconnues exclues (règle Q2) | `features/vine/plantingFilters.ts` (nouveau) |
| 2.2 | `usePlantingFilters(bounds)` : lecture et écriture de `q`, `vue`, `cepage`, `annee`, `densite` en `replace` par fonction ; `clear()` garde `at` et `tri` | même fichier |
| 2.3 | `PlantingsFilters` : `MultiSelect` des cépages avec leur nombre, deux `RangeSlider` à état local écrit à `onChangeEnd`, valeurs en clair, compte des exclues, « Effacer les filtres » ; texte à la place du curseur quand il n'y a qu'une valeur | `features/vine/PlantingsFilters.tsx` (nouveau) |
| 2.4 | Page : recherche et vue passent dans l'adresse ; tuiles calculées avec `ignoreView` ; ligne « Sur N plantations filtrées, sur M » avec **Tout afficher** (D6) | `features/vine/PlantingsPage.tsx` |
| 2.5 | Tests unitaires : bornes, `clampFilters` (plage complète → null, cépage absent retiré), Q2, `ignoreView` | `apps/web/test/planting-filters.test.ts` (nouveau) |
| 2.6 | Tests de la page avec le jeu de 5 plantations : filtre cépage, puis tuiles, puis Tout afficher ; curseur Année au clavier et « 1 plantation sans date exclue » ; ouverture d'une adresse avec `cepage`, `annee` et `tri`, puis restitution | `apps/web/test/vine-plantings.test.tsx` |

**Contrôle PF2 :** le même que pour PF1, plus le lint de la règle `react-hooks`.

**Commit :** `feat(vigne): plantations filtrées par cépage, année et densité` (Public: oui, Refs #255).

## PF3. Documentation

| # | Tâche | Fichier |
|---|---|---|
| 3.1 | Section « Trouver une plantation » : filtres, dates et densités inconnues, colonnes, tri, lien à partager ; mise à jour de `verifie_le` | `doc/support/vigne/FY-30-plantations-et-cvi.md` |
| 3.2 | Section « Réalisé » de ce plan | `claudedocs/workflow_plantations_filtres.md` |

**Commit :** `docs(vigne): fiche FY-30, filtres, colonnes et tri des plantations ; besoins, conception et plan` (Public: non, Refs #255). Le commit porte aussi les trois documents `claudedocs/*_plantations_filtres.md`.

## Vérification dans le navigateur

- **Prérequis :** la base `fourmy_cognac` est supprimée. Pour voir plusieurs cépages et années, il faut une ferme avec des plantations :
  - soit sur la base locale `fourmy` (5434), s'il y en a ;
  - soit en important un CVI de démonstration, sans données réelles.
- **À vérifier :**
  - filtres et tuiles ;
  - tri ;
  - colonnes après rechargement ;
  - lien copié puis rouvert ;
  - fiche parcelle ;
  - rendu en largeur étroite (les 3 filtres empilés).
- Si aucune ferme viticole locale n'est disponible, je le signalerai à l'utilisateur au lieu de recréer une base de recette sans son accord.

## Points de contrôle

1. Avant PF1 : `main` est à jour et la branche est créée.
2. Après chaque lot : tests, typecheck et lint passent, puis le commit est fait en local.
3. Avant le push : vérification dans le navigateur et suite web complète. **Je demande l'accord avant de pousser et d'ouvrir la PR.**

## Réalisé (29/12)

- **PF1** (`b70b5a3`) : `sort.ts` (`sortRows`, `nextSort`, `parseSort`, `useSort`), `SortableTh`, `plantingColumns.ts`, et `PlantingsTable` avec colonnes et tri, sur la page et sur la fiche parcelle. Les en-têtes viennent de `PLANTING_COLUMNS` : aucune liste de libellés en double.
- **PF2** (`4dc1cc3`) :
  - `plantingFilters.ts` : fonctions sans effet de bord, plus `usePlantingFilters` ;
  - `PlantingsFilters`, avec des curseurs à valeur locale recalée sans remontage, ce qui garde le focus au clavier ;
  - tuiles calculées avec `ignoreView`, et ligne d'état « Filtres actifs : N plantations sur M » avec **Tout afficher**.

  **Écart avec la conception :** un seul contrôle de remise à zéro (**Tout afficher**), au lieu d'un bouton « Effacer les filtres » en plus. Les deux s'affichaient dans les mêmes cas et faisaient la même chose ; F6 est couvert par ce contrôle.
- **PF3** : FY-30, section « Trouver une plantation ».

**Contrôles :**
- 417 tests web (+11) ; typecheck propre ; lint sans nouvel avertissement (seul reste celui de `StepModal`, qui existait déjà).
- Navigateur, sur la base locale `fourmy` (ferme pilote viticole, 246 plantations) :
  - filtre cépage ;
  - curseur Année réglé à la souris, avec mise à jour de l'adresse ;
  - tri Surface ;
  - adresse `cepage` + `annee` + `tri` restituée : 83 plantations, « 3 plantations sans date exclues », flèche du tri.
- **Non vérifié dans le navigateur :** l'onglet de la fiche parcelle (couvert par un test) et la largeur étroite.
