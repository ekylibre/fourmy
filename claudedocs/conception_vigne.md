# Vigne et chai — conception

*Conception du 05/12/2026, d'après [`besoins_vigne.md`](besoins_vigne.md) (exigences R-…, CG-1 à 16, décisions V1 à V11). Étape suivante : `/sc:workflow`.*

## 1. Principes

1. **La plantation est une entité datée sous la parcelle** (V2). Une table `vine_plantings` (identité, clé CVI) et des versions `vine_planting_versions` (attributs, parcelle de rattachement, période), sur le modèle de `land_parcels` et `land_parcel_versions`. Surgreffage, déplacement vers une autre parcelle et arrachage créent une nouvelle version : rien n'est écrasé (NF-3). Le bloc `land_parcel_versions.viti` devient un **résumé calculé** (cépage dominant…) : on ne le saisit plus.
2. **La campagne de la ferme ne change pas** (`campaigns`, année civile par défaut). La campagne viticole (V10) est portée par les **dates de la production** (`productions.started_on` = 1ᵉʳ novembre N-1, `stopped_on` = 31 octobre N), qui l'emportent déjà dans `fourmy_production_at` (migration 0063). La date de début de saison se règle par activité. Une ferme mixte garde les dates de ses grandes cultures.
3. **Le chai, ce sont des interventions** (NF-7). Elles ont deux nouvelles formes, `cellar` (opérations de cave) et `distillation`. La réception de vendange est une **intervention de vendange avec un bloc `reception`** : ticket, origines, destinations, analyse. On garde ainsi la synchro mobile, les propositions MCP, l'audit, le journal et l'historique.
4. **Les lots voyagent, les transformations créent des lots enfants.** Un soutirage ou un assemblage déplace des quantités de lots existants d'un contenant à l'autre (mouvements de stock). Un pressurage ou une distillation crée un lot enfant, relié à ses parents par `lot_lineage` avec leur part. La composition d'une cuve (parcelles, plantations, cépages, millésimes, crus) se déduit toujours des mouvements et de la filiation, sans copie.
5. **Le volume, la masse et l'alcool pur sont trois grandeurs séparées.** Les mouvements de chai portent un volume (l), et facultativement les litres d'alcool pur (`pure_alcohol_l`) et la masse (kg). Le TAV d'un contenu vaut alcool pur / volume. Un assemblage, une réduction (ajout d'eau) ou une évaporation donnent donc le bon TAV sans calcul spécial. Le contenu d'une cuve n'additionne plus jamais des kg et des litres (R-CHAI-4).
6. **Les règles d'appellation sont des données** (V9). Le module `certification-refs/appellations/cognac-2022.ts` décrit les seuils datés et la source. L'évaluateur `domain/appellation` renvoie des avertissements. Ils sont rangés dans `interventions.compliance`, qui existe déjà, et regroupés dans un tableau de conformité. Aucune règle ne bloque.
7. **Les données réelles ne sortent pas de la machine** (NF-1). Les fixtures sont générées par un script à partir de données inventées qui reproduisent le format. Les données pilotes se chargent en local par une variable d'environnement qui pointe hors du dépôt.

## 2. Modèle de données

```mermaid
erDiagram
  land_parcels ||--o{ land_parcel_versions : "versions datées"
  vine_plantings ||--o{ vine_planting_versions : "versions datées"
  vine_planting_versions }o--|| land_parcels : "rattachée à (à cette période)"
  vine_planting_versions }o--o| cadastral_parcels_cache : "idu"
  land_parcels ||--o{ productions : "campagne"
  productions }o--|| activities : "vine_farming"
  interventions ||--o{ intervention_parameters : "cibles, intrants, sorties"
  interventions ||--o| "reception (jsonb)" : "ticket de vendange"
  intervention_parameters }o--o| vine_plantings : "attrs.plantingIds"
  lots ||--o{ lot_lineage : "parents"
  lots ||--o{ stock_movements : "mouvements"
  stock_movements }o--o| containers : "cuve, fût"
  containers ||--o{ container_versions : "versions"
  containers ||--o{ cellar_analyses : "analyses, relevés"
  equipments ||--o{ intervention_parameters : "alambic, pressoir (outil)"
```

### 2.1 `vine_plantings` et `vine_planting_versions` (migration 0090)

**`vine_plantings`** (identité, clé stable du CVI) :

| Colonne | Type | Rôle |
|---|---|---|
| `id` | uuid PK | |
| `farm_id` | uuid NOT NULL | RLS `farm_isolation` |
| `cadastral_ref` | text NOT NULL | Référence normalisée `INSEE5-préfixe-section-numéro` (`17999-000-ZB-0045`) |
| `order_no` | text NOT NULL | Numéro d'ordre du CVI (`00001`) |
| `source` | text NOT NULL CHECK (`cvi`, `manual`) | Une plantation saisie à la main (jeune vigne pas encore au CVI) a un `order_no` `M…` |
| UNIQUE | (`farm_id`, `cadastral_ref`, `order_no`) | Clé de réimport (R-CVI-6, NF-2) |

**`vine_planting_versions`** (états datés) :

