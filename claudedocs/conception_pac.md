# Déclaration PAC : conception (TP1 à TP3)

*Conception du 08/12/2026, à partir de [`docs/pac/etude_module_telepac.md`](../docs/pac/etude_module_telepac.md) (exigences FR-TP1 à FR-TP3) et des synthèses des notices 2026 (`docs/pac/notices-2026-declaration.md`). Elle couvre le **référentiel de la déclaration**, les **contrôles graphiques** et l'**export**. L'écorégime (TP4), les aides (TP5) et la conditionnalité (TP6) viendront ensuite ; le §10 dit ce que cette conception leur réserve. Étape suivante : `/sc:workflow`.*

## 1. Principes

| # | Principe | Pourquoi |
|---|---|---|
| P1 | **La déclaration est un objet à part**, par ferme et par campagne : îlots, parcelles PAC, éléments du paysage. Elle n'est pas le parcellaire de Fourmy. Une parcelle PAC renvoie à la parcelle Fourmy et à la production d'où elle vient, sans se confondre avec elles. | Les deux découpages diffèrent : un îlot regroupe plusieurs parcelles, une parcelle Fourmy peut chevaucher deux îlots, une bordure est une parcelle PAC. Modifier la déclaration ne doit toucher ni l'assolement ni les autres modules. |
| P2 | **Le contour d'un îlot vient de telepac ou d'un dessin, jamais d'un calcul** à partir des parcelles. Fourmy ne modifie un contour que pour les deux corrections que telepac fait lui-même : rogner une parcelle qui dépasse de son îlot (IP15), créer une parcelle sur une partie d'îlot non couverte (IP04). Dans les deux cas, c'est l'utilisateur qui le demande. | C'est le piège observé sur le marché (étude §1.2) ; FR-TP1-1. |
| P3 | **Ce que Fourmy ne comprend pas, il le garde.** Les éléments et attributs du fichier telepac que Fourmy n'interprète pas (MAEC, retournement de prairie, demandes d'aides, effectifs) sont conservés tels quels et réécrits à l'export. | Aller-retour sans perte (critère de TP1) ; le format évolue chaque année. |
| P4 | **Géométrie de référence en Lambert 93.** Les surfaces et les seuils (50 m², 0,5 are) sont calculés comme telepac, dans le plan Lambert 93 (`ST_Transform(…, 2154)`), et non sur l'ellipsoïde. Les contours restent stockés en WGS 84 (4326) comme tout le parcellaire de Fourmy, plus une copie en Lambert 93 pour les îlots et parcelles importés, afin que l'export restitue les coordonnées d'origine au centimètre. | Les surfaces calculées sur l'ellipsoïde et dans le plan Lambert 93 peuvent différer d'environ 0,1 %. Un aller-retour sans copie déplacerait les sommets. |
| P5 | **Contrôles en deux familles, un seul format de constat.** Les contrôles d'attributs (culture absente, âge de l'herbe, case IAE) sont des fonctions pures de `@fourmy/domain`, exécutées dans le navigateur. Les contrôles géométriques (chevauchements, couverture, contiguïté) sont des requêtes PostGIS dans l'API. Tous rendent des `ControlFinding`, avec `ruleId` = code telepac (`pac.IP03`). | PostGIS est robuste sur les géométries réelles (trous, micro-chevauchements) et calcule en Lambert 93 ; les règles d'attributs restent instantanées. Les mêmes feux et composants que pour les contrôles HVE, AB et l'assolement. |
| P6 | **Référentiels versionnés et sourcés** dans `@fourmy/certification-refs/pac/` (cultures 2026, seuils de la notice RPG 2026). Passer à 2027 consiste à ajouter un fichier. | NFR de l'étude (traçabilité, changement de campagne). |
| P7 | **Fourmy prépare, l'agriculteur dépose.** Rien n'est transmis à l'administration. Une fois le dossier déposé, l'agriculteur réimporte son export telepac, qui devient la **déclaration déposée** et la référence de la campagne suivante. | Objectif 4 de l'étude ; FR-TP3-4. |

