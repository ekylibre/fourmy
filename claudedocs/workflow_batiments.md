# Créer et gérer les bâtiments : plan de réalisation

*Plan du 16/12/2026, d'après [`besoins_batiments.md`](besoins_batiments.md) (D1 à D8, F1 à F21, B1 à B10) et [`conception_batiments.md`](conception_batiments.md). Issue [#230](https://github.com/ekylibre/fourmy/issues/230). Exécution lot par lot avec `/sc:implement`.*

Les questions ouvertes Q1 à Q7 sont prises avec leur défaut proposé, faute d'objection :
- pas de lien avec les sites (Q1) ;
- pas d'import en masse de l'IGN (Q2) ;
- « Stock non localisé » visible et renommable (Q3) ;
- les locaux sont déplacés au retrait de leur bâtiment (Q4) ;
- une cuve déplacée garde son nom (Q5) ;
- les interventions passées restent valides (Q6) ;
- la nature d'un lieu se modifie à une date d'effet (Q7).

## 1. Règles communes

- **Une seule branche** `feat/places-230`, partie de `main`, un commit par lot, comme pour #221. On pousse et on ouvre la PR à la fin, après accord. Les commits se terminent par `Refs #230` et la ligne `Co-Authored-By`.
- **Avant le push** :

  ```
  NODE_OPTIONS=--no-experimental-webstorage DATABASE_URL=postgres://fourmy:fourmy@localhost:5434/fourmy FOURMY_LEXICON_PACKAGES_URL=off FOURMY_AGRIFOOD_URL=off corepack pnpm turbo run typecheck lint test --continue
  ```

  Recompiler les paquets (`pnpm -r --filter './packages/*' build`) avant le typecheck d'une application. L'e2e Playwright se lance **sur une base neuve migrée** : la base locale 5434 est trop chargée pour quatre specs (constat de #221). Pas de prettier.
- **Migrations** :

  | Migration | Contenu | Lot |
  |---|---|---|
  | 0104 | `places_editing` : `place_versions.parent_id`, `ign_id`, contrainte parent/nature ; `places.role` (repli), `retired_on` ; `container_versions.place_id` rempli puis NOT NULL, index, déclencheur de remplissage | BA1 |

  Si un lot a besoin d'une migration de plus, il prend le numéro libre suivant et met ce tableau à jour.
- **Données de test** : fermes synthétiques des tests d'intégration ; tuile IGN `buildings` simulée (fixture JSON) ; aucune donnée d'exploitant réelle dans le dépôt.
- **Chaque lot met à jour la section « Réalisé » de ce plan.**

## 2. Enchaînement

```mermaid
flowchart LR
  BA1[BA1 Base : lieu daté des contenants, parent, repli] --> BA2[BA2 API des lieux + IGN]
  BA1 --> BA4[BA4 Déplacer un contenant]
  BA2 --> BA3[BA3 Création web, Ma ferme, chai]
  BA2 --> BA5[BA5 Retrait d'un lieu]
  BA4 --> BA5
  BA3 --> BA6[BA6 Carte, stocks, recherche]
  BA3 --> BA7[BA7 Doc, e2e, recette]
  BA5 --> BA7
  BA6 --> BA7
```

- **Après BA1**, deux chemins avancent : l'API des lieux (BA2) et le déplacement d'un contenant (BA4). Ils touchent des fichiers différents (`repos/places.ts` et `repos/containers.ts`).
- **BA3 et BA4** touchent tous deux `CellarPage.tsx` : faire BA3 d'abord.
- **Chemin critique** : BA1 → BA2 → BA3 → BA5 → BA7.
- **Jalon** : dès BA3, une ferme sans reprise crée son chai et ses cuves (récit B1). C'est le cœur de l'issue.

## 3. Lots

### BA1 — Base : lieu daté des contenants, parent, repli (taille M)

**Migration 0104** (conception § 3.1) :
- ajouter les colonnes ;
- marquer le repli par `DISTINCT ON (farm_id)` ;
- remplir `container_versions.place_id` depuis `containers.place_id`, puis le passer NOT NULL ;
- ajouter le déclencheur `BEFORE INSERT` qui remplit `place_id` à partir de `containers.place_id` quand il est nul.

**Lectures à la date** : remplacer `c.place_id` par `v.place_id` dans les lectures du lieu d'un contenant.

| Fichier | Lecture |
|---|---|
| `repos/containers.ts` | `columns`, `toContainer` : `placeId` = version à la date. Le contrat `ContainerAt.placeId` ne change pas, donc le web suit sans modification. |
| `repos/sync.ts` | Bucket `containers` : `v.place_id` de la version courante. |
| `repos/spirits.ts` | Regroupement des contenants par lieu (registre des spiritueux) : lieu de la version à la date du registre. |
| `repos/plan3d.ts` | Les cuves suivent `ContainerAt.placeId` : vérifier, sans rien changer. |
| `repos/stock.ts`, `cellar-operations.ts`, `interventions.ts` | `stock_movements.place_id` : hors sujet, inchangé. |

**Repli** : `fallbackPlace` cherche par `role = 'fallback'`, plus par nom. À la création, il pose ce rôle.

**Lecture des lieux** :
- `listPlacesAt` rend `parentId`, `ignId`, `role`, `retiredOn` ;
- contrat `entities/batiments.ts` ;
- `placeKindLabels`.

**Tests** :
- tous les tests existants (`containers`, `plan3d`, `sync`, `cellar-operations`, `distillation`, `interventions`, `vine-*`) passent sans modification, ce qui prouve que le déclencheur suffit ;
- un nouveau test vérifie que le repli renommé est retrouvé et non recréé ;
- un test de rejeu de la reprise Ekylibre (fixture) vérifie qu'il ne touche pas `container_versions.place_id`.

**Contrôle** :
- `grep -rn "c\.place_id\|containers\.place_id" apps/api/src` ne doit plus rendre que des écritures, ou des lectures du « lieu de mise en service » documentées ;
- comptage avant et après sur la base 5434 : 18 contenants, chacun avec le même lieu.

### BA2 — API des lieux et identification IGN (taille L)

**Repo `repos/places.ts`**, conception § 4.1 à 4.3 et 4.6 :
- `createPlace`, `renamePlace`, `writePlaceVersion` (correction si `on` est le début de la version, nouvelle version sinon) et `deletePlace` (409 avec la liste de ce qui cite le lieu) ;
- `placeSummary` ;
- les règles du § 3.2 : contour d'un bâtiment, parent, polygone, doublon de nom signalé ;
- l'audit (`audit_log`) et l'événement (`outbox_events`) de chaque écriture.

**Identification `identifyBuildings(lat, lon)`** :
- lit la tuile `buildings` de zoom 14 avec `getTile` et garde les bâtiments qui contiennent le point, à défaut le plus proche à moins de 15 m ;
- réduit un MultiPolygon à son plus grand polygone ;
- remplit `knownPlaceId` (recouvrement d'au moins 50 % ou même `ign_id`) ;
- renvoie `ignUnavailable` si l'IGN ne répond pas.

**Routes**, dans le nouveau fichier `routes/places.ts`, monté dans `app.ts` :
- `GET /places/identify`, `GET /places/:id/summary` ;
- `POST /places`, `PATCH /places/:id`, `POST /places/:id/versions`, `DELETE /places/:id` (`requireOwner`).

Le `GET /places` existant reste dans `inventory.ts`. Les deux GET ajoutés vont dans `CLOSED_ROUTES` (`external/routes.ts`).

**Plan 3D** : exporter `forgetFarmExtent(farmId)` et l'appeler après chaque écriture.

**Contrats et mocks** :
- `contracts/src/places.ts` : `placeCreate`, `placeRename`, `placeVersionWrite`, `placeIdentify`, `placeSummary` ;
- gestionnaires MSW correspondants.

**Sécurité** (§ 6) : bornes des coordonnées ; au plus 2 000 sommets ; `ST_IsValid` ; surface au plus 5 ha ; `parentId` vérifié dans la ferme.

**Tests** (`places.integration.test.ts`) :
- B1, côté API : bâtiment créé depuis la tuile simulée, puis cuve créée dedans ;
- B2 : `ignUnavailable` et contour dessiné ;
- B3 et B4 : parents et refus 422 ;
- B5 : renommage, visible dans le snapshot et la synchronisation ;
- B6 : version datée, lue à deux dates ;
- B9 : suppression, et 409 si le lieu est cité ;
- B10 : 403 pour un salarié.

### BA3 — Création côté web, Ma ferme, chai (taille L)

**Composants**, dans `features/places/` :
- `PlaceCreateModal`, en trois étapes : nature et nom ; position ; hauteur et date. Pour la position :
  - un clic sur la carte appelle `identify` ;
  - les propositions IGN s'affichent, contour surligné, avec le badge « déjà dans Fourmy » ;
  - « Dessiner le contour » passe sur `CartoEditor`, outil `draw` ;
  - un local passe par le choix de son bâtiment.
- `usePlaces` et les invalidations des requêtes `snapshot`, `places`, `containers` et `plan3d`.

**Ma ferme** :
- onglet « Bâtiments » (`PlacesTab`) dans `FarmProfilePage`, entre « Sites et cartes » et « Données IGN » ;
- arbre bâtiment → locaux et stockages à la date de la frise, avec une carte des contours ;
- actions : Renommer, Modifier (`PlaceEditModal`), Supprimer si le lieu n'est cité nulle part. « Retirer » arrive en BA5.
- Un salarié voit l'onglet en lecture seule.

**Chai** :
- le message bloquant de `CellarPage` est remplacé par le bouton « Nouveau bâtiment » ;
- les sélecteurs de bâtiment de `ContainerModal` et `BatchModal` gagnent l'option « Nouveau bâtiment… », qui reprend le formulaire avec le lieu créé.

**Tests web** (`places.test.tsx`) : création avec les propositions IGN mockées, création par dessin (éditeur simulé comme dans les tests existants de `CartoEditor`), onglet en lecture seule pour un salarié, bouton du chai sur une ferme vide.

**Contrôle** : à la main sur `localhost:5180`, une ferme créée de zéro va du chai au bâtiment (clic IGN), puis à la cuve.

### BA4 — Déplacer un contenant (taille M)

**API** :
- dans `containers.ts`, factoriser en fonctions qui prennent `tx` : `moveContainerTx` (règles du § 4.4) et `retireContainerTx` (réforme existante) ;
- route `POST /containers/:id/move` (`requireOwner`) ;
- audit `moved` et événement `container.moved`, et mise à jour de `containers.updated_at` ;
- `PATCH /containers/:id { placeId }` devient une correction de la version courante (audit `corrected`).

**Web** :
- `MoveContainerModal`, ouvert depuis le menu d'un contenant au chai ;
- le formulaire de modification montre le bâtiment en lecture seule, avec un lien « Déplacer » ;
- au plan 3D, la cuve déplacée passe en placement automatique, avec le rappel « à replacer ».

**Contrat** : `containerMove`, et son mock.

**Tests** (`containers-move.integration.test.ts`) : B8, lieu de la cuve à deux dates dans le chai, le plan 3D, le snapshot et le registre des spiritueux ; contenu inchangé ; synchronisation à jour ; refus quand une version suit, quand la destination est retirée ou quand c'est le repli. Côté web, la fenêtre de déplacement.

### BA5 — Retirer un lieu (taille L)

**API** (§ 4.5) :
- `retirePreview` :
  - les contenants en service, avec leur volume ;
  - le stock par lot et unité au lieu ;
  - les enfants ;
  - les bloqueurs : mouvements, interventions `ref_type = 'place'` ou versions après la date, et le repli tant qu'il porte du stock ;
  - un lieu suggéré pour chaque élément.
- `retirePlace`, en une transaction :
  - recalcul de l'aperçu, et 409 avec le nouvel aperçu s'il a changé ;
  - `FOR UPDATE` sur les versions concernées ;
  - déplacement ou réforme de chaque contenant ;
  - transfert du stock : deux mouvements `transfer` par lot et unité ;
  - enfants re-rattachés ou retirés ;
  - fermeture de la version et `retired_on`.
- Routes `GET /places/:id/retire-preview` (dans `CLOSED_ROUTES`) et `POST /places/:id/retire`.

**Web** : `PlaceRetireModal` (date, aperçu, une destination par ligne, bloqueurs, gestion du 409), et l'action « Retirer » dans Ma ferme et le panneau de la carte.

**Tests** (`places-retire.integration.test.ts`) :
- B7 : deux cuves pleines et 200 l de produit, puis aperçu, retrait, volumes et lieux au 30/12 et au 01/01, stock transféré ;
- chaque bloqueur ;
- 409 quand l'aperçu est périmé ;
- local re-rattaché ;
- réforme d'une cuve pleine refusée.

Côté web : le parcours de retrait.

### BA6 — Carte, stocks, recherche (taille S)

- **Carte** (`MapPage`) :
  - un bouton « Nouveau bâtiment » ouvre `PlaceCreateModal` sur la vue courante ;
  - un clic sur un lieu de la couche `places` ouvre un panneau avec le nom, la nature et le résumé (`/places/:id/summary`), et les actions ;
  - la recherche « Chercher une parcelle » propose aussi les lieux.
- **Stocks** (`StockPage`) : « Nouveau lieu de stockage » (`defaultKind = "storage"`). Écart à F11 : il n'y a pas d'écran d'entrée en stock à brancher.
- **Tests web** : panneau d'un lieu, création depuis les stocks, lieu trouvé par la recherche.

### BA7 — Documentation, e2e, recette (taille S)

- **Fiches support** :
  - FY-32 : étape 1 de « Créer les contenants », tableau des problèmes, nouvelle section « Déplacer un contenant » ;
  - FY-06 : mention de la création possible ;
  - FY-12 : hauteurs, cuves à replacer ;
  - nouvelle fiche FY-73 « Bâtiments et lieux de stockage » (parcellaire) et son README ;
  - vérification avec `scripts/check-doc-support.mjs`.
- **`docs/`** : section « Lieux » du modèle (versions, parent, lieu daté des contenants, repli).
- **E2E** : `e2e/places.spec.ts`, de la ferme neuve au chai, au nouveau bâtiment dessiné et à la cuve créée.
- **Recette** : `claudedocs/recette_batiments.md`, pour la ferme viticole de test sur dev, de B1 à B10.
- `claudedocs/points_ouverts.md` : ajouter le point de l'issue s'il y en a un.

## 4. Points de contrôle

| Après | Vérifier |
|---|---|
| BA1 | Suite API complète verte sans modifier les tests existants. Lieux des 18 contenants locaux inchangés. Repli trouvé par son rôle. |
| BA2 | Identification sur une vraie tuile en cache local (ferme pilote) : le chai et le hangar sont proposés. Temps de réponse inférieur à 2 s avec la tuile en cache. |
| BA3 | Jalon B1 fait à la main. Tests web verts. Lint propre, sauf l'avertissement déjà présent sur main. |
| BA4 | Plan 3D à deux dates : la cuve change de bâtiment. |
| BA5 | B7 complet. Aucune écriture partielle quand le retrait échoue au milieu (test qui force une erreur). |
| BA7 | Turbo complet, e2e sur base neuve, vérification des fiches. Puis push et PR (après accord). |

## 5. Risques

| Risque | Lot | Parade |
|---|---|---|
| Une lecture de `c.place_id` oubliée affiche le lieu d'aujourd'hui dans le passé. | BA1 | Contrôle `grep`, tests à deux dates (BA4). |
| Le déclencheur `BEFORE INSERT` masque une version écrite sans lieu par erreur. | BA1 | Fourmy écrit toujours `place_id` dans ses propres insertions ; le déclencheur ne sert qu'aux insertions héritées. |
| Tuile IGN absente du cache et IGN lent : le clic attend. | BA2 | Délai court sur `getTile` dans `identify`, puis `ignUnavailable` et proposition de dessiner. |
| `CartoEditor` difficile à piloter dans les tests jsdom. | BA3 | Reprendre la méthode des tests existants de l'éditeur ; le dessin réel est couvert par l'e2e. |
| Retrait avec beaucoup de lots (stock d'intrants). | BA5 | Mouvements de transfert insérés en une seule requête (`unnest`). |
| `CellarPage` modifié par BA3 et BA4. | BA3, BA4 | Ordre imposé : BA3 puis BA4. |

## 6. Réalisé

- **BA1** (16/12) :
  - migration 0104 appliquée sur la base 5434 ; les 18 contenants gardent leur lieu (comparaison avant/après) ; 2 replis marqués, un par ferme ;
  - lectures du lieu d'une cuve à la date : `containers.ts`, `sync.ts`, `spirits.ts` ;
  - `fallbackPlace` retrouve le repli par son rôle ;
  - contrat `placeAt` étendu (`parentId`, `ignId`, `role`, `retiredOn`, `PLACE_KIND_LABELS`).
  - **Écart** : les clés étrangères `container_versions.place_id` et `place_versions.parent_id` sont `DEFERRABLE INITIALLY DEFERRED`. Sinon, la suppression d'une ferme (cascade) bute sur l'ordre d'effacement.
  - **Écart** : le rejeu de la reprise Ekylibre est vérifié par lecture du code, pas par un test. La suite `migrate.integration` est ignorée sans base source ; son `ON CONFLICT` sur les versions ne touche pas `place_id`.
  - Tests : les 11 fichiers existants liés aux cuves passent sans modification (68 tests) ; nouveau `places.integration.test.ts` (4 tests).
- **BA2** (16/12) :
  - `repos/places.ts` : création, renommage, versions datées (correction en place le premier jour), suppression avec la liste de ce qui cite le lieu, résumé, identification IGN ; `routes/places.ts`, monté dans `farm.ts` ;
  - contrat `places.ts`, événements `place.changed` et `container.moved` ;
  - mocks MSW (`identify`, `summary`, `POST /places`) ;
  - `Lru.delete` et `forgetFarmExtent` pour le cache d'emprise du plan 3D.
  - **Écart** : les refus de règle (contour, parent, date) renvoient 400 « Requête invalide » (`BadRequest`), comme le reste de l'API, et non 422.
  - Contrôle : identification sur deux vrais bâtiments de la base locale en 5 à 35 ms avec la tuile en cache ; les bâtiments déjà repris sont signalés.
  - Tests : `places.integration.test.ts` passe à 11 tests (B1 à B6, B9, B10, faux IGN) ; `external-routes`, `plan3d` et `openapi` verts.
- **BA3** (16/12) :
  - `features/places/` : `PlaceMap` (orthophoto, lieux en bleu, propositions IGN, éditeur carto commun pour dessiner ou modifier un contour), `PlaceCreateModal` (nature, nom, clic IGN ou contour dessiné, hauteur, mise en service ; un local demande son bâtiment), `PlaceEditModal` (version datée ou correction), `PlacesTab` (arbre des lieux à la date, renommer, modifier, supprimer), `PlaceSelect` (« Nouveau bâtiment… » dans les formulaires de contenant), `queries.ts` ;
  - Ma ferme : onglet « Bâtiments » entre « Sites et cartes » et « Données IGN » ;
  - Chai : le message bloquant devient un encart « Pas encore de bâtiment » avec le bouton « Nouveau bâtiment » ; « Nouveau contenant » et « Fûts en série » ne sont plus grisés sans bâtiment, le bâtiment se crée depuis le formulaire.
  - **Écart** : « Supprimer » est proposé dans le menu sans appeler le résumé ; un lieu cité renvoie 409 et le message liste ce qui le cite. Le retrait daté arrive en BA5.
  - **Reste** : le contrôle manuel sur le poste (chai vide → bâtiment IGN → cuve) se fait avec l'e2e avant la PR.
  - Tests : `places.test.tsx` (5 tests : B1 clic IGN depuis le chai, B2 contour dessiné, B3 local, renommage, salarié en lecture) ; ordre des onglets mis à jour dans `account-menu.test.tsx` ; suite web 360/360, typecheck et lint propres (1 avertissement préexistant).
- **BA4** (16/12) :
  - `containers.ts` : `moveContainerTx` (ferme la version en cours le jour J, ouvre une copie dans le nouveau lieu, forme 3D effacée et placement automatique, `updated_at` touché, audit `moved`, événement `container.moved`) et `retireContainerTx` (réforme existante, prise par une transaction pour BA5) ; route `POST /containers/:id/move` réservée au responsable ;
  - `PATCH /containers/:id` avec un autre lieu reste une correction de la version en cours, tracée `corrected` ;
  - web : bouton « Déplacer » dans la fiche du contenant, `MoveModal` (destination sans le lieu actuel ni le repli, « Nouveau bâtiment… » possible, date d'effet) ; le formulaire de modification montre le bâtiment en lecture seule avec « Déplacer… » ;
  - mock MSW du déplacement.
  - **Écart** : pas de badge « à replacer » au plan 3D. La cuve déplacée y apparaît déjà sans le badge « placée », avec la mention « placement automatique ».
  - **Écart** : le registre des spiritueux n'a pas de test dédié ; il lit le lieu de la version à la date depuis BA1.
  - Tests : `containers-move.integration.test.ts` (3 tests : B8 sur la liste, l'instantané, le plan 3D, le contenu, la synchro, l'audit et l'événement ; refus ; correction tracée) ; les tests API cuves, plan 3D, synchro et lieux passent (39) ; test web du déplacement dans `places.test.tsx` ; suite web 361/361.
- **BA5** (16/12) :
  - `places.ts` : `retirePreview` (contenants avec volume, stock par lot et unité, locaux rattachés, bloqueurs, suggestions : le parent du lieu, sinon le bâtiment en service le plus proche ; le repli pour le stock s'il n'y a aucun bâtiment) et `retirePlace` en une transaction (aperçu recalculé, 409 avec le nouvel aperçu s'il a changé, contenants déplacés par `moveContainerTx` ou réformés par `retireContainerTx`, deux mouvements `transfer` par lot et unité, locaux rattachés par une version datée ou retirés, version fermée et `retired_on`) ; `writePlaceVersionTx` extrait pour être appelé dans la même transaction ;
  - routes `GET /places/:id/retire-preview` (dans `CLOSED_ROUTES`) et `POST /places/:id/retire` ;
  - web : `PlaceRetireModal` (date, une destination par contenant, « Réformer » proposé pour une cuve vide, destination du stock, rattachement des locaux, bloqueurs, 409 repris avec le nouvel aperçu) et « Retirer… » dans le menu de Ma ferme › Bâtiments ; mocks MSW.
  - **Écart** : « Stock non localisé » ne se retire jamais, même vide. Sinon le repli retrouvé par son rôle (`fallbackPlace`) serait un lieu retiré.
  - **Écart** : un local ne se retire avec son bâtiment que s'il est vide ; sinon on le rattache ailleurs ou on le retire à part.
  - **Reste** : l'action « Retirer » du panneau de la carte arrive avec ce panneau (BA6).
  - Tests : `places-retire.integration.test.ts` (5 tests : B7 aperçu et retrait, lecture avant et après la date, stock transféré, local rattaché ; cuve pleine réformée refusée sans rien changer ; aperçu périmé ; les quatre bloqueurs) ; suites voisines vertes (56 tests) ; test web du parcours de retrait avec 409 ; suite web 362/362.
- **BA6** (16/12) :
  - carte : bouton « Nouveau bâtiment » (responsable) ; la couche des lieux devient cliquable (`ParcelMap.onPlaceSelect`, le bâtiment prend le clic sur la parcelle qu'il recouvre) ; `PlacePanel` (nature, bâtiment parent, hauteur, contenants, stock et locaux à la date, Renommer, Modifier, Retirer…) ; la recherche propose aussi les lieux (« Chai (bâtiment) ») ;
  - stocks : « Nouveau lieu de stockage » ouvre la création sur la nature « Lieu de stockage ».
  - **Écart** (déjà noté au plan, F11) : il n'y a pas d'écran d'entrée en stock auquel brancher le choix d'un lieu.
  - Tests : panneau de carte et recherche, création depuis les stocks (`places.test.tsx`, 9 tests) ; suite web 364/364, typecheck et lint propres (1 avertissement préexistant).
- **BA7** (16/12) :
  - fiches support : nouvelle FY-73 « Bâtiments et lieux de stockage » (parcellaire) et son index ; FY-32 (création du bâtiment depuis le chai, section « Déplacer un contenant », ligne de problème remplacée), FY-12 (hauteur, cuve à replacer), FY-06 (bâtiment qui manque après la reprise) ; `check-doc-support.mjs` : 51 fiches, 0 erreur (liste des noms bannis absente du poste) ;
  - `docs/architecture.md` : tables `places`, `place_versions` et `container_versions`, routes, événements, nouvelle section 4.5 « Lieux » ;
  - `PlaceMap` s'ouvre sur le siège de la ferme, au zoom 17, quand il n'y a encore aucun lieu (nécessaire au parcours B1 sur une ferme neuve) ;
  - e2e `places.spec.ts` (ferme neuve, chai vide, bâtiment dessiné, cuve, Ma ferme) ;
  - recette `claudedocs/recette_batiments.md` (B1 à B10 sur dev).
  - Contrôle : e2e sur une base neuve migrée (`fourmy_e2e_230`, supprimée ensuite) : 26/26 après correction du spec (le siège existe dès la création de la ferme) ; turbo complet : 81 tâches sur 82. Le seul échec, `@fourmy/db` › `fixtures.integration`, vient de la base locale (la ferme pilote y a 116 parcelles au lieu de 9) et ne touche pas aux lieux.
