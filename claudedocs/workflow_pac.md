# Déclaration PAC (TP1 à TP3) : plan de réalisation

*Plan du 08/12/2026, d'après [`docs/pac/etude_module_telepac.md`](../docs/pac/etude_module_telepac.md) et [`conception_pac.md`](conception_pac.md), avec les décisions Q-C1 à Q-C3 réglées le 08/12. Exécution lot par lot avec `/sc:implement`. Objectif : tout livrer avant l'ouverture de telepac (début avril 2027).*

## 1. Règles communes

- **Une branche et une PR par lot**, partie de `main` : `feat/pac-pa<n>-…`. On ne pousse et on n'ouvre de PR qu'après accord. Si le message de commit a une ligne `Public:`, elle tient sur une ligne.
- **Avant chaque push** :

  ```
  NODE_OPTIONS=--no-experimental-webstorage DATABASE_URL=postgres://fourmy:fourmy@localhost:5434/fourmy FOURMY_LEXICON_PACKAGES_URL=off corepack pnpm turbo run typecheck lint test --continue
  ```

  On y ajoute l'e2e Playwright pour les lots qui touchent l'interface (PA6, PA7). Pas de prettier.
- **Numéros de migration** :

| Migration | Contenu | Lot |
|---|---|---|
| 0100 | `cap_declarations`, `cap_islets`, `cap_parcels`, `cap_landscape_items` (RLS, GRANT, index GiST, index unique partiel `draft`/`filed`) et reprise des dossiers déjà importés | PA2 |

  Si un lot a besoin d'une migration en plus, il prend le numéro libre suivant et met ce tableau à jour.
- **Données** :
  - Les tests utilisent la fixture `packages/importers/test/fixtures/telepac-pilote.xml`, déjà anonymisée (PACAGE `040000003`).
  - Le cas « îlots en enveloppe convexe » est une **fixture synthétique** écrite pour PA5, sur le modèle de l'export observé chez un concurrent (étude §1.2). On ne met pas dans le dépôt de fichier produit par un autre logiciel.
  - Le dossier réel de Pierre ne sert qu'en local (`FOURMY_IMPORT_SAMPLES`), puis sur la ferme de dev.
- **Sources** : les notices et fiches 2026 lues sont gardées en local dans `docs/pac/`, hors du dépôt comme la fiche BCAE 7 et les pièces HVE et AB (`.gitignore`) ; seules les synthèses et l'étude sont versionnées. Toute règle codée cite sa page.
- **Chaque lot met à jour la section « Réalisé » de ce plan.** La documentation utilisateur `docs/pac.md` est commencée en PA2 et terminée en PA7.

## 2. Enchaînement

```mermaid
flowchart LR
  PA0[PA0 Documents et sources] --> PA1[PA1 Référentiels cultures et RPG 2026]
  PA1 --> PA2[PA2 Tables, import → déclaration déposée]
  PA2 --> PA3[PA3 Écriture XML, aller-retour]
  PA2 --> PA4[PA4 Préparation depuis l'assolement]
  PA2 --> PA5[PA5 Contrôles et corrections]
  PA3 --> PA6[PA6 Écrans et exports]
  PA4 --> PA6
  PA5 --> PA6
  PA6 --> PA7[PA7 Retour après dépôt, registre, recette]
```

- **Après PA2**, trois chemins peuvent avancer en parallèle : l'écriture XML (PA3), la préparation (PA4) et les contrôles (PA5). Ils touchent des fichiers différents ; seul le contrat `ControlFinding` (PA5) est partagé avec PA6.
- **Le schéma XSD** (Q-C1) n'est attendu qu'à la fin de PA3, pour valider le fichier. Sans lui, PA3 se termine sur l'aller-retour, et la validation XSD devient une tâche de PA7.
- **Chemin critique** : PA0 → PA1 → PA2 → PA5 → PA6 → PA7.

## 3. Lots

### PA0 — Documents et sources (taille S)

