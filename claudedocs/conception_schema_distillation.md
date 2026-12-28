# Conception — schéma dynamique de la chauffe (28/12/2026)

Besoins : `claudedocs/besoins_schema_distillation.md` (F1 à F8, NF1 à NF4). Branche feat/onglet-chai-232, PR #254.
Web seul : aucune route d'API, aucun schéma de base. Les données existent déjà :
- le contenu des cuves : `GET /containers/:id/contents?at=` ;
- la capacité des cuves : le snapshot ;
- les alambics : `useStillTools` ;
- la chauffe enregistrée : `intervention.cellar`.

## 1. Existant

| Élément | Où | Rôle |
|---|---|---|
| `HeatingFields` | `features/interventions/DistillationFields.tsx` | Charge, fractions et bilan chiffré de la saisie |
| `heatingPreview` | même fichier | Calcule charge, alcool pur et rendement, ainsi que les refus et alertes de l'API |
| `CellarFields` | `features/interventions/CellarFields.tsx` | Lit les contenus (`useContentsMany`, à la date `at` de l'appli) et les alambics |
| `aside` | `InterventionForm.tsx` l. 878, colonne `lg: 6` collante | Météo de traitement, entretien, carte ; vide pour une chauffe |
| `CellarSummary` | `CellarFields.tsx` l. 364 | Fiche : sources et destinations en texte |
| `TankGauge` | `@fourmy/ui-lyvre` | Jauge de cuve (`role="meter"`) |

## 2. Décisions

- **D1. Un seul calcul.** Nouvelle fonction pure `heatingFlow(input) → HeatingFlow`, qui produit tout le schéma.
  `heatingPreview` en devient une projection, avec la même signature et les mêmes tests.
  Ainsi, le bilan chiffré et le schéma ne peuvent pas diverger (NF3).
- **D2. L'instant « avant la chauffe ».** Les contenus sont lus juste avant le début de la chauffe : 1 seconde avant le début de la première période, à défaut la date de l'intervention.
  Ils ne sont plus lus à la date courante de l'appli.
  - Sinon, une chauffe déjà réalisée, ouverte en modification, compterait son propre soutirage dans le « avant ».
  - `CellarFields` adopte le même instant pour une chauffe, afin que bilan et schéma lisent les mêmes contenus (clés de requête identiques, donc aucune lecture en double).
- **D3. Le « après » est calculé, pas relu.**
  - Cuve de charge : volume avant, moins le volume chargé ; TAV inchangé.
  - Cuve de sortie : volume avant, plus la fraction ; TAV après mélange = (AP avant + AP de la fraction) / volume après.
    Le TAV reste inconnu si l'un des deux l'est.
- **D4. Mise en page de flux, de gauche à droite**, en trois colonnes de cartes HTML :
  1. les cuves de charge ;
  2. l'alambic ;
  3. une carte par fraction, avec sa cuve de sortie dessous (ou « écartée »).

  Les flèches sont un calque SVG `aria-hidden`, tracé d'après la position des cartes (`ResizeObserver`).
  Au-dessous de 36 rem de large, les trois colonnes s'empilent et les flèches deviennent des « ↓ ».
- **D5. L'ordre du DOM tient lieu d'alternative textuelle** (NF2).
  - Charges, puis alambic, puis fractions : chaque carte est du texte lisible, et chaque jauge a son `aria-label`.
  - L'ensemble est `role="figure"`, avec `aria-label="Schéma de la chauffe"`.
- **D6. Chaque alerte se fixe sur une carte** (F8). `heatingFlow` rattache chaque refus ou alerte à un nœud :

  | Refus ou alerte | Carte qui le porte |
  |---|---|
  | Contenant choisi deux fois dans la charge | Cuve de charge |
  | Fraction qui revient dans une cuve de charge | Fraction et cuve |
  | Deux fractions vers la même cuve | Les deux fractions |
  | Plus de sortie que de charge (volume, alcool pur) | Bilan |
  | Charge au-delà de l'alambic, alambic de première chauffe seule | Alambic |
  | Cuve de sortie qui déborde (nouveau, règle `capacityWarnings`) | Cuve de sortie |

  La carte prend une bordure brique (refus) ou paille (alerte), avec le texte ; les alertes sous le bilan restent.
- **D7. Couleurs des fractions**, toujours doublées du nom (NF1) :
  - brouillis et cœur en ambre (`paille`) ;
  - têtes et queues en gris ;
  - secondes en bleu ardoise.
- **D8. La fiche réutilise le même composant**, en lecture seule (F3 des questions tranchées).
  - Les entrées viennent de `intervention.cellar` : sources avec volume, fractions, alambics de `tools`.
  - Les contenus sont lus avant `cellar.at`, selon D2.
  - Le composant s'affiche dans la fiche, au-dessus de `CellarSummary`.

## 3. Modèle (`features/cellar/heatingFlow.ts`)

```ts
interface HeatingFlowInput {
  procedure: "first_heating" | "second_heating" | string;
  sources: ChargeRow[];            // volume vide = tout le contenu
  fractions: FractionRow[];
  before: Map<string, ContainerContents>;          // D2
  containers: { id: string; name: string; capacityL: number }[];
  stills: Still[];
}
interface TankState { volumeL: number; abv: number | null; fill: number | null } // fill = volume / capacité
interface TankNode { id: string; name: string; capacityL: number; before: TankState; after: TankState; issues: Issue[] }
interface FractionNode {
  kind: DistillationFractionKind; label: string;
  volumeL: number | null; abv: number | null; pureAlcoholL: number | null;
  shareOfCharge: number | null;        // volume / volume chargé
  shareOfPureAlcohol: number | null;   // AP / AP chargé
  tank: TankNode | null;               // null = écartée
  issues: Issue[];
}
interface Issue { level: "error" | "warning"; message: string }
interface HeatingFlow {
  charges: TankNode[];
  still: { names: string[]; declaredL: number | null; chargeL: number; load: number | null; issues: Issue[] };
  fractions: FractionNode[];           // ordre FRACTIONS_BY_HEATING, puis lignes ajoutées
  balance: { chargeL: number; chargePureAlcoholL: number | null; outputL: number; outputPureAlcoholL: number;
             yield: number | null; lossL: number; issues: Issue[] };
}
```

`heatingPreview(...)` reprend `heatingFlow` pour produire `{ chargeL, chargePureAlcoholL, outputL, outputPureAlcoholL, yield, errors, warnings }`.
Les erreurs et alertes qu'il renvoie sont l'union des `issues`, sans doublon : son contrat ne change pas.

## 4. Composants

- **`HeatingDiagram`** (`features/cellar/HeatingDiagram.tsx`) prend `{ flow: HeatingFlow; title?: string }`. Il ne fait que de l'affichage.
  Il est composé de :
  - `TankCard` : nom ; « avant → après » en litres ; TAV ; deux `TankGauge` (avant, après) avec le % de remplissage écrit ;
  - `StillCard` : nom de l'alambic, « charge X hl sur Y hl (Z %) » ;
  - `FractionCard` : nature ; volume ; % vol ; « N % du volume chargé » ; « AP L l, N % de l'alcool pur ».
- **`useHeatingFlow(farmId, draft, containers, toolIds, beforeAt)`** fait les lectures :
  - `useContentsMany`, sur les cuves de charge et de sortie ;
  - `useStillTools`.

  Il renvoie ensuite `heatingFlow(...)`. Pendant le chargement, il renvoie `null` et le schéma montre un `Loader`.
- **Saisie.** Dans `InterventionForm`, `aside` affiche `<HeatingDiagram flow={useHeatingFlow(...)} />` quand `cellarOperationOf(code) === "distill"`.
- **Fiche.** `InterventionPage` l'affiche pour une chauffe enregistrée, au-dessus de `CellarSummary`.

## 5. Tests

- **Unitaires (`test/heating-flow.test.ts`)** :
  - parts du volume et de l'alcool pur ;
  - TAV après mélange ;
  - charge « tout le contenu » ;
  - TAV inconnu → null ;
  - rattachement de chaque refus et alerte (D6) ;
  - débordement d'une cuve de sortie ;
  - `heatingPreview` rend les mêmes chiffres qu'avant (tests existants inchangés).
- **Saisie (`test/vine-distillation.test.tsx`)** : première chauffe avec 2 500 l de charge à 10 % vol et 800 l de brouillis à 28 % vol vers une cuve.
  - Le schéma affiche « 32 % du volume chargé » et la cuve avant → après, avec son TAV.
  - Une frappe change les chiffres.
  - Une fraction vers la cuve de charge marque la carte en refus.
- **Fiche** : une chauffe enregistrée montre le schéma, avec les volumes enregistrés.
- Données inventées (NF4).

## 6. Lots

- **SD1. Modèle et D2.**
  - `heatingFlow`, avec `heatingPreview` en projection ;
  - instant « avant la chauffe » dans `CellarFields` ;
  - tests unitaires.
- **SD2. Saisie.** `HeatingDiagram`, `useHeatingFlow`, la colonne de droite du formulaire, et les tests de saisie.
- **SD3. Fiche.** Le schéma sur la fiche d'une chauffe, et son test.
- **SD4. Doc.** La fiche FY-33 (distillation) décrit le schéma ; mise à jour de `recette_cognac.md` (D10) et de l'étape R3.

## 7. Risques

- **Chauffe planifiée loin dans le futur.** Les contenus « avant » sont une projection : ils ne comptent pas les mouvements encore à saisir. Le titre le précise : « contenus au JJ/MM ».
- **Plusieurs alambics.** La charge déclarée prise en compte est celle de l'alambic qui porte la chauffe (`stillIds[0]`, comme l'API). Les autres alambics sont seulement nommés.
- **Largeur.** Dans la colonne `lg: 6`, à 1 280 px, chaque colonne fait environ 190 px : cartes compactes, chiffres sur deux lignes.
