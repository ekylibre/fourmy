# Vigne et chai — plan de réalisation

*Plan du 05/12/2026, d'après [`besoins_vigne.md`](besoins_vigne.md) et [`conception_vigne.md`](conception_vigne.md). Exécution lot par lot avec `/sc:implement`.*

## 1. Règles communes

- **Une branche et une PR par lot**, partie de `main` : `feat/vine-vi<n>-…`. On ne pousse et on n'ouvre de PR qu'après accord. Si le message de commit a une ligne `Public:`, elle tient sur une ligne.
- **Avant chaque push** :

  ```
  NODE_OPTIONS=--no-experimental-webstorage DATABASE_URL=postgres://fourmy:fourmy@localhost:5434/fourmy FOURMY_LEXICON_PACKAGES_URL=off corepack pnpm turbo run typecheck lint test --continue
  ```

  On y ajoute l'e2e Playwright pour les lots qui touchent l'interface. Pas de prettier.
- **Numéros de migration définitifs**. Ils remplacent ceux de la conception :

| Migration | Contenu | Lot |
|---|---|---|
| 0090 | `vine_plantings`, `vine_planting_versions`, `cadastral_parcels_cache` | VI1 |
| 0091 | Format d'import `cvi` (contraintes de `import_files` et `import_runs`) | VI2 |
| 0092 | `activities.season_start`, `farm_settings.vine`, fonction `fourmy_ensure_vine_productions` | VI3 |
| 0093 | `interventions.options` | VI7 |
| 0094 | `articles.kind` (`must`, `spirit`, `byproduct`), `stock_movements.pure_alcohol_l`, `mass_kg` et `measure`, cause `loss` | VI8 |
| 0095 | Contenants (`kind`, `material`, `attrs`, `code`, `retired_on`), `equipments.cellar` | VI8 |
| 0096 | `cellar_analyses`, `interventions.reception` | VI9 |

  Si un lot a besoin d'une migration en plus, il prend le numéro libre suivant et met ce tableau à jour.
- **Données pilotes** (NF-1) :
  - Les fichiers réels restent dans `~/projects/ekylibre/donnees-fabien/`. Les tests du dépôt n'utilisent que les fixtures synthétiques de VI2.
  - Le fichier `~/projects/ekylibre/donnees-fabien/identifiants.txt` (hors du dépôt) liste les identifiants à ne jamais publier : CVI, PACAGE, SIRET, raison sociale, courriel, lieux-dits et références cadastrales. Avant chaque push, on vérifie qu'aucun n'est entré dans le dépôt :

    ```
    git diff --name-only main | xargs -r grep -I -n -F -f ~/projects/ekylibre/donnees-fabien/identifiants.txt
    ```

    La commande ne doit rien trouver. Elle ne regarde que les fichiers modifiés par la branche : des lieux-dits courants (« Bellevue ») figurent déjà dans des noms de communes des référentiels.
  - L'essai sur les données réelles se fait en local (`FOURMY_PILOT_DATA`), puis sur la ferme de dev. Jamais en production sans l'accord de Fabien.
- **Chaque lot met à jour la section « Réalisé » de ce plan.** La documentation utilisateur (`docs/vigne.md`, `docs/chai.md`) est commencée en VI6 et VI10, et terminée en VI14.

## 2. Enchaînement

```mermaid
flowchart LR
  VI1[VI1 Socle plantations] --> VI2[VI2 Lecteur CVI, cadastre]
  VI1 --> VI3[VI3 TelePAC vigne, saison]
  VI2 --> VI4[VI4 Rapprochement, application]
  VI3 --> VI4
  VI4 --> VI5[VI5 Étape Vigne de l'assistant]
  VI4 --> VI6[VI6 Fiche parcelle, carte, réglages]
  VI1 --> VI7[VI7 Interventions au vignoble]
  VI1 --> VI8[VI8 Contenants, alcool pur]
  VI7 --> VI9[VI9 Réception de vendange]
  VI8 --> VI9
  VI6 --> VI9
  VI9 --> VI10[VI10 Vinification]
  VI10 --> VI11[VI11 Distillation, eaux-de-vie]
  VI7 --> VI12[VI12 Conformité Cognac]
  VI11 --> VI12
  VI11 --> VI13[VI13 Mobile, MCP]
  VI5 --> VI14[VI14 Recette pilote, documentation]
  VI12 --> VI14
  VI13 --> VI14
```

- Après VI1, trois chemins peuvent avancer en parallèle : l'import (VI2 à VI6), les interventions au vignoble (VI7) et les contenants (VI8).
- Le chai (VI9 à VI11) est un chemin séquentiel : chaque lot s'appuie sur les lots et les mouvements du précédent.
- **Avant VI9**, il faut le taux kg/hl habituel de la ferme ; à défaut, on garde 130 kg/hl, réglable. **Avant VI11**, il faut l'avis de Fabien sur le compte d'âge, le nombre de fûts et les alambics (Q2). Aucun des deux ne bloque le code, car tout est réglable, mais la recette en dépend.

## 3. Lots

### VI1 — Socle plantations (taille M)

**But** : le modèle des plantations et ses calculs, sans import ni écran.

- **Migration 0090** :
  - `vine_plantings` et `vine_planting_versions` : RLS `farm_isolation`, GRANT `fourmy_app`, EXCLUDE sur `valid`, UNIQUE (`farm_id`, `cadastral_ref`, `order_no`), CHECK ;
  - `cadastral_parcels_cache` : sans RLS, SELECT pour `fourmy_app`, écriture par la fonction `SECURITY DEFINER` `fourmy_cache_cadastral_parcel`.
  - Schéma Drizzle mis à jour pour le typage.
- **Contrats** `packages/contracts/src/vine.ts` : plantation, version, résumé de parcelle, règle d'entrée en production.
- **Domaine** :
  - `packages/domain/src/vine/cvi.ts` : `normalizeCadastralRef`, `parsePlantingYear`, `parseFrenchDecimal`, `cviDiff` ;
  - `packages/domain/src/vine/planting.ts` : densité, pieds théoriques, `firstProductionCampaign`, `isProductive`, `parcelSummary`.
- **Référentiel** `certification-refs/src/appellations/` :
  - le type des règles ;
  - `cognac-2022.ts`, avec pour l'instant la seule règle d'entrée en production (CG-5). Les autres arrivent en VI7 et VI12.
- **Dépôt** `apps/api/src/repos/vine-plantings.ts` : lecture à une date, nouvelle version (correction, déplacement, arrachage).
- **Résumé de parcelle** calculé dans le domaine (`parcelSummary`).
- **Tests** :
  - domaine : références avec section sur 1 ou 2 lettres et préfixe, `9999`, plantation avant ou après le 31 juillet, override ;
  - intégration : RLS, versions sans chevauchement, déplacement d'une plantation.

### VI2 — Lecteur CVI et cadastre par référence (taille M)

**But** : lire un CVI et retrouver la forme de ses parcelles cadastrales.

- **Lecteur** `packages/importers/src/cvi.ts` :
  - lecture par noms de colonnes ; BOM et CRLF tolérés ;
  - avertissements par ligne ;
  - `IMPORT_FORMATS` gagne `cvi`, `detect.ts` le reconnaît ;
  - `ImportBundle.vinePlantings` ;
  - `farm` donne le CVI et le SIRET.
- **IGN** : `packages/geo-ign/src/apicarto.ts` gagne `fetchCadastralParcelByRef({insee, prefix, section, number})`, avec `com_abs` si le préfixe n'est pas `000`.
- **Cache** `apps/api/src/repos/cadastre-cache.ts` : lecture et écriture, validité de 180 jours, cache négatif de 7 jours, 5 appels en parallèle au plus.
- **Fixtures synthétiques** : le script `scripts/gen-vine-fixtures.ts` produit `packages/importers/test/fixtures/cvi-synthetique.csv` et le mock d'API Carto correspondant (`packages/mocks`). Communes, lieux-dits et géométries sont inventés, dans un carré de Lambert 93 hors de toute zone réelle. Tous les cas de `conception_vigne.md` §9 sont couverts.
- **Tests** : le lecteur sur la fixture (nombre de lignes, normalisation, avertissements) ; `fetchCadastralParcelByRef` contre le mock ; le cache (positif, négatif, expiration).

### VI3 — TelePAC en vigne et saison viticole (taille M)

**But** : une PAC avec de la vigne donne des productions viticoles, aux bonnes dates.

- **`telepac.ts`** lit `precision` et `inter-rang`.
- **`import-reconcile.ts`** :
  - la famille et la nature viennent de `lexicon_productions.family` (`vine_farming` → `vine`) ;
  - une table de secours des codes PAC de vigne vers `vine_farming` (Q7 : liste à vérifier dans la nomenclature 2026, avec sa source citée dans le code) ;
  - la précision et l'inter-rang vont dans `productions.attrs`.
- **Migration 0092** :
  - `activities.season_start`, avec `11-01` par défaut pour `vine_farming` et `wine_making` (y compris les activités existantes) ;
  - `farm_settings.vine` ;
  - `fourmy_ensure_vine_productions(farm, year)` : reconduction des productions viticoles avec `started_on` et `stopped_on` tirés de `season_start` et `cycle = perennial`.
- **Appels** de la reconduction : à la création d'une campagne (`farms.ts`, `crop-plans.ts`, `import-apply.ts`, `parcel-sheet.ts`) et après un import.
- **Rapports par campagne** : relire ceux qui prennent la campagne civile (temps de travaux `people-work.ts`, registre phyto `phyto.ts`, `itinerary.ts`, interventions `interventions.ts:336`), et noter pour chacun s'il prend la production datée ou s'il faut l'adapter. Les corrections sont faites dans ce lot quand elles sont simples, sinon une issue est ouverte.
- **Tests** :
  - une PAC synthétique avec du `VRC` et du `BTH` donne une production vigne et une grande culture ;
  - au 15 décembre N-1, `fourmy_production_at` renvoie la production viticole de la campagne N ;
  - le réimport de la PAC de l'année suivante ne crée ni parcelle ni doublon ;
  - pas de régression des imports existants (DAPLOS, Geofolia, TelePAC grandes cultures).