**But** : mettre dans le dépôt ce qui a été écrit le 08/12, avant tout code.

- `docs/pac/etude_module_telepac.md`, `notices-2026-declaration.md`, `notices-2026-aides-bcae.md` (autorisés dans `.gitignore`) ; les PDF des notices 2026 restent en local dans `docs/pac/` ;
- `claudedocs/conception_pac.md` et ce plan ;
- `claudedocs/points_ouverts.md` : le point 58 (« Telepac et déclaration PAC ») renvoie à l'étude ; le point 128 (liste des légumineuses) sera réglé en PA1 ;
- `docs/requirements.md` : FR-PARC-3 et FR-REG-2 renvoient à l'étude.

**Fini quand** la PR de documentation est fusionnée.

### PA1 — Référentiels cultures et RPG 2026 (taille M)

**But** : les règles de la déclaration, sans base ni écran.

- **`certification-refs/src/pac/cultures-2026.ts`** :
  - les 143 codes de la notice « Cultures et précisions » 2026 : libellé, précisions autorisées et précision par défaut, catégorie TA/PP/CP/NA, catégorie écorégime, liste 1.x ;
  - la liste 1.3 des légumineuses (22 codes) ;
  - les codes de bordure (BFS, BTA, BOR) ;
  - les précisions de jachère (JAC 001, 003, 004, 005) qui ouvrent la case IAE.

  Recopie à la main depuis la notice, relue à l'image page par page : l'OCR seul ne suffit pas.
- **`certification-refs/src/pac/rpg-2026.ts`** : seuils et alertes de la notice RPG (code, numéro, libellé, bloquant ou informatif, page), constantes géométriques (`notices-2026-declaration.md` §3.4).
- **BCAE 7** : `BCAE7_ANNEX2_LEGUMES` est remplacé par la liste 1.3. Les écarts éventuels sont notés dans `rapport_pac.md` §3.4, et le point ouvert 128 est fermé.
- **Contrôle croisé** : chaque code de `cultures-2026` existe dans `lexicon_cap_codes` 2026, et inversement ; l'écart est listé dans le test, pas masqué.
- **Tests** :
  - un code par catégorie, précisions à 3 chiffres ;
  - les 22 légumineuses ;
  - les codes de l'annexe 4 de la BCAE 7 sont tous connus ;
  - les tests BCAE 7 existants passent sans changement (ou avec les écarts documentés).

### PA2 — Tables et import vers la déclaration déposée (taille L)

**But** : un dossier TelePAC importé devient une déclaration déposée complète.

- **Migration 0100** (conception §3.1) et schéma Drizzle. RLS `farm_isolation` et GRANT sur les quatre tables ; index unique partiel `(farm_id, year, status) WHERE status IN ('draft','filed')`.
- **Contrats** `packages/contracts/src/cap.ts` : déclaration, îlot, parcelle PAC, élément du paysage, statut.
- **Lecteur** `packages/importers/src/telepac.ts` :
  - lit en plus les attributs aujourd'hui ignorés (`declare-IAE`, `production-semences`, `culture-secondaire`, `retournement-pp`…) ;
  - renvoie pour chaque nœud (demandeur, îlot, parcelle, SNA) les **fragments XML non lus** (P3) ;
  - garde les **coordonnées Lambert 93** d'origine à côté de la conversion en WGS 84.

  Le modèle commun (`ImportBundle`) reçoit un bloc `capDeclaration`.
- **Application** `apps/api/src/repos/import-apply.ts` :
  - crée ou remplace la déclaration `filed` de l'année (`geom_l93` par `ST_GeomFromGeoJSON` en 2154, `geom` par `ST_Transform`) et relie chaque parcelle PAC à la parcelle Fourmy rapprochée ;
  - le comportement actuel (`parcel_references`, `farm_landscape_features`) reste inchangé ;
  - l'annulation (`import-revert.ts`) supprime la déclaration.
