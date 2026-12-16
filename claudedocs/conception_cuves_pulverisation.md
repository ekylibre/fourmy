# Caractéristiques de pulvérisation et préparation de la bouillie : conception (issue #223)

*Suite de `claudedocs/besoins_cuves_pulverisation.md` (16/12/2026). Conception du 16/12/2026, avant le plan de travail (`/sc:workflow`). Les questions Q1 à Q6 des besoins sont tranchées ici selon les défauts proposés, sauf mention.*

## 1. Vue d'ensemble

```
Fiche matériel (web)                         Saisie / planification (web)
  SprayingPanel                                InterventionForm (forme treatment)
   ├ réduction de dérive (#222)                 └ SprayMixPanel
   └ caractéristiques (#223)  ── PUT ──┐            ├ volume l/ha, répartition, pulvérisateur
                                       │            └ tableau des cuves  ◄── @fourmy/domain spray-mix
                                       ▼                                       ▲
                     equipments.spraying (jsonb, étendu)                       │
                     equipments.avatar.workingWidthM (largeur, inchangé)       │
                                       │ GET /equipments (résumé + spraying)   │
                                       └───────────────────────────────────────┘
Enregistrement : interventions.spraying (jsonb, nouveau) ◄── body.spraying
Lecture : intervention.spraying ─► fiche (InterventionPage) · API ouverte · MCP detail_intervention
Proposition MCP : volume_bouillie_l_ha ─► payload.spraying ─► préremplissage du formulaire
```

Principe : **on enregistre les choix** (volume par hectare, répartition, pulvérisateur), **on recalcule la préparation** à l'affichage avec les caractéristiques du matériel et la surface (F9). Aucune table nouvelle : un bloc jsonb de plus sur l'intervention, comme `sowing`, `irrigation` ou `vine`.

## 2. Décisions de conception

