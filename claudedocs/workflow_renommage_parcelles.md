# Renommer une parcelle, ses cultures et ses plantations : plan de réalisation

*Plan du 16/12/2026, d'après [`besoins_renommage_parcelles.md`](besoins_renommage_parcelles.md) (D1 à D13) et [`conception_renommage_parcelles.md`](conception_renommage_parcelles.md). Issue [#221](https://github.com/ekylibre/fourmy/issues/221). Exécution lot par lot avec `/sc:implement`.*

Les quatre choix de conception présentés le 16/12 sont retenus faute
d'objection : pas de colonne d'ordre, nom porté par l'identité de la
plantation (NULL tant qu'elle n'est pas rattachée), recopie vigne qui garde
les noms saisis à la main, plantations rattachées à la culture de la
campagne en cours dans la cascade.

## 1. Règles communes

- **Une seule branche pour tous les lots** (`feat/naming-221`, partie de `main`), un commit par lot ; on pousse et on ouvre la PR à la fin (décision du 16/12).
  On ne pousse et on n'ouvre de PR qu'après accord. Commits terminés par la
  ligne `Co-Authored-By` et `Refs #221` ; le dernier lot ferme l'issue.
- **Avant chaque push** :

  ```
  NODE_OPTIONS=--no-experimental-webstorage DATABASE_URL=postgres://fourmy:fourmy@localhost:5434/fourmy FOURMY_LEXICON_PACKAGES_URL=off FOURMY_AGRIFOOD_URL=off corepack pnpm turbo run typecheck lint test --continue
  ```

  Paquets recompilés (`pnpm -r --filter './packages/*' build`) avant le
  typecheck d'une application. On y ajoute l'e2e Playwright pour les lots
  qui touchent l'interface (RN3, RN4, RN6). Pas de prettier.
- **Base locale** : `FOURMY_DB_PORT=5434 docker compose -f docker/compose.dev.yml up -d`.
- **Numéros de migration** :

  | Migration | Contenu | Lot |
  |---|---|---|
  | 0101 | `naming` : colonnes `name`, `name_mode` (cultures, plantations), `farm_settings.naming`, fonctions du § 3 de la conception, déclencheurs, `fourmy_ensure_vine_productions` redéfinie, remplissage | RN1 |
  | 0102 | `phyto_register` redéfinie avec le nom de la culture | RN5 |

  Si un lot a besoin d'une migration de plus, il prend le numéro libre
  suivant et met ce tableau à jour.
- **Données de test** : fermes synthétiques des tests d'intégration ; la
  ferme de démonstration pour les captures ; aucune donnée d'exploitant
  réelle dans le dépôt.
- **Chaque lot met à jour la section « Réalisé » de ce plan.**

## 2. Enchaînement

```mermaid
flowchart LR
  RN1[RN1 Base : noms, convention, déclencheurs] --> RN2[RN2 API de renommage]
  RN1 --> RN5[RN5 Registres, exports, MCP]
  RN1 --> RN7[RN7 Recherche par nom]
  RN2 --> RN3[RN3 Écran : renommer la parcelle]
  RN2 --> RN4[RN4 Écran : renommer une culture, noms affichés]
  RN2 --> RN6[RN6 Convention de nommage]
  RN3 --> RN8[RN8 Doc support et recette]
  RN4 --> RN8
  RN5 --> RN8
  RN6 --> RN8
  RN7 --> RN8
```

- **Après RN1**, trois chemins avancent en parallèle : l'API (RN2), les
  registres et le MCP (RN5), la recherche (RN7). Ils touchent des fichiers
  différents.
- **Après RN2**, RN3, RN4 et RN6 sont indépendants. Seuls RN3 et RN4
  partagent la fiche parcelle (`ParcelSheetPage.tsx`) : faire RN3 d'abord,
  RN4 se rebase dessus.
- **Chemin critique** : RN1 → RN2 → RN3 → RN4 → RN8.

## 3. Lots

### RN1 — Base : noms, convention, déclencheurs (taille L)

