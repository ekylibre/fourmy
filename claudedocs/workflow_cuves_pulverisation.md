# Caractéristiques de pulvérisation et préparation de la bouillie : plan de réalisation

*Plan du 16/12/2026. Il s'appuie sur [`besoins_cuves_pulverisation.md`](besoins_cuves_pulverisation.md) (F1 à F14, N1 à N5, C1 à C8) et sur [`conception_cuves_pulverisation.md`](conception_cuves_pulverisation.md) (D1 à D10, avec D2 et D7 confirmés le 16/12). Issue [#223](https://github.com/ekylibre/fourmy/issues/223). Exécution lot par lot avec `/sc:implement`.*

## 1. Règles communes

- **Une seule branche** `feat/cuves-223`, partie de `main` à jour (1ab4ccf ou plus récent). Un commit par lot. On pousse et on ouvre la PR à la fin, après accord. Les commits se terminent par `Refs #223` et la ligne `Co-Authored-By`.
- **Avant le push** :

  ```
  NODE_OPTIONS=--no-experimental-webstorage DATABASE_URL=postgres://fourmy:fourmy@localhost:5434/fourmy FOURMY_LEXICON_PACKAGES_URL=off FOURMY_AGRIFOOD_URL=off corepack pnpm turbo run typecheck lint test --continue
  ```

  - Recompiler les paquets (`pnpm -r --filter './packages/*' build`) avant le typecheck d'une application, et `@fourmy/mocks` après un changement de contrat.
  - L'e2e Playwright se lance sur une base neuve migrée.
  - Pas de prettier.
  - L'échec connu `@fourmy/db › fixtures.integration` (116 parcelles locales au lieu de 9) n'est pas lié.
- **Migration** : `0108_intervention_spraying.sql` (lot CP1), appliquée en local seulement (`pnpm migrate` sur le port 5434).
- **Données de test** :
  - fermes synthétiques ;
  - produits fictifs 99_000_501 et 99_000_502 (AMM 9900501 et 9900502), plage libre (vérifiée le 16/12) ;
  - aucune donnée d'exploitant réelle.
- **Chaque lot met à jour la section « Réalisé » de ce plan.**

## 2. Enchaînement

```
CP1 domaine + contrats + migration
 └─► CP2 API (matériel, intervention, lecture)
      ├─► CP3 web : fiche matériel ───┐
      └─► CP4 web : saisie et fiche ──┴─► CP5 assistant, doc, e2e, recette
```

CP3 et CP4 ne dépendent l'un de l'autre que par le résumé matériel (CP2). On les fait dans l'ordre pour qu'un seul commit touche `SprayingPanel`.

## 3. Lots

### CP1 : calculs, contrats, migration (taille M)

**Fichiers**
- `packages/domain/src/spray-mix.ts` (nouveau), exporté par `packages/domain/src/index.ts`. Il contient `DEFAULT_SPRAY_EFFICIENCY_PCT`, `weightedRowSpacingM`, `treatedWidthM`, `fieldRate` et `sprayMix`.
- `packages/contracts/src/equipments.ts` :
  - `equipmentSpraying` étendu (tankL, volumeLPerHa, fieldRateHaH, speedKmH, efficiencyPct, rowsPerPass, avec les bornes de N3) ;
  - `equipmentSummary` gagne `spraying` et `workingWidthM`.
- `packages/contracts/src/entities/interventions.ts` :
  - `sprayTankSplit` et `SPRAY_TANK_SPLIT_LABELS` ;
  - `sprayingBlock`, puis `spraying` dans `interventionBody` (nullable, optional) et dans `intervention`.
- `packages/db/migrations/0108_intervention_spraying.sql` : la colonne et sa contrainte CHECK.

**Tests**
- `packages/domain/test/spray-mix.test.ts`, sur les récits suivants :
  - C1 : 7,56 ha/h calculé ; 6 ha/h saisi l'emporte ;
  - C2 : 4 rangs × 2,50 m = 10 m ;
  - C3 : 1 086 l en cuves [1 000 ; 86], 13,33 et 0,67 l puis 1,15 et 0,06 l, 55 min ;
  - C4 : 2 × 543 l, 7,24 et 0,36 l ;
  - C5 : 1 448 l en cuves [1 000 ; 448] ;
  - C7 : sans cuve, `tanks` vaut null et le total est donné ; sans débit, pas de durée.