| Colonne | Type | Rôle |
|---|---|---|
| `id` | uuid PK | |
| `planting_id` | uuid FK ON DELETE CASCADE | |
| `farm_id` | uuid NOT NULL | RLS |
| `land_parcel_id` | uuid FK `land_parcels` NULL | Parcelle viticole de rattachement ; NULL tant qu'elle n'est pas rattachée |
| `area_m2` | numeric NOT NULL | Surface CVI (déclarée) |
| `variety_code`, `variety_label`, `color` | text | Code et libellé des Douanes (`1631`, `UGNI BLANC B`), couleur |
| `rootstock_code`, `rootstock_label` | text NULL | |
| `product_code`, `product_label` | text NULL | `1B608E`, gardé tel quel (R-REF-2) |
| `cru` | text NULL | Dénomination géographique complémentaire (Q15), déduite du libellé produit |
| `planted_on` | date NULL | NULL si inconnue (`9999`) |
| `planting_campaign` | text NULL | `2006-2007` |
| `plant_spacing_cm`, `row_spacing_cm` | integer NULL CHECK (> 0) | |
| `motive` | text NULL | Motif d'encépagement |
| `production_start_override` | int NULL | Première campagne de production saisie à la main ; sinon calculée (§3.2) |
| `status` | text NOT NULL CHECK (`planted`, `grubbed`) | |
| `valid` | tstzrange NOT NULL | EXCLUDE (`planting_id` =, `valid` &&) |