**But** : toute culture et toute plantation rattachée a un nom, calculé par
la base, sans toucher aux huit chemins de création.

1. **Non-régression d'abord** (conception § 8) : tests d'intégration de
   `fourmy_ensure_vine_productions` (recopie, attributs, dates) sur la
   fonction actuelle, verts avant toute modification.
2. Migration `0101_naming.sql` :
   - colonnes `productions.name`, `name_mode` ; `vine_plantings.name`,
     `name_mode` ; `farm_settings.naming` ;
   - `fourmy_naming_template`, `fourmy_naming_render` (nettoyage F8) ;
   - `fourmy_production_default_name` avec la règle des doublons ;
   - `fourmy_planting_default_name` ;
   - déclencheurs `productions_default_name` et
     `vine_planting_versions_default_name` ;
   - `fourmy_ensure_vine_productions` redéfinie (nom manuel copié, nom par
     défaut recalculé) ;
   - remplissage dans l'ordre de semis, puis `SET NOT NULL` sur
     `productions.name` ;
   - droits et RLS comme les autres fonctions (`security invoker`).
3. `packages/db/src/schema.ts` : `productions` remis au niveau des
   migrations (colonnes manquantes + `name`, `nameMode`) ; `vinePlantings`.
4. `packages/contracts` : `production.name`, `nameMode` ;
   `vinePlanting.name`, `nameMode` ; `namingSettings` avec les clés de
   variables (conception § 2.3).
5. Tests `apps/api/test/naming.integration.test.ts` : rendu et nettoyage,
   modèles par défaut et de la ferme, filière par famille, doublon avec et
   sans date, déclencheur par activités, assolement, import et recopie
   vigne, plantation rattachée après coup, remplissage.

**Fait quand** : `db:reset` rejoue la migration ; les tests de recopie vigne
du point 1 restent verts ; une base de dev restaurée a toutes ses cultures
nommées ; les imports (DAPLOS, Geofolia, TelePAC, CVI, Ekylibre) passent
leurs tests sans modification de leur code.

### RN2 — API de renommage (taille M)

**But** : renommer une parcelle, une culture ou une plantation, avec aperçu
et cascade, par l'API.

1. Repo `apps/api/src/repos/naming.ts` :
   - aperçus (conception § 4.2), avec doublons comparés aux noms proposés ;
   - application recalculée côté serveur (§ 4.3) ;
   - `audit_log` une ligne par nom changé ;
   - transaction unique.
2. Routes dans `apps/api/src/routes/parcels.ts` (parcelle, culture) et
   `vine.ts` (plantation), écritures sous `requireOwner`.
3. Contrats `renamePreview`, `renameApply` ; description OpenAPI publique.
4. `POST /land-parcels/:id/rename` sans nouvelle version de forme ; le
   `PATCH` existant inchangé.
5. Tests : récits R1, R2, R3, R5, R6, R7, R13 au niveau API ; identifiant
   étranger → 422 ; membre non propriétaire → 403 ; aperçu périmé sans
   effet.

**Fait quand** : R1 passe de bout en bout par l'API ; `land_parcel_versions`
inchangé après un renommage ; `audit_log` contrôlé.

### RN3 — Écran : renommer la parcelle (taille M)

1. `apps/web/src/features/parcels/RenameParcelDialog.tsx` : champ, aperçu
   avec un délai de 300 ms, tableau par campagne, plantations sous leur
   culture, « tout cocher » par campagne, badge « saisi à la main »,
   avertissement de doublon, « Renommer seulement la parcelle ».
2. Points d'entrée : en-tête de la fiche parcelle (`ParcelSheetPage.tsx`),
   panneau de la parcelle sélectionnée sur la carte (`map/MapPage.tsx`),
   assolement (`crop-plan/panels.tsx`). Bouton visible pour le propriétaire
   seulement.
3. Rafraîchissement des requêtes touchées (fiche, carte, assolement,
   noms de parcelles).
4. Tests web de la fenêtre ; e2e : renommer une parcelle de la ferme de
   démonstration avec cascade.