- Autres cas du même fichier :
  - produit au total, au prorata ;
  - produit en kg ;
  - cuves égales avec un reste de division (1 087 l donnent 544 + 543) ;
  - écartement pondéré, avec une plantation sans écartement ignorée ;
  - rendement de 70 % par défaut, signalé ;
  - surface nulle.
- Contrats : un objet `{ driftReductionPct: 75 }` seul reste valide ; chaque borne de N3 est refusée en dehors.

**Contrôle** : `pnpm migrate` sur la base locale, puis `\d interventions`. Typecheck des paquets.

### CP2 : API (taille M)

**Fichiers**
- `apps/api/src/repos/equipments.ts` :
  - `setEquipmentSpraying` écrit l'objet étendu, et `null` si tous les champs sont vides ;
  - l'audit `spraying_updated` reste inchangé ;
  - la liste des matériels renvoie `spraying` et `workingWidthM`, résolue par `resolveAvatar` (`@fourmy/equipment-3d`) comme dans `itk-work.ts`.
- `apps/api/src/repos/interventions.ts` :
  - `writeSpraying(tx, id, body)` à côté de `writeSowing`. Si le champ est absent, on ne touche à rien ; s'il vaut `null`, on efface ; sinon on écrit.
  - Elle est appelée dans les trois chemins : création, réalisation et modification.
  - Un bloc reçu pour une procédure qui n'est pas de forme `treatment` est refusé en 400 (« Le volume de bouillie ne concerne que les pulvérisations. »).
  - Un `sprayerId` absent de la saisie (outils libres et attelages) est ramené à `null`.
  - La lecture ajoute `i.spraying` au SELECT et au mapping.
- `packages/mocks/src/handlers.ts` : les données de matériel et d'intervention de démonstration portent un `spraying` d'exemple, puis on recompile les mocks.

**Tests** : `apps/api/test/spray-mix.integration.test.ts`, sur une ferme synthétique avec un responsable et un salarié.
- PUT `/equipments/:id/spraying` :
  - le responsable enregistre et l'événement d'audit est écrit ;
  - le salarié reçoit 403 ;
  - une valeur hors bornes donne 400 ;
  - un objet vide est stocké `null`.
- GET `/equipments` : `workingWidthM` est résolu depuis l'avatar saisi.
- Planifier avec `spraying`, puis réaliser sans le champ : le bloc est conservé (D6, F10).
- Modifier avec `null` : le bloc est effacé.
- Bloc envoyé sur un semis : 400.
- `sprayerId` d'un matériel absent de la saisie : ramené à `null`.
- Contrainte SQL : un INSERT direct à 5 l/ha est refusé.

**Contrôle** : la suite API complète (`npx vitest run` dans `apps/api`).

### CP3 : web, fiche matériel (taille S)

**Fichiers**
- `apps/web/src/features/equipments/SprayingPanel.tsx` :
  - section « Caractéristiques » avec un `NumberInput` par champ, aux bornes de N3 ;
  - largeur de travail résolue, avec sa provenance (lue dans `GET /equipments/:id/avatar`) et enregistrée par `PUT /equipments/:id/avatar` avec `{ ...saved, workingWidthM }` ;
  - ligne « Débit de chantier » calculée par `fieldRate`, avec la mention « saisi », « calculé » ou « rendement 70 % par défaut » ;
  - bouton « Enregistrer » qui envoie un seul PUT de l'objet fusionné avec `driftReductionPct` ;
  - lecture seule hors responsable.

**Tests** : `apps/web/test/spraying-panel.test.tsx`, avec MSW.
- C1 : le débit est calculé, puis passe à « saisi ».
- Le PUT envoie l'objet fusionné.
- Un salarié voit les champs désactivés (C8).
- Une valeur hors bornes est signalée et non envoyée.

### CP4 : web, saisie et fiche d'intervention (taille L)