- Indices : (`land_parcel_id`) et gist (`valid`).
- **Pas de géométrie** (V3, leçon d'Ekyviti) : la forme est celle de la parcelle viticole. La parcelle cadastrale sert de référence (§2.2).
- **Événements**, chacun ferme la version en cours et en ouvre une nouvelle :
  - surgreffage : nouveau cépage ;
  - déplacement : nouvelle `land_parcel_id` ;
  - arrachage partiel : nouvelle `area_m2` ;
  - arrachage total : `status = grubbed`, version ouverte sans fin.
- **`land_parcel_versions.viti`** n'est plus écrit par l'API. Le résumé viticole d'une parcelle (calculé dans le domaine, `parcelSummary`, et non par une vue SQL : l'entrée en production dépend des règles d'appellation) donne le cépage dominant, l'âge moyen pondéré, la surface en production et la densité moyenne. La migration Ekylibre, qui ne remplit que `{variety}`, continue de marcher : la carte lit d'abord la vue, puis `viti`.

### 2.2 `cadastral_parcels_cache` (migration 0090)

Cache partagé entre les fermes : ce sont des données publiques, sans RLS, lues et écrites par `fourmy_app` comme `ign_tiles` (réalisé en VI1).

| Colonne | Type |
|---|---|
| `idu` | text PK (14 caractères IGN) |
| `insee`, `prefix`, `section`, `number` | text |
| `contenance_m2` | numeric |
| `shape` | geometry(MultiPolygon, 4326) |
| `fetched_at` | timestamptz |

- Une entrée a 180 jours de validité.
- Une référence introuvable est gardée en **cache négatif** (`shape` NULL) pendant 7 jours.
- Le rattachement d'une parcelle viticole à ses parcelles cadastrales passe toujours par `parcel_references` (`kind = 'cadastre'`), qui existe déjà.

### 2.3 Productions et activités viticoles (migration 0091)

- `activities` gagne `season_start text NULL CHECK (~ '^\d{2}-\d{2}$')`, qui vaut `11-01` par défaut pour `vine_farming` et `wine_making`. Le réglage est par activité.
- Une production viticole de la campagne N a `started_on = (N-1)-11-01` et `stopped_on = N-10-31`, et `cycle = 'perennial'`. Elle est reconduite chaque année par `fourmy_ensure_vine_productions(farm, year)`, appelée à l'ouverture d'une campagne et après un import.
- `productions.attrs` (existe, migration 0062) peut porter la destination PAC (`capPrecision`, `interRow`) lue à l'import (R-PAC-2). `productions.planted_on` (0067) n'est pas utilisé pour la vigne : les dates de plantation sont sur les plantations.
- `farm_settings` gagne la colonne `vine jsonb NOT NULL DEFAULT '{}'` : `{rateKgPerHl, productionDelayYears, maxYield: {[year]: {hlPerHa, cru?}}}`. Elle suit le modèle des colonnes `maintenance` et `onboarding`.

### 2.4 Articles, lots et mouvements (migration 0093)

- **`articles.kind`** gagne `must` (moût), `spirit` (eau-de-vie et brouillis) et `byproduct` (marc, lies, têtes, secondes, queues). On garde `harvest` (vendange) et `wine`.
- **`stock_movements`** gagne :
  - `pure_alcohol_l numeric NULL` : litres d'alcool pur, même signe que `quantity` ;
  - `mass_kg numeric NULL` : masse mesurée ou estimée, pour la vendange ;
  - `measure jsonb NULL` : par exemple `{volume: "measured" | "estimated", mass: …, rateKgPerHl}` (V8).
- **Valeurs de `stock_movements.cause`** : on ajoute `loss` (évaporation, lies, casse), à part de `adjustment`, pour que le bilan de chai les distingue.
- **`lots.attrs`**, schéma zod `cellarLotAttrs` :
  - `vintage` (millésime) et `stage` (`harvest`, `must`, `wine`, `brouillis`, `fraction`, `spirit`) ;
  - `fraction` : `heads`, `heart`, `seconds`, `tails` ;
  - `origins` : `{plantingId, landParcelId, share}[]`, **seulement sur les lots de vendange** ;
  - `ageAccountOverride` et `reserve` (réserve climatique, Q14).
  - Les autres lots retrouvent leurs origines par `lot_lineage`.
- **`lot_lineage`** est enfin écrit par l'API, par les transformations (§3.4).

### 2.5 Contenants (migration 0094)

- `container_versions.kind` gagne `vat` (foudre) et `cask` (fût), en plus de `tank`, `silo` et `barrel`. `barrel` est l'ancien nom de `cask` : il reste lisible, mais on n'en crée plus.
- `container_versions` gagne `material text NULL` (`stainless`, `concrete`, `fiberglass`, `oak`…) et `attrs jsonb NULL`, qui porte pour un fût : origine du bois, chauffe, année, état (`new`, `red`, `old`).
- `containers` gagne :
  - `code text NULL`, le numéro peint sur le fût, UNIQUE (`farm_id`, `code`) ;
  - `retired_on date NULL` (réforme).
- Les **alambics et pressoirs** sont des **matériels** (`equipments`, qui existe déjà), avec `attrs.still = {boilerHl, chargeHl, firstHeatingOnly}` ou `attrs.press = {kind: "pneumatic" | "continuous" | …}`. Ils sont choisis comme **outils** des interventions (CG-9, CG-13), et l'entretien et les compteurs des matériels leur servent tels quels (Q12).

### 2.6 `cellar_analyses` (migration 0094)

| Colonne | Type | Rôle |
|---|---|---|
| `id` | uuid PK | |
| `farm_id` | uuid NOT NULL | RLS |
| `container_id` | uuid NULL | Cuve ou fût analysé |
| `intervention_id` | uuid NULL | Analyse rattachée à une réception ou à une chauffe |
| `sampled_at` | timestamptz NOT NULL | |
| `kind` | text CHECK (`maturity`, `harvest`, `must`, `fermentation`, `wine`, `spirit`) | |
| `values` | jsonb NOT NULL | `{indicator: value}` (§2.7) |
| `lab`, `document_id` | text, uuid NULL | Laboratoire et bulletin PDF joint |

- Les **relevés de fermentation** (densité, température) sont des analyses de kind `fermentation` (R-CHAI-3).
- Les **contrôles de maturité au vignoble** (R-INT-6) ont kind `maturity`, avec `land_parcel_id` dans `values.scope`.

### 2.7 Indicateurs

Liste fermée dans `contracts/cellar.ts`, avec leur unité :

| Indicateur | Unité |
|---|---|
| `potential_abv`, `abv` | % vol |
| `density` | (sans unité) |
| `temperature_c` | °C |
| `ph` | (sans unité) |
| `total_acidity` | g H₂SO₄/l |
| `volatile_acidity` | meq/l |
| `malic_acid` | g/l |
| `sugar` | g/l |
| `yan` | mg/l (azote assimilable) |
| `so2_free`, `so2_total` | mg/l |
| `berry_weight` | g |
| `health_status` | `healthy`, `minor`, `major` |
| `tasting` | texte |

Une valeur hors de sa plage plausible avertit, sans bloquer.

## 3. Domaine (`packages/domain/src/vine/` et `cellar/`)

### 3.1 CVI (`vine/cvi.ts`)

- `normalizeCadastralRef("170999   ZB0045")` renvoie `{insee: "17999", prefix: "000", section: "ZB", number: "0045"}`.
  - L'INSEE du CVI a 6 caractères : on retire le 3ᵉ (`170999` → `17999`), puis on vérifie qu'il est égal à la colonne « Code INSEE ».
  - La section fait 1 ou 2 lettres ; on la complète à 2 avec un `0` à gauche, au format IGN.
  - Le numéro fait 4 chiffres.
- `parsePlantingYear` : `9999` donne null.
- `parseFrenchDecimal`.
- `cviDiff(existing, incoming)` → `{added, updated (champs modifiés), missing}` pour R-CVI-6.
- Contrôles de R-CVI-5 : `checks(plantings, cadastralCache)` renvoie la liste des avertissements.

### 3.2 Plantation (`vine/planting.ts`)

- `density = 10 000 / (row_m × plant_m)` et `theoreticalPlants = density × area_ha`.
- `firstProductionCampaign(planting, rule)` (V11) :
  - par défaut, la règle vient du produit. Cognac : année de plantation + 2 si la plantation est faite au plus tard le 31 juillet, + 3 sinon ;
  - sans règle connue, on prend le délai réglé pour la ferme (`farm_settings.vine.productionDelayYears`, 2 par défaut) ;
  - `production_start_override` l'emporte ;
  - une date inconnue donne « en production », avec un avertissement.
- `isProductive(planting, campaign)`.
- `parcelSummary(versions, day)` sert la vue de §2.1 (cépage dominant et âge moyen pondérés par la surface).

### 3.3 Rapprochement CVI × PAC × cadastre (`vine/reconcile.ts`)

Fonction pure. Entrées : les plantations, les géométries cadastrales et les parcelles PAC `VRC` (ou les parcelles viticoles existantes).

1. Pour chaque parcelle cadastrale, calcul de l'aire d'intersection avec chaque parcelle PAC.
2. Rattachement :
   - **sûr** si une parcelle PAC couvre au moins 80 % de la parcelle cadastrale, ou si sa surface CVI tient dans l'intersection à 10 % près ;
   - **ambigu** si plusieurs parcelles couvrent chacune au moins 20 %. On propose la plus grande, en indiquant si le CVI a plusieurs plantations qu'on pourrait répartir ;
   - **orphelin** sinon.
3. Parcelles PAC `VRC` sans plantation.
4. Les trois surfaces par parcelle (R-RAP-3) et leurs écarts en % ; un écart > 10 % avertit.
5. Le nom proposé vient du lieu-dit majoritaire, avec le cépage ou un numéro en cas de doublon (R-RAP-5).

La géométrie est calculée par turf, déjà utilisé par `carto`. Les seuils sont des paramètres, testés sur des cas synthétiques.

### 3.4 Chai (`cellar/`)

- **`contents.ts`** :
  - `containerContents(movements, at)` → par lot : volume (l), alcool pur (l) et TAV calculé. Seules les quantités en volume comptent (l ou hl, convertis) : les autres unités sont ignorées et signalées. Cela corrige `stock.ts`.
  - `withdraw(contents, volumeL)` → la part prélevée sur chaque lot, au prorata. Un soutirage partiel d'une cuve qui contient plusieurs lots en prend proportionnellement à chacun.
- **`operations.ts`**, une fonction par opération. Chacune renvoie les mouvements à écrire, les lots enfants et leur filiation :

| Opération | Mouvements | Lots |
|---|---|---|
| `transfer(from, to[], volume, loss)` | − dans la source, + dans les destinations, `loss` à part | Les mêmes lots |
| `blend(sources[], to)` | Plusieurs `transfer` | Les mêmes lots |
| `press(harvestLots, outputs{juice, pressJuice, pomace})` | − vendange, + moût, + marc | Lots enfants de stage `must`, filiation selon la part de chaque lot de vendange |
| `ferment(container)` | Aucun mouvement de volume | Le lot passe de stage `must` à `wine` (nouvelle version d'attrs datée dans l'audit) |
| `addition(container, inputs)` | Sortie de stock de l'intrant (comme un traitement) | — |
| `distill(charge[], fractions[])` | − vin, brouillis ou fractions recyclées ; + chaque fraction avec volume et TAV, donc alcool pur | Lots enfants ; filiation au prorata de l'**alcool pur** apporté |
| `reduce(container, waterL)` | + volume sur les lots présents, alcool pur inchangé | — |
| `inventory(container, measured{volume, abv})` | Écart en `loss` (évaporation) ou `adjustment` | — |

- **`composition.ts`** : `resolveComposition` existe déjà ; il faut le brancher sur la filiation. La composition par plantation, cépage, cru et millésime remonte des lots de vendange en multipliant les parts.
- **`age-account.ts`** (V7) :
  - `ageAccount(vintage, at)` : compte 00 jusqu'au 31 mars N+1 inclus, puis compte 0 à partir du 1ᵉʳ avril N+1, et un compte de plus chaque 1ᵉʳ avril ;
  - pour un contenu : le compte **le plus jeune** de ses lots, pondéré par l'alcool pur ;
  - `ageAccountOverride` l'emporte ;
  - la règle est une donnée de `certification-refs`, à valider avec Fabien (Q2).
- **`balance.ts`** : bilan de campagne de distillation (hl et hl AP entrés et sortis, rendement) et récapitulatif de vendange (R-REC-7). Volume ramené à 10 % vol : `volume × TAV / 10`.

### 3.5 Règles d'appellation (`appellation/`)

- `certification-refs/src/appellations/cognac-2022.ts` décrit chaque règle CG-n : `{id, label, source: "NOR AGRT2226500A §…", appliesTo: productCode prefix | label regex, params}`. Les seuils sont datés (`validFrom`) pour les révisions du cahier des charges.
- `appellation/evaluate.ts` porte un évaluateur par point de contrôle :
  - `onImport(plantings)` : CG-1 et CG-2 ;
  - `onIntervention(intervention, context)` : CG-5, CG-7, CG-9, CG-10, CG-12, CG-13, CG-14 et CG-15 ;
  - `onAnalysis` : CG-11 ;
  - `onCampaign(farm, campaign)` : CG-3 (taille absente), CG-6 et CG-8 (rendement) ;
  - `onContainer` : CG-16.
- Chaque évaluateur renvoie `{ruleId, severity: "warning", message, refs}`, ajouté à `interventions.compliance.appellation[]`.
- Le rendement annuel maximal (CG-8, Q13) est saisi par la ferme à chaque campagne, dans `farm_settings.vine.maxYield[year] = {hlPerHa, cru?}`. Sans valeur, on ne contrôle que le butoir de 160 hl/ha.

## 4. Imports et assistant

### 4.1 Lecteur CVI (`packages/importers/src/cvi.ts`)

- `IMPORT_FORMATS` gagne `cvi`. `detect.ts` reconnaît un CSV `;` dont les en-têtes contiennent « Numéro d'exploitation » et « Référence cadastrale de la parcelle ». Le BOM et les fins de ligne CRLF sont tolérés.
- `ImportBundle` gagne `vinePlantings: BundleVinePlanting[]`, dans le même format que les lignes du CVI, avec la référence déjà normalisée. `farm` donne le CVI et le SIRET (R-CVI-2).
- La lecture est pure et sans réseau ; elle produit des avertissements par ligne.

### 4.2 TelePAC (`telepac.ts`, `import-reconcile.ts`)

- On lit aussi `precision` et l'attribut `inter-rang` de `culture-principale`, rangés dans `BundleCapRef.crop.precision`.
- `import-reconcile.ts`, deux corrections :
  - la famille et la nature viennent de `lexicon_productions.family`. Si la famille est `vine_farming`, la nature vaut `vine`, et l'on ne force plus `plant_farming` ;
  - on ajoute une table de secours des codes PAC de vigne (`VRC`, `VRN`, `VRT`, `RVI`… à vérifier dans la nomenclature 2026, Q7) vers `vine_farming`, pour le cas où Lexicon ne connaîtrait pas le code.
- Une production de vigne déjà présente sur la parcelle pour la campagne précédente est **reconduite** : on ne crée ni nouvelle parcelle ni doublon (R-PAC-4).

### 4.3 Rapprochement côté API (`apps/api/src/repos/vine-import.ts`)

1. `prepareVineImport(bundle)` : normalise et récupère la géométrie cadastrale de chaque référence. Les appels vont à l'**API Carto** `/cadastre/parcelle?code_insee=&section=&numero=` (en ajoutant `com_abs` si le préfixe n'est pas `000`), avec 5 appels en parallèle au plus et le cache de §2.2. On l'ajoute à `geo-ign/apicarto.ts` sous le nom `fetchCadastralParcelByRef`.
2. Appel de `reconcile` (§3.3), avec les parcelles PAC `VRC` de la même session d'import, ou à défaut les parcelles viticoles existantes de la ferme.
3. Le résultat va dans l'aperçu de la session d'import, comme les autres formats : rattachées, ambiguës, orphelines, PAC sans CVI, écarts.
4. `applyVineImport(session, choices)`, en une transaction :
   - crée ou met à jour les parcelles (orphelines : forme cadastrale) et les `parcel_references` cadastre ;
   - crée les plantations et leurs versions, ou applique le diff R-CVI-6. Une plantation disparue du CVI n'est arrachée qu'après confirmation, à la date choisie ;
   - crée les activités (Q10 : une par groupe de produit par défaut, Cognac, Pineau ou Vin, regroupable) et les productions de la campagne ;
   - écrit l'audit et l'événement `vine.import.applied` dans l'outbox.