**Fait quand** : R1, R2, R3, R7 rejoués à l'écran.

### RN4 — Écran : renommer une culture, noms affichés (taille M)

1. `RenameProductionDialog` : nom, « Revenir au nom par défaut », cascade
   sur les plantations d'une culture de vigne. Entrées : lignes de la fiche
   parcelle (cultures, plantations), assolement.
2. Fiche parcelle (`parcel-sheet.ts`, `ParcelSheetPage.tsx`) : nom de chaque
   culture par campagne, dans l'ordre de semis, badge d'activité gardé ;
   plantations sous la culture de vigne ; pictogramme de doublon (§ 6.4).
3. Assolement : nom de la culture dans la liste et l'infobulle de la carte.
4. Choix des cibles d'une intervention (`InterventionForm.tsx`) :
   « parcelle — culture en place à la date ».
5. Tests web ; e2e : renommer une culture depuis l'assolement (R8).

**Fait quand** : R4, R5 (affichage), R8 et la partie écran de R12.

### RN5 — Registres, exports et MCP (taille M)

1. **Non-régression d'abord** : test du registre phyto (vue et édition
   réglementaire) sur l'état actuel.
2. Migration `0102` : `phyto_register` redéfinie, colonne culture =
   `productions.name` de la culture en place ; `security_invoker` gardé.
3. `registers.ts`, `fertilization-plans.ts` et `PrintPage.tsx`,
   `certification-ab.ts` (conception § 5). `cap-prepare.ts` inchangé.
4. Outils MCP (`apps/api/src/mcp/tools.ts`, `vine-tools.ts`) : `parcelles`,
   `fiche_parcelle`, `assolement`, `registre_phyto`, outils vigne. Les
   schémas de réponse (`packages/contracts/src/responses/`) suivent.
5. Tests : registre, cahier de fertilisation, AB ; réponses MCP (R12).

**Fait quand** : le registre phyto montre parcelle et nom de culture ; les
tests MCP existants passent avec les nouveaux champs.

### RN6 — Convention de nommage (taille M)

1. `packages/domain/src/naming.ts` : validation des modèles (clés permises
   par type, au moins une variable, 200 caractères), avec tests.
2. API : `GET` et `PUT /settings/naming`, aperçu, `POST
   /settings/naming/apply` ensembliste ; `audit_log` ; `requireOwner`.
3. Web : section « Noms des cultures » des réglages de la ferme
   (`farm/SettingsTabs.tsx`), un onglet par filière, boutons de variables,
   aperçu en direct ; à l'enregistrement, fenêtre à cocher groupée par
   parcelle, rien de coché pour les campagnes passées (F32).
4. Tests : R9 ; mesure N4 (500 parcelles en moins de 10 s) sur une ferme
   synthétique.

**Fait quand** : R9 rejoué à l'écran ; les cultures de vigne ne sont pas
touchées par un changement du modèle des grandes cultures.

### RN7 — Recherche par nom de culture ou de plantation (taille S)

1. `GET /land-parcels/names` : `aliases` (cultures de la campagne en cours
   et des suivantes, plantations en cours).
2. Indexation de `name` et `aliases` avec `normalize` de
   `interventions/search.ts` : sélection de parcelle de la carte
   (`MapPage.tsx`), choix des cibles d'une intervention, assolement.
3. Tests : R10 (« merlot » trouve « Grande pièce »).

**Fait quand** : R10 passe dans les trois écrans.

### RN8 — Doc support et recette (taille S)

1. Fiche FY-10 mise à jour (le renommage est possible) ; nouvelle fiche
   « Noms des cultures et des plantations » (convention, cascade, noms
   saisis à la main) ; captures sur la ferme de démonstration
   (`e2e/captures-support.spec.ts`) ; `scripts/check-doc-support.mjs` vert.
2. `docs/` : section sur les noms dans
   `docs/modele-parcelles-activites-productions.md`.
3. Point 165 de `claudedocs/points_ouverts.md` marqué fait.
4. Recette sur dev.fourmy.org avec l'exploitant viticole pilote : sa
   parcelle « Grande pièce », ses plantations, un renommage avec cascade.