| # | Décision | Raison |
|---|---|---|
| D1 | Caractéristiques dans le jsonb **`equipments.spraying` étendu** (pas de colonnes) | Le bloc existe (#222), il est déjà lu, audité (`spraying_updated`) et réservé au responsable ; champs facultatifs donc rétrocompatibles |
| D2 | **Largeur = `avatar.workingWidthM`** (Q1), résolue par `resolveAvatar` comme dans `itk-work.ts` ; le bloc Pulvérisation l'affiche avec sa provenance et l'enregistre par `PUT /equipments/:id/avatar` | Un seul réglage ; l'avatar 3D, les ITK et agrirouter le partagent déjà |
| D3 | **Rangs par passage** dans `spraying.rowsPerPass` ; en vigne, largeur = rangs × écartement moyen pondéré des plantations retenues (Q3) | L'écartement est connu par plantation (`vinePlanting.rowSpacingCm`), le formulaire charge déjà les plantations (`useVinePlantings`) |
| D4 | Nouvelle colonne **`interventions.spraying` jsonb** : `{ volumeLPerHa, split, sprayerId }` | Même motif que les autres blocs de procédure ; contrôles SQL simples |
| D5 | Préparation **jamais stockée** : calcul pur `@fourmy/domain/spray-mix` côté web (formulaire, fiche) et côté API (MCP) | N1 ; une correction de la cuve ou du débit se voit partout |
| D6 | `spraying` **absent = inchangé, `null` = effacé** à la modification | Un client qui ignore le champ (mobile, anciennes versions, F14) ne l'efface pas |
| D7 | **Export (F12)** : Fourmy n'a pas d'export CSV des interventions ; le volume part dans les lectures d'intervention (API ouverte `/v1`, outils MCP `detail_intervention` et `interventions_periode`) | Pas de nouvel export à créer pour un seul champ ; confirmé par l'utilisateur le 16/12 |
| D8 | Rendement par défaut **70 %** (Q5) quand la vitesse est saisie sans rendement ; affiché « par défaut » | Valeur courante en pulvérisation |
| D9 | Produits dosés **au total** : prorata du volume de la cuve (Q2) ; produits en kg : même calcul dans leur unité, l'eau n'en tient pas compte (Q4) | Le chauffeur raisonne en volume de cuve |
| D10 | Imports (Q6) : aucun import actuel ne lit un volume de bouillie ; le champ reste vide, à brancher si une source le donne | N4 ; rien à reprendre aujourd'hui |

## 3. Données

### 3.1 Contrat matériel (`packages/contracts/src/equipments.ts`)

```ts
export const equipmentSpraying = z.object({
  driftReductionPct: z.union([z.literal(66), z.literal(75), z.literal(90)]).nullable(),
  /** #223 : caractéristiques de pulvérisation, toutes facultatives. */
  tankL: z.number().int().min(10).max(10_000).nullable().optional(),
  volumeLPerHa: z.number().min(10).max(2_000).nullable().optional(),
  fieldRateHaH: z.number().min(0.1).max(50).nullable().optional(),
  speedKmH: z.number().min(1).max(30).nullable().optional(),
  efficiencyPct: z.number().int().min(30).max(100).nullable().optional(),
  rowsPerPass: z.number().int().min(1).max(20).nullable().optional(),
});
```

- `driftReductionPct` reste obligatoire (null permis) : les écritures existantes restent valides.
- `equipmentSummary` gagne `spraying: equipmentSpraying.nullable().optional()` et `workingWidthM: z.number().nullable().optional()` (largeur résolue). Le formulaire de saisie s'en sert sans appel de plus (N1).
- `equipmentSheet.spraying` est inchangé (même type, étendu).

### 3.2 Contrat intervention (`packages/contracts/src/entities/interventions.ts`)

```ts
export const sprayTankSplit = z.enum(["full", "equal"]);
export const SPRAY_TANK_SPLIT_LABELS = { full: "Cuves pleines", equal: "Cuves égales" } as const;

/** Pulvérisation (#223) : volume de bouillie retenu, répartition, pulvérisateur de référence. */
export const sprayingBlock = z.object({
  volumeLPerHa: z.number().min(10).max(2_000),
  split: sprayTankSplit.default("full"),
  /** Pulvérisateur qui sert au calcul (F8) ; null : le premier de la saisie. */
  sprayerId: uuid.nullable().optional(),
});
```

- `interventionBody.spraying: sprayingBlock.nullable().optional()` (D6).
- `intervention.spraying: sprayingBlock.nullable().optional()` en lecture.
- `interventionCompleteWrite` en hérite ; rien à ajouter pour F10 (le formulaire de réalisation reprend le bloc de l'intervention prévue).

### 3.3 Migration `0108_intervention_spraying.sql`

```sql
ALTER TABLE interventions ADD COLUMN spraying jsonb;
ALTER TABLE interventions ADD CONSTRAINT interventions_spraying_check CHECK (
  spraying IS NULL OR (
    (spraying->>'volumeLPerHa')::numeric BETWEEN 10 AND 2000
    AND coalesce(spraying->>'split', 'full') IN ('full', 'equal')
  )
);
```

Aucune reprise de données (N4). `equipments.spraying` ne change pas de colonne ; pas de contrainte SQL de plus (bornes tenues par le contrat, comme aujourd'hui).

## 4. Calculs : `packages/domain/src/spray-mix.ts`

Module pur, exporté par `@fourmy/domain`, testé en unitaires (`packages/domain/test/spray-mix.test.ts`) sur les récits C1 à C7.

```ts
export const DEFAULT_SPRAY_EFFICIENCY_PCT = 70;

export interface SprayerSpec {
  tankL?: number | null; volumeLPerHa?: number | null; fieldRateHaH?: number | null;
  speedKmH?: number | null; efficiencyPct?: number | null; rowsPerPass?: number | null;
  workingWidthM?: number | null;
}

/** Écartement moyen pondéré par la surface (m) ; null si aucun écartement connu. */
export function weightedRowSpacingM(plantings: { areaM2: number; rowSpacingCm: number | null }[]): number | null;

/** Largeur traitée : rangs × écartement si les deux sont connus, sinon largeur de travail. */
export function treatedWidthM(spec: SprayerSpec, rowSpacingM?: number | null): { widthM: number; source: "rows" | "width" } | null;

/** Débit : saisi, sinon largeur × vitesse × rendement ÷ 10 ; null si incalculable. */
export function fieldRate(spec: SprayerSpec, widthM: number | null):
  { haH: number; source: "entered" | "computed"; defaultEfficiency: boolean } | null;

export type SprayTankSplit = "full" | "equal";
export interface MixProduct { key: string; quantity: number; per: "hectare" | "total"; unit: string }
export interface SprayTank { volumeL: number; waterL: number; products: { key: string; quantity: number; unit: string }[] }
export interface SprayMix {
  totalL: number;
  /** null : capacité de la cuve inconnue (C7). */
  tanks: SprayTank[] | null;
  /** Minutes, arrondies à 5 ; null sans débit. */
  durationMin: number | null;
}

export function sprayMix(a: {
  areaHa: number; volumeLPerHa: number; tankL: number | null; split: SprayTankSplit;
  products: MixProduct[]; rateHaH: number | null;
}): SprayMix;
```

Règles :

- `totalL = round(volumeLPerHa × areaHa)`.
- Cuves pleines : `n = ceil(totalL / tankL)`, n − 1 cuves de `tankL`, la dernière prend le reste.
- Cuves égales : `n = ceil(totalL / tankL)`, `floor(totalL / n)` par cuve, le reste de la division (quelques litres) va sur les premières cuves, pour que la somme fasse `totalL`.
- Produit par hectare dans une cuve : `dose × volumeCuve / volumeLPerHa` ; produit au total : `total × volumeCuve / totalL`. Arrondi à 0,01.
- `waterL = volumeL` (D9).
- `durationMin = round5(areaHa / rateHaH × 60)`.
- Entrées hors domaine (surface ou volume ≤ 0) : `totalL = 0`, aucune cuve.

Contrôle des récits : C1 donne 18 × 6 × 0,70 ÷ 10 = 7,56 ha/h. C3 donne 1 086 l, des cuves [1 000 ; 86], dans la cuve 1 13,33 l et 0,67 l, dans la cuve 2 1,15 l et 0,06 l, et 7,24 ÷ 7,56 h = 57,5 min, arrondi à 55. C4 donne 2 × 543 l, avec 7,24 l et 0,36 l par cuve. C5 donne 1 448 l en 2 cuves (1 000 + 448).

## 5. API

| Route | Changement |
|---|---|
| `PUT /equipments/:id/spraying` (responsable) | Corps `equipmentSpraying` étendu ; le repo stocke `null` si tous les champs sont vides ; l'événement `spraying_updated` garde avant/après |
| `GET /equipments` | Résumé + `spraying` + `workingWidthM` résolu (`resolveAvatar`, comme `itk-work.ts`) |
| `POST /interventions`, `POST /interventions/:id/complete`, `PUT /interventions/:id` | `writeSpraying(tx, id, body)` dans `repos/interventions.ts`, à côté de `writeSowing` : rien si `spraying === undefined` (D6), sinon écriture ou effacement. Rejet 400 si la procédure n'est pas de forme `treatment` et que le bloc est présent |
| Lecture d'intervention | `i.spraying` ajouté au SELECT et au mapping (`spraying: r.spraying ?? null`) |
| `GET /v1/…` (API ouverte) | Le champ suit la lecture (D7) |

Contrôle du `sprayerId` : il désigne un matériel de la ferme (RLS) présent dans la saisie, outils libres ou attelages. Sinon, il est ramené à `null` et le calcul retombe sur le premier pulvérisateur.

## 6. Web

### 6.1 Fiche matériel : `SprayingPanel.tsx`

- Le Paper « Pulvérisation » garde la réduction de dérive et gagne une section **Caractéristiques** avec des `NumberInput` aux bornes de N3 : cuve (l), volume habituel (l/ha), débit (ha/h), vitesse (km/h), rendement (%) et rangs par passage.
- La **Largeur de travail** affiche la valeur résolue et sa provenance (saisie, fiche technique, défaut). La modifier envoie `PUT /equipments/:id/avatar` avec `{ ...saved, workingWidthM }` (D2).
- La ligne **Débit de chantier** vaut par exemple « 7,56 ha/h · calculé » ou « 6 ha/h · saisi ». Elle est calculée par `fieldRate` du domaine, avec la mention « rendement 70 % par défaut » si c'est le cas.
- Un bouton « Enregistrer » envoie un seul PUT de l'objet fusionné. Le bloc est en lecture seule hors responsable (F4, C8), comme aujourd'hui.

### 6.2 Saisie : `SprayMixPanel.tsx` (nouveau, `features/interventions`)

```ts
interface SprayMixPanelProps {
  areaM2: number;                       // treatedM2 du formulaire (zone réduite #222 incluse, C6)
  sprayers: EquipmentSummary[];         // pulvérisateurs de la saisie (isSprayer), dans l'ordre
  rowSpacingM: number | null;           // weightedRowSpacingM des plantations retenues (vigne)
  products: { key: string; label: string; quantity: number; per: "hectare" | "total"; unit: string }[];
  value: SprayingBlock | null;
  onChange?: (v: SprayingBlock | null) => void;  // absent : lecture seule (fiche)
}
```

- Le panneau s'affiche quand `shape === "treatment"`, sous les intrants.
- **Volume de bouillie (l/ha)** : prérempli avec `spraying.volumeLPerHa` du pulvérisateur retenu tant que l'utilisateur ne l'a pas touché (F5). Le préremplissage suit le changement de pulvérisateur sans écraser une saisie. Vide si aucun pulvérisateur n'a de volume.
- **Répartition** : `SegmentedControl` « Cuves pleines » ou « Cuves égales » (F7).
- **Pulvérisateur** : `Select` affiché seulement s'il y en a plus d'un (F8).
- **Tableau** (N5) : `<Table>` avec une `caption`, une ligne par cuve et les colonnes Cuve, Eau (l), puis une colonne par produit avec son unité. Une ligne de pied donne le total ; sous le tableau viennent la durée estimée et le débit avec sa provenance.
- Cas limites :
  - capacité inconnue : on affiche le total et « Capacité de la cuve inconnue », sans tableau (C7) ;
  - sans débit, pas de durée ;
  - en vigne par rangs, la mention « largeur : 4 rangs × 2,50 m » ;
  - avec plusieurs écartements, « écartement moyen ».

Dans `InterventionForm.tsx`, l'état `spraying` est initialisé depuis `prefill.spraying` (planifiée, proposition) ou `initial.spraying` (modification). Le formulaire envoie `spraying` dans le corps pour la forme `treatment` : `null` si le volume est vidé, la clé est absente pour les autres formes. Pour `rowSpacingM`, les plantations de `VineFields` (`useVinePlantings`) sont filtrées sur les parcelles et plantations retenues. Elles sont pondérées par la surface de chaque plantation.

### 6.3 Fiche : `InterventionPage.tsx`

Le même `SprayMixPanel` en lecture (sans `onChange`), alimenté par :

- `intervention.spraying` ;
- la surface travaillée de l'intervention ;
- ses intrants ;
- les pulvérisateurs de l'intervention, via le résumé matériel en cache.

En tête apparaissent « Volume de bouillie : 200 l/ha, 1 448 l » (F11).

## 7. Assistant (MCP) et proposition

- `proposer_intervention` (`mcp/proposal-tools.ts`) prend un nouveau paramètre `volume_bouillie_l_ha: z.number().min(10).max(2000).optional()`, décrit comme « Pulvérisation : volume de bouillie par hectare ; par défaut celui du pulvérisateur ». Il est rangé dans le payload sous `spraying: { volumeLPerHa }`.
- `proposalAsIntervention` (`features/proposals/proposalDraft.ts`) reporte `spraying`. Sans valeur, le préremplissage du pulvérisateur s'applique à l'acceptation (F13).
- `detail_intervention` ajoute « Volume de bouillie : X l/ha (Y l au total) ». Le total est calculé avec `sprayMix` et la surface. Le nombre de cuves est donné si le pulvérisateur a une cuve.

## 8. Mobile (F14)

Il n'y a rien à changer dans ce dépôt. Le champ est facultatif, et D6 protège les interventions modifiées par un client qui l'ignore. Le ticket `zero-mobile` reprendra l'affichage de la préparation.

## 9. Tests

| Niveau | Fichier | Cas |
|---|---|---|
| Domaine | `packages/domain/test/spray-mix.test.ts` | C1 à C5, C7 ; produits au total ; kg ; cuves égales avec reste ; écartement pondéré ; rendement par défaut ; arrondi de la durée |
| Contrats | `packages/contracts/test/…` | bornes N3 ; `driftReductionPct` seul reste valide |
| API | `apps/api/test/spray-mix.integration.test.ts` | PUT spraying (responsable, refus salarié, audit) ; résumé avec largeur résolue ; création, réalisation, modification avec ou sans `spraying` (absent = inchangé, null = effacé) ; refus hors forme treatment ; `sprayerId` étranger ramené à null ; contrainte SQL |
| MCP | test existant des propositions | `volume_bouillie_l_ha` transmis ; `detail_intervention` affiche le volume |
| Web | `apps/web/test/spray-mix-panel.test.tsx`, `spraying-panel.test.tsx` | préremplissage et non-écrasement ; changement de répartition ; capacité inconnue ; lecture seule ; caractéristiques, provenance du débit |
| e2e | `apps/web/e2e/spray-mix.spec.ts` | C3 puis C5 de bout en bout (fiche matériel, saisie, fiche intervention) |

Produits fictifs des tests : 99_000_501 et 99_000_502, une plage libre.

## 10. Documentation

- Fiche support du matériel (bloc Pulvérisation) et fiche de saisie d'un traitement : volume de bouillie, préparation, répartition. Les numéros FY sont à retrouver lors du plan de travail, et le correcteur `check-doc-support.mjs` passe après.
- `docs/architecture.md` : la colonne `interventions.spraying`.
- `claudedocs/recette_cuves_pulverisation.md` : la recette dans la ferme viticole de test.

## 11. Découpage proposé pour `/sc:workflow`

1. **CP1** : domaine `spray-mix`, contrats et migration 0108.
2. **CP2** : API, avec le PUT spraying étendu, le résumé matériel, l'écriture et la lecture de l'intervention et les tests d'intégration.
3. **CP3** : fiche matériel (`SprayingPanel`).
4. **CP4** : `SprayMixPanel` dans la saisie et sur la fiche.
5. **CP5** : MCP (proposition, détail), documentation, e2e et recette.

## 12. Points confirmés (16/12/2026)

- **D7** : pas d'export CSV des interventions ; le volume passe par les lectures d'API et MCP.
- **D2** : la largeur se modifie depuis le bloc Pulvérisation et vaut aussi pour l'avatar 3D et les ITK (un seul réglage).