NF-4 (moins de 30 s pour 250 lignes) : 157 références à 5 en parallèle, à environ 300 ms chacune, prennent environ 10 s à froid ; avec le cache, moins d'une seconde.

### 4.4 Assistant de premier démarrage

- `STEPS` gagne l'étape `vine` (« Vigne »), entre `matching` et `settings`. Elle n'est **visible** que si le bundle contient `vinePlantings` ou une production `vine_farming` (V4) ; la frise se calcule à partir de l'état.
- Le contenu de l'étape :
  1. **Carte** : les parcelles colorées selon le rattachement (sûr, ambigu, orphelin), avec les plantations en liste latérale.
  2. **Ambiguës** : choisir la parcelle, ou répartir les plantations entre les parcelles candidates.
  3. **Orphelines** : créer la parcelle sur la forme cadastrale, rattacher à une parcelle voisine, ou ignorer.
  4. **Regrouper et séparer** : on réutilise la découpe et la fusion de l'assolement (`carto`).
  5. **Activités** : la proposition par produit, modifiable.
  6. **Chai** (facultatif, R-ONB-3) : bâtiments, cuves, fûts en série et alambics, ou « plus tard ».
- L'ordre des imports devient Geofolia, DAPLOS, **CVI + TelePAC** (appliqués ensemble), puis les interventions. Ainsi, une vigne n'est jamais créée d'abord comme grande culture (R-ONB-4).
- `farm_settings.onboarding` mémorise les choix de l'étape `vine`, pour la reprise.