**Fait quand** : recette validée par l'exploitant ; issue #221 fermée.

## 4. Points de contrôle

| Après | Vérification |
|---|---|
| RN1 | Migration rejouable ; base de dev restaurée entièrement nommée, sans doublon inattendu ; recopie vigne et imports inchangés à part le nom |
| RN2 | R1 par l'API ; aucune version de forme créée ; `audit_log` complet |
| RN3 | Parcours e2e de renommage avec cascade vert |
| RN4 | Noms visibles sur la fiche, l'assolement et le choix des cibles |
| RN5 | Registre phyto relu : parcelle et culture ; réponses MCP à jour |
| RN6 | R9 ; mesure N4 tenue |
| RN7 | R10 dans les trois écrans |
| RN8 | Recette de l'exploitant viticole ; fiches support publiées |

## 5. Risques

| Risque | Parade |
|---|---|
| Le remplissage donne des noms laids sur les fermes importées (parcelles Ekylibre déjà nommées « Braquet Maïs 2025 » → « Braquet Maïs 2025 - Maïs - 2025 ») | Contrôle sur une base de dev restaurée en RN1 ; la convention (RN6) et le renommage de parcelle (RN3) permettent de corriger ; à signaler aux testeurs à la livraison |
| Le déclencheur ralentit les imports massifs | Une requête par ligne insérée, indexée (parcelle, campagne) ; mesure sur l'import Ekylibre d'une ferme réelle en local en RN1 |
| Redéfinir `fourmy_ensure_vine_productions` ou `phyto_register` casse la recopie vigne ou le registre | Tests de non-régression écrits avant la modification (RN1 point 1, RN5 point 1) |
| Plantations du CVI jamais rattachées : sans nom | Affichage de repli « cépage année » ; nom donné au rattachement |
| Le nom « en place à la date » est ambigu les jours de changement de culture | Même règle que le registre aujourd'hui (`fourmy_production_at`) |
| RN3 et RN4 se marchent dessus dans la fiche parcelle | RN3 d'abord, RN4 rebasé dessus |

## 6. Réalisé