## 2. Vue d'ensemble

```mermaid
flowchart LR
  subgraph Web["apps/web — /f/:ferme/pac/:year"]
    Carte["Carte\nîlots · parcelles · SNA · alertes"]
    Recap["Ma déclaration\nrécapitulatif · vérifications · exports"]
    Store["useCapDeclaration\n+ contrôles d'attributs"]
  end
  subgraph Domain["@fourmy/domain/cap (pur)"]
    Derive["prepare : déclaration N-1\n+ assolement N → parcelles PAC"]
    AttrChecks["checks : n°610 · ZC0x · IAE\nbordures · codes"]
    Herb["grassAge()"]
  end
  Refs["@fourmy/certification-refs/pac\ncultures-2026 · rpg-2026 · bcae7-2026"]
  subgraph Importers["@fourmy/importers"]
    Read["telepac.ts (lecture)"]
    Write["telepac-write.ts (écriture)"]
  end
  subgraph API["apps/api"]
    Routes["routes/cap.ts"]
    Repo["repos/cap-declarations.ts"]
    Geo["repos/cap-checks.ts\n(PostGIS, Lambert 93)"]
  end
  DB[("PostgreSQL\ncap_declarations · cap_islets\ncap_parcels · cap_landscape_items")]

  Carte --> Store
  Recap --> Store
  Store --> AttrChecks --> Refs
  Store -- "GET / PATCH (révision)" --> Routes
  Routes --> Repo --> DB
  Routes --> Geo --> DB
  Repo --> Derive
  Derive --> Herb
  Repo -- "export" --> Write
  Read -- "import IM3 : déclaration déposée" --> Repo
```

## 3. Données (migration 0100)

### 3.1 Tables