Hors de l'assistant, **Imports → CVI** propose le même écran pour un réimport (R-CVI-6).

## 5. Interventions

### 5.1 Catalogue (`contracts/procedures.ts`)

- Deux nouvelles formes : `cellar` et `distillation`.
- Une nouvelle catégorie : `cellar`.
- **Vigne**, procédures ajoutées à la catégorie `vine` (R-INT-1) :

| Forme | Procédures |
|---|---|
| work | `vine_pre_pruning`, `vine_leaves_removing`, `vine_grapes_removing`, `vine_pulling`, `vine_layering`, `vine_uncompacting`, `vine_trellising_maintenance`, `vine_wire_tension`, `vine_trellising_destruction`, `vine_sleeves_net_protecting`, `vine_frost_protecting` (intrants `other`), `earth_work` |
| treatment | `vine_chemical_weeding`, `vine_capsuls_dispersing` (phyto) |
| fertilization | `vine_leaves_fertilizing` (fertilizer, phyto) |
| sowing | `vine_grafting` (surgreffage, intrant `other` : greffons) |
| work + irrigation | `vine_watering`, `vine_watering_with_fertilizing`, `vine_watering_installation` |

- **Chai** (`cellar`) :
  - `grape_pressing` (pressurage) ;
  - `must_settling` (débourbage) ;
  - `fermentation` (levurage et suivi) ;
  - `partial_wine_transfer` et `complete_wine_transfer` (soutirages) ;
  - `wine_blending` (assemblage) ;
  - `enological_addition` (ajout d'intrants : `sulfur_addition` et `chaptalization` restent lisibles par la migration et sont ramenés ici) ;
  - `spirit_casking` (entonnage) ;
  - `spirit_reduction` (réduction) ;
  - `cellar_inventory` (inventaire, pertes) ;
  - `bulk_delivery` (sortie vers un tiers, R-DIS-2).
- **Distillation** (`distillation`) : `first_heating` (première chauffe) et `second_heating` (bonne chauffe).
- Les libellés français vont dans `procedure-labels.ts`, les icônes Agric dans `procedure-icons.ts`.
- **Options métier** (R-INT-2) : un champ `options` par procédure dans le catalogue, par exemple `vine_pruning: ["guyot_simple", "guyot_double", "cordon", "gobelet", "formation", "finishing"]`. La valeur choisie va dans une nouvelle colonne `interventions.options text[] NOT NULL DEFAULT '{}'` (migration 0092), contrôlée par le catalogue. On ne touche pas à `purposes` : il reste réservé aux motifs de traitement, qui alimentent le registre phyto.

### 5.2 Cibles et plantations (R-INT-3)

- La cible reste la parcelle (`ref_type = 'land_parcel'`) avec `working_zone`.
- `intervention_parameters.attrs.plantingIds?: uuid[]` permet de restreindre une intervention à certaines plantations. La surface travaillée vaut alors la somme de leurs surfaces.
- La **cible d'une opération de chai** est un contenant (`ref_type = 'container'`, déjà accepté). Les intrants et les sorties portent `from.containerId` et `to.containerId`, qui existent déjà.

### 5.3 Réception de vendange (R-REC)

Une vendange (`manual_vine_harvest` ou `mecanical_vine_harvest`) peut porter un bloc **`interventions.reception jsonb`** (migration 0094) :

```ts
reception: {
  ticketNo: string;            // auto « R2026-0042 », modifiable
  receivedAt: string;          // ISO
  massKg?: number; volumeHl?: number;   // au moins l'un des deux (V8)
  rateKgPerHl: number;         // taux retenu (réglage de la ferme, cépage, mode)
  estimated: "mass" | "volume" | null;
  harvestMode: "manual" | "mechanical";
  transport?: { vehicle?: string; durationMin?: number; dock?: string };
  lastLoad?: boolean;
  analysis: { potential_abv: number; ph?: number; total_acidity?: number; … };
  notes?: string;
}
```

- **Origines** : ce sont les **cibles** de l'intervention, avec `attrs.share` (part, total égal à 1) et `attrs.plantingIds`. La répartition au prorata des surfaces est proposée par `domain/vine/reception.ts`, puis modifiable ; une somme différente de 1 est refusée (R-REC-2).
- **Destinations** : ce sont les **sorties** `harvest` avec `to.containerId` et une quantité en hl. Le pressoir est un **outil**, avec `attrs.press = {program, startedAt}`.
- À l'enregistrement, chaque destination crée un **lot de vendange** :
  - `attrs = {vintage, stage: "harvest", origins}`, où `origins` vient des cibles et de leurs parts ;
  - un mouvement `+volume` dans la cuve, avec `mass_kg` au prorata et la `measure` du ticket.
- L'analyse est copiée dans `cellar_analyses` (kind `harvest`, `intervention_id`) pour les courbes et les filtres.
- **Registre de réception** : `GET /harvest-receptions?campaign=` liste les vendanges qui ont un bloc `reception` (CSV et PDF, comme le registre phyto).

### 5.4 Opérations de chai et distillation

- Le formulaire d'une forme `cellar` comporte :
  - la source (un contenant, ou plusieurs pour un assemblage) ;
  - les destinations, avec leurs volumes ;
  - les pertes ;
  - les intrants œnologiques (dose en g/hl, n° de lot) ;
  - une analyse facultative.
- `completeIntervention` (`repos/interventions.ts`) appelle la fonction de `domain/cellar/operations.ts` qui correspond, et écrit ses mouvements, ses lots et sa filiation. Les règles de forme vont dans `intervention-rules.ts` :
  - le volume sorti doit égaler le volume entré moins les pertes, à 0,5 % près ;
  - une destination ne peut pas dépasser sa capacité (avertissement).
- Le formulaire d'une forme `distillation` comporte :
  - l'alambic (outil) et la charge (contenants sources, avec volume et TAV) ;
  - les fractions : nature, volume, TAV, destination ;
  - l'heure de début et de fin.
- L'alcool pur se calcule par fraction. Le **rendement en alcool** (AP sorti / AP entré) est affiché ; s'il dépasse 100 %, on avertit.

### 5.5 Mobile et MCP

- La synchro mobile (`contracts/sync.ts`) transporte les nouveaux blocs (`reception`, `plantingIds`) et la liste des contenants. La saisie d'un ticket se fait hors ligne. Les lots sont créés côté serveur à la synchro, comme les récoltes aujourd'hui.
- Côté MCP et API externe :
  - nouvelles lectures : `plantations` (par parcelle), `chai` (contenus, compte d'âge, hl AP), `receptions` ;
  - la proposition d'intervention accepte les formes `cellar` et `distillation`, et la vendange avec réception (NF-6, dictée d'un ticket).

## 6. API (sous `/api/v1/farms/:farmId`)

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/vine/plantings?at=&landParcelId=` | Plantations à une date |
| PATCH | `/vine/plantings/:id` | Correction (attributs, `production_start_override`, référence cadastrale) ; nouvelle version datée |
| POST | `/vine/plantings/:id/move` | Rattacher à une autre parcelle |
| GET | `/vine/parcels/:landParcelId/summary?at=` | Résumé (§3.2) et trois surfaces |
| POST | `/imports` (existe) | Accepte `cvi` ; l'aperçu contient la section `vine` |
| PUT | `/imports/:id/vine-choices` | Choix de l'étape `vine` (rattachements, regroupements, activités) |
| GET, POST, PATCH | `/containers`, `/containers/:id` | Créer, modifier, réformer (R-CHAI-1) |
| POST | `/containers/batch` | Fûts en série : `{prefix, from, to, capacityL, kind, material, attrs}` |
| GET | `/containers/:id/contents?at=` (existe) | Ajoute l'alcool pur, le TAV, le compte d'âge et la composition par origine |
| GET, POST | `/cellar/analyses` | Analyses et relevés |
| GET | `/cellar/stock?at=&groupBy=age_account\|container\|place` | Stock d'eau-de-vie en hl AP (R-DIS-4) |
| GET | `/harvest-receptions?campaign=` (+ `.csv`, `.pdf`) | Registre de réception |
| GET | `/vine/harvest-summary?campaign=` | Récapitulatif de vendange (R-REC-7, CG-8) |
| GET | `/vine/compliance?campaign=` | Tableau de conformité de l'appellation |
| GET, PUT | `/farm/settings/vine` | Taux kg/hl, délai d'entrée en production, rendement annuel, début de saison |

- Toutes les écritures passent par `requireOwner` ; un rôle `worker` saisit les interventions et les tickets, comme aujourd'hui.
- Les contrats zod vont dans `contracts/src/vine.ts` et `contracts/src/cellar.ts`.

## 7. Interface web

| Écran | Emplacement | Contenu |
|---|---|---|
| Fiche parcelle, onglet **Plantations** | `features/parcels/` | Tableau des plantations (cépage, porte-greffe, année, âge, écarts, densité, surface, produit, cadastre), surface en production et jeunes vignes, les trois surfaces, historique (surgreffage, arrachage) |
| **Carte** | `features/map/` | Couches « cépage », « âge » et « produit » pour les parcelles viticoles (R-PLT-2) |
| **Imports → CVI** | `features/imports/` | Même écran que l'étape `vine` de l'assistant |
| **Vendanges** | `features/vine/HarvestPage.tsx` | Registre des tickets, saisie rapide d'un ticket (formulaire d'intervention en mode réception), récapitulatif par parcelle, cépage et cru, avec le rendement maximal |
| **Chai** (ancienne « Cuverie ») | `features/cellar/` | Jauges par bâtiment pour les cuves et les fûts (vue grille condensée au-delà de 50 fûts), fiche contenant (contenu, composition, TAV, hl AP, compte d'âge, analyses, courbe de fermentation, mouvements), boutons d'opération qui ouvrent le formulaire prérempli |
| **Distillation** | `features/cellar/DistillationPage.tsx` | Chauffes de la campagne par alambic, bilan (hl et hl AP), alerte du 31 mars (CG-12) |
| **Eaux-de-vie** | `features/cellar/SpiritsPage.tsx` | Stock en hl AP par compte d'âge, contenant et emplacement, à une date |
| **Conformité Cognac** | `features/certification/` | Nouvel onglet à côté de HVE et AB : règles CG-n, état et liens vers les saisies |
| **Réglages Vigne** | `features/farm/` | Taux kg/hl, délai d'entrée en production, rendement annuel par campagne |

- Le menu ajoute **Vigne** (Vendanges, Plantations) et renomme **Cuverie** en **Chai**. La route `/cellar` est gardée, et l'alias `cuverie` aussi.

## 8. Correspondance des besoins

| Besoins | Conception |
|---|---|
| R-CVI-1 à 7 | §3.1, §4.1, §4.3, §2.2 |
| R-PAC-1 à 4 | §4.2, §2.3 |
| R-RAP-1 à 5 | §3.3, §4.3, §4.4 |
| R-PLT-1 à 5 | §2.1, §2.3, §3.2, §7 |
| R-INT-1 à 7 | §5.1, §5.2 ; R-INT-6 → §2.6 ; R-INT-7 → `cycle = perennial` (§2.3) |
| R-REC-1 à 7 | §5.3, §3.4 (`balance.ts`) |
| R-CHAI-1 à 5 | §2.4 à §2.6, §3.4, §5.4, §7 |
| R-DIS-1 à 5 | §2.5, §3.4 (`distill`, `age-account`), §5.4, §7. Pineau (R-DIS-5) : mutage = `wine_blending` d'un moût et d'une eau-de-vie, sans écran dédié (Q9) |
| R-ONB-1 à 4 | §4.4 |
| R-REF-1 à 3 | §2.1 (codes Douanes) ; Lexicon `vine_varieties` en enrichissement facultatif (Q11) ; `phenological_stages` chargé dans `lexicon` |
| CG-1 à 16 | §3.5 |
| NF-1 | §1.7, §9 |
| NF-2, NF-3 | Clé CVI (§2.1), versions datées partout |
| NF-4 | §4.3 (cache, appels en parallèle) |
| NF-5, NF-6 | §5.5 |

## 9. Tests

- **Fixtures synthétiques** : `packages/importers/test/fixtures/cvi-synthetique.csv` (environ 40 lignes) et `telepac-vigne-synthetique.xml`. Elles sont produites par `scripts/gen-vine-fixtures.ts` à partir de communes et de géométries **inventées**, dans un carré de Lambert 93 hors de toute zone réelle. Elles couvrent :
  - plusieurs plantations par parcelle ;
  - `9999` ;
  - un porte-greffe vide ;
  - une section sur 2 lettres et un préfixe différent de `000` ;
  - une plantation orpheline et une ambiguë ;
  - une parcelle `VRC` sans CVI ;
  - une jeune vigne plantée avant et une plantée après le 31 juillet ;
  - un Pineau et un vin rouge.
- **Domaine** (vitest, sans base) :
  - normalisation, diff CVI, densité, entrée en production ;
  - rapprochement (seuils) ;
  - `withdraw`, chaque opération de chai, assemblage, TAV et alcool pur, réduction, distillation (filiation pondérée par l'alcool pur) ;
  - compte d'âge aux bornes du 31 mars et du 1ᵉʳ avril ;
  - chaque règle CG-n.
- **API** (intégration PostgreSQL, `setupFarm`) :
  - import CVI et TelePAC, puis réimport ;
  - RLS sur les nouvelles tables ;
  - réception avec poids seul, volume seul, ou les deux ;
  - chaîne complète vendange → pressurage → fermentation → soutirage → assemblage → première chauffe → bonne chauffe → entonnage → inventaire, avec la composition et les hl AP vérifiés à chaque étape.
  - Un mock d'API Carto fournit le cadastre (pas de réseau en CI).
- **Web** (vitest + MSW) : étape `vine` de l'assistant, onglet Plantations, ticket de réception, fiche d'un contenant. **E2E** Playwright : parcours US-V1 puis US-V5 sur les fixtures synthétiques.
- **Essai sur les données pilotes**, en local seulement :
  - `FOURMY_PILOT_DATA=~/projects/ekylibre/donnees-fabien pnpm --filter @fourmy/api test:pilot` lance un test ignoré par défaut (`describe.skipIf(!process.env.FOURMY_PILOT_DATA)`) qui vérifie les chiffres de US-V1 (246 plantations, 87,81 ha, 1,97 ha de jeunes vignes) ;
  - ensuite, un import manuel dans la ferme de dev.
  - Aucune sortie de ce test n'est commitée.

## 10. Risques et points d'attention

| Risque | Parade |
|---|---|
| Une référence cadastrale du CVI ne se trouve plus au cadastre (division, remembrement) | Cache négatif, saisie corrigée de la référence (R-CVI-4), rattachement manuel |
| Le format CSV des Douanes change | Lecture par **noms** de colonnes et non par position ; une colonne inconnue avertit sans rejeter, contrairement à Ekylibre |
| Le volume d'une cuve devient faux une fois le kg séparé des litres | Une migration de données recalcule les contenus repris d'Ekylibre (unité `liter` : rien ne change) ; test de non-régression sur la ferme de démo |
| La campagne viticole (novembre) et la campagne civile de la ferme sont confondues dans les rapports existants (temps de travaux, registre phyto) | Ces rapports filtrent déjà par production datée, ou par date ; à vérifier un par un dans le plan (liste dans `workflow_vigne.md`) |
| Écrans lents avec plusieurs centaines de fûts | Vue grille virtualisée ; contenus calculés en SQL (agrégats par contenant), pas dans le navigateur |
| La règle du compte d'âge est mal comprise (Q2) | Donnée dans `certification-refs`, `ageAccountOverride` par lot, validation avec Fabien avant la mise en production |
| La filiation se complique sur plusieurs années (recyclage des fractions) | Filiation pondérée par l'alcool pur, testée sur une chaîne de 10 chauffes ; composition calculée à la demande avec un plafond de profondeur et un cache par contenant et par jour |
| Fuite de données pilotes dans le dépôt | Données hors du dépôt, fixtures générées, vérification `git grep` des identifiants pilotes dans la CI locale avant chaque PR |

## 11. Ordre de construction (pour `/sc:workflow`)

1. **Socle vigne** : migrations 0090 et 0091 (numéros définitifs dans `workflow_vigne.md` §1), domaine CVI et plantation, lecteur CVI, TelePAC en vigne, rapprochement, étape `vine` de l'assistant, onglet Plantations. → US-V1 à V3.
2. **Interventions au vignoble** : catalogue, options, `plantingIds`, conformité CG-1 à 7. → US-V4.
3. **Contenants et réception** : migrations 0093 et 0094, API des contenants (et en série), contenus en volume et alcool pur, réception de vendange, registre et récapitulatif. → US-V5.
4. **Vinification** : forme `cellar`, opérations, filiation, analyses, page Chai. → US-V6.
5. **Distillation et eaux-de-vie** : forme `distillation`, entonnage, réduction, inventaire, compte d'âge, page Eaux-de-vie, CG-11 à 16. → US-V7.
6. **Finitions** : conformité Cognac (tableau), mobile et MCP, documentation utilisateur `docs/vigne.md` et `docs/chai.md`, essai complet sur les données pilotes. → US-V8.