**Fichiers**
- `apps/web/src/features/interventions/SprayMixPanel.tsx` (nouveau), avec les props de la conception (§ 6.2) : champ volume, `SegmentedControl` de répartition, `Select` du pulvérisateur (si plus d'un), tableau avec `caption`, pied « Total », durée et débit.
- `apps/web/src/features/interventions/InterventionForm.tsx` :
  - état `spraying`, initialisé depuis `prefill` ou `initial` ;
  - préremplissage depuis le pulvérisateur retenu tant que le champ n'a pas été touché ;
  - liste des pulvérisateurs de la saisie par `isSprayer`, en outils libres puis en attelages, dans l'ordre ;
  - `rowSpacingM` par `weightedRowSpacingM` sur les plantations retenues (`useVinePlantings`) ;
  - `areaM2` égal à `treatedM2` ;
  - `products` tirés des intrants de la saisie ;
  - envoi de `spraying` pour la forme `treatment` seulement.
- `apps/web/src/features/interventions/InterventionPage.tsx` :
  - ligne « Volume de bouillie : X l/ha, Y l » ;
  - `SprayMixPanel` en lecture seule.

**Tests** : `apps/web/test/spray-mix-panel.test.tsx`.
- Préremplissage à 150 l/ha, puis une saisie de 200 l/ha qui n'est pas écrasée au changement de pulvérisateur.
- C3 et C4 : le tableau affiche bien les cuves et les quantités.
- C7 : « Capacité de la cuve inconnue ».
- Lecture seule sans champ.
- Le corps envoyé contient `spraying` pour un traitement, et ne le contient pas pour un semis.

**Contrôle** : toute la suite web, puis l'essai à la main sur la base locale (ferme viticole de test, plantation à 2,50 m).

### CP5 : assistant, documentation, e2e, recette (taille M)

**Fichiers**
- `apps/api/src/mcp/proposal-tools.ts` : le paramètre `volume_bouillie_l_ha` va dans le payload `spraying: { volumeLPerHa }`.
- `apps/web/src/features/proposals/proposalDraft.ts` : `proposalAsIntervention` reporte `spraying`.
- `apps/api/src/mcp/tools.ts` : `detail_intervention` affiche le volume, le total et le nombre de cuves si la cuve est connue (`sprayMix`).
- Documentation :
  - `doc/support/stocks-materiels/FY-44-materiels-et-entretien.md` : le bloc Pulvérisation (caractéristiques, débit, largeur partagée avec l'avatar) ;
  - `doc/support/interventions/FY-22-traitement-phyto.md` : le volume de bouillie et la préparation (cuves pleines ou égales, durée) ;
  - `doc/support/interventions/FY-26-propositions-a-valider.md` : le volume proposé par l'assistant ;
  - `docs/architecture.md` : la colonne `interventions.spraying` ;
  - `claudedocs/points_ouverts.md` : les points 167 et 16 (volume de bouillie) marqués traités.
- `apps/web/e2e/spray-mix.spec.ts`, sur une ferme neuve :
  - fiche du pulvérisateur (1 000 l, 150 l/ha, 6 km/h, 70 %, 18 m) ;
  - pulvérisation de 7,24 ha avec le produit 99_000_501 à 2 l/ha ;
  - vérification de 1 086 l et 2 cuves, passage à 200 l/ha, enregistrement ;
  - la fiche montre 200 l/ha et 1 448 l ;
  - `interventions.spraying` est contrôlé en base.
- `claudedocs/recette_cuves_pulverisation.md` : recette pas à pas dans la ferme viticole de test (C1 à C8), plus l'assistant sur dev.fourmy.org.

**Tests** : test existant des propositions MCP, avec le volume transmis et `detail_intervention`. Correcteur de documentation `check-doc-support.mjs` avec la liste d'exclusion.

**Contrôle final** : turbo complet, e2e sur une base neuve, correcteur de documentation, puis demande d'accord pour pousser et ouvrir la PR.

## 4. Risques

| Risque | Parade |
|---|---|
| `InterventionForm.tsx` est déjà très long | La logique va dans `SprayMixPanel` et le domaine ; le formulaire ne garde que l'état et le câblage |
| La largeur résolue de l'avatar coûte cher sur une longue liste de matériels | `resolveAvatar` est pur et déjà appelé en boucle par `itk-work.ts` ; mesurer sur la base locale (≈ 100 matériels) |
| Un client ancien efface le bloc en modifiant | D6 : absent = inchangé, test dédié en CP2 |
| Les arrondis font que la somme des cuves s'écarte du total | Le reste est réparti sur les cuves, la somme est vérifiée dans les tests du domaine |
| Plantation sans écartement en vigne par rangs | Elle est ignorée dans la moyenne ; sans aucun écartement, on revient à la largeur de travail |

## 5. Réalisé

- **CP1** (16/12) :
  - `@fourmy/domain` `spray-mix` (`fieldRate`, `treatedWidthM`, `weightedRowSpacingM`, `tankVolumes`, `sprayMix`), 13 tests ;
  - contrats `equipmentSpraying` étendu, `equipmentSummary.spraying` et `workingWidthM`, `sprayingBlock` dans le corps et la lecture d'intervention, 3 tests ;
  - migration 0108 appliquée en local.
- **CP2** (16/12) :
  - `setEquipmentSpraying` écrit l'objet étendu (bloc vide effacé) ; le résumé matériel porte `spraying` et `workingWidthM` (`resolveAvatar`) ;
  - `writeSpraying` dans les trois chemins (absent : inchangé, null : effacé, pulvérisateur absent de la saisie oublié) ; règle du domaine « Le volume de bouillie ne concerne que les pulvérisations. » (422, pas 400 : c'est une règle métier) ;
  - `diffIntervention` compare `spraying` (sinon une correction du seul volume était refusée « ne change rien ») ;
  - `apps/api/test/spray-mix.integration.test.ts` (6 tests), suite API complète : 758 passés, 7 ignorés.
- **CP3** (16/12) :
  - `SprayingPanel` : section « Caractéristiques » (six champs bornés, largeur de l'avatar avec sa provenance), débit « saisi » ou « calculé », PUT fusionné puis PUT de l'avatar si la largeur change ;
  - le panneau s'affiche aussi pour les pulvérisateurs portés et traînés reconnus par leur type (`isSprayer` avec `type`) ;
  - `apps/web/test/spraying-panel.test.tsx` (3 tests).
- **CP4** (16/12) :
  - `SprayMixPanel` (nouveau) : volume prérempli depuis le pulvérisateur tant qu'il n'est pas touché (calculé au rendu, sans effet), répartition, choix du pulvérisateur s'il y en a plusieurs, tableau des cuves avec pied « Total », durée et débit, largeur par rangs en vigne ;
  - `InterventionForm` : bloc `spraying` envoyé pour la forme `treatment` (null si vidé) ; écartement des plantations retenues via `useVinePlantings` (paramètre `enabled` ajouté) ;
  - `InterventionPage` : encart en lecture ;
  - `apps/web/test/spray-mix-panel.test.tsx` (6 tests), suite web : 383 passés.
- **CP5** (16/12) :
  - assistant : `proposer_intervention` prend `volume_bouillie_l_ha` (payload `spraying`) ; `proposalAsIntervention` le reporte ; `detail_intervention` donne le volume, le total (surface travaillée, sinon celle de la parcelle à la date) et les cuves ; test dans `spray-mix.integration.test.ts` (7 tests) ;
  - fiches FY-44, FY-22 et FY-26, `docs/architecture.md`, points 167 et 16 de `points_ouverts.md` ; correcteur de documentation : 52 fiches, 0 erreur ;
  - `apps/web/e2e/spray-mix.spec.ts` passé (C1, C3, C5) ; e2e complet sur la base `fourmy_e2e_znt` réutilisée : 27 passés, 24 ignorés, 1 échec `crew-templates` dû à la base (deux personnes « Parcours e2e » laissées par un passage précédent), sans lien ;
  - `claudedocs/recette_cuves_pulverisation.md` ;
  - turbo complet : 81/82, seul l'échec connu `@fourmy/db › fixtures.integration` (base de travail).