### VI4 — Rapprochement CVI × PAC × cadastre et application (taille L)

**But** : de l'aperçu à l'écriture en base, par l'API, sans écran.

- **Domaine** `packages/domain/src/vine/reconcile.ts` (avec turf) :
  - rattachement sûr, ambigu ou orphelin ;
  - parcelles PAC sans plantation ;
  - les trois surfaces et leurs écarts ;
  - noms proposés ;
  - seuils en paramètres.
- **Dépôt** `apps/api/src/repos/vine-import.ts` :
  - `prepareVineImport`, branché sur la session d'import : l'aperçu gagne la section `vine` ;
  - `PUT /imports/:id/vine-choices` ;
  - `applyVineImport` en une transaction : parcelles orphelines, `parcel_references` cadastre, plantations et versions, diff R-CVI-6, activités par groupe de produit, productions, audit et outbox.
- **Ordre d'application** : Geofolia, DAPLOS, CVI avec TelePAC, puis les interventions.
- **Contrôles** R-CVI-2 (identité) et R-CVI-5 (cohérence) dans l'aperçu.
- **Tests** :
  - domaine : chaque cas de rattachement, sur des géométries synthétiques ;
  - intégration : import complet de la fixture, puis réimport d'une fixture « N+1 » (une plantation ajoutée, une disparue, une surgreffée) qui ne fait que des mises à jour, et une plantation disparue arrachée seulement après confirmation.

### VI5 — Étape « Vigne » de l'assistant et Imports → CVI (taille L)

**But** : US-V1 et US-V8 dans l'interface.

- **`OnboardingLayout.tsx`** : l'étape `vine` s'ajoute à `STEPS`, visible selon l'état. La frise se recalcule.
- **`features/onboarding/VineStep.tsx`** :
  - carte des rattachements, liste des plantations ;
  - résolution des ambiguës et des orphelines ;
  - regrouper et séparer (outils de découpe et de fusion de `carto`) ;
  - activités proposées ;
  - un bloc Chai facultatif qui renvoie vers VI8 (« plus tard » tant que VI8 n'est pas livré).
- **Imports → CVI** : le même composant, pour un réimport.
- `farm_settings.onboarding` garde les choix de l'étape, pour la reprise.
- **Tests** : web (MSW) pour l'étape visible ou non selon le bundle et la résolution d'une ambiguë ; e2e Playwright pour l'assistant de bout en bout sur la fixture synthétique.
- **Point de contrôle sur les données pilotes**, en local, à noter dans « Réalisé » sans aucun identifiant : nombre de plantations, surfaces, rattachements sûrs, ambigus et orphelins, références introuvables.

### VI6 — Fiche parcelle, carte et réglages vigne (taille M)

**But** : US-V2 ; consulter et corriger les plantations.

- **API** : `GET /vine/plantings`, `PATCH /vine/plantings/:id`, `POST /vine/plantings/:id/move`, `GET /vine/parcels/:id/summary`, `GET` et `PUT /farm/settings/vine`.
- **Web** :
  - onglet **Plantations** de la fiche parcelle : tableau, surface en production, jeunes vignes, les trois surfaces, historique ;
  - couches de la carte : cépage, âge, produit ;
  - réglages vigne dans « Ma ferme » : taux kg/hl, délai d'entrée en production, rendement annuel par campagne, début de saison.
- La carte lit d'abord le résumé des plantations (`parcelVineSummary`), puis `viti` (fermes migrées d'Ekylibre).
- **Menu Vigne** : entrée Plantations.
- **Documentation** : début de `docs/vigne.md` (import et plantations).
- **Tests** : web (onglet, couches) ; API (correction datée, déplacement).

### VI7 — Interventions au vignoble (taille M)

**But** : US-V4.

- **Catalogue** (`procedures.ts`) :
  - les procédures vigne manquantes (conception §5.1), avec leurs libellés et leurs icônes ;
  - le champ `options` par procédure ;
  - `vine_watering` entre au catalogue, en cohérence avec `IRRIGATION_PROCEDURES`.
- **Migration 0093** : `interventions.options`.
- **Formulaire d'intervention** :
  - choix des options ;
  - restriction à certaines plantations (`attrs.plantingIds`), avec la surface travaillée recalculée ;
  - plusieurs parcelles d'un coup (existe déjà ; à vérifier sur la vigne).