```sql
-- Une déclaration par ferme et par campagne PAC (année du dépôt, 15 mai N).
CREATE TABLE cap_declarations (
  id               uuid PRIMARY KEY,
  farm_id          uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  year             integer NOT NULL,
  status           text NOT NULL CHECK (status IN ('draft', 'filed', 'archived')),
  -- 'filed' : venue d'un export telepac importé (déposée) ; 'draft' : préparée dans Fourmy ;
  -- 'archived' : brouillon gardé après le réimport du dossier déposé (Q-C3).
  revision         integer NOT NULL DEFAULT 0,       -- concurrence optimiste (If-Match)
  pacage           text CHECK (pacage ~ '^\d{9}$'),
  xsd              text,                              -- « Echanges-producteur-export-2026-V1 »
  source_import_id uuid REFERENCES import_runs(id) ON DELETE SET NULL,
  prepared_from    jsonb,                             -- { declarationId, cropPlanVersionId, at }
  raw              jsonb NOT NULL DEFAULT '{}',       -- P3 : demandeur, effectifs, demandes d'aides (XML conservé)
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now(),
);
-- Une déposée et un brouillon au plus par campagne ; les archivés s'accumulent.
CREATE UNIQUE INDEX cap_declarations_live ON cap_declarations (farm_id, year, status)
  WHERE status IN ('draft', 'filed');

CREATE TABLE cap_islets (
  id               uuid PRIMARY KEY,
  farm_id          uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  declaration_id   uuid NOT NULL REFERENCES cap_declarations(id) ON DELETE CASCADE,
  number           integer NOT NULL CHECK (number > 0),   -- numero-ilot
  reference        text CHECK (reference ~ '^\d{12}$'),    -- numero-ilot-reference ; NULL = nouvel îlot
  filiation        text NOT NULL DEFAULT 'reference'
                   CHECK (filiation IN ('reference', 'modified', 'new')),
  change_reason    text,                                   -- motif exigé par telepac si 'modified' / 'new'
  commune_insee    text,
  geom             geometry(MultiPolygon, 4326) NOT NULL,
  geom_l93         geometry(MultiPolygon, 2154),           -- P4 : coordonnées d'origine, NULL si redessiné
  raw              jsonb NOT NULL DEFAULT '{}',
  UNIQUE (declaration_id, number)
);
CREATE INDEX cap_islets_geom_gix ON cap_islets USING gist (geom);

CREATE TABLE cap_parcels (
  id               uuid PRIMARY KEY,
  farm_id          uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  islet_id         uuid NOT NULL REFERENCES cap_islets(id) ON DELETE CASCADE,
  number           integer NOT NULL CHECK (number > 0),
  crop_code        text CHECK (crop_code ~ '^[A-Z0-9]{3}$'),  -- NULL → alerte n°610
  precision        text CHECK (precision ~ '^\d{3}$'),
  secondary_code   text,                                       -- code ou 'A00'
  seed_production  boolean NOT NULL DEFAULT false,
  iae              boolean NOT NULL DEFAULT false,             -- jachère / bordure déclarée IAE
  no_phyto         boolean NOT NULL DEFAULT false,             -- engagement exigé pour une jachère IAE
  attached_number  integer,                                    -- bordure : parcelle de rattachement
  variety          text,
  inter_row        text,                                       -- vigne et vergers (déjà lu par IM3)
  declared_area_m2 numeric,                                    -- surface admissible du fichier (déposée)
  geom             geometry(MultiPolygon, 4326) NOT NULL,
  geom_l93         geometry(MultiPolygon, 2154),
  land_parcel_id   uuid REFERENCES land_parcels(id) ON DELETE SET NULL,
  production_id    uuid REFERENCES productions(id) ON DELETE SET NULL,
  origin           text NOT NULL CHECK (origin IN ('import', 'derived', 'manual')),
  raw              jsonb NOT NULL DEFAULT '{}',                -- attributs non lus (P3)
  UNIQUE (islet_id, number)
);
CREATE INDEX cap_parcels_geom_gix ON cap_parcels USING gist (geom);

-- SNA et ZDH de la déclaration. Copie propre à la déclaration : la modifier ne change
-- pas farm_landscape_features (HVE) tant que le dossier n'est pas déposé et réimporté.
CREATE TABLE cap_landscape_items (
  id               uuid PRIMARY KEY,
  farm_id          uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  declaration_id   uuid NOT NULL REFERENCES cap_declarations(id) ON DELETE CASCADE,
  kind             text NOT NULL CHECK (kind IN ('sna', 'zdh')),
  ref              text,                 -- numeroSna / numeroZdh ; NULL si créé dans Fourmy
  creation_ref     text,                 -- numeroSnacreationTas
  category         text, type text,      -- categorieSna, typeSna (V4…)
  width_m          numeric,
  density          text,                 -- densiteVegetation (ZDH)
  change_reason    text, valid_year integer,
  geom             geometry(Geometry, 4326) NOT NULL,   -- point, ligne ou polygone
  geom_l93         geometry(Geometry, 2154),
  feature_id       uuid REFERENCES farm_landscape_features(id) ON DELETE SET NULL,
  raw              jsonb NOT NULL DEFAULT '{}'
);
```

Toutes les tables ont l'isolation par ferme (RLS `farm_isolation`, `current_farm_id()`) et les droits de `fourmy_app`, comme `parcel_references`.

### 3.2 Choix

