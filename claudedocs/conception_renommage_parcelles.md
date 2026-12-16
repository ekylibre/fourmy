# Conception : renommer une parcelle, ses cultures et ses plantations

*Issue [#221](https://github.com/ekylibre/fourmy/issues/221). Besoins : `claudedocs/besoins_renommage_parcelles.md` (F1 à F33, N1 à N6, décisions D1 à D13 du 16/12/2026). Conception du 16/12/2026.*

## 1. Principe : un nom enregistré, calculé par la base

Les cultures (`productions`) et les plantations (`vine_plantings`) reçoivent
une colonne `name` et un mode `name_mode` (`default` ou `manual`).

Le **nom par défaut est calculé par une fonction SQL**, une seule, appelée :

- par un déclencheur à la création, quand le nom n'est pas fourni ;
- par l'API pour les aperçus (renommage, convention) et pour l'application
  d'un renommage.

Pourquoi en SQL : il existe huit endroits qui créent des cultures, dont deux
hors de l'API TypeScript (fonction `fourmy_ensure_vine_productions` et
migrateur Ekylibre) :

| Endroit | Fichier |
|---|---|
| Activités | `apps/api/src/repos/activities.ts:219` |
| Fiche parcelle | `apps/api/src/repos/parcel-sheet.ts:102` |
| Assolement (validation) | `apps/api/src/repos/crop-plans.ts:819` |
| Imports DAPLOS, Geofolia, TelePAC | `apps/api/src/repos/import-apply.ts:172` et `:187` |
| Import CVI | `apps/api/src/repos/vine-import.ts:576` |
| Recopie des cultures de vigne | `packages/db/migrations/0092_vine_season.sql:84` |
| Migrateur Ekylibre | `packages/migrator-ekylibre/src/migrate.ts:302` |

Un déclencheur les couvre tous sans les modifier, et les aperçus utilisent
le même moteur que la création : pas de double implémentation.

Le nom **n'est jamais recalculé de lui-même** (D7) : seules trois actions
de l'utilisateur le changent (renommage avec cascade, retour au nom par
défaut, application d'une convention).

## 2. Données (migration `0101_naming.sql`)

### 2.1 Cultures

```sql
ALTER TABLE productions
  ADD COLUMN name      text,
  ADD COLUMN name_mode text NOT NULL DEFAULT 'default' CHECK (name_mode IN ('default', 'manual'));
-- Remplissage (§ 2.5), puis :
ALTER TABLE productions ALTER COLUMN name SET NOT NULL,
  ADD CONSTRAINT productions_name_len CHECK (length(btrim(name)) BETWEEN 1 AND 200);
```

Pas de colonne d'ordre (D8). L'ordre se calcule à la lecture :
`ORDER BY coalesce(planted_on, started_on) NULLS LAST, created_at`. C'est la
« date de semis ou de plantation » des besoins. Une colonne serait à tenir à
jour à chaque changement de date, pour le même résultat.

### 2.2 Plantations

```sql
ALTER TABLE vine_plantings
  ADD COLUMN name      text CHECK (name IS NULL OR length(btrim(name)) BETWEEN 1 AND 200),
  ADD COLUMN name_mode text NOT NULL DEFAULT 'default' CHECK (name_mode IN ('default', 'manual'));
```

Le nom est porté par l'identité de la plantation (`vine_plantings`), pas par
ses versions : un changement de version (arrachage partiel, correction du
CVI) ne le change pas (D7).

`name` reste **nullable** pour les plantations : une plantation du CVI qui
n'est pas encore rattachée à une parcelle n'a ni parcelle ni culture pour
construire son nom. Elle le reçoit à son premier rattachement (§ 3.5). En
attendant, l'affichage montre « cépage année », comme aujourd'hui.

### 2.3 Convention de la ferme

```sql
ALTER TABLE farm_settings ADD COLUMN naming jsonb NOT NULL DEFAULT '{}';
```

Contenu (contrat `namingSettings`, `packages/contracts`) :

```json
{
  "fieldCrops": { "production": "{parcel} - {activity} - {campaign}" },
  "vine":       { "production": "{parcel} - {activity}",
                  "planting":   "{production} - {variety} {plantingYear}" }
}
```

Un objet vide ou une clé absente vaut le modèle par défaut (F30). Les
modèles par défaut sont écrits **une seule fois, dans la fonction SQL**
(§ 3.1) ; le contrat TypeScript les lit par `GET /settings/naming`, qui
renvoie la convention complétée.