- **Reprise** : la migration crée les déclarations `filed` des dossiers déjà importés, à partir de `parcel_references` (`cap_islet`, `cap`, source `telepac`), sans `raw` ni `geom_l93`. La documentation dit de réimporter le fichier pour un aller-retour complet.
- **Lecture** `apps/api/src/repos/cap-declarations.ts` + route `GET /cap/declarations` et `GET /cap/declarations/:year` (GeoJSON 4326, révision).
- **Tests** :
  - lecteur : fixture pilote, nombre d'îlots, de parcelles, de SNA et de ZDH, attributs nouveaux, fragments bruts non vides là où il y a des MAEC ;
  - intégration : import → déclaration déposée, RLS, réimport du même fichier (remplacement sans doublon), annulation, reprise d'une ferme importée avant la migration.

### PA3 — Écriture XML et aller-retour (taille M)

**But** : réécrire un dossier sans perte.

- **`packages/importers/src/telepac-write.ts`** (conception §8.1) :
  - `writeTelepac(model) → Uint8Array` en ISO-8859-1 ;
  - GML 2, coordonnées à 2 décimales ;
  - ordre des éléments celui du vrai export ;
  - fragments `raw` réinsérés à leur place.
- **Modèle d'export** `apps/api/src/repos/cap-export.ts` : `geom_l93`, sinon `ST_AsGeoJSON(ST_Transform(geom, 2154), 2)`.
- **Route** `GET /cap/declarations/:year/export.xml` :
  - pour une déclaration `filed` seulement à ce stade (réexport tel quel) ;
  - le refus 409 sur alertes bloquantes arrive avec PA5 ;
  - pour un brouillon, l'export arrive en PA6.
- **Tests** :
  - **aller-retour** : `readTelepac(writeTelepac(model(readTelepac(fixture))))` donne le même bundle (géométries au centimètre, attributs, SNA, ZDH, fragments) ;
  - un fichier écrit est bien reconnu par `detect.ts` ;
  - encodage : accents du nom de l'exploitation, caractères hors Latin-1 remplacés et signalés.
- **Si le XSD est disponible** : il est placé dans `packages/importers/test/fixtures/` (si sa licence le permet, sinon en local) et le XML écrit est validé (`xmllint --schema`) dans le test.

### PA4 — Préparation depuis l'assolement (taille L)

**But** : le brouillon N se construit sans saisie (conception §5).

- **Domaine** `packages/domain/src/cap/` :
  - `prepare.ts` : copie des îlots N-1 ; parcelles PAC par parcelle Fourmy au 1er juin N ; culture, précision, culture secondaire ; numérotation ; nouvel îlot proposé pour une production hors îlot ; reprise des bordures et jachères IAE ;
  - `grassAge.ts` : années consécutives en herbe, à partir des déclarations déposées, de `productions.attrs.capCode` et des références RPG.
- **Dépôt** :
  - les intersections parcelle × îlot sont calculées en PostGIS (Lambert 93), puis `prepare()` est appelé et le brouillon écrit en une transaction ;
  - `prepared_from` est noté ;
  - le mode `update` ne reprend que les parcelles d'origine `derived`.
- **Haies BD TOPO** proposées (pas ajoutées) quand aucune SNA n'est à moins de 5 m : une liste rendue avec le brouillon.
- **Route** `POST /cap/declarations/:year/prepare` (`mode`: `create` | `update`) ; `activities.cap_code` devient modifiable (`PATCH /activities/:id`, TP8-3).
- **Tests** :
  - domaine : parcelle Fourmy sur deux îlots, découpe faite dans l'assolement, culture changée (précision « à vérifier »), couvert dans la fenêtre du 15/11 au 15/02 ou hors fenêtre, production hors îlot, prairie de 6 ans ;
  - intégration : ferme pilote, assolement 2027 validé, brouillon 2027 dont tous les îlots sont repris et chaque production représentée.

### PA5 — Contrôles et corrections (taille L)

**But** : les alertes de telepac dans Fourmy, avec les mêmes codes (conception §6).