- **Deux statuts, deux lignes.** La déclaration **déposée** de l'année N reste intacte quand on prépare un brouillon : le brouillon N+1 part de la déposée N, et le retour après dépôt (§7) compare le brouillon N à la déposée N.
- **Pas de surface admissible stockée pour un brouillon.** Elle est calculée (surface graphique en Lambert 93 + bordures − SNA non admissibles, notice G). `declared_area_m2` garde la valeur du fichier déposé, pour comparer.
- **Reprise de l'existant.** Les dossiers déjà importés n'ont laissé que `parcel_references` (sans les attributs bruts). La migration crée leurs déclarations déposées à partir des références `cap_islet` et `cap` de source `telepac` (contour de l'îlot, parcelles distinctes par référence). L'aller-retour complet demande de réimporter le fichier ; l'écran le propose.
- **`land_parcel_versions.pac_islet`** reste en place (lu par MCP et la fiche parcelle) et sera rempli depuis `cap_islets` à chaque dépôt réimporté.

## 4. Référentiels (`@fourmy/certification-refs/src/pac/`)

| Fichier | Contenu | Source |
|---|---|---|
| `cultures-2026.ts` | 143 codes : libellé, précisions autorisées (3 chiffres), catégorie TA/PP/CP/NA, catégorie écorégime, listes 1.x, appartenance à la liste 1.3 des légumineuses (22), codes de bordure (BFS, BTA, BOR), jachères (JAC et précisions IAE) | Notice « Cultures et précisions » 2026, recopiée à la main et relue à l'image ; tests de cohérence comme pour BCAE 7 |
| `rpg-2026.ts` | Seuils : 50 m² (IP03, IP04, IP14, RP03), 0,5 are (RP02), 100 arbres/ha (SN19), 20 m (haie), 50 ares (bosquet, mare, forêt), 10 m (fossé), discontinuité de haie de 5 m ; libellés et numéros des alertes (654, 655, 642…) | Notice RPG telepac 2026 p.33-48 |
| `bcae7-2026.ts` | existant ; `BCAE7_ANNEX2_LEGUMES` est remplacé par la liste 1.3 de `cultures-2026.ts` | point ouvert 128 réglé |

`lexicon_cap_codes` reste la passerelle code ↔ production de référence ; `cultures-2026.ts` est la règle.

## 5. Préparer une déclaration à partir de l'assolement

`prepare(previous, cropPlan, parcels, history) → DraftDeclaration`, fonction pure de `@fourmy/domain/cap/prepare.ts`. Le dépôt lui passe les géométries déjà intersectées (PostGIS). La fonction décide de tout le reste.

1. **Îlots** : copiés de la déclaration déposée N-1 (numéro, référence, contour, `filiation = 'reference'`). Sans déclaration N-1, on part de la dernière déposée, ou d'aucune (cas 4).
2. **Parcelles PAC** : pour chaque îlot, chaque version de parcelle Fourmy valide au **1er juin N** qui recoupe l'îlot sur plus de 50 m² donne une parcelle PAC. Le 1er juin est la date retenue pour la culture principale de la BCAE 7 (`rapport_pac.md` §3.7). Sa géométrie est l'intersection de la parcelle et de l'îlot. Ses autres champs :
   - culture = code de l'activité de la production N (`activities.cap_code`, sinon `lexicon_cap_codes`) ;
   - précision = celle de la parcelle N-1 si le code n'a pas changé, sinon la précision par défaut du code (`cultures-2026`), signalée « à vérifier » ;
   - culture secondaire = code du couvert (`cover_crops`) semé au plus tard le 15/11 et en place jusqu'au 15/02, sinon `A00` ;
   - numéro = celui de la parcelle N-1 de même emprise (recouvrement mutuel ≥ 0,8), sinon le suivant libre.
3. **Parties d'îlot non couvertes** (> 50 m²) : aucune parcelle inventée. L'alerte IP04 propose deux corrections : « créer une parcelle » (avec la culture à choisir) ou « réduire l'îlot » (changement de contour, motif demandé).
4. **Productions hors de tout îlot** : un **nouvel îlot** est proposé avec le contour de la parcelle Fourmy, `filiation = 'new'` et le motif « nouvelle surface ». L'utilisateur l'accepte ou le rattache à un îlot existant (extension de contour).
5. **Bordures et jachères IAE** : reprises de N-1 si l'emprise existe encore, avec leurs cases.
6. **Éléments du paysage** : SNA et ZDH de N-1 copiés. Les haies de la BD TOPO sans SNA à moins de 5 m sont **proposées**, pas ajoutées (FR-TP1-3).
7. **Âge de l'herbe** (`grassAge`) : nombre d'années consécutives en herbe (PT, prairie, jachère) jusqu'à N. Il est tiré des déclarations déposées, des `productions.attrs.capCode` importées (Geofolia, DAPLOS) et des références RPG 2015-2024. Il sert aux contrôles ZC (§6) et, plus tard, à l'écorégime.

Le brouillon note `prepared_from` (déclaration N-1, version d'assolement). Si l'assolement est validé de nouveau ensuite, l'écran affiche « assolement modifié depuis la préparation ». La **mise à jour** reprend alors les étapes 2 et 7 sur les parcelles d'origine `derived`, sans toucher aux îlots ni aux parcelles `manual`.

## 6. Contrôles

| Famille | Règles | Où |
|---|---|---|
| Géométrie bloquante | IP03, IP14, IP04, IP15, IP10, PP02, SN22 | `apps/api/src/repos/cap-checks.ts` : une requête par règle, en Lambert 93, `ST_Area(ST_Intersection(...))` avec les seuils de `rpg-2026` |
| Géométrie informative | IP08, IP07, RP02, RP03, SN18, SN06 (forêt), PP09 | idem ; contiguïté = `ST_Relate(a, b, 'FF2F11212')` ou longueur d'arête commune > 0 |
| SNA | SN17 (largeur absente), SN19 (> 100 arbres/ha présumés), SN06 (haie > 20 m, bosquet ou mare > 50 ares) | idem |
| Attributs | n°610 culture absente ; précision non autorisée pour le code ; jachère IAE sans `no_phyto` (l'enregistrement est refusé dans telepac) ; bordure sans parcelle de rattachement ; ZC01, ZC03, ZC05, ZC07 (âge de l'herbe et code) | `@fourmy/domain/cap/checks.ts`, pur, dans le navigateur et dans l'API |
| Au-delà de telepac | chevauchement avec un îlot de référence RPG voisin (dernier millésime d'API Carto) ; écart de plus de 5 % entre surface déposée et parcelle Fourmy | `cap-checks.ts`, niveau informatif |

- **Format** : `ControlFinding` avec `ruleId` = `pac.IP03`, `source` = « Notice RPG telepac 2026, p.34 (alerte 654) », `value` et `threshold` en m². Le contrat reçoit deux ajouts optionnels :
  - `refs.capIds` (îlots, parcelles, éléments) ;
  - `location` (`bbox` en 4326, pour centrer la carte).
- **Exécution** : les contrôles géométriques tournent à chaque enregistrement (PATCH), dans la même transaction, et leur résultat est rendu avec la nouvelle révision. Les contrôles d'attributs tournent aussi dans le navigateur, à la frappe. **Budget** : 100 îlots, 300 parcelles, 500 SNA en moins de 2 s. Les index GiST et le préfiltre `&&` suffisent ; sinon, les règles se restreignent aux objets modifiés et à leurs voisins.
- **Corrections automatiques** (`POST …/fixes`) :
  - IP15 rogne la parcelle sur son îlot ;
  - IP04 crée une parcelle sur la partie non couverte (culture à choisir) ;
  - IP14 retire la partie commune de la parcelle la plus récente.

  Chacune est une action de l'utilisateur, journalisée.

## 7. Import et retour après dépôt

- **Import IM3** (`import-apply.ts`) : en plus de ce qu'il écrit déjà, il crée ou remplace la déclaration **déposée** de l'année du fichier. Il recopie les géométries d'origine en Lambert 93, les numéros et les attributs. Le XML des éléments non lus va dans `raw` (P3) ; pour cela, `readTelepac` renvoie aussi les fragments non lus de chaque nœud, sous forme de chaînes XML. L'annulation (`import-revert.ts`) supprime cette déclaration.
- **Retour après dépôt** : si un brouillon de la même année existe, l'aperçu de l'import affiche l'**écart** entre le brouillon et la déclaration déposée : îlots et parcelles ajoutés ou retirés, cultures changées, surfaces qui diffèrent de plus de 1 %. Après application, le brouillon passe au statut `archived` (Q-C3) : il reste consultable en lecture seule, avec l'écart calculé au moment du réimport (`raw.diff`), et ne peut plus être exporté.

## 8. Export

### 8.1 Écrivain

`packages/importers/src/telepac-write.ts`, fonction pure :
`writeTelepac(model: CapExportModel): Uint8Array`, en ISO-8859-1 comme telepac.

- **En-tête** comme le vrai export : `producteurs` (espaces de noms telepac et `gml`), `producteur @numero-pacage @campagne="Courante" @fichier-xsd` (celui de la déclaration, sinon celui du référentiel de l'année), `demandeur` repris de `raw`.
- **`rpg`** :
  - `ilot @numero-ilot @numero-ilot-reference`, `commune`, `geometrie` (GML 2, `gml:Polygon`/`gml:MultiPolygon`, coordonnées en Lambert 93 à 2 décimales) ;
  - `parcelles/parcelle` : `descriptif-parcelle @numero-parcelle`, `culture-principale` avec ses attributs (`production-semences`, `culture-secondaire`, `declare-IAE`…), `code-culture`, `precision`, puis la `geometrie` ;
  - `sna-declaree` et `zdh-declaree` ;
  - les éléments de `raw` réinsérés à leur place.
- **Hors du fichier** : la surface admissible d'un brouillon (telepac la calcule).
- **Coordonnées** : `geom_l93` s'il existe (coordonnées d'origine), sinon `ST_Transform(geom, 2154)` calculé par l'API (`ST_AsGeoJSON(…, 2)`). L'écrivain ne projette rien.

### 8.2 Règles d'export

- `GET /cap/declarations/:year/export.xml` répond **409** avec la liste des alertes bloquantes tant qu'il en reste. Le paramètre `?force=1` est réservé à la déclaration déposée : réexporter tel quel un dossier déposé.
- **Autres formats** :
  - `export.csv` : récapitulatif ligne à ligne (îlot, parcelle, code, précision, culture secondaire, surface, IAE) ;
  - PDF par la page d'impression du web, comme le registre phyto (`/f/:ferme/print/pac/:year`).
- **Tests** :
  - **aller-retour** : `readTelepac(writeTelepac(model(readTelepac(fixture))))` égal à `readTelepac(fixture)` sur la ferme pilote, géométries au centimètre ;
  - **cas « enveloppes convexes »** : une fixture synthétique aux îlots recalculés, importée comme déposée, lève IP03 et IP04 ;
  - **brouillon préparé** sans alerte → XML valide au regard du schéma XSD de la campagne (Q-C1), puis essai d'import réel dans telepac sur la ferme pilote.

## 9. API et écrans

### 9.1 Routes (`apps/api/src/routes/cap.ts`, sous `/f/:farmId`)

| Méthode | Route | Rôle |
|---|---|---|
| GET | `/cap/declarations` | campagnes et statut (déposée, brouillon) |
| GET | `/cap/declarations/:year?status=draft\|filed` | déclaration complète (GeoJSON 4326), constats, révision |
| POST | `/cap/declarations/:year/prepare` | crée ou met à jour le brouillon (§5) ; 409 si un brouillon existe et que `mode` ≠ `update` |
| PATCH | `/cap/islets/:id`, `/cap/parcels/:id`, `/cap/landscape-items/:id` | attributs ou contour ; `If-Match: <révision>` ; réponse = objet + constats |
| POST / DELETE | `/cap/declarations/:year/islets`, `…/parcels`, `…/landscape-items` | dessin, suppression |
| POST | `/cap/declarations/:year/fixes` | `{ ruleId, targetId }` → correction automatique (§6) |
| GET | `/cap/declarations/:year/export.xml`, `export.csv` | §8 |

- **Droits** : lecture pour les membres de la ferme ; écriture pour le responsable et les rôles qui modifient l'assolement.
- **Accès externe** : l'API ouverte reçoit `GET /cap/declarations/:year` en lecture, consentement par module « parcellaire ».

### 9.2 Web (`apps/web/src/features/pac/`)

Une entrée « PAC » dans le menu Réglementaire, page `/f/:ferme/pac/:year`, trois onglets :

1. **Carte** : îlots (contour épais, numéro), parcelles PAC (couleur par code), SNA et ZDH, alertes (pastilles). Outils de `@fourmy/carto` : découper, fusionner, rogner (`splitArea`, `mergeAreas`, `clipToParcel`), plus « modifier le contour de l'îlot » qui exige un motif. Une fiche latérale pour la parcelle ou l'îlot sélectionné.
2. **Alertes** : bloquantes, puis informatives. Un clic centre la carte (`location`) ; un bouton « Corriger » apparaît quand une correction automatique existe.
3. **Ma déclaration** :
   - récapitulatif dans l'ordre de telepac (exploitation ; surfaces par code et précision en trois blocs TA, PP, CP, comme le récapitulatif de telepac, R p.52 ; îlots et parcelles ; éléments du paysage) ;
   - liste de vérifications (FR-TP3-3) ;
   - boutons d'export, le XML désactivé tant qu'il reste une alerte bloquante, avec le compte d'alertes.

**État** : `useCapDeclaration(year)` (TanStack Query, révision), contrôles d'attributs recalculés localement. **Hors ligne** : lecture seule depuis le cache du service worker (NFR).

## 10. Ce que la conception réserve aux lots suivants

| Lot | Point d'accroche |
|---|---|
| TP4 écorégime | `cultures-2026` (catégorie écorégime), `cap_parcels.iae`, `cap_landscape_items` (coefficients IAE), `grassAge` (PP de plus de 5 ans), interventions de labour |
| TP5 aides | `cap_declarations.raw` (demandes d'aides), surface admissible calculée, identité GAEC |
| TP6 BCAE | parcelles PAC + couches BCAE 4 et 9 ; contrôles au format `pac.BCAE4…` |
| TP8 | `numIlot`, `numParcelle` et `codeCommuneInsee` du registre phyto lus dans la déclaration déposée de l'année (îlot et parcelle qui recouvrent la parcelle Fourmy) |

## 11. Décisions et questions

| # | Décision | État |
|---|---|---|
| D-C1 | Tables dédiées plutôt qu'un brouillon jsonb comme l'assolement : contrôles PostGIS, objets nombreux, édition fine | — |
| D-C2 | Copie en Lambert 93 des géométries importées (P4) | — |
| D-C3 | Contrôles géométriques côté serveur, d'attributs côté client (P5) | — |
| D-C4 | Date de la culture principale pour la préparation : 1er juin (comme la BCAE 7) | — |
| Q-C1 | L'agriculteur **peut importer un fichier** dans telepac : l'export XML est le livrable principal de TP3. Reste à récupérer le **schéma XSD** de la campagne (espace telepac) pour la validation du lot PA3. | **réglée (08/12)** |
| Q-C2 | Les îlots de référence de l'année (couche telepac) ne sont pas publics : le contrôle « voisins » utilise le dernier RPG publié (2024 par API Carto), avec cette réserve affichée | **accepté (08/12)** |
| Q-C3 | Après réimport du dossier déposé, le brouillon est **gardé archivé** (statut `archived`, lecture seule, écart conservé) | **réglée (08/12)** |

## 12. Découpage indicatif (pour `/sc:workflow`)

| Lot | Contenu | Dépend de |
|---|---|---|
| PA1 | Référentiels `cultures-2026` et `rpg-2026`, remplacement de la liste des légumineuses BCAE 7 | — |
| PA2 | Migration 0100, import IM3 → déclaration déposée (Lambert 93, `raw`), reprise de l'existant, annulation | PA1 |
| PA3 | `telepac-write.ts` et test d'aller-retour sur la ferme pilote | PA2 |
| PA4 | `prepare()` et `grassAge()` (pur), route `prepare` | PA2 |
| PA5 | Contrôles (`cap-checks.ts`, `cap/checks.ts`), corrections automatiques, ajouts au contrat `ControlFinding` | PA2 |
| PA6 | Écrans : carte, alertes, Ma déclaration, exports XML, CSV et PDF | PA3 à PA5 |
| PA7 | Retour après dépôt (écart), `pac_islet` et registre phyto (TP8-1) | PA2, PA6 |