- **RN1** (16/12) : migration `0101_naming.sql` (colonnes, convention, fonctions, déclencheurs, recopie vigne, remplissage) ; contrats (`production.name`, `vinePlanting.name`, `naming.ts`) ; schéma Drizzle de `productions` remis à niveau ; tests `naming.integration.test.ts` (6) et `vine-season` (5, non-régression) verts. Base de dev locale : 1 634 cultures et 492 plantations nommées, aucun doublon.
- **RN2** (16/12) : `repos/naming.ts` (aperçus, application recalculée côté serveur, `audit_log`), routes `GET/POST /land-parcels/:id/rename(-preview)`, `/productions/:id/rename(-preview)`, `POST /vine/plantings/:id/rename` ; contrats de renommage dans `naming.ts`. **Écart avec la conception § 4.6** : les routes ne sont pas ouvertes à l'API externe (clés, OAuth, MCP), qui n'accepte qu'une écriture (les propositions, lot AM8) ; les aperçus sont classés dans `CLOSED_ROUTES`. Tests `naming-rename.integration.test.ts` (5) verts.
- **RN3** (16/12) : `parcels/RenameDialogs.tsx` (fenêtres parcelle, culture, plantation ; tableau de la cascade par campagne), bouton « Renommer » sur la fiche parcelle, le panneau de la carte et la liste de l'assolement (propriétaire seulement). Les fenêtres culture et plantation sont prêtes, branchées au lot RN4. Test `rename-parcel.test.tsx` (2) ; suite web 348/348. E2E reporté à la recette d'ensemble avant la PR.
- **RN4** (16/12) : fiche parcelle « Cultures par campagne » (nom, ordre de semis, badge d'activité, pictogramme de doublon, renommer) ; assolement : nom des cultures déjà enregistrées sous l'activité prévue, renommer (contexte `productionNames`) ; choix des cibles d'une intervention « parcelle (surface) — culture(s) » (`targetLabel`, snapshot avec `name`) ; plantations : nom sous le cépage et « Renommer » dans le menu. **Écarts** : la carte de l'assolement n'a pas d'infobulle, aucune n'est créée ; e2e R8 reporté à la recette d'ensemble. Tests web 350/350, API (fiche, assolement, OpenAPI, renommage) 40/40.
- **RN5** (16/12) : migration `0102_phyto_register_names.sql` (CREATE OR REPLACE, `security_invoker` gardé) : `crop` = nom de la culture en place à la date (`fourmy_production_at`), espèce en repli, nouvelle colonne `crop_species`. Corrige au passage un défaut : la vue prenait une culture quelconque de la campagne (`ORDER BY p.id`). Contrôle AB : **inchangé** (écart à la conception § 5) : ses messages portent sur l'espèce de l'activité (« espèce à préciser sur l'activité », mixité « Avoine (AB) et Avoine noire ») ; le nom de culture les alourdissait (« Parcelle ppam - Plantes médicinales pérennes - 2026 : espèce à préciser… ») et cassait `ab-mixity.integration.test.ts`. Cahier de fertilisation : `cropName` (liste, fiche, impression ; groupe en sous-titre). MCP : `parcelles.cultures`, `fiche_parcelle.productions[].nom`, `plantations[].nom`, `registre_phyto.culture` par la vue. **Écart** : `assolement` (MCP) reste agrégé par activité, sans nom de culture. Tests : `naming-registers.integration.test.ts` (2, écrit avant la migration), MCP, AB, fertilisation, OpenAPI : 93/93.
- **RN6** (16/12) : migration `0103_naming_proposals.sql` (`fourmy_naming_proposals` : noms par défaut proposés pour toute une filière, en une passe dans la base, ordre de semis et doublons respectés, noms saisis à la main exclus) ; `repos/naming-settings.ts` ; routes `GET/PUT /farm/settings/naming`, `GET /farm/settings/naming/preview`, `POST /farm/settings/naming/apply` (propriétaire ; mise à jour et journal ensemblistes) ; écran « Préférences → Noms des cultures » (`NamingSettingsPanel.tsx`, un onglet par filière, boutons de variables, exemples en direct, fenêtre d'application groupée par parcelle). **Écarts** : la validation des modèles est dans `@fourmy/contracts` (`namingTemplateError`, dès RN1) et non dans `@fourmy/domain` ; chemin `/farm/settings/naming` comme les autres réglages ; une migration de plus (0103). Mesure N4 : 500 parcelles enregistrées, prévisualisées et appliquées en 0,4 s. Tests : `naming-settings.integration.test.ts` (4), `naming-settings.test.tsx` (2) ; suite web 352/352.
- **RN7** (16/12) : `GET /land-parcels/names` renvoie `aliases` (cultures de l'année civile en cours et suivantes, plantations en place) ; `features/parcels/parcelSearch.ts` (index nom + alias, `normalize`/`makeMatcher` de la recherche des interventions) branché sur le choix des cibles d'une intervention (filtre du MultiSelect), un nouveau champ « Chercher une parcelle » sur la carte et dans la liste de l'assolement (ces deux écrans n'avaient pas de recherche). Tests R10 : API (alias), web (filtre, liste de l'assolement) ; suite web 355/355.
- **RN8** (16/12, partie dépôt) : fiche FY-10 (section « Renommer une parcelle », plus de « pas encore possible »), nouvelle fiche FY-18 « Noms des cultures et des plantations », sommaire du parcellaire, `scripts/check-doc-support.mjs` vert (50 fiches) ; section « Noms des cultures et des plantations » dans `docs/modele-parcelles-activites-productions.md` ; `docs/parcelles.md` ; point 165 marqué fait. **Reste** : captures d'écran (`e2e/captures-support.spec.ts`, la capture FY-10 montre l'ancien tableau), recette sur dev.fourmy.org avec l'exploitant viticole, fermeture de #221 après la recette.