Les variables sont enregistrées sous une **clé technique** ; l'écran les
montre en français :

| Clé | Écran | Valeur | Pour |
|---|---|---|---|
| `{parcel}` | parcelle | `land_parcels.name` | cultures, plantations |
| `{activity}` | activité | `activities.name` | cultures, plantations |
| `{campaign}` | campagne | `campaigns.year` | cultures |
| `{sowingDate}` | date de semis | `coalesce(planted_on, started_on)`, JJ/MM/AAAA | cultures |
| `{production}` | culture | nom de la culture de vigne de la parcelle (§ 3.4) | plantations |
| `{variety}` | cépage | `variety_label` | plantations |
| `{plantingYear}` | année de plantation | année de `planted_on` | plantations |
| `{rootstock}` | porte-greffe | `rootstock_label` | plantations |
| `{product}` | produit | `product_label` (AOC/IGP) | plantations |

### 2.4 Filière

La filière d'une culture se déduit de son activité (N-a des besoins) :
`activities.family = 'vine_farming'` → vigne ; sans activité,
`productions.nature = 'vine'` → vigne ; sinon grandes cultures. Les autres
familles (maraîchage, arboriculture, élevage) suivent la convention des
grandes cultures (hors périmètre des besoins § 7).

### 2.5 Remplissage de l'existant (F5)

Dans la migration, après la création des fonctions :

1. cultures, parcelle par parcelle et campagne par campagne, **dans l'ordre
   de semis** (§ 2.1), pour que la règle des doublons (§ 3.3) garde le nom
   court à la première culture ;
2. plantations dont la version en cours est rattachée à une parcelle, après
   les cultures (leur nom commence par celui de la culture).

Le remplissage n'écrit pas dans `audit_log` : ce ne sont pas des
renommages.

## 3. Fonctions SQL (même migration)

### 3.1 Moteur de modèle

```sql
fourmy_naming_template(p_farm uuid, p_sector text, p_kind text) RETURNS text
-- p_sector : 'fieldCrops' | 'vine' ; p_kind : 'production' | 'planting'.
-- Lit farm_settings.naming ; à défaut, renvoie le modèle par défaut (F30).

fourmy_naming_render(p_template text, p_values jsonb) RETURNS text
-- Remplace chaque {clé} par sa valeur (vide si absente), puis nettoie (F8) :
--   1. une suite de séparateurs (« - », « / », « · », « , » entourés
--      d'espaces) laissée par une valeur vide devient le premier séparateur ;
--   2. séparateurs et espaces en tête et en fin supprimés ;
--   3. espaces multiples réduits à un seul.
-- Résultat vide → NULL (l'appelant se rabat sur le nom de la parcelle).
```