- **Contrat** `ControlFinding` : ajout optionnel de `refs.capIds` et de `location` (`bbox`). Les autres contrôles ne sont pas touchés.
- **Domaine** `packages/domain/src/cap/checks.ts` (attributs) :
  - n°610 ;
  - précision non autorisée ;
  - jachère IAE sans `no_phyto` ;
  - bordure sans parcelle de rattachement ;
  - ZC01, ZC03, ZC03b, ZC05, ZC07.
- **API** `apps/api/src/repos/cap-checks.ts` (PostGIS, Lambert 93), une requête par règle :
  - bloquantes : IP03, IP14, IP04, IP15, IP10, PP02, SN22, SN17, SN19, SN06 ;
  - informatives : IP08, IP07, RP02, RP03, SN18, SN06 forêt, PP09 ;
  - au-delà de telepac : îlots RPG 2024 voisins (réserve affichée, Q-C2), écart de plus de 5 % entre surface déposée et parcelle Fourmy.
- **Exécution** : à chaque écriture, dans la transaction, avec la nouvelle révision ; `GET …/checks` pour un recalcul complet.
- **Écritures** :
  - `PATCH` des îlots, parcelles et éléments du paysage, avec `If-Match` ;
  - `POST`/`DELETE` des objets ;
  - le motif est exigé quand le contour d'un îlot change (`filiation` passe à `modified`).
- **Corrections** `POST …/fixes` : IP15 (rogner), IP04 (créer une parcelle), IP14 (retirer la partie commune). Chacune est journalisée.
- **Refus d'export** : `export.xml` répond 409 avec la liste des alertes bloquantes.
- **Tests** :
  - un cas par règle, avec une géométrie juste au-dessus et juste au-dessous du seuil (50 m² ; 0,5 are) ;
  - fixture synthétique « enveloppes convexes », qui lève IP03 et IP04 ;
  - ferme pilote sans alerte bloquante ;
  - **performance** : 100 îlots, 300 parcelles, 500 SNA en moins de 2 s sur la base locale (mesure notée dans « Réalisé »).

### PA6 — Écrans et exports (taille L, découpable en a et b)

**But** : préparer, corriger et exporter depuis le web (conception §9.2).

- **PA6a, carte et alertes** :
  - page `/f/:ferme/pac/:year`, entrée « PAC » du menu Réglementaire ;
  - onglet Carte : îlots, parcelles PAC colorées par code, SNA, ZDH, pastilles d'alerte ; outils de `@fourmy/carto` ; motif demandé pour un changement de contour d'îlot ; fiche latérale ;
  - onglet Alertes : bloquantes puis informatives, centrage sur la zone, bouton « Corriger » ;
  - `useCapDeclaration` (révision, conflit 409 expliqué), contrôles d'attributs locaux.