- **Traitements sur vigne** : vérifier que les usages E-Phy, l'IFT vigne, la ZNT et le BBCH (`SP_27001_*`) s'appliquent bien. Tests sur un traitement synthétique.
- **Règles** : CG-1, CG-2, CG-3 (calcul seulement, l'affichage vient en VI12), CG-4, CG-5, CG-6 et CG-7 dans `domain/appellation/evaluate.ts`, rangées dans `interventions.compliance.appellation`.
- **Observations au vignoble** (R-INT-6) : stade observé et comptage des pieds, via `cellar_analyses` de kind `maturity`. Ce point est **reporté en VI9**, qui crée la table.
- **Tests** : catalogue (aucun code en double, chaque libellé présent) ; options enregistrées ; `plantingIds` ; un désherbage chimique sur une vigne Cognac déclenche l'avertissement CG-7 sans être bloqué.

### VI8 — Contenants et alcool pur (taille M)

**But** : créer cuves et fûts, et des contenus justes en volume et en alcool pur.

- **Migration 0094** : kinds d'articles, `pure_alcohol_l`, `mass_kg`, `measure`, cause `loss`.
- **Migration 0095, partie contenants** : `kind` (`vat`, `cask`), `material`, `attrs`, `code`, `retired_on`.
- **API** :
  - `POST`, `PATCH /containers` et réforme ;
  - `POST /containers/batch` (fûts en série) ;
  - contenus enrichis : alcool pur, TAV, composition.
- **Domaine** `packages/domain/src/cellar/contents.ts` : volume seul (l et hl convertis), alcool pur, `withdraw`. Il remplace le calcul de `stock.ts` pour les contenants.
- **Migration de données** : recalcul des contenus repris d'Ekylibre, avec un test de non-régression sur la ferme de démo (volumes identiques).
- **Web** : création et édition d'un contenant, création en série. La page Cuverie devient **Chai** (route `/cellar` gardée, alias `cuverie`). Vue grille virtualisée au-delà de 50 contenants.
- **Matériels** : `attrs.still` et `attrs.press`, saisis sur la fiche matériel (alambic, pressoir).
- **Tests** : intégration (série de 120 fûts, réforme, contenu après un mouvement en kg ignoré et signalé) ; web (création en série).

### VI9 — Réception de vendange (taille L)

**But** : US-V5.

- **Migration 0095, suite** : `cellar_analyses`, `interventions.reception`.
- **Domaine** `packages/domain/src/vine/reception.ts` :
  - répartition proposée au prorata des surfaces, et contrôle que la somme vaut 1 ;
  - masse et volume : mesuré, estimé, taux réel ;
  - `origins` des lots de vendange.
- **Interventions** :
  - le bloc `reception` sur `manual_vine_harvest` et `mecanical_vine_harvest` ;
  - les sorties vers les cuves créent les lots de vendange (`vintage`, `stage: harvest`, `origins`) et des mouvements avec `mass_kg` et `measure` ;
  - l'analyse est copiée dans `cellar_analyses`.
- **API** :
  - `GET /harvest-receptions` (+ CSV et PDF) ;
  - `GET /vine/harvest-summary` : rendement sur la surface en production, volume ramené à 10 % vol, hl AP, comparaison au rendement annuel (CG-8) ;
  - `GET` et `POST /cellar/analyses`.
- **Web** :
  - page **Vendanges** : registre, saisie rapide d'un ticket, récapitulatif ;
  - formulaire d'intervention en mode réception : origines, destinations, pressoir, analyse ;
  - observations au vignoble (stade, comptage, maturité), reportées de VI7.
- **Tests** :
  - domaine : répartition, cas poids seul, volume seul, les deux ;
  - intégration : un ticket de 12 000 kg sur deux parcelles en cuve 3 crée un lot dont les origines sont justes, et une somme des parts différente de 1 est refusée ;
  - web et e2e : saisie d'un ticket.
- **Point de contrôle sur les données pilotes** : une vendange fictive sur des parcelles réelles, en local, pour vérifier le rendement et la surface en production. On n'en garde aucune trace dans le dépôt.

### VI10 — Vinification (taille L)

**But** : US-V6.

- **Catalogue** : forme et catégorie `cellar` ; procédures `grape_pressing`, `must_settling`, `fermentation`, `partial_wine_transfer`, `complete_wine_transfer`, `wine_blending`, `enological_addition`, `cellar_inventory` et `bulk_delivery`. `sulfur_addition` et `chaptalization` (Ekylibre) sont ramenés à `enological_addition`.
- **Domaine** `packages/domain/src/cellar/operations.ts` : `transfer`, `blend`, `press`, `ferment`, `addition`, `inventory`.
- **Domaine** `packages/domain/src/cellar/composition.ts` : composition par plantation, cépage, cru et millésime, en suivant la filiation.
- **Interventions** :
  - `completeIntervention` appelle les opérations et écrit les mouvements, les lots enfants et `lot_lineage` ;
  - règles de forme dans `intervention-rules.ts` : conservation du volume à 0,5 % près, capacité des destinations (avertissement).
- **Web** :
  - formulaire de la forme `cellar` ;
  - fiche contenant : composition, analyses, courbe de fermentation, boutons d'opération préremplis.
- **Règles** CG-9 (pompe, presse) et CG-10 (enrichissement, SO₂ pendant les fermentations).
- **Documentation** : début de `docs/chai.md`.
- **Tests** :
  - domaine : prélèvement au prorata dans une cuve à plusieurs lots, assemblage, pressurage (filiation), pertes ;
  - intégration : chaîne vendange → pressurage → fermentation → soutirage → assemblage, avec la composition vérifiée à chaque étape ;
  - web : formulaire d'un soutirage.

### VI11 — Distillation et eaux-de-vie (taille L)

**But** : US-V7.

- **Catalogue** : forme `distillation` (`first_heating`, `second_heating`) ; `spirit_casking` et `spirit_reduction` dans `cellar`.
- **Domaine** :
  - `cellar/operations.ts` : `distill` (filiation au prorata de l'alcool pur, fractions recyclées) et `reduce` ;
  - `cellar/age-account.ts` : compte d'âge, avec la règle prise dans `certification-refs` et `ageAccountOverride` ;
  - `cellar/balance.ts` : bilan de campagne de distillation.
- **API** : `GET /cellar/stock?groupBy=age_account|container|place`.
- **Web** :
  - formulaire de chauffe : alambic, charge, fractions, destinations ;
  - page **Distillation** : chauffes par alambic, bilan, alerte du 31 mars ;
  - page **Eaux-de-vie** : hl AP par compte d'âge, contenant et emplacement, à une date ;
  - inventaire d'un fût (part des anges).
- **Règles** : CG-11 à CG-16.
- **Tests** :
  - domaine : première chauffe puis bonne chauffe avec recyclage des têtes et des secondes sur 10 chauffes (alcool pur conservé, filiation), réduction (TAV), compte d'âge aux bornes du 31 mars et du 1ᵉʳ avril et pour un assemblage ;
  - intégration : chaîne complète jusqu'à l'entonnage et l'inventaire, avec hl AP et compte d'âge vérifiés ;
  - web et e2e : saisie d'une chauffe.

### VI12 — Tableau de conformité Cognac (taille M)

**But** : rassembler les avertissements CG-1 à 16 en un seul écran.

- **API** `GET /vine/compliance?campaign=` : l'état de chaque règle (respectée, avertissement, non évaluable), avec un lien vers ce qui l'a déclenchée.
- **Web** : onglet **Conformité Cognac** dans `features/certification/`, à côté de HVE et AB.
- **Échéances** : un rappel des dates d'affectation, de libération de la réserve et de revendication (§4.11 des besoins). Les documents eux-mêmes ne sont pas produits.
- **Tests** : une ferme synthétique avec une infraction par règle donne autant d'avertissements, et aucune saisie n'est bloquée.

### VI13 — Mobile et MCP (taille M)

**But** : NF-5 et NF-6.

- **Synchro mobile** (`contracts/sync.ts`) : blocs `reception` et `options`, `plantingIds`, liste des contenants. Ticket saisi hors ligne, lots créés à la synchro.
- **MCP et API externe** :
  - lectures `plantations`, `chai` et `receptions` ;
  - `proposer_intervention` accepte les formes `cellar` et `distillation`, et la vendange avec réception ;
  - droits par module : la vigne est rangée dans le module des parcelles, le chai dans celui des stocks.
- **OpenAPI** mise à jour.
- **Tests** : synchro idempotente d'un ticket ; une proposition MCP de réception, validée par le responsable, crée bien le lot.

### VI14 — Recette sur les données pilotes et documentation (taille S)

- **Recette locale complète** sur les données pilotes : import, assistant, une campagne fictive de travaux, une vendange, la vinification, la distillation et l'entonnage. Les résultats sont notés dans « Réalisé », en chiffres agrégés et sans identifiant.
- **Ferme de dev** (Dokploy) : import des données pilotes pour la démonstration à Fabien, s'il est d'accord.
- **Documentation** : fin de `docs/vigne.md` et `docs/chai.md` ; lignes du README (tableau Documentation, État du projet) ; `docs/specifications-metier.md` (règles RG-VITI) ; `docs/requirements.md` (FR-VITI-1 à 4 : ce qui est fait, ce qui reste à faire, comme les déclarations).
- **Points ouverts** : Q7 à Q15 et les déclarations aux Douanes, reportés dans `claudedocs/points_ouverts.md`.

## 4. Points de contrôle

| Après | Vérification |
|---|---|
| VI1 | Migration rejouable de zéro (`db:reset`) ; RLS testée sur les nouvelles tables |
| VI3 | Imports DAPLOS, Geofolia et TelePAC grandes cultures inchangés ; rapports par campagne relus (liste dans « Réalisé ») |
| VI5 | Données pilotes en local : 246 plantations, 87,81 ha, 1,97 ha de jeunes vignes ; part des rattachements automatiques notée |
| VI8 | Contenus de la ferme de démo identiques avant et après le passage au calcul en volume |
| VI9 | Le registre de réception et le récapitulatif de vendange tombent juste sur un cas calculé à la main |
| VI11 | Hl AP conservés sur toute la chaîne (somme des entrées = sorties + pertes) ; compte d'âge validé avec Fabien |
| VI14 | Recette complète en local, puis démonstration sur la ferme de dev ; `git grep` des identifiants pilotes vide ; documentation relue |

## 5. Risques

| Risque | Parade |
|---|---|
| L'API Carto ne répond pas, ou a changé | Cache, mock en CI ; une référence non résolue reste orpheline et l'utilisateur la rattache à la main |
| Codes PAC de la vigne mal connus (Q7) | Table de secours avec sa source ; un code inconnu devient une grande culture et l'aperçu l'avertit |
| Le passage au calcul en volume casse les contenus existants (VI8) | Lot séparé, test de non-régression écrit d'abord, migration de données vérifiée sur la démo |
| La filiation coûte cher à calculer sur plusieurs années de distillation | Composition calculée à la demande, profondeur plafonnée, cache par contenant et par jour ; mesure de performance en VI11 |
| Les rapports par campagne confondent la saison viticole et la campagne civile | Relecture en VI3, corrections ou issues |
| Le compte d'âge est mal appliqué (Q2) | Règle dans `certification-refs`, override par lot, validation avec Fabien avant la recette |
| Données pilotes publiées par erreur | Fichiers hors du dépôt, fixtures synthétiques, `git grep` des identifiants avant chaque push |
| Lots VI9 à VI11 trop gros pour une seule PR | Découpage possible en sous-lots `a` et `b` (domaine et API, puis web), avec une PR chacun |

## 6. Réalisé

### VI1 — Socle plantations (05/12/2026)

- **Migration 0090** :
  - `vine_plantings` et `vine_planting_versions` : RLS `farm_isolation`, politique `activity_scope` sur les versions (par la parcelle de rattachement), EXCLUDE sur `valid`, CHECK du format de la référence cadastrale et des champs ;
  - `cadastral_parcels_cache`, sans RLS.
- **Référentiel** `certification-refs/src/appellations/` : type `AppellationRules`, `COGNAC_2022` (CG-5, entrée en production), `appellationOfProduct`. `REFS_VERSION` passe à `2026-12-05.1`.
- **Contrats** `packages/contracts/src/vine.ts` : plantation, création, patch daté, résumé de parcelle.
- **Domaine** `packages/domain/src/vine/` :
  - `cvi.ts` : `normalizeCadastralRef`, `parseFrenchDecimal`, `parsePlantingCampaign`, `parsePlantedOn`, `parseSpacingCm`, `cviDiff` ;
  - `planting.ts` : `plantingDensity`, `theoreticalPlants`, `firstProductionCampaign`, `isProductive`, `vineCampaignOf`, `parcelSummary`.
- **Dépôt** `apps/api/src/repos/vine-plantings.ts` : `listPlantings` (à une date), `createPlanting` et `createPlantingIn`, `patchPlanting` et `patchPlantingIn` (nouvelle version datée, audit), `movePlanting`, `grubPlanting` (total ou partiel), `parcelVineSummary`.
- **Tests** :
  - `packages/domain/test/vine.test.ts` : 19 tests (références avec section sur 1 ou 2 lettres, préfixe et Corse, `9999`, réimport, densité, entrée en production avant et après le 31 juillet, override, campagne viticole aux bornes à l'heure de Paris, résumé) ;
  - `apps/api/test/vine-plantings.integration.test.ts` : 9 tests (création, doublon refusé, surgreffage daté avec historique et audit, date d'effet antérieure refusée, déplacement, arrachage partiel puis total, résumé à la campagne viticole, RLS, chevauchement refusé, référence mal formée refusée) ;
  - la couverture `activity_scope` passe.
- **Écarts à la conception** :
  - le résumé de parcelle est calculé dans le domaine (`parcelSummary`) et non par une vue SQL : l'entrée en production dépend des règles d'appellation, qui sont du code ;
  - `cadastral_parcels_cache` est écrit directement par `fourmy_app`, comme `ign_tiles`, sans fonction `SECURITY DEFINER` : ce sont des données publiques ;
  - une date d'effet égale au début de la version en place la remplace (correction le jour même), au lieu de créer une version vide ;
  - la campagne viticole d'une date se calcule par `vineCampaignOf` (début de saison réglable, 1ᵉʳ novembre par défaut). Le réglage par activité (`season_start`) arrive en VI3.

### VI2 — Lecteur CVI et cadastre par référence (05/12/2026)

- **Migration 0091** : le format `cvi` est admis par `import_files` et `import_runs`. Elle prend le numéro prévu pour VI3, dont les migrations sont décalées d'un cran (tableau du §1).
- **Lecteur** `packages/importers/src/cvi.ts` :
  - colonnes lues par leur nom (sans accents ni casse), dans n'importe quel ordre ; UTF-8 avec ou sans BOM, sinon Windows-1252 ; CRLF ; champs entre guillemets ;
  - une plantation par ligne (`ImportBundle.vinePlantings`), référence normalisée par le domaine, cru lu dans le libellé produit (`cruOfProduct`, domaine) ;
  - avertissements, jamais bloquants : ligne illisible ou incomplète, doublon, plusieurs CVI ou SIRET, plantations au-delà de la contenance, écartements peu plausibles, année inconnue (`9999`, en info) ;
  - `farm` donne le CVI (nouveau champ `cvi` de l'identité) et le SIRET ; la date d'export vient du nom du fichier du portail.
- **Reconnaissance** : `detect.ts` reconnaît un CSV dont la première ligne porte les en-têtes de la fiche de compte.
- **Aperçu** : `counts.vinePlantings` et `counts.vineAreaHa`. Tant que VI4 n'est pas livré, un avertissement bloquant empêche l'application : le CVI se dépose et s'analyse, rien n'est écrit.
- **Web** : aide du CVI dans l'assistant, ordre d'import (après Geofolia et DAPLOS, avant TelePAC), `.csv` accepté au dépôt.
- **IGN** : `fetchCadastralParcelByRef` (section sur 2 caractères, numéro sur 4 chiffres, `com_abs` pour un préfixe ; format vérifié sur l'API Carto).
- **Cache** `apps/api/src/repos/cadastre-cache.ts` : `lookupCadastralParcels`, 180 jours, cache négatif de 7 jours, 5 appels simultanés au plus ; une erreur de l'IGN n'est pas mise en cache.
- **Fixtures** : `packages/importers/test/fixtures/gen-vine-fixtures.mjs` produit `cvi-synthetique.csv` et `cadastre-synthetique.json` (communes INSEE 17999 et 16999 qui n'existent pas, parcelles en plein océan).
- **Tests** : `packages/importers/test/cvi.test.ts` (12), `packages/geo-ign/test/cadastre-ref.test.ts` (3), `apps/api/test/cadastre-cache.integration.test.ts` (3), `apps/api/test/file-imports-cvi.integration.test.ts` (1).
- **Essai local sur les données pilotes** (non commitées) : 246 plantations, 157 parcelles, 87,81 ha, 3 années inconnues, aucun autre avertissement ; l'IGN retrouve les 157 parcelles avec le même IDU, en 6 secondes ; 2 contenances diffèrent entre le CVI et le cadastre actuel (à signaler à l'import, VI4).
- **Écarts au plan** :
  - le générateur est un script `.mjs` à côté des fixtures, et le mock de l'API Carto est servi par les tests depuis `cadastre-synthetique.json`, sans paquet `packages/mocks` ;
  - les géométries inventées sont en WGS 84 (format de l'API Carto), en mer au large de la côte atlantique.

### VI3 — TelePAC en vigne et saison viticole (05/12/2026)

- **Migration 0092** :
  - `activities.season_start` (« MM-JJ ») : `11-01` pour les activités `vine_farming` et `wine_making` existantes, et pour les nouvelles par un déclencheur ;
  - `farm_settings.vine jsonb NOT NULL DEFAULT '{}'` ;
  - `fourmy_season_bounds(year, season_start)` : bornes d'une campagne (miroir de `seasonBounds` dans le domaine) ;
  - `fourmy_ensure_vine_productions(farm, year, carry)` : rien sans activité viticole ; sinon campagne créée au besoin, dates de saison et cycle pérenne posés sur les productions de vigne qui n'en ont pas, puis (si `carry`) reconduction des productions de vigne de la campagne précédente ;
  - `fourmy_vine_farms()` (SECURITY DEFINER) pour le worker.
- **Reconduction une seule fois** : la production d'origine garde `attrs.carriedTo` et la nouvelle `attrs.carriedFrom`. Une production reconduite puis supprimée n'est pas recréée. Une parcelle dont toutes les plantations sont arrachées au début de la saison n'est pas reconduite.
- **Domaine** : `seasonBounds` ; `vineCampaignOf` corrigé pour une saison civile (`01-01`).
- **TelePAC** : `precision` et `inter-rang` lus (`crop.capPrecision`, `crop.capInterRow`, et dans les attributs de la référence PAC).
- **Rapprochement** : famille `vine_farming` venue de Lexicon (`lexicon_cap_codes` : VRC, VRN, VRT, RVI → `vine`), table de secours `VINE_CAP_CODES` ; nature `vine`, cultivation `vitis` ; production de vigne aux dates de la saison de l'activité.
- **Application** : `capPrecision` et `interRow` dans `productions.attrs`, `cycle = 'perennial'` ; puis `ensureVineSeason` sur les campagnes importées et les suivantes jusqu'à la campagne viticole en cours. Les productions reconduites sont rattachées à l'import (`vine.carried`) : une annulation les retire.
- **Appels** (`apps/api/src/repos/vine-season.ts`) :
  - après un import ;
  - affectation de parcelles à une activité viticole (`activities.ts`), création d'une parcelle avec une activité (`parcel-sheet.ts`), application d'un plan de culture (`crop-plans.ts`) : dates seulement, sans reconduction (ce que l'utilisateur retire ne revient pas) ;
  - worker, une fois par jour : la campagne viticole en cours de chaque ferme viticole (dès le 1er novembre, celle de l'année suivante).
  - Pas d'appel à la création d'une ferme (`farms.ts`) : elle n'a pas encore d'activité.
- **Rapports par campagne** :
  - temps de travaux (`people-work.ts`) : corrigé, l'activité est celle de la production en place le jour de l'intervention (`fourmy_production_at`) et non plus celle de la campagne civile ;
  - registre phyto (`phyto.ts`, nombre d'applications d'un produit dans la campagne) : inchangé, les traitements de la vigne (avril à août) tombent dans la même campagne civile et viticole ;
  - itinéraire (`itinerary.ts`) et filtre des interventions par campagne (`interventions.ts`, `campaignWindow`) : fenêtres civiles, une taille de novembre ou décembre apparaît sur l'année civile. À adapter avec les interventions viticoles (VI5 et VI6) : fenêtre tirée de la production datée de la parcelle.
- **Tests** :
  - `apps/api/test/vine-season.integration.test.ts` (5) : PAC 2026 avec 5 parcelles en VRC et des grandes cultures, activité Vigne au 1er novembre, dates et attributs PAC, production 2027 reconduite et en place le 15 décembre 2026, PAC 2027 sans doublon et dont une parcelle de vigne passe en betterave (vigne reconduite remplacée), reconduction une seule fois, vigne arrachée non reconduite, ferme sans vigne intacte ;
  - `packages/importers/test/telepac.test.ts` : précision et inter-rang ;
  - `packages/domain/test/vine.test.ts` : saison civile, `seasonBounds`.
- **Vigne reconduite puis démentie** : une production de vigne reconduite d'office (`attrs.carriedFrom`) n'est qu'une supposition. Si le dossier PAC déclare une autre culture sur la parcelle, le rapprochement la remplace (`ProductionItem.replaces`) et l'écriture la supprime, avec celles qui en ont été reconduites ensuite.
- **Correction hors vigne** : une géométrie réparée par `ST_MakeValid` pouvait devenir une `GeometryCollection`, refusée par la colonne MultiPolygon (import de la PAC pilote en échec). `ST_CollectionExtract(…, 3)` ne garde que les polygones (`import-apply.ts`, `crop-plans.ts`).
- **Essai local sur les PAC pilotes 2025 et 2026** (données non commitées, base de développement, ferme jetable) :
  - PAC 2025 : 101 parcelles, une activité Vigne au 1er novembre, 60 productions de vigne (1er novembre 2024 → 31 octobre 2025) ;
  - PAC 2026 : 95 parcelles reliées et 5 créées, 60 parcelles en VRC reliées à une production de vigne, 2 parcelles passées en blé dont la vigne reconduite est remplacée, aucun doublon ;
  - 2 productions de vigne 2026 restent sur des parcelles de 2025 absentes de la PAC 2026 (2,58 ha, parcelles redessinées) : un dossier PAC ne touche pas aux parcelles qu'il ne contient pas. Le rapprochement CVI × PAC (VI4) devra les signaler.
- **Écart au plan** : la PAC de test est la fixture TelePAC existante, dont les parcelles de maïs passent en VRC pendant le test ; les grandes cultures sont celles de la fixture (BTA, PPH…), pas du BTH.

### VI4 — Rapprochement CVI × PAC × cadastre et application (05/12/2026)

- **Domaine** `packages/domain/src/vine/reconcile.ts` : `matchCadastral` (sûr, ambigu, orphelin, inconnu ; seuils `DEFAULT_VINE_MATCH` en paramètre), `areaGap`, `proposeParcelNames` (lieu-dit, puis cépage, puis numéro), `productGroupOf` et `VINE_PRODUCT_GROUP_LABELS` (Cognac, Pineau, vin).
- **Contrats** : `importReconciliation.vine` (parcelles cadastrales et leur rattachement, surfaces, vigne sans CVI, plantations à créer, mettre à jour, inchangées, disparues, activités) ; `importDecisions.vine` (rattachement par IDU, dates d'arrachage, activités par groupe) et `confirmCvi` ; événement `vine.import.applied`.
- **Dépôt** `apps/api/src/repos/vine-import.ts` :
  - `prepareVineImport` : identité (numéro CVI, bloquant sauf confirmation), formes cadastrales (cache puis IGN), surfaces communes avec les parcelles de la ferme calculées par PostGIS, rattachement et décisions, diff des plantations (R-CVI-6), surfaces par parcelle (R-RAP-3), productions à créer, activités ; avertissements dans l'aperçu ;
  - `applyVineImport`, dans la transaction de l'import : numéro CVI et SIRET de la ferme s'ils manquent, parcelles orphelines créées sur la forme cadastrale, références cadastre (`attrs.source = 'cvi'`), plantations créées (en place depuis la date de plantation), mises à jour datées, arrachées à la date confirmée, activités, productions de la campagne viticole, événement dans l'outbox.
- **Branchement** (`file-imports.ts`) : l'aperçu d'un CVI gagne la section `vine` ; l'écriture recalcule le rapprochement puis applique. Le blocage posé en VI2 est retiré.
- **Règles** :
  - sans décision, une parcelle cadastrale déjà importée garde la parcelle de ses plantations (un réimport ne déplace rien) ;
  - une parcelle candidate unique qui ne couvre qu'une partie de la vigne est « ambiguë » (rattachement proposé, à vérifier), et non « orpheline » : on ne crée pas une parcelle par-dessus une parcelle existante ;
  - une parcelle rattachée qui porte une autre culture que la vigne dans la campagne : avertissement, aucune production ajoutée ;
  - activité d'un groupe de produit : choix de l'utilisateur, activité du même nom, sinon l'activité viticole la plus utilisée de la ferme (celle du dossier PAC), à défaut une par groupe ;
  - contenance du CVI et du cadastre actuel : avertissement au-delà de 1 % ; écart CVI / parcelle : information au-delà de 10 %.
- **Annulation** (`import-revert.ts`) : les plantations créées partent, sauf celles qui ont changé depuis (plus d'une version) ; une parcelle qui porte encore une plantation reste ; les références cadastre posées par l'import partent.
- **Rafraîchissement IGN** (`parcel-sheet.ts`) : les références cadastre venues d'un CVI sont gardées, comme celles d'un dossier PAC.
- **Tests** :
  - `packages/domain/test/vine-reconcile.test.ts` (11) : chaque cas de rattachement, seuils, écart, noms, groupes ;
  - `apps/api/test/file-imports-cvi.integration.test.ts` (7) : aperçu (sûr, ambigu, 3 orphelines, inconnue, vigne sans CVI), décision qui l'emporte, écriture, réimport identique sans changement, CVI N+1 (une plantation ajoutée, une surgreffée, une disparue arrachée seulement avec une date), annulation, identité.
- **Essai local sur les données pilotes** (PAC 2025, PAC 2026 puis CVI ; non commitées) : 146 parcelles cadastrales rattachées sûrement, 10 ambiguës (la plus couvrante proposée), 1 orpheline de 780 m² créée sur la forme cadastrale ; 246 plantations (87,81 ha) toutes rattachées ; 1 production de vigne ajoutée ; contenance redécoupée signalée (0,37 ha au CVI, 0,23 ha au cadastre) ; 1 parcelle en vigne sans plantation du CVI (0,57 ha, parcelle redessinée par la PAC 2026) ; 11 parcelles sur 61 avec plus de 10 % d'écart entre CVI et parcelle. Aperçu et écriture en moins de 2 s, cache cadastral rempli.
- **Écarts au plan** :
  - géométrie par PostGIS (surfaces sur l'ellipsoïde) et non par turf ; le domaine reçoit les surfaces communes ;
  - pas de route `PUT /imports/:id/vine-choices` : les choix passent par `PUT /imports/:id/decisions` (section `vine`), comme les autres décisions d'import ;
  - les mises à jour d'un réimport ne sont pas défaites par une annulation (seules les créations le sont).

### VI5 — Étape « Vigne » de l'assistant et Imports → CVI (05/12/2026)

- **Composant** `apps/web/src/features/imports/VineMatching.tsx`, partagé par l'assistant et la page Imports :
  - chiffres (plantations nouvelles, modifiées, inchangées ; surface ; parcelles cadastrales sûres et à vérifier ; rattachements et parcelles à créer) ;
  - carte (`VineMatchMap.tsx`) : parcelles cadastrales colorées par statut, parcelles de la ferme en pointillés ; un clic choisit la parcelle cadastrale dans la liste ;
  - liste « À vérifier » (ou « Toutes ») : pour chaque parcelle cadastrale, rattachement à une parcelle candidate (avec sa part de recouvrement) ou à une autre parcelle de la ferme, création (nom modifiable), regroupement dans une parcelle à créer, ou plantations sans parcelle ;
  - dates d'arrachage des plantations absentes du CVI ; noms des activités à créer ; confirmation « ce CVI est bien celui de ma ferme » ;
  - contrôles repliés : parcelles en vigne sans plantation du CVI, écarts de surface de plus de 10 %.
  Chaque choix part dans `PUT /imports/:id/decisions` (section `vine`) et l'aperçu est recalculé.
- **Assistant** : étape « Vigne » entre « Rapprochements » et « Paramétrage », dans la frise seulement si un CVI est déposé ; « Continuer » attend la confirmation d'un CVI d'une autre exploitation. Bloc « Chai » en attente de VI8. L'étape est gardée dans `farm_settings.onboarding` comme les autres (l'API accepte `vine`) ; les choix sont gardés dans les décisions de l'import, donc retrouvés à la reprise.
- **Page Imports** : l'aperçu d'un CVI montre le même composant ; le rapport d'un CVI détaille plantations, parcelles et cultures de vigne.
- **API** :
  - `GET /imports/:id/vine-map` : formes cadastrales (cache) et parcelles actuelles de la ferme, pour la carte ;
  - regroupement : les parcelles à créer qui portent le même nom forment une seule parcelle, sur l'union de leurs formes cadastrales, avec une seule culture de vigne.
- **Tests** :
  - `apps/api/test/file-imports-cvi.integration.test.ts` (8) : regroupement de deux orphelines et carte en plus ;
  - `apps/web/test/vine-onboarding.test.tsx` (3) : étape visible ou non selon le dépôt d'un CVI, parcelle ambiguë rattachée à l'autre candidate, regroupement, date d'arrachage, clic sur la carte, page Imports ;
  - `apps/web/e2e/vine-onboarding.spec.ts` : assistant de bout en bout sur le CVI synthétique (cadastre synthétique mis en cache), regroupement, import, 4 parcelles et 12 plantations en base. Il a fait trouver un défaut corrigé : regrouper dans le nom proposé d'une autre parcelle sans décision ne tenait pas (le serveur lui proposait un autre nom) ; le regroupement fige désormais le nom des deux.
- **Point de contrôle sur les données pilotes** (en local, PAC 2025 importée, PAC 2026 et CVI déposés) : 246 plantations, 87,81 ha ; 157 parcelles cadastrales, 147 rattachées sûrement (94 %), 10 ambiguës, 0 orpheline restante hors 1 parcelle à créer, 0 référence introuvable ; étape affichée en moins de 10 s, sans erreur dans la page.
- **Écarts au plan** :
  - « séparer » n'est pas dans l'étape : une parcelle de la ferme porte plusieurs plantations sans être découpée, et la découpe reste dans la carte et l'assolement ; « regrouper » se fait par le nom de la parcelle à créer ;
  - pas de réglages propres à l'étape dans `farm_settings.onboarding` : les décisions de l'import suffisent à la reprise.

### VI6 — Fiche parcelle, carte et réglages vigne (05/12/2026)

- **API** (`apps/api/src/routes/vine.ts`, fermées aux accès externes) :
  - `GET /vine/plantings` (à une date, par parcelle), `GET /vine/plantings/:id/history`, `PATCH /vine/plantings/:id` (correction datée), `POST /vine/plantings/:id/move` (vers une autre parcelle ou sans parcelle ; refusé vers la parcelle d'une autre ferme) ;
  - `GET /vine/parcels/:id/summary` : résumé et **trois surfaces** (CVI, vigne déclarée à la PAC de la dernière campagne connue, contenances cadastrales des références `cvi`), plus le dessin de la parcelle ;
  - `GET /vine/parcels` : couches de la carte (cépage et produit dominants, âge moyen, jeunes vignes) ;
  - `GET` et `PUT /farm/settings/vine` : taux kg/hl, délai d'entrée en production et date limite de plantation (règle de la ferme pour les produits sans appellation connue), rendement maximal par campagne ; écriture journalisée.
- **Web** :
  - onglet **Plantations** de la fiche parcelle (affiché si la parcelle porte des plantations) : chiffres, tableau des surfaces avec écarts, tableau des plantations ; corriger ou surgreffer, changer de parcelle, arracher (tout ou partie), historique ;
  - page **Vigne → Plantations** (menu affiché si la ferme a une activité viticole) : recherche, filtres jeunes vignes et sans parcelle ;
  - carte 2D : couches Cépage, Âge, Produit avec légende ; le cépage d'une parcelle vient des plantations, sinon de `viti` ;
  - onglet **Vigne** de « Ma ferme ».
- **Documentation** : `docs/vigne.md` (import, plantations, réglages, API).
- **Tests** : `apps/api/test/vine-routes.integration.test.ts` (7) ; `apps/web/test/vine-plantings.test.tsx` (4).
- **Écarts au plan** :
  - le début de saison n'est pas un réglage vigne : il reste celui des activités viticoles (1ᵉʳ novembre), affiché dans l'onglet ;
  - la carte lit les couches par `GET /vine/parcels` (une requête pour toute la ferme) plutôt que le résumé parcelle par parcelle.

### VI7 — Interventions au vignoble (05/12/2026)

- **Catalogue** (`contracts/src/procedures.ts`) : 19 procédures vigne ajoutées (§5.1), avec leurs icônes Agric déjà dessinées ; « Surgreffage » (`vine_grafting`) a son libellé propre à Fourmy, `procedure-labels.ts` restant généré depuis Ekylibre. Options métier par procédure (`options`, `optionsLabel`, `optionsWhenPurpose`) ; `vine_watering` et `vine_watering_with_fertilizing` dans `IRRIGATION_PROCEDURES`, reprises par les plans de fumure.
- **Migration 0093** : `interventions.options text[]` (nullable, `'{}'` par défaut : les chargeurs de fixtures et de la démo insèrent des lignes complètes), `interventions.vine jsonb` (yeux par pied), `interventions.appellation_check jsonb`.
- **API** (`repos/vine-interventions.ts`) : options contrôlées par le catalogue (400 si inconnues, ignorées sans le motif requis) ; yeux par pied réservés à la taille ; `targets[].plantingIds` vérifiées (en place sur la parcelle à la date) et surface travaillée recalculée ; constats d'appellation enregistrés avec l'intervention et renvoyés par `POST /control/check` (`appellation`) pour le formulaire.
- **Règles** : `certification-refs/appellations/cognac-2022.ts` (conduite du vignoble, sources citées, mesure transitoire 2009-2040) et `domain/src/appellation/evaluate.ts` : CG-1, CG-2 (`evaluatePlantings`), CG-4, CG-5, CG-7 (`evaluateVineIntervention`), CG-3 (`evaluatePruning`) et CG-6 (`evaluateMissingPlants`) en calcul seul.
- **Web** : champs vigne du formulaire (`VineFields.tsx`) : options en puces, yeux par pied, plantations travaillées par parcelle ; bloc « Appellation (Cognac) » dans le formulaire et la fiche ; options, yeux et plantations sur la fiche ; constats CG-1 et CG-2 dans l'onglet Plantations.
- **Traitements sur vigne** : vérifié en local que les activités « Vigne Cognac » du CVI donnent la culture E-Phy « Vigne » (27001) et ses 50 stades BBCH `SP_27001_*` ; usages, IFT et ZNT suivent la culture `vitis`, et la surface des plantations ciblées sert au calcul de dose.
- **Point de contrôle sur les données pilotes** (en local, ferme jetable supprimée ensuite) : 243 plantations en place au 01/06/2026, 4 cépages, aucun constat CG-1 ni CG-2 ; une taille à 12 yeux par pied ne déclenche pas CG-4.
- **Tests** : `packages/contracts/test/procedures.test.ts` (3) ; `packages/domain/test/appellation.test.ts` (10) ; `apps/api/test/vine-interventions.integration.test.ts` (7) ; `apps/web/test/vine-interventions.test.tsx` (2) ; onglet Plantations complété.
- **Écarts au plan** :
  - constats rangés dans une colonne `appellation_check` (forme de `certification_check`) et non dans `compliance.appellation` : `compliance` est réécrit par le contrôle phyto ;
  - CG-1 et CG-2 sont affichés dans l'onglet Plantations (résumé de la parcelle), pas encore à l'import du CVI ;
  - `vine_watering_with_fertilizing` est une fertilisation (intrant engrais) avec le bloc irrigation, `vine_watering_installation` un travail sans dose d'eau ;
  - les options ne passent pas encore par la synchronisation mobile (VI13).

### VI8 — Contenants et alcool pur (05/12/2026)

- **Migration 0094** : `articles.kind` gagne `must`, `spirit`, `byproduct` ; `stock_movements` gagne `pure_alcohol_l`, `mass_kg`, `measure` ; cause `loss`.
- **Migration 0095 (contenants)** : `container_versions.kind` gagne `vat` et `cask` (`barrel` reste lisible) ; `container_versions.material` et `attrs` ; `containers.code` (unique par ferme quand renseigné) et `retired_on` ; `equipments.cellar` (alambic, pressoir).
- **Domaine** (`domain/src/cellar/contents.ts`) : `containerContents` (volume seul, l/hl/m³ convertis, mouvements hors volume comptés, alcool pur, TAV, lots) et `withdraw` (soutirage au prorata, TAV inchangé, somme juste). Il remplace `computeContainerContents` de `stock.ts`. Le calcul SQL de la liste (`listContainersAt`) suit les mêmes unités (`VOLUME_UNIT_FACTORS`).
- **API** : `POST /containers`, `POST /containers/batch` (500 au plus, une transaction, numéros déjà pris refusés en entier), `PATCH /containers/:id` (tracé), `POST /containers/:id/retire` (contenant vide, version fermée à la date), `PUT /equipments/:id/cellar` ; contenu enrichi (alcool pur, TAV, lots, `ignoredMovements`).
- **Reprise Ekylibre** : les variétés `vat` et `cask`/`barrel` deviennent foudre et fût.
- **Web** : la Cuverie devient **Chai** (menu, page, tableau de bord ; route `/cellar` et alias `cuverie` gardés) ; création, modification, réforme d'un contenant ; fûts en série ; alcool pur et TAV dans le contenu ; bloc « Chai » de la fiche matériel (fermes viticoles, ou matériel déjà renseigné).
- **Non-régression** : les volumes des 18 contenants de la base locale (démo et fixtures) sont identiques avant et après le passage au calcul en volume ; les tests existants de cuverie, de plan 3D et d'inventaire (fixture viticole) passent sans changement.
- **Tests** : `packages/domain/test/cellar-contents.test.ts` (6) ; `apps/api/test/cellar-containers.integration.test.ts` (6, dont la série de 120 fûts et la réforme) ; `apps/web/test/cellar.test.tsx` (4).
- **Écarts au plan** :
  - au-delà de 50 contenants, un tableau compact plutôt qu'une grille virtualisée (60 lignes s'affichent sans peine ; la virtualisation viendra si un chai réel le demande) ;
  - alambic et pressoir dans une colonne `equipments.cellar` plutôt que dans `attrs` (la table n'a pas de colonne `attrs`, et `technical` porte la fiche importée de la base matériel) ;
  - le libellé « Cuverie » reste sur le calque des cuves du plan 3D, qui ne montre que les cuves.

### VI9a — Réception de vendange : domaine et API (06/12/2026)

VI9 est découpé en deux PR (§5, risques) : VI9a (domaine et API), puis VI9b (page Vendanges, formulaire de réception, observations au vignoble, édition PDF du registre).

- **Migration 0096** (0095 étant prise par VI8) : `interventions.reception jsonb`, numéro de ticket unique par ferme (hors annulées) ; table `cellar_analyses` (RLS ferme, périmètre d'activités par intervention ou par parcelle).
- **Contrats** (`contracts/src/cellar.ts`) : indicateurs d'analyse et leurs plages plausibles (`analysisWarnings`), analyses, ticket saisi et enregistré, ligne de registre, récapitulatif ; `targets[].share`.
- **Domaine** (`domain/src/vine/reception.ts`) : `proposeShares`, `checkShares`, `receptionQuantities` (poids, volume, estimation par le taux, taux réel si les deux sont mesurés, concordance des cuves à 1 %), `receptionOrigins` (part de parcelle répartie entre ses plantations), `destinationMasses`, `ticketNumber`, `harvestSummary` (hl à 10 % vol, hl AP, rendement sur la surface en production, CG-8 par cru avec le maximum de la campagne et le butoir de 160 hl/ha).
- **API** (`repos/vine-reception.ts`, `repos/cellar-analyses.ts`) : ticket écrit au plan, à la réalisation et à la modification ; à la réalisation, un lot de vendange par cuve (`attrs = {vintage, stage, origins, ticketNo}`, réutilisé par une correction), un mouvement en litres avec `mass_kg` et `measure`, l'analyse copiée ; `GET /harvest-receptions` (JSON, CSV), `GET /vine/harvest-summary`, `GET` et `POST /cellar/analyses`.
- **Règle de récolte** : une vendange réalisée avec un ticket et des cuves n'a pas besoin d'autre sortie ; sans cuve ni sortie, elle reste refusée.
- **Tests** : `packages/domain/test/vine-reception.test.ts` (6) ; `apps/api/test/vine-reception.integration.test.ts` (5 : ticket de 12 000 kg sur deux parcelles, poids seul, refus, registre et récapitulatif, analyses).
- **Écarts au plan** :
  - les cuves de destination sont dans le ticket (`reception.destinations`, en hl) plutôt que dans les sorties génériques : une sortie se compte dans l'unité de l'article, une cuve reçoit un volume ;
  - sans article choisi, les lots prennent l'article « Vendange » de la ferme, créé au besoin (unité litre) ;
  - l'édition PDF du registre (redirection vers une page imprimable, comme le registre phyto) vient avec la page web en VI9b ;
  - pas de contrôle sur les données pilotes : le CVI et les déclarations PAC ne contiennent pas de vendange.

### VI9b — Réception de vendange : interface web (06/12/2026)

- **Formulaire d'intervention** (`ReceptionFields.tsx`) : bloc « Réception au chai » sur les vendanges manuelle et mécanique ; interrupteur « Ticket de réception » (ouvert d'office avec `?reception=1`, ou si l'intervention en porte un) ; n° (automatique par défaut), date et heure, poids, volume (par défaut la somme des cuves), cuves et volumes, part de chaque parcelle en % (vides : prorata des surfaces ; total contrôlé à l'écran), analyse (TAV probable obligatoire, pH, acidité totale, état sanitaire), dernier chargement, notes. Les parts partent dans `targets[].share`.
- **Fiche d'intervention** : résumé du ticket (quantités, grandeur estimée, taux, TAV, parts, cuves).
- **Vigne → Vendanges** (`HarvestPage.tsx`) : campagne viticole au choix, totaux, rendement par cru avec avertissement de dépassement (CG-8), récapitulatif par parcelle et cépage, registre des tickets (CSV, PDF), contrôles de maturité (R-INT-6) avec saisie en fenêtre.
- **Édition imprimable** `/f/:farmId/print/vine/harvest-receptions` ; `GET /harvest-receptions?format=pdf` y redirige (comme le registre phyto).
- **Saisie des décimaux** : la valeur brute d'un champ numérique (« 8, » en cours de frappe) est gardée et convertie à l'envoi.
- **Mocks** : registre, récapitulatif et analyses vides.
- **Tests** : `apps/web/test/vine-harvest.test.tsx` (2 : page Vendanges et contrôle de maturité ; ticket saisi sur une vendange) ; redirection PDF dans le test d'intégration.
- **Écart** : l'état sanitaire et les observations au vignoble passent par les contrôles de maturité (analyses `maturity`), sans procédure d'observation dédiée.

### VI10a — Vinification : domaine et API (06/12/2026)

VI10 est découpé en deux PR, comme VI9 : VI10a (catalogue, domaine, API), puis VI10b (formulaire de la forme `cellar`, fiche contenant, règles CG-9 et CG-10).

- **Catalogue** : forme et catégorie `cellar` ; procédures `grape_pressing`, `must_settling`, `fermentation`, `partial_wine_transfer`, `complete_wine_transfer`, `wine_blending`, `enological_addition`, `cellar_inventory`, `bulk_delivery` (libellés Fourmy). `PROCEDURE_ALIASES` : `sulfur_addition` et `chaptalization` ramenés à `enological_addition` par la reprise.
- **Migration 0099** (0097 et 0098 étant prises par le provisioning) : `interventions.cellar jsonb`.
- **Contrats** (`cellar.ts`) : `CELLAR_OPERATIONS`, `cellarOperationWrite` (sources, destinations, pertes, marc, mesures, contenants, analyse, instant), `cellarOperation` (forme enregistrée), `containerComposition`.
- **Domaine** :
  - `cellar/operations.ts` : `transfer` (soutirage, débourbage, assemblage), `press` (lots enfants et filiation), `deliver`, `inventory` (écart en perte ou ajustement, TAV recalé), `capacityWarnings` ; conservation du volume à 0,5 % ;
  - `cellar/composition.ts` : `composition` (cépage, cru, millésime, parcelle ; part d'origine inconnue) ;
  - règles de forme : cibles `container` pour la forme `cellar`, bloc `cellar` réservé à cette forme ;
  - contre-passation : l'alcool pur et la masse sont contre-passés avec le volume (`planCorrection`, `effectiveMovements`).
- **API** (`repos/cellar-operations.ts`) : contenants de l'opération ajoutés aux cibles ; bloc enregistré au plan, à la réalisation et à la modification ; à la réalisation, opération jouée sur le contenu à son instant, mouvements en litres avec l'alcool pur, lots de moût (article « Moût » créé au besoin) et `lot_lineage`, lots fermentés passés au stade vin, analyse copiée (moût, fermentation ou vin), avertissement de capacité ; `GET /containers/:id/composition`.
- **Tests** : `domain/test/cellar-operations.test.ts` (5) ; `api/test/cellar-operations.integration.test.ts` (2 : chaîne vendange → pressurage → fermentation → soutirage → assemblage → inventaire → livraison corrigée ; refus).
- **Écarts au plan** :
  - `fermentation` n'écrit pas de nouvelle version datée des attributs : le passage au stade vin est tracé par l'intervention (`fermentedLotIds`) ; une annulation ne le défait pas ;
  - le marc (`pomaceKg`) est noté pour mémoire, sans lot de sous-produit ;
  - après une correction, les pertes contre-passées prennent la cause « ajustement » (comme toute contre-passation) ;
  - CG-9 et CG-10 passent en VI10b : elles demandent la composition et la nature des intrants (sucre, SO₂).

### VI10b — Vinification : saisie, fiche contenant, CG-9 et CG-10 (06/12/2026)

- **Saisie** (`interventions/CellarFields.tsx`) : la forme `cellar` remplace les parcelles par « Contenants et volumes » (sources, destinations, pertes, marc, volumes mesurés et TAV, contenants traités, relevé selon l'opération) ; les contenants deviennent les cibles ; météo masquée. Catégorie « Chai » ajoutée au sélecteur de procédure. Résumé de l'opération sur la fiche de l'intervention (`CellarSummary`). Pré-remplissage `?procedure=…&container=…`.
- **Fiche contenant** (`cellar/ContainerSheet.tsx`, dans le volet du chai) : origine du contenu par cépage, cru, millésime ou parcelle (`GET /containers/:id/composition`), relevés du contenant (`/cellar/analyses?containerId=`), courbe de fermentation (densité), boutons d'opération pré-remplis.
- **Matériel** : `equipmentCellar.pump {kind}` (centrifuge à palettes, rotor hélicoïdal, piston, péristaltique, autre) ; rôle « Pompe » dans le bloc Chai.
- **Catalogue** : options de `enological_addition` (enrichissement, sulfitage, levurage, acidification, collage, autre) ; la reprise pose `sulfiting` sur `sulfur_addition` et `enrichment` sur `chaptalization` (`PROCEDURE_ALIAS_OPTIONS`).
- **Règles** (`certification-refs` : `CellarRules` ; domaine : `evaluateCellarIntervention`) :
  - CG-9 : pompe centrifuge à palettes à la vendange ou au pressurage, pressoir continu au pressurage (type du matériel outil) ;
  - CG-10 : enrichissement (nature cochée, ou intrant au nom de sucre, saccharose, MCR, moût concentré) ; SO₂ (nature ou nom d'intrant) seulement si le contenu traité porte un lot au stade moût ;
  - l'appellation d'une opération de chai est celle des plantations dont descendent les lots des contenants (filiation, origines des lots de vendange) ; à la vendange, celle des plantations vendangées. Constats gardés dans `appellation_check`.
- **Web** : `procedureLabel` lit d'abord `FOURMY_LABELS` (les libellés de chai s'affichaient en libellé Ekylibre ou en code).
- **Tests** : domaine `appellation.test.ts` (+2 : CG-9, CG-10) ; intégration `cellar-operations` (pressoir continu, sulfitage du moût averti, du vin non) ; web `vine-cellar.test.tsx` (2 : soutirage partiel, fiche contenant).
- **Écarts au plan** :
  - la section du cahier des charges citée pour CG-9 et CG-10 (« chapitre IX, 1° ») est à vérifier avec Fabien ;
  - « pendant les fermentations » est lu sur le stade du lot (moût) à la date de consultation, pas sur un historique daté ;
  - la courbe de fermentation ne trace que la densité (la température est dans le tableau des relevés).

### VI11a — Distillation et eaux-de-vie : catalogue, domaine, API (06/12/2026)

VI11 est découpé en deux PR : VI11a (catalogue, domaine, API, règles), puis VI11b (formulaire de chauffe, pages Distillation et Eaux-de-vie, inventaire d'un fût).

- **Catalogue** : forme `distillation` (`first_heating`, `second_heating`), `isCellarShape` (cible contenant, bloc `cellar`) ; `spirit_casking` et `spirit_reduction` dans `cellar`. Libellés Fourmy.
- **Contrats** (`cellar.ts`) : `cellarSource.abv` (TAV de la charge), `fractions[]` (nature, volume, TAV, contenant), `waterL` et `targetAbv` (réduction) ; forme enregistrée avec `fractions[].lotId` et `balance` ; `spiritStock`, `distillationCampaign`, `ageAccountOverride`.
- **Domaine** :
  - `cellar/distillation.ts` : `distill` (charge vidée, un lot enfant par fraction gardée, filiation au prorata de l'alcool pur, avertissement au-delà de 100 % de rendement) et `reduce` (eau au prorata des lots, alcool pur inchangé) ;
  - `cellar/age-account.ts` : `ageAccount`, `lotAgeAccount` (compte imposé qui vieillit), `contentAgeAccount` (le plus jeune), campagne de distillation ;
  - `cellar/balance.ts` : bilan de campagne ;
  - `appellation/evaluate.ts` : `evaluateDistillation` (CG-11 à CG-15) et `evaluateAgeing` (CG-16).
- **Références** : `DistillationRules` dans `cognac-2022.ts` (seuils cités).
- **API** : chauffe et réduction jouées à la réalisation (lots « Brouillis », « Eau-de-vie », « Têtes, secondes et queues », filiation, millésime le plus jeune) ; constats CG-11 à CG-16 avec l'intervention ; `GET /cellar/stock`, `GET /cellar/distillation`, `PATCH /lots/:id/age-account`.
- **Tests** : domaine `cellar-distillation.test.ts` (8 : 10 chauffes avec recyclage des têtes et des secondes, alcool pur conservé et filiation ; refus ; bilan ; réduction ; compte d'âge aux bornes du 31 mars et du 1ᵉʳ avril, en heure de Paris ; assemblage) ; `appellation.test.ts` (+5 : CG-11 à CG-16) ; intégration `distillation.integration.test.ts` (2 : vin → 4 premières chauffes → bonne chauffe → entonnage → réduction → inventaire, alcool pur, compte d'âge, constats, bilan ; refus).
- **Écarts au plan** :
  - les sections du cahier des charges citées pour CG-11 à CG-16 et le compte d'âge (« chapitre IX, 2° ») sont à vérifier avec Fabien, comme la règle du compte d'âge (Q2) ;
  - la campagne de distillation d'un millésime N court du 1ᵉʳ août N au 31 juillet N+1 (et non sur la campagne viticole) ;
  - CG-14 ne contrôle pas l'Esprit de Cognac (80 à 85 % vol) et CG-16 ne suit pas la réserve climatique ; CG-15 compare les crus des fractions recyclées à ceux du reste de la charge ;
  - le compte d'âge d'un contenu est le plus jeune de ses lots, sans pondération par l'alcool pur ;
  - le formulaire web affiche pour l'instant une chauffe comme une opération de chai, sans les fractions (VI11b).

### VI11b — Distillation et eaux-de-vie : web (06/12/2026)

- **Formulaire** (`DistillationFields.tsx`, branché dans `CellarFields`) :
  - chauffe : alambic (capacité lue sur la fiche du matériel choisi), charge (contenant, volume ou tout, TAV ; contenu et TAV connu affichés), fractions (une ligne par nature admise, contenant ou écartée), bilan en alcool pur et rendement pendant la saisie ;
  - refus de l'API annoncés avant l'envoi (fraction dans la charge, deux fractions dans un contenant, fractions au-delà de la charge, contenant chargé deux fois) ; alertes non bloquantes (rendement > 100 %, charge au-delà de celle de l'alambic, alambic de première chauffe à la bonne chauffe) ;
  - réduction : eau ajoutée ou TAV visé, aperçu (eau nécessaire, volume et TAV obtenus) ;
  - inventaire : contenu attendu et écart en volume et en alcool pur (part des anges) ;
  - résumé de l'intervention : fractions, bilan, réduction.
- **Pages** : Vigne → Distillation (`/cellar/distillation` : millésime, bilan, par alambic, chauffes hors délai, rappel de la date limite) ; Vigne → Eaux-de-vie (`/cellar/spirits` : stock à la date de la frise par compte d'âge, contenant ou emplacement ; entonnage, réduction, inventaire).
- **Fiche du contenant** : opérations eaux-de-vie (chauffes, entonnage, réduction) ; bloc « Eau-de-vie » (millésime, compte d'âge calculé ou imposé) ; le responsable impose un compte à une date ou rend le calcul par millésime.
- **Mocks** : `demoSpiritStock`, `demoDistillationCampaign`, handlers `GET /cellar/stock`, `GET /cellar/distillation`, `PATCH /lots/:id/age-account`.
- **Tests** : web `vine-distillation.test.tsx` (5 : bonne chauffe avec refus annoncé puis corrigé, bilan et corps envoyé ; réduction à un TAV visé ; page Distillation ; page Eaux-de-vie et regroupement ; compte d'âge imposé).
- **Écarts au plan** :
  - le TAV du contenu sert d'indication dans le champ, sans le remplir : laissé vide, l'API prend l'alcool pur du contenu ;
  - la capacité de l'alambic est celle déclarée sur sa fiche ; les seuils de l'appellation (CG-13) restent ceux des constats de l'API ;
  - le relevé « TAV » n'est plus proposé à la chauffe (les fractions portent le leur) ;
  - l'inventaire des fûts reprend l'opération d'inventaire existante ; pas d'écran de saisie en série des fûts.

### VI12 — Tableau de conformité Cognac (06/12/2026)

- **Contrats** (`certification.ts`) : `appellationCompliance` (campagne, période, appellation, règles, échéances, libellés), `appellationComplianceRule` (état `ok`, `warning`, `unknown`, note, constats, source), `appellationDeadline` ; indicateur d'analyse `missing_plants` (%).
- **Références** (`cognac-2022.ts`) : `catalog` (CG-1 à CG-16 : libellé, lieu du constat ; source propre pour CG-8) et `deadlines` (réserve climatique 04-23, revendication 05-01, affectation 07-01).
- **Domaine** `appellation/compliance.ts` : `appellationCompliance` (fonction pure) ; CG-1 et CG-2 sur les plantations, CG-3 par la taille, CG-6 par le dernier comptage des pieds, CG-8 par le rendement par cru ; les autres règles reprennent les constats enregistrés, avec l'intervention en lien ; une règle sans saisie est non évaluable, sauf les interdictions (CG-7, CG-10) respectées.
- **API** `GET /vine/compliance?campaign=` (`repos/vine-compliance.ts`) : interventions réalisées de la campagne, parcelles taillées, comptages (`cellar_analyses` de maturité), récapitulatif de vendange ; libellés des parcelles et interventions citées.
- **Web** : Réglementaire → **Conformité Cognac** (`/control/cognac`, fermes viticoles) : bilan, échéances, une ligne par règle avec état et liens ; le contrôle de maturité saisit les pieds morts ou manquants.
- **Mocks** : `demoVineCompliance`, handler `GET /vine/compliance`.
- **Tests** : domaine `appellation-compliance.test.ts` (6 : une infraction par règle donne seize avertissements reliés ; sans saisie ; saisies conformes ; jeune vigne et mesure transitoire ; sans plantation ; échéances) ; intégration `vine-compliance.integration.test.ts` (2 : saisies hors règles enregistrées, tableau et liens ; campagne sans plantation) ; web `vine-compliance.test.tsx` (2).
- **Écarts au plan** :
  - l'onglet est une page du menu Réglementaire, à côté des contrôles HVE et AB, et non un onglet de leur page (leur rapport a une autre forme) ;
  - seules les interventions réalisées comptent ; les constats sont ceux calculés à la saisie (une intervention saisie avant la règle n'en porte pas) ;
  - le comptage des pieds (R-INT-6) se saisit comme un indicateur du contrôle de maturité, sans procédure dédiée ;
  - la section du cahier des charges citée pour les échéances (« Partie II, I. Obligations déclaratives ») et le sens de « récolte suivante » pour l'affectation sont à vérifier avec Fabien ; la réserve climatique reste à confirmer (Q14).

### VI13 — Mobile et assistant IA (06/12/2026)

- **Synchro mobile** (`contracts/sync.ts`, `repos/sync.ts`) :
  - collection `vine_plantings` tirée seulement à la demande (`?collections=vine_plantings`, `SYNC_OPT_IN_COLLECTIONS`) : une version mobile qui ne connaît pas la table ne la reçoit pas ; plantations en place et rattachées, arrachées ou détachées dans `deleted` ; nom de collection inconnu refusé (400) ;
  - contenants : `kind` (cuve, fût…) ;
  - push : `options`, `vine` et `reception` (ticket saisi hors ligne ; lots créés à la synchro, une seule fois) ; `plantingIds` et `share` passaient déjà par les cibles ; le pull renvoie ces blocs dans `body_json`.
- **API ouverte** (`external/routes.ts`, `contracts/responses/vigne.ts`) : plantations, versions, parcelles viticoles, résumé, récapitulatif de vendange (module Parcellaire) ; réception, analyses, stock d'eau-de-vie, distillation, composition d'un contenu (module Stocks) ; conformité de l'appellation (module Certifications). Schémas repris des contrats des écrans. Écritures et réglages vigne fermés.
- **Propositions** : contrôle d'appellation à blanc (`checks.appellation`, messages compris) ; un accès limité à certaines activités ne peut pas désigner de contenant (chai, cuves de vendange : 422) ; le formulaire web relit le ticket, l'opération de chai et les options d'une proposition (`proposals/proposalDraft.ts`).
- **MCP** (`mcp/vine-tools.ts`, `proposal-tools.ts`) : outils `plantations`, `receptions` et `chai` en lecture ; `proposer_intervention` accepte `options` (code ou libellé), `yeux_par_pied`, `vendange` (ticket, cuves par leur nom) et `chai` (sources, destinations, contenants, mesures, fractions, pertes, marc, eau, TAV visé), sans parcelle pour une opération de chai.
- **Tests** : intégration `vine-mobile-mcp.integration.test.ts` (5 : pull à la demande et arrachage ; ticket hors ligne et re-push sans second lot ; outils de lecture ; vendange et soutirage proposés puis acceptés, refus d'un accès limité ; conformité des réponses ouvertes) ; liste des outils de `mcp.integration.test.ts` ; web `proposals.test.tsx` (vendange proposée, ticket prérempli).
- **Point de contrôle sur les données pilotes** (local, agrégats) : 246 plantations rattachées avec les choix de l'aperçu (146 parcelles cadastrales sûres, 10 ambiguës prises au meilleur candidat, 1 créée) ; pull avec plantations en 12 ms, 187 Ko (89 Ko sans), 3 plantations sans date ; neuf routes ouvertes conformes à leur schéma ; outil `plantations` en 25 ms (4 cépages).
- **Écarts au plan** :
  - le bloc `cellar` ne passe pas par la synchro : une opération de chai hors ligne risquerait des volumes contradictoires ; elle se saisit sur le web ou se propose par l'assistant ;
  - les outils de la vigne sont proposés selon les modules, même à une ferme sans vigne (ils répondent alors « 0 plantation ») ;
  - le changement de règle d'entrée en production (réglages) ne renvoie pas les plantations au mobile ; la première récolte se relit à leur prochaine modification.

### VI14 — Recette sur les données pilotes et documentation (06/12/2026)

- **Recette locale** sur les données de la ferme pilote viticole (hors dépôt, base de test effacée ensuite, script temporaire supprimé ; chiffres agrégés seulement) :
  - **import** : PAC 2025 et 2026 puis CVI, chacun en environ 1 s ; 157 parcelles cadastrales trouvées à l'IGN (146 sûres, 10 ambiguës prises au meilleur candidat, 1 orpheline) ; 246 plantations, 87,8 ha, toutes rattachées ; une activité viticole ; 60 à 63 productions de vigne par campagne (2025 à 2027) ;
  - **travaux 2026** : 60 parcelles viticoles dont 57 en production (84,4 ha) ; taille en guyot double sur les 57 en 0,2 s sans constat ; taille trop chargée (40 yeux par pied) → CG-4 ; désherbage chimique en plein → CG-7 (un traitement réalisé sans produit est refusé, comme ailleurs) ; travail du sol ; contrôle de maturité avec pieds manquants ;
  - **vendange** mécanique de 2 parcelles (2,48 ha, 273 hl, 12 plantations d'origine) en un lot ; récapitulatif par cru (2 crus, rendement conforme), registre CSV ;
  - **vinification** : pressurage (546 l de pertes), fermentation (lot passé en vin), analyse ;
  - **distillation** : 11 premières chauffes de 2 300 l et 4 bonnes chauffes, chacune sous 0,5 s ; bilan de campagne : 25 300 l de vin (24,3 hl AP), 8 811 l de brouillis, 2 379 l d'eau-de-vie (16,65 hl AP), rendement 68,6 % ; date limite 31/03/2027 ;
  - **entonnage** en 6 fûts de 400 l ; stock : 16,65 hl AP en compte 00 ; composition d'un fût remontée à 1 cépage, 2 crus, 2 parcelles, millésime 2026, aucune part inconnue ;
  - **conformité** : campagne 2026 en 14 ms, avertissements CG-4 et CG-7 seulement ; CG-11 à CG-16 non évaluables en 2026 et respectées en 2027 (voir écarts) ; registre phyto disponible.
- **Documentation** : parcours d'une ferme viticole et limites (`docs/vigne.md`), API et recette du chai (`docs/chai.md`), règles RG-VITI-1 à 12 et RG-SYNC-3 (`docs/specifications-metier.md` §7 bis), état de FR-VITI-1 à 4 (`docs/requirements.md`), README, points ouverts 151 à 163 (`claudedocs/points_ouverts.md`, thème 19).
- **Écarts au plan** :
  - pas d'import sur dev.fourmy.org : il attend l'accord de l'exploitant (point 162) ;
  - les chauffes de novembre 2026 appartiennent à la campagne viticole 2027 : le tableau de conformité de la récolte 2026 ne les voit pas (point 153) ;
  - aucun défaut de code trouvé ; seul le script de recette a été corrigé (herbicide à déclarer dans le désherbage).