Exemple de F8 : `{production} - {variety} {plantingYear}` sans date →
« Grande pièce - Vigne - Merlot » (l'espace final est retiré).

### 3.2 Nom par défaut d'une culture

```sql
fourmy_production_default_name(
  p_farm uuid, p_parcel uuid, p_campaign uuid, p_activity uuid, p_nature text,
  p_sowing date, p_exclude uuid DEFAULT NULL,
  p_parcel_name text DEFAULT NULL,   -- aperçu d'un renommage de parcelle
  p_template text DEFAULT NULL       -- aperçu d'une nouvelle convention
) RETURNS text
```

Elle prend les champs un à un, et non un identifiant : le déclencheur
l'appelle sur la ligne `NEW`, qui n'existe pas encore en base.

### 3.3 Doublons (D10, F9)

Après le rendu, si une autre culture de la même parcelle et de la même
campagne (`id <> p_exclude`) porte déjà ce nom, la fonction ajoute
« - JJ/MM/AAAA » (date de semis). Sans date de semis, le nom reste en
double et l'écran le signale (§ 6.4). La culture déjà en place garde son
nom (D7).

Dans un aperçu de cascade, les noms proposés sont comparés entre eux autant
qu'aux noms en base : la fonction d'aperçu (§ 4.2) traite les cultures
d'une parcelle et d'une campagne dans l'ordre de semis, en tenant compte
des noms déjà proposés.

### 3.4 Nom par défaut d'une plantation

```sql
fourmy_planting_default_name(
  p_planting uuid,
  p_production_name text DEFAULT NULL,  -- aperçu : nom proposé de la culture
  p_parcel_name text DEFAULT NULL,
  p_template text DEFAULT NULL
) RETURNS text
```

Valeurs : la version en cours de la plantation (`upper_inf(valid)`) ; la
culture est la culture de vigne en place aujourd'hui sur la parcelle de
rattachement (`fourmy_production_at`, filtrée sur `vine_farming`). Sans
culture, `{production}` est vide, et le nettoyage de F8 garde
« Merlot 2024 ».

### 3.5 Déclencheurs

| Déclencheur | Quand | Effet |
|---|---|---|
| `productions_default_name` | `BEFORE INSERT`, `WHEN (NEW.name IS NULL)` | `NEW.name := fourmy_production_default_name(…)`, repli sur le nom de la parcelle si NULL |
| `vine_planting_versions_default_name` | `AFTER INSERT OR UPDATE OF land_parcel_id`, version en cours rattachée | si `vine_plantings.name IS NULL` : le calcule. Un nom déjà posé n'est jamais touché (D7). |

### 3.6 Recopie des cultures de vigne (F6)

`fourmy_ensure_vine_productions` (0092) est redéfinie :

- nom saisi à la main : copié tel quel, avec `name_mode = 'manual'` ;
- nom par défaut : `name` laissé NULL, recalculé par le déclencheur. Avec le
  modèle par défaut de la vigne (sans `{campaign}`), il donne le même nom ;
  avec un modèle qui contient la campagne, il prend la nouvelle année,
  comme attendu.

## 4. API

Toutes les routes sont sous `/farms/:farmId`. Les écritures demandent
`requireOwner` (F17, F33), comme le parcellaire aujourd'hui. Chaque nom
changé ajoute une ligne à `audit_log` (N1) : `entity` ∈ `land_parcel`,
`production`, `vine_planting`, `farm_settings` ; `action = 'rename'` ou
`'naming'` ; `diff = {from, to, mode}`. Une écriture est une transaction
unique (N2).

### 4.1 Contrats (`packages/contracts`)

- `production` : ajout de `name`, `nameMode` ; le schéma Drizzle
  (`packages/db/src/schema.ts`), en retard sur les migrations, est complété.
- `vinePlanting` : ajout de `name` (nullable), `nameMode`.
- Nouveaux : `namingSettings`, `renamePreview`, `renameApply` (ci-dessous).

### 4.2 Aperçu d'un renommage (lecture, membres)

```
GET /land-parcels/:id/rename-preview?name=Grande%20pièce
GET /productions/:id/rename-preview?name=Ormes%20bio      (F14 : ses plantations)
GET /productions/:id/rename-preview?mode=default          (F4)
```

Réponse `renamePreview` :

```json
{
  "parcel": { "id": "…", "from": "Parcelle 12", "to": "Grande pièce" },
  "campaigns": [
    { "year": 2026, "current": true,
      "productions": [
        { "id": "…", "activity": "Vigne", "from": "Parcelle 12 - Vigne", "mode": "default",
          "to": "Grande pièce - Vigne", "checked": true,
          "plantings": [
            { "id": "…", "from": "Parcelle 12 - Vigne - Merlot 2024", "mode": "default",
              "to": "Grande pièce - Vigne - Merlot 2024", "checked": true } ] } ] } ],
  "duplicates": ["…"]
}
```

- `checked` vaut la règle de F13 : nom par défaut **et** campagne en cours
  ou suivante ; noms saisis à la main décochés.
- Les plantations sont rattachées à la culture de vigne de la **campagne
  en cours** seulement : elles n'ont pas de campagne.
- `to` vient des fonctions du § 3, avec `p_parcel_name` et
  `p_production_name` : le nom proposé d'une plantation part du nom
  **proposé** de sa culture.
- La campagne en cours est celle de `fourmy_season_bounds` à aujourd'hui,
  comme ailleurs.

### 4.3 Appliquer

```
POST /land-parcels/:id/rename
{ "name": "Grande pièce", "productions": ["id", …], "plantings": ["id", …] }

POST /productions/:id/rename
{ "name": "Ormes bio" | null, "plantings": ["id", …] }   -- null : retour au nom par défaut
POST /vine-plantings/:id/rename
{ "name": "Vieilles vignes" | null }
```

- Le serveur **recalcule** les noms des identifiants cochés avec les mêmes
  fonctions que l'aperçu. Il ne reçoit pas les noms proposés du client :
  un aperçu périmé ne peut pas écrire un nom faux.
- Une ligne cochée passe en `name_mode = 'default'`, y compris un nom saisi
  à la main forcé (F3).
- Un identifiant qui n'appartient pas à la parcelle ou à la culture renvoie
  une 422.
- Un nom donné (`name` non nul) sur une culture ou une plantation la passe
  en `manual`.
- `POST /land-parcels/:id/rename` ne touche pas `land_parcel_versions`
  (F11). Le `PATCH /land-parcels/:id` existant reste pour la géométrie.

### 4.4 Convention

```
GET  /settings/naming                        → convention complétée des valeurs par défaut
PUT  /settings/naming                        → enregistre ; 422 si modèle invalide (F31)
GET  /settings/naming/preview?sector=vine&production=…&planting=…
     → exemples sur une parcelle de la ferme (F27) et liste des noms par défaut
       touchés, au format renamePreview, groupés par parcelle (F32)
POST /settings/naming/apply  { "productions": [...], "plantings": [...] }
```

Validation d'un modèle (TypeScript, `packages/domain/src/naming.ts`) :

- seules les clés du § 2.3 permises pour son type sont admises ;
- au moins une variable est présente ;
- 200 caractères au plus.

Le rendu, lui, reste en SQL (§ 3.1).

`POST /settings/naming/apply` met à jour en une seule requête ensembliste
(`UPDATE … FROM unnest(…)`) pour tenir N4 sur 500 parcelles.

### 4.5 Recherche (F24)

`GET /land-parcels/names` renvoie en plus, pour chaque parcelle,
`aliases: string[]`. Ce sont les noms de ses cultures de la campagne en
cours et des suivantes, et ceux de ses plantations en cours. Les écrans de
recherche de parcelles indexent `name` et `aliases`, avec le `normalize` de
`apps/web/src/features/interventions/search.ts` (accents, casse, tous les
mots).

### 4.6 API ouverte et MCP (N5, F23)

Les routes ci-dessus passent dans la description OpenAPI publique. Les
outils MCP restent en lecture seule :

| Outil | Ajout |
|---|---|
| `parcelles` | `cultures: [nom]` de la campagne en cours |
| `fiche_parcelle` | `nom` de chaque culture de l'historique ; `plantations: [nom]` |
| `assolement` | `culture` (nom) à côté de l'activité |
| `registre_phyto` | `culture` = nom de la culture en place à la date (au lieu de l'espèce) |
| outils vigne | `nom` de chaque plantation |

## 5. Affichage (F19 à F22)

Toutes les lectures prennent `productions.name` au lieu de reconstruire un
libellé :

| Endroit | Changement |
|---|---|
| Fiche parcelle (`parcel-sheet.ts`, `ParcelSheetPage.tsx`) | nom de chaque culture par campagne, ordre du § 2.1, badge d'activité conservé ; plantations sous la culture de vigne ; menu « Renommer », « Revenir au nom par défaut » sur chaque ligne |
| Assolement (`crop-plans.ts`, `features/crop-plan`) | nom de la culture dans la liste et l'infobulle de la carte ; « Renommer » sur la parcelle et sur la culture |
| Choix des cibles d'une intervention (`InterventionForm.tsx`) | « parcelle — nom de la culture en place à la date de l'intervention » (`fourmy_production_at`) |
| Registre phyto (vue de `0026`, à redéfinir ; `registers.ts`) | colonne culture = `productions.name`, le nom de la parcelle reste à côté (F22) |
| Cahier de fertilisation (`fertilization-plans.ts`, `PrintPage.tsx`) | nom de la culture à la place du libellé de groupe de culture, le groupe en sous-titre |
| Certification AB (`certification-ab.ts`) | `coalesce(p.name, a.name, …)` remplace le libellé reconstruit |
| Préparation PAC (`cap-prepare.ts`) | inchangé : la déclaration se fait par code culture PAC, pas par nom |

## 6. Web

### 6.1 Fenêtre « Renommer la parcelle »

Composant `RenameParcelDialog` (`apps/web/src/features/parcels/`). Il est
ouvert depuis :

- l'en-tête de la fiche parcelle ;
- le menu d'une ligne de la liste du parcellaire ;
- l'action sur la parcelle sélectionnée de la carte ;
- l'assolement.

1. Champ « Nouveau nom », vérifié non vide (F16).
2. À la saisie (avec un délai de 300 ms), appel de l'aperçu (§ 4.2). Le
   tableau est groupé par campagne, en commençant par la plus récente :
   - colonnes : case, nom actuel, nom proposé ;
   - les plantations apparaissent sous leur culture ;
   - un « tout cocher » par campagne ;
   - les noms saisis à la main portent un badge « saisi à la main » ;
   - les doublons portent un avertissement.
3. « Renommer » envoie les identifiants cochés (§ 4.3). « Renommer
   seulement la parcelle » envoie des listes vides (F15).

### 6.2 Renommer une culture ou une plantation

`RenameProductionDialog`, depuis la fiche parcelle et l'assolement (F18) :

- un champ nom ;
- « Revenir au nom par défaut » ;
- pour une culture de vigne, la même liste à cocher pour ses plantations
  (F14).

### 6.3 Convention

Une section « Noms des cultures » dans les réglages de la ferme :

- un onglet par filière, Grandes cultures et Vigne ;
- un champ par modèle, avec des boutons pour insérer les variables
  (libellés français, clés du § 2.3) ;
- un aperçu en direct sur une parcelle de la ferme.

À l'enregistrement, si des noms par défaut changeraient, la fenêtre à
cocher de F32 s'ouvre, groupée par parcelle. Rien n'est coché pour les
campagnes passées.

### 6.4 Doublons sans date

Un nom en double sur la même parcelle et la même campagne (§ 3.3) porte un
pictogramme d'avertissement, avec l'infobulle « deux cultures portent ce
nom : renseignez la date de semis ou renommez-en une ».

## 7. Tests

| Niveau | Cas |
|---|---|
| SQL (intégration, `apps/api/test/naming.integration.test.ts`) | rendu et nettoyage F8 ; modèle par défaut et modèle de la ferme ; filière par famille ; doublon avec et sans date ; déclencheur à l'insertion par chacun des huit chemins (au moins activités, assolement, import, recopie vigne) ; plantation rattachée après coup ; recopie vigne avec nom saisi à la main |
| Migration | remplissage : ordre de semis, premier nom court, plantations non rattachées restées NULL |
| API | aperçu (cochées par défaut, plantations sous la culture, nom proposé de la culture repris) ; application recalculée côté serveur ; identifiant étranger → 422 ; `audit_log` une ligne par nom ; pas de nouvelle version de forme ; membre non propriétaire → 403 |
| Domaine | validation des modèles (clé inconnue, clé de plantation dans un modèle de culture, aucune variable) |
| Web | fenêtre de renommage (cases, badge manuel, renommer seulement la parcelle) ; recherche par alias (« merlot » trouve « Grande pièce ») |
| MCP | `fiche_parcelle` et `registre_phyto` renvoient les noms |
| Récits R1 à R13 des besoins | un test par récit, au niveau le plus bas qui le couvre |

## 8. Risques et choix écartés

- **Calcul en TypeScript à chaque création** : écarté. Il faudrait modifier
  huit endroits, dont une fonction SQL et le migrateur, et tout nouveau
  chemin de création oublierait le nom.
- **Nom calculé à l'affichage (vue), sans colonne** : écarté. Il
  contredit D7, puisque tout changement de parcelle ou de convention
  renommerait l'historique sans demander, et il ne permet pas les noms
  saisis à la main.
- **Moteur de modèle en double (SQL et TypeScript)** : écarté. Le
  TypeScript ne fait que valider les modèles ; l'aperçu passe par l'API.
- **Nom figé dans les registres** : hors périmètre (D9). La colonne `name`
  le rendra possible plus tard, en recopiant le nom dans
  `intervention_parameters` à la saisie.
- **Risque** : la redéfinition de la vue du registre phyto (0026) et de
  `fourmy_ensure_vine_productions` (0092). Il faut des tests de
  non-régression sur le registre et la recopie vigne avant de les toucher.

## 9. Découpage proposé (pour `/sc:workflow`)

| Lot | Contenu | Dépend de |
|---|---|---|
| RN1 | Migration 0101 : colonnes, convention, fonctions, déclencheurs, recopie vigne, remplissage ; contrats et Drizzle ; tests SQL | — |
| RN2 | API renommage parcelle, culture, plantation : aperçus, application, `audit_log` | RN1 |
| RN3 | Web : fenêtre de renommage de parcelle (fiche, liste, carte, assolement) | RN2 |
| RN4 | Web : renommer une culture ou une plantation seule ; noms sur la fiche, l'assolement et le choix des cibles | RN2 |
| RN5 | Registres et exports (vue phyto, fertilisation, AB) ; outils MCP | RN1 |
| RN6 | Convention : validation, API, écran de réglage, application à l'existant | RN2 |
| RN7 | Recherche par alias | RN1 |
| RN8 | Doc support : FY-10 mise à jour, fiche « Noms des cultures » | RN3, RN6 |
