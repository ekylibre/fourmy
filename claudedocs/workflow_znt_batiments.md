# ZNT bâtiments et zone travaillée réduite : plan de réalisation

*Plan du 16/12/2026, d'après [`besoins_znt_batiments.md`](besoins_znt_batiments.md) (F1 à F20, N1 à N7, Z1 à Z11) et [`conception_znt_batiments.md`](conception_znt_batiments.md) (D1 à D8). Issue [#222](https://github.com/ekylibre/fourmy/issues/222). Exécution lot par lot avec `/sc:implement`.*

Les questions de la conception (§ 14) sont prises avec leur défaut, faute d'objection :
- ZNT bâtiments au niveau `warning`, enregistrable sans motif (D1) ;
- la vue `phyto_register` prend la surface travaillée, interventions passées comprises (D7) ;
- un ticket séparé dans `zero-mobile` pour l'écran mobile (D8).

Les questions ouvertes 1 à 8 des besoins sont prises avec leur défaut (conception § 4.3 et § 5).

## 1. Règles communes

- **Une seule branche** `feat/znt-222`, partie de `main` à jour (qui contient #230, PR #235). Un commit par lot. On pousse et on ouvre la PR à la fin, après accord. Les commits se terminent par `Refs #222` et la ligne `Co-Authored-By`.
- **Avant le push** :

  ```
  NODE_OPTIONS=--no-experimental-webstorage DATABASE_URL=postgres://fourmy:fourmy@localhost:5434/fourmy FOURMY_LEXICON_PACKAGES_URL=off FOURMY_AGRIFOOD_URL=off corepack pnpm turbo run typecheck lint test --continue
  ```

  - Recompiler les paquets (`pnpm -r --filter './packages/*' build`) avant le typecheck d'une application, et `@fourmy/mocks` après un changement de contrat.
  - L'e2e Playwright se lance sur une base neuve migrée.
  - Pas de prettier.
  - L'échec connu `@fourmy/db › fixtures.integration` (116 parcelles locales au lieu de 9) n'est pas lié.
- **Migrations** :

  | Migration | Contenu | Lot |
  |---|---|---|
  | 0105 | `znt_receptors` : tables `znt_receptors`, `znt_receptor_overrides`, `znt_syncs`, RLS, droits, `fourmy_znt_due()` ajoutée à la liste du worker (0098) | ZB1 |
  | 0106 | `znt_settings` : `farm_settings.znt`, `equipments.spraying`, `place_versions.usage` | ZB2 |
  | 0107 | `phyto_register_worked_area` : vue `phyto_register` sur la surface travaillée | ZB3 |

  Si un lot a besoin d'une migration de plus, il prend le numéro libre suivant et met ce tableau à jour.
- **Données de test** :
  - fermes synthétiques ;
  - réponses WFS IGN simulées (fixtures JSON pour `batiment` et `zone_d_activite_ou_d_interet`) ;
  - produits de test avec et sans H350 ;
  - aucune donnée d'exploitant réelle.
- **Réglementation** : avant ZB2, relire l'arrêté consolidé sur Légifrance et corriger `ZNT_RULES_VERSION` et les distances si le texte a changé depuis 2023.
- **Chaque lot met à jour la section « Réalisé » de ce plan.**

## 2. Enchaînement

```mermaid
flowchart LR
  ZB1[ZB1 Récepteurs IGN + saisies] --> ZB2[ZB2 Règles, contrôle, réglages]
  ZB2 --> ZB3[ZB3 Bandes, réduction, registre]
  ZB2 --> ZB4[ZB4 Web : réglages, matériels, usages, carte]
  ZB3 --> ZB5[ZB5 Web : fiche d'intervention, prévues]
  ZB4 --> ZB5
  ZB3 --> ZB6[ZB6 Assistant, mobile API, doc, e2e, recette]
  ZB5 --> ZB6
```

- **Après ZB2**, deux chemins avancent : l'API des bandes et de la réduction (ZB3) et les écrans de réglage (ZB4). Ils touchent des fichiers différents (`repos/phyto.ts` et `features/farm`, `features/equipments`, `features/places`).
- **Chemin critique** : ZB1 → ZB2 → ZB3 → ZB5 → ZB6.
- **Jalon** : dès ZB2, le contrôle phyto signale une habitation trop proche partout où une pulvérisation se saisit, y compris par l'assistant et le mobile (Z1, Z9 sans réduction).

## 3. Lots

### ZB1 — Récepteurs : IGN, saisies, corrections (taille L)

- **`packages/geo-ign`** :
  - `parseBuildings` garde `usage_1`, `usage_2` et `etat_de_l_objet`, sans changer les sorties des appelants actuels (`places`, `plan3d`, `landscape3d`) ;
  - nouveau `fetchActivityZones(bounds)` (`BDTOPO_V3:zone_d_activite_ou_d_interet`) ;
  - `receptorCategory(usage, nature)` donne la catégorie (conception § 4.4) ;
  - figer la liste des natures « vulnérables » en interrogeant le WFS sur l'emprise de la ferme pilote, sans écrire de donnée de la ferme dans le dépôt.
- **Migration 0105** (conception § 4.1).
- **`apps/api/src/repos/znt.ts`** :
  - `syncFarmReceptors(farmId)` : emprise des parcelles élargie de 60 m, DELETE puis INSERT des objets IGN, `znt_syncs`, erreur gardée sans perdre l'ancien cache ;
  - `farmReceptors(bbox)` : IGN avec corrections appliquées, plus les saisies, plus les lieux de la ferme avec usage ; un bâtiment IGN recouvert à plus de 50 % par un lieu est remplacé (D4) ;
  - saisies et corrections, avec audit.
- **Worker** : tâche « bâtiments » sur `fourmy_znt_due()`, à côté de la tâche « eau ».
- **Routes** (`routes/phyto.ts`) : `GET /phyto/znt/receptors`, `POST /phyto/znt/sync`, `POST`/`DELETE /phyto/znt/receptors`, `PUT /phyto/znt/overrides/:ignId`. Les écritures vont dans `CLOSED_ROUTES`.
- **Contrats** : `zntReceptor`, `zntReceptorWrite`, `zntOverrideWrite`.
- **Tests** : `geo-ign` (catégories, états écartés) ; intégration `znt-receptors` (synchro simulée, correction conservée après rechargement, remplacement par un lieu, droits).

### ZB2 — Règles, contrôle, réglages (taille L)

- **Domaine** (`packages/domain/src/znt-rules.ts`) :
  - `receptorZnt`, `isHighCrop`, `isCmr1(hazardCodes)`, `ZNT_RULES_VERSION` (conception § 5.1 et § 5.2) ;
  - dans `phyto-rules.ts` : `ParcelContext.receptors` et `receptorsLoaded`, `TreatmentCheck.receptorZnt`, indicateur `znt_buildings` (§ 5.3) ;
  - code ajouté à `ComplianceCode` et au contrat.
- **Migration 0106** (conception § 4.2).
- **API** :
  - `parcelContext` calcule le plus proche de chaque catégorie (KNN, puis `ST_Distance` en géographie) ;
  - `checkCompliance` charge les codes H du produit, le réglage `znt` de la ferme et le pulvérisateur (intrant, sinon outil reconnu par `isSprayer`) ;
  - `GET`/`PUT /settings/znt` (sur le modèle de `/settings/spraying`, avec audit) ;
  - `PUT /equipments/:id/spraying` (sur le modèle de `/equipments/:id/cellar`) ;
  - `usage` dans les versions de lieu (`writePlaceVersionTx`, contrats `placeVersion` et `placeVersionWrite`).
- **Tests** :
  - domaine : toutes les branches de `receptorZnt` (5, 10 et 20 m, autorisation, perturbateur endocrinien, charte avec 66 % et 90 %, sans charte, lieu vulnérable, `extraM`), `isHighCrop`, indicateur (non tenue, tenue, non chargé) ;
  - intégration : contrôle à `POST /phyto/check`, à la planification, à la réalisation, à `dryRunChecks` et au `push` mobile ; une intervention réalisée avec `znt_buildings` en `warning` s'enregistre sans motif sur le web (D1) ;
  - non-régression : les tests phyto existants restent verts sans modification.

### ZB3 — Bandes, réduction, registre (taille M)

- **`interventionWater`** et `bufferAround` : bande bâtiments (union des `ST_Buffer` par catégorie) et récepteurs concernés ; contrat `InterventionWaterMap.buildings` ; `POST /phyto/water/buffer` accepte `receptorZnt`.
- **`POST /phyto/znt/reduce`** (conception § 6.2) : différence en géographie, morceaux de moins de 1 m² retirés, `zone = null` si rien n'est retiré.
- **Marque `attrs.zntReduction`** : conservée par `writeBody` et relue avec la cible.
- **Migration 0107** : vue `phyto_register` sur la surface travaillée (D7). Comparer avant et après sur la base 5434 : seules les interventions qui ont une zone de travail changent.
- **Tests** d'intégration :
  - `reduce` avec l'eau seule, un bâtiment seul, les deux (Z8), rien à retirer ;
  - zone réduite enregistrée, puis surface travaillée, dose par ha du contrôle, quantité sortie du stock, IFT et ligne du registre (Z7) ;
  - registre d'une intervention sans zone inchangé.

### ZB4 — Web : réglages, matériels, usages, carte (taille M)

- **Réglages › Pulvérisation** : panneau `ZntSettingsPanel` (charte, distances, produits, cultures hautes), à côté de `SprayingSettingsPanel`.
- **Matériels** : champ « Réduction de dérive » sur la fiche d'un pulvérisateur (`isSprayer`).
- **Bâtiments** (#230) : champ **Usage** dans `PlaceCreateModal` et `PlaceEditModal`, colonne dans `PlacesTab`, ligne dans `PlacePanel`.
- **Carte des bâtiments sensibles** (`ZntReceptorsMap`) :
  - couleurs par catégorie ;
  - clic → reclasser ou ignorer ;
  - ajout d'un lieu vulnérable par point ou contour (`CartoEditor`) ;
  - bouton « Recharger depuis l'IGN », avec la date de la dernière synchro et sa dernière erreur.
- **Mocks MSW** des nouvelles routes.
- **Tests web** : réglage enregistré, usage d'un lieu, réduction de dérive, reclassement.

### ZB5 — Web : fiche d'intervention et interventions prévues (taille M)

- **Carte** : `ParcelMap` et `ParcelPicker` gagnent la bande bâtiments (orange) et les récepteurs concernés, avec une légende (F12).
- **`CompliancePanel`** : sous `znt_buildings` ou `znt`, bouton **Réduire la zone travaillée**, qui ouvre un aperçu par parcelle (surface avant, après, écart) puis propose **Appliquer** ou **Garder la parcelle entière** (F14 à F16).
- **`InterventionForm`** :
  - appliquer écrit `workingZone`, `workedAreaM2` et `zntReduction` sur les cibles ;
  - une retouche à la main efface la marque et retire le badge « réduite (ZNT) » (F17) ;
  - un changement de produit ou de pulvérisateur relance la proposition sans écraser une zone dessinée à la main.
- **Interventions prévues** : même panneau dans le formulaire de planification (F18).
- **Tests web** : bouton visible seulement si une ZNT est en cause, aperçu, application, badge retiré à la retouche, refus qui garde l'alerte.

### ZB6 — Assistant, mobile, documentation, e2e, recette (taille S)

- **Assistant** : `proposals` accepte `reduceZnt` ; à l'acceptation, le serveur applique la réduction avant `planInTx` ou `completeInTx` ; l'outil MCP `proposer_intervention` le documente (F19).
- **Mobile** : vérifier que le `push` stocke `znt_buildings` et que le `pull` le renvoie ; ouvrir le ticket `zero-mobile` (écran, bande, réduction) après accord.
- **Documentation** :
  - nouvelle fiche `doc/support/phyto/FY-74-znt-riverains-et-batiments.md` (dossier à vérifier), avec le rappel N7 ;
  - mises à jour de FY-22 (traitement phyto), FY-50 (registre, surface travaillée), FY-73 (usage d'un bâtiment) et FY-44 (réduction de dérive) ;
  - `docs/phyto.md` (section ZNT bâtiments) et `docs/architecture.md` (tables, routes, worker) ;
  - `node scripts/check-doc-support.mjs`.
- **E2E** : `e2e/znt.spec.ts` sur une ferme neuve (une habitation saisie à la main à 7 m d'une vigne, une pulvérisation, l'alerte, la réduction acceptée, la surface du registre).
- **Recette** : `claudedocs/recette_znt_batiments.md`, de Z1 à Z11, pour la ferme viticole de test sur dev, à jouer avec les recettes de #221 et #230.
- `claudedocs/points_ouverts.md` : point 166 marqué traité.

## 4. Points de contrôle

| Après | Vérifier |
|---|---|
| ZB1 | Synchro réelle sur la ferme pilote (base locale) : nombre de bâtiments par catégorie plausible, temps de synchro, liste des natures vulnérables relevée. Lieux de la ferme bien substitués. |
| ZB2 | Jalon : Z1, Z2, Z3 et Z5 vérifiés par l'API. Tests phyto existants verts sans modification. Contrôle d'une intervention de 20 parcelles en moins d'une seconde (N1). |
| ZB3 | Z7 et Z8 par l'API. Comparaison du registre avant et après 0107. |
| ZB4 | Tests web verts, lint propre sauf l'avertissement déjà présent sur main. |
| ZB5 | Z7 fait à la main dans le navigateur, sur la base locale. |
| ZB6 | Turbo complet, e2e sur base neuve, vérification des fiches. Puis push et PR (après accord). |

## 5. Risques

| Risque | Lot | Parade |
|---|---|---|
| Changer `parseBuildings` casse `places`, `plan3d` ou `landscape3d`. | ZB1 | Champs ajoutés seulement ; suites de ces trois modules relancées. |
| Natures IGN des lieux vulnérables mal connues. | ZB1 | Relevé sur le WFS réel avant de figer la liste ; saisie à la main en secours. |
| Texte réglementaire changé depuis 2023. | ZB2 | Lecture de Légifrance avant ZB2 ; règles dans une seule fonction. |
| Le contrôle devient lent (codes H, réglage, pulvérisateur chargés par produit). | ZB2 | Charger réglage et codes H une fois par appel ; mesure N1. |
| `warning` mal placé change le niveau global d'interventions existantes. | ZB2 | Recalcul à la lecture seulement ; pas de réécriture en masse de `interventions.compliance`. |
| Zone réduite en miettes ou invalide (`ST_MakeValid`). | ZB3 | Morceaux de moins de 1 m² retirés, `ST_MakeValid`, test avec une bande qui coupe la parcelle. |
| Surface du registre changée sur le passé. | ZB3 | Comparaison avant et après ; mention dans la PR. |
| `InterventionForm` déjà gros et fragile. | ZB5 | Logique de réduction dans un hook à part (`useZntReduction`), testé seul. |

## 6. Réalisé

- **ZB1 et ZB2** (16/12), dans un même commit : `repos/znt.ts` porte à la fois les récepteurs et le contexte du contrôle.
  - **Synchro IGN par îlots de parcelles**, au lieu d'une seule emprise. Les îlots sont formés par `ST_ClusterDBSCAN`, à 500 m, chacun élargi de 60 m. Sur la ferme pilote viticole locale, l'emprise unique donnait 10 198 objets en 252 s, avec les bâtiments tronqués au plafond de 10 000. Par îlots : 1 323 objets en 2,9 s (391 habitations, 4 lieux vulnérables).
  - **Lieux vulnérables** : zones d'activité de `categorie` « Santé », ou « Science et enseignement » hors enseignement supérieur et recherche. Le relevé du WFS donne écoles, collèges, lycées, maisons de retraite, hôpitaux, IME et ESAT.
  - **Texte appliqué** : arrêté du 4 mai 2017 modifié (27/12/2019, 25/01/2022, 14/02/2023), d'après une recherche du 16/12, à confirmer sur Légifrance. Le biocontrôle (`phyto_products.biocontrol`) est exempté de la distance riverains ; les lieux vulnérables gardent leur distance.
  - **Écart D1/F13** : « bâtiments non chargés » est au niveau `info`, et non `warning`. Sinon, tous les traitements d'une ferme pas encore synchronisée passaient à l'orange, et un test phyto existant changeait.
  - **Message « bâtiment le plus proche »** : il ne cite que les catégories qui ont une distance à tenir.
  - **API ouverte** : `GET /phyto/znt/receptors` et `/settings/znt` sont fermées. Les corrections d'un objet IGN sont journalisées sous l'identifiant de la ferme (`audit_log.entity_id` est un uuid), avec l'identifiant IGN dans le détail. `created_by` et `updated_by` sont en texte.
  - **Ajouts** : `DELETE /phyto/znt/overrides/:ignId` (revenir au classement IGN) ; `?all=1` pour voir les bâtiments « autres » à reclasser.
  - **D4** : tout bâtiment de la ferme recouvrant à plus de 50 % un bâtiment IGN le remplace, quel que soit son usage (« stockage » = pas de ZNT).
  - **Pulvérisateur** : celui du produit, sinon les matériels de l'intervention reconnus par `isSprayer`. La réduction retenue est la plus faible des pulvérisateurs en cause.
  - **Tests** :
    - `geo-ign` : 39 ;
    - domaine `znt-rules` : 18 ;
    - intégration `znt-receptors` (4) et `znt-check` (6) ;
    - suites existantes phyto, interventions, prévues, propositions, synchro, vigne, fertilisation, lieux et matériels : 99, sans modification.
  - **N1** : contrôle de 20 parcelles en 224 ms.
- **ZB3** (16/12) :
  - **Routes** : `POST /phyto/znt/reduce` (calcul seul). `POST /phyto/water/buffer` prend `receptorZnt` et renvoie `buildings` (bande et bâtiments en cause) ; `zntM` y devient facultatif. `GET /interventions/:id/water` renvoie aussi `buildings`.
  - **Marque `zntReduction`** sur la cible : gardée seulement avec une zone de travail.
  - **Tolérance de mesure de 0,5 m** (`ZNT_TOLERANCE_M`) dans le contrôle et pour lister les bâtiments en cause. La réduction coupe 0,2 m au-delà de la ZNT. Sans cela, `ST_Buffer` (polygone à segments) laissait la zone réduite à quelques centimètres de la limite, et le contrôle redevenait orange.
  - **Ce qui est retiré** : bande d'eau hors fossés, bandes des bâtiments, miettes de moins de 1 m². `zone` est null quand rien n'est retiré.
  - **Registre (0107)** : surface travaillée enregistrée, sinon la parcelle, comme le registre officiel (`registers.ts`). La surface de la zone de travail n'est pas prise, contrairement au premier jet : sur la base locale, des traces anciennes débordent de la parcelle (10 334 m² pour une parcelle de 2 806 m²).
  - **Avant/après sur la base locale** : 2 819 lignes ; 19 changent, toutes à la baisse (traitements partiels), sur 3 fermes.
  - **API ouverte** : `znt_buildings`, `receptorZnt`, `zntReduction` et `buildings` ajoutés aux schémas de réponse (`responses/interventions.ts`). Le test de conformité des réponses l'a exigé.
  - **Tests** : `znt-check` passe à 7 tests (réduction bâtiment, puis eau et bâtiment, enregistrement, contrôle vert, registre, cartes). Toute l'API : 128 fichiers, 750 tests.
- **ZB4** (16/12) :
  - **Préférences › Pulvérisation** : `ZntSettingsPanel` (charte avec département et date, habitations de la ferme, distances vulnérables, élevage et autres, distances par produit choisies parmi les articles de la ferme, cultures hautes par activité) et `ZntReceptorsPanel` (carte `ZntReceptorsMap`, légende avec effectifs, autres bâtiments masqués par défaut, reclasser, ignorer, revenir au classement IGN, ajouter un lieu par point ou contour, rechargement IGN avec date et dernière erreur).
  - **Écart** : la carte des bâtiments sensibles est dans les Préférences, sous le réglage, et non sur une page à part. C'est là que l'exploitant règle la ZNT.
  - **Fiche matériel** : `SprayingPanel` (aucune, 66, 75 ou 90 %), montré pour un pulvérisateur (`isSprayer` sur la nature) ou un matériel déjà réglé.
  - **Bâtiments** : champ « Usage » à la création et à la modification, colonne dans Ma ferme › Bâtiments, mention dans le panneau du bâtiment.
  - **Mocks MSW** des nouvelles routes.
  - **Tests web** : `znt-settings` (4 tests). Toute la suite web : 78 fichiers, 368 tests.
- **ZB5** (16/12) :
  - **Panneau `ZntReducePanel`** sous la synthèse du contrôle, en saisie comme en planification (même formulaire). Il apparaît seulement si `znt_buildings` ou `znt` est en `warning` ou `danger`. Il montre un aperçu par parcelle (avant, après, retiré), puis propose « Appliquer » ou « Garder la parcelle entière ».
  - **Écart** : le bouton est dans ce panneau, et non sous chaque indicateur de `CompliancePanel`. La réduction porte sur toute l'intervention : eau et bâtiments ensemble, la ZNT la plus exigeante des produits.
  - **Marque `zntReduction`** sur la cible, envoyée avec la zone. Un nouveau dessin sur la carte remplace la zone sans la marque (F17). Si un changement de produit demande plus de distance, le contrôle redevient orange : on réduit à nouveau, à partir de la zone en place.
  - **Contrôle en direct** : il envoie désormais les matériels en mode libre (`tools`), donc la réduction de dérive du pulvérisateur compte dès la saisie.
  - **Cartes** : bande bâtiments orange et bâtiments en cause sur la carte du formulaire (`ParcelPicker`) et sur la fiche d'une intervention (`ParcelMap`), avec une ligne de légende. Badge « réduite (ZNT) » dans les parcelles choisies et dans les cibles de la fiche.
  - **Tests web** : `znt-form` (3 tests : pas de bouton si la ZNT est respectée ; aperçu, application et corps envoyé ; refus). Toute la suite web : 79 fichiers, 371 tests.
- **ZB6** (16/12) :
  - **Assistant** : `POST /proposals` accepte `reduceZnt` (outil MCP `proposer_intervention` : `reduire_znt`).
  - **Écart** : la réduction s'applique au dépôt de la proposition, et non à l'acceptation. L'exploitant voit la zone réduite, et le badge « réduite (ZNT) », dans le formulaire qu'il ouvre pour accepter ; le contrôle à blanc porte déjà sur la zone réduite.
  - **Mobile** : le `push` enregistre l'alerte `znt_buildings` dans le contrôle (test d'intégration). Le `pull` ne renvoie aucun contrôle phyto au mobile : l'écran (alerte, bande, réduction) relève du ticket `zero-mobile`, à ouvrir après accord.
  - **Documentation** :
    - nouvelle fiche **FY-56** dans `doc/support/reglementaire`, et non FY-74 : le sujet est réglementaire, à côté du registre (FY-50) ;
    - renvois depuis FY-22, FY-44, FY-50 et FY-73 ;
    - `docs/phyto.md` (section ZNT riverains et bâtiments) et `docs/architecture.md` (tables, routes) ;
    - `check-doc-support` passe avec la liste des noms bannis : 52 fiches, 0 erreur.
  - **E2E** : `e2e/znt.spec.ts` sur une ferme neuve, avec une habitation saisie par SQL comme lieu manuel, pour ne pas dépendre de l'IGN en CI. Le parcours : alerte, réduction appliquée, contrôle vert, enregistrement, surface du registre.
  - **Point de contrôle ZB5** (Z7 à la main dans le navigateur) : couvert par cet e2e sur la base locale neuve, pas par une session manuelle.
  - **Vérification finale** :
    - e2e web complet sur une base locale neuve (`fourmy_e2e_znt`, 107 migrations) : 27 réussis, 24 ignorés (captures à la demande) ;
    - turbo complet : 81 tâches sur 82. Seul échec : `@fourmy/db › fixtures.integration` sur la base de travail (116 parcelles au lieu de 9, connu) ; sur la base neuve il passe, registre phyto compris (4 tests sur 4) ;
    - API : 752 tests (7 ignorés) ; web : 371 ; domaine : 598.
  - **Recette** : `claudedocs/recette_znt_batiments.md` (Z1 à Z12, Z12 pour les droits). Point 166 de `points_ouverts.md` marqué traité.