- **PA6b, Ma déclaration et exports** :
  - récapitulatif dans l'ordre de telepac (surfaces par code et précision en trois blocs TA, PP, CP) ;
  - liste de vérifications ;
  - boutons XML (désactivé tant qu'il reste une alerte bloquante), CSV, PDF par la page d'impression `/f/:ferme/print/pac/:year` ;
  - bouton « Préparer la déclaration N » et bandeau « assolement modifié depuis la préparation ».
- **Droits** : lecture pour les membres ; écriture pour le responsable et les rôles de l'assolement.
- **Hors ligne** : lecture depuis le cache du service worker.
- **Tests** : composants (récapitulatif, liste d'alertes) ; e2e Playwright du parcours « préparer → corriger IP04 → exporter » sur la ferme de démo.

### PA7 — Retour après dépôt, registre et recette (taille M)

**But** : boucler la campagne et vérifier sur une vraie ferme.

- **Retour après dépôt** :
  - à l'import d'un dossier déposé, si un brouillon de la même année existe, l'aperçu montre l'écart (objets ajoutés ou retirés, cultures changées, surfaces à plus de 1 %) ;
  - à l'application, le brouillon passe en `archived` (Q-C3), en lecture seule, avec l'écart dans `raw.diff`.
- **`land_parcel_versions.pac_islet`** rempli depuis la déclaration déposée.
- **Registre phyto** (TP8-1) : `numIlot`, `numParcelle` et `codeCommuneInsee` lus dans la déclaration déposée de l'année.
- **MCP** : le champ trompeur `declaree_pac` est renommé (TP8-2). L'outil `pac` complet viendra avec TP4.
- **Validation XSD**, si elle n'a pas pu se faire en PA3.
- **Recette** :
  1. en local, sur le dossier de Pierre : import → préparation 2027 depuis l'assolement → aucune alerte bloquante → export ;
  2. **import du fichier dans telepac** par l'agriculteur (Q-C1), sans alerte bloquante, avec capture des alertes informatives ;
  3. réimport du dossier → écart vide ou expliqué.
- **Documentation** `docs/pac.md` terminée ; nouveautés (`Public:`) ; `docs/specifications-metier.md` (ligne « ⏳ Import et export Telepac ») mise à jour.

## 4. Points de contrôle

| Après | Vérification |
|---|---|
| PA1 | 143 codes et 22 légumineuses, relus contre la notice ; tests BCAE 7 verts ; écarts avec Lexicon listés |
| PA2 | Migration rejouable (`db:reset`) ; RLS testée ; imports DAPLOS, Geofolia, CVI et TelePAC inchangés pour le reste ; fermes déjà importées reprises |
| PA3 | Aller-retour exact sur la fixture pilote ; XML valide au XSD si disponible |
| PA5 | Fixture « enveloppes convexes » : IP03 et IP04 levées ; ferme pilote : aucune alerte bloquante ; budget de 2 s tenu |
| PA6 | Parcours e2e vert ; export refusé tant qu'il reste une alerte bloquante |
| PA7 | Fichier préparé importé dans telepac sans alerte bloquante ; écart après dépôt expliqué ; documentation relue |

## 5. Risques

| Risque | Parade |
|---|---|
| Pas de XSD, ou le fichier écrit est refusé par telepac | Fidélité au vrai export (ordre, attributs, en-tête) vérifiée par l'aller-retour ; essai réel dès PA3 avec un dossier déposé réexporté tel quel, avant d'exporter un brouillon |
| Les notices 2027 changent les codes, les seuils ou le format | Référentiels par campagne (P6) ; `fichier-xsd` repris du dossier importé ; un lot `cultures-2027` dès la parution des notices (printemps 2027) |
| Les contrôles PostGIS sont lents sur une grande ferme | Index GiST, préfiltre `&&`, règles restreintes aux objets modifiés et à leurs voisins ; mesure en PA5 |
| Géométries réelles invalides (anneaux mal fermés, auto-intersections) | `ST_MakeValid` à l'import avec une alerte « contour corrigé » ; `geom_l93` d'origine gardé pour l'export tant que l'objet n'est pas modifié |
| La précision ou la culture secondaire préparée est fausse | Marquées « à vérifier » dans le récapitulatif et la liste de vérifications ; jamais d'export sans relecture du récapitulatif |
| La reprise des dossiers importés avant 0100 est incomplète | Documentée ; l'écran propose de réimporter le fichier |
| Recopie des 143 codes à la main (erreurs de saisie) | Relecture à l'image, contrôle croisé avec Lexicon, tests de cohérence |
| Calendrier : telepac ouvre début avril 2027 | Chemin critique PA0 → PA7 ; PA3, PA4 et PA5 en parallèle ; PA6 découpable ; si besoin, livrer d'abord le réexport d'un dossier déposé et l'export d'un brouillon contrôlé, puis les écrans de correction |

## 6. Réalisé

- **PA0** (08/12, branche `feat/pac-pa0-docs`) : étude, synthèses des notices, conception et plan versionnés ; les PDF restent en local (`.gitignore`) ; le concurrent observé est anonymisé, l'analyse nommée est dans le document de positionnement interne.
- **PA1** (08/12, branche `feat/pac-pa1-refs`) :
  - `cultures-2026.ts` : 143 codes, précisions, catégories de surface et écorégime, listes 2.1 (122 variétés de chanvre + « 000 ») et 2.2 (11 espèces de TCR), coefficients IAE des jachères. Libellés à apostrophe relus sur l'OCR à 300 dpi ; trous de numérotation de la notice gardés (AAR 003-004, AME 003) ;
  - `rpg-2026.ts` : 27 alertes des pages 34 à 48 (15 bloquantes), seuils géométriques ;
  - contrôle croisé avec Lexicon 2026 : 143 codes de part et d'autre, **aucun écart** ;
  - **écart BCAE 7** : les légumineuses de l'exemption sont maintenant la liste 1.3 (22 codes). MLC et MPC, en liste 1.4, n'y sont plus ; ils restent des précédents à éviter pour la féverole. Point ouvert 128 réduit au barème de la plaine du Rhin ;
  - tests : 52 dans `certification-refs`, suite complète verte (82 tâches).
- **PA2** (08/12, branche `feat/pac-pa2-tables`) :
  - migration `0100_cap_declarations.sql` : `cap_declarations`, `cap_islets`, `cap_parcels`, `cap_landscape_items` (RLS par ferme, politique `activity_scope` sur `cap_parcels` par la parcelle reliée) ; reprise des références PAC et du paysage importés avant la migration (`raw.backfill`), rejouable sans doublon. Sur la base locale : 1 déclaration, 19 îlots, 41 parcelles, 355 éléments ;
  - lecteur telepac : déclaration complète dans le bundle (`capDeclaration`), Lambert 93 d'origine, culture secondaire, semences, IAE, rattachement des bordures, fragments XML non lus par nœud (`raw.unread`). Fichier anonymisé : 4 îlots, 16 parcelles, 129 SNA, 6 ZDH, 6 parcelles engagées en MAEC ;
  - import (`import-cap.ts`) : déposée remplacée au réimport (brouillon intact), parcelles reliées aux parcelles et cultures retenues par le rapprochement ; annulation de l'import → déclaration retirée ;
  - lecture : `GET /cap/declarations`, `GET /cap/declarations/:year?status=` (GeoJSON WGS 84, surfaces en Lambert 93), routes fermées aux accès externes ;
  - tests : 5 de lecteur, 6 d'intégration (import, isolation RLS, paramètres, réimport, annulation, reprise) ; suite complète verte (82 tâches).
- **PA3** (08/12, branche `feat/pac-pa3-write`) :
  - `telepac-write.ts` : `writeTelepac(model) → { bytes, warnings }` (ISO-8859-1, caractères hors Latin-1 remplacés et signalés), `capExportModel(decl)` pour un réexport tel quel. Fragments non lus réinsérés à leur place (un fragment suit autant d'éléments lus qu'à la lecture, ce qui tiendra quand un brouillon aura plus ou moins d'îlots). **Écart à la conception** : coordonnées au millimètre (3 décimales) et non 2, comme le vrai export, pour garder les coordonnées d'origine à l'identique ;
  - `cap-export.ts` + `GET /cap/declarations/:year/export.xml` : déposée seulement ; 409 pour une déclaration reprise (sans dossier d'origine) ; remarques d'écriture dans l'en-tête `x-export-warnings` ;
  - tests : aller-retour **exact** sur le bundle entier (`toEqual`) et octets stables à la réécriture ; aller-retour par la base (import → export → relecture) identique ; détection, ordre des éléments, bordure, multipolygone, encodage ;
  - XSD toujours indisponible : pas de validation `xmllint` (reste pour PA6) ;
  - `docs/pac.md` commencé (PA2 et PA3) ; suite complète verte (82 tâches).
- **PA4** (08/12, branche `feat/pac-pa4-prepare`) :
  - domaine `packages/domain/src/cap/` : `prepareCapDraft` (fonction pure, géométries opaques) et `grassAge` ; bordures et JAC IAE reprises si les parcelles Fourmy en couvrent moins de 50 % ; une jachère IAE devenue parcelle Fourmy garde ses cases ; fragments non lus (MAEC) repris quand la culture ne change pas ;
  - dépôt `cap-prepare.ts` : tables temporaires en Lambert 93 (parcelles au 1er juin, îlots, parcelles de départ), morceaux et recouvrements mutuels en PostGIS, brouillon écrit en une transaction ; `prepared_from` ; mode `update` limité aux parcelles `derived` reliées ; points à vérifier et âge de l'herbe dans `raw.prepare` (ignoré par l'écrivain), rendus par la lecture (`toCheck`, `grassAge`) ;
  - haies BD TOPO proposées (WFS `BDTOPO_V3:haie`), BD TOPO injoignable → `hedgesUnavailable` ;
  - `activities.cap_code` modifiable par `PUT /activities/:id` (route existante, et non un PATCH) et rendu (`activity.cap`), contrôlé sur la notice 2026 ;
  - le brouillon reprend le `raw` de la déclaration de départ (demandeur, effectifs, demandes d'aides) : à revoir avant l'export (PA6) ;
  - tests : 12 de domaine, 3 d'intégration (brouillon 2027 de la ferme pilote, update, paramètres) ; suite complète verte (82 tâches).
- **PA5** (08/12, branche `feat/pac-pa5-checks`) :
  - contrat : `refs.capIds` et `location.bbox` (optionnels) sur les constats ; écritures (`capIsletWrite`, `capParcelWrite`, `capLandscapeWrite`), corrections (`capFixRequest`), réponse commune (`capWriteResult`) ;
  - domaine `cap/checks.ts` : n°610, code inconnu, précision, bordure sans rattachement, JAC IAE sans « sans phyto », ZC01, ZC03, ZC03b, ZC05, ZC07 (âge de l'herbe tiré de l'historique) ;
  - dépôt `cap-checks.ts` : tables de travail Lambert 93 indexées, une requête par alerte (IP03, IP14, IP04, IP15, IP10, PP02, SN22, SN17, SN19, SN06 ; IP08, IP07, RP02, RP03, SN18, SN06 forêt, PP09), écart de surface de plus de 5 %, îlots RPG 2024 voisins (`neighbours=1`, `na` si API Carto injoignable) ; `GET …/checks` ;
  - **écarts au plan** : la largeur des haies et le nombre d'arbres alignés ne sont pas dans le dossier (largeur calculée par Fourmy ; SN19 limité aux arbres isolés) ; n°816 (mare de plus de 50 ares) **non contrôlé**, le dossier pilote accepté par telepac portant un B3 de 61 ares ;
  - écritures `cap-edit.ts` : POST, PATCH, DELETE des îlots, parcelles et éléments du paysage du brouillon, `If-Match` (428, 412), motif exigé au changement de contour (`modified`), journal ; corrections IP15, IP04, IP14 journalisées (`fix:…`) ;
  - export du brouillon (`export.xml?status=draft`), refusé en 409 avec les alertes bloquantes ;
  - tests : 9 de domaine, 15 d'intégration (chaque alerte de part et d'autre de son seuil, enveloppes convexes → IP03 et IP04, ferme pilote sans alerte bloquante, export refusé, écritures et corrections) ; **performance : 271 ms** pour 100 îlots, 300 parcelles et 500 SNA (base locale).
- **PA6** (08/12, branche `feat/pac-pa6-screens`) :
  - domaine `cap/summary.ts` : récapitulatif par code et précision en blocs TA, PP, CP (CP-TA rangé en CP) et autres, CSV ;
  - web `features/cap/` : page `/f/:ferme/pac/:année` (menu Réglementaire → PAC, campagne suivante à partir du 15/09), carte MapLibre (îlots, parcelles par code, SNA, ZDH, pastilles), fiche latérale (attributs, contour d'îlot avec motif dans l'éditeur carto), onglet Alertes (Centrer, Corriger), onglet Ma déclaration (récapitulatif, vérifications, XML, CSV, impression), bandeau assolement modifié ; page d'impression `/f/:ferme/print/pac/:année` ;
  - API : les constats d'attributs portent l'emprise de leur parcelle (`location`) ; client web : `ApiError.body`, `api.send` (en-têtes) ;
  - hors ligne : rien à ajouter, le service worker garde déjà les lectures JSON d'une ferme gardée hors ligne ;
  - **constat sur la ferme pilote viticole** : le brouillon 2027 préparé porte 13 alertes bloquantes. 7 sont des précisions VRC à choisir (voulu) ; 6 sont des IP03/IP14 venant de parcelles de la ferme qui se recouvrent (jusqu'à 2 261 m²), reprises en îlots nouveaux qui se recouvrent. Piste : à la préparation, signaler ou fusionner les nouveaux îlots qui se recouvrent ;
  - **XSD** toujours indisponible : pas de validation `xmllint` (reportée en PA7) ; le `raw` repris dans le brouillon (demandeur, effectifs, aides) est signalé dans les vérifications, pas modifié ;
  - tests : 1 de domaine (récapitulatif, CSV), 4 de composants (alertes et correction avec If-Match, récapitulatif et XML désactivé, préparation, campagne), 1 e2e Playwright « préparer → corriger IP04 → compléter la culture → exporter » sur la ferme pilote (brouillon réduit à l'îlot 1), passé en local (API sur 3100, le port 3000 étant pris).
- **PA7** (08/12, branche `feat/pac-pa7-filing`) :
  - domaine `cap/diff.ts` : `capDeclarationDiff` (îlots par numéro, parcelles « îlot.parcelle », culture et précision, surface à plus de 1 %), `planarAreaM2` (surface Lambert 93 du dossier) ; contrat `capFilingDiff`, `archived` sur les déclarations, `capDiff` dans le rapprochement d'import ;
  - import : aperçu avec l'écart quand un brouillon de la campagne existe ; à l'application, brouillon passé en `archived` (`raw.diff`, `raw.archivedAt`, `raw.filedImportId`), lecture seule et sans export ; annulation de l'import → brouillon rendu (sauf autre brouillon préparé depuis) ; `land_parcel_versions.pac_islet` mis à jour sur les parcelles reliées si aucune campagne plus récente n'est déposée ;
  - registre phyto réglementaire (TP8-1) : `numIlot`, `numParcelle`, `codeCommuneInsee` lus dans la déclaration déposée de l'année (parcelle PAC reliée, sinon la plus recouvrante) ;
  - MCP (TP8-2) : `declaree_pac` → `historique_importe` dans `fiche_parcelle`, décrit dans l'outil ;
  - web : vue « Brouillon archivé » (écart, lecture seule, sans XML), écart dans l'aperçu d'import, mention dans le rapport ;
  - **correction trouvée par la recette** : la préparation perdait le rattachement des bordures devenues parcelles Fourmy de même culture (4 alertes bloquantes sur le pilote) ; `attachedNumber` repris comme l'inter-rang ;
  - **recette** : boucle automatique sur le fichier pilote anonymisé (brouillon 2027 sans alerte bloquante → export → réimport comme dossier déposé → écart vide, brouillon archivé), en intégration et en e2e (ferme pilote viticole, import annulé et identité remise en état à la fin). Le fichier réel de Pierre n'est pas sur ce poste : la recette sur son dossier et l'**import dans telepac** restent à faire avec l'agriculteur (printemps 2027) ;
  - **XSD** toujours indisponible : pas de validation `xmllint` ; l'import dans telepac fait foi ;
  - tests : 4 de domaine (écart, surface, rattachement), 2 d'intégration (retour après dépôt et annulation ; registre RPG) et la recette, 1 de composant (brouillon archivé), e2e étendu.
