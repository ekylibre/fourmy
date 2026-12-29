# Fourmy — Architecture v1

> Document produit par `/sc:design` le 2026-11-06, à partir de
> [`requirements.md`](requirements.md). Il fixe les choix d'architecture de la
> **première tranche (7 jours, multi-agent)** et prépare la suite (Lyvre,
> MCP, plugins) sans la construire. Étape suivante : `/sc:workflow` pour le
> plan d'implémentation par agent.

## 1. Principes directeurs

1. **Contrats d'abord.** Le modèle de domaine, le schéma SQL, l'API et les
   événements sont écrits et figés le jour 1. Les agents codent ensuite en
   parallèle contre ces contrats (NFR-DEV-2).
2. **Le temps est une dimension de première classe.** Chaque état physique a
   une période de validité ; chaque quantité est la somme d'un journal de
   mouvements. « La ferme au 15 mars » est une requête, pas une
   reconstruction (FR-TIME-1).
3. **Le cœur est petit, les intégrations sont dehors.** Traccar, la migration
   Ekylibre, puis Lyvre, Weenat, Sencrop… sont des connecteurs qui parlent au
   cœur par l'API et les événements, jamais par la base (NFR-MOD-1).
4. **Une frontière de licence nette.** Le cœur est AGPL ; tout ce dont un
   plugin a besoin pour être écrit (contrats, SDK) est sous licence permissive
   et s'utilise hors processus (FR-PLG-4).
5. **Simple d'abord.** Une seule base PostgreSQL, un seul langage côté
   serveur et web, pas de bus de messages externe en v1. Chaque brique
   écartée a un point d'entrée prévu pour plus tard.

## 2. Décisions (ADR résumées)

| # | Décision | Alternatives écartées | Raison |
|---|---|---|---|
| ADR-1 | **TypeScript** pour le cœur de Fourmy (API, worker, web), monorepo **pnpm + Turborepo**. Un **service Python** (`services/agro`, FastAPI) porte les méthodes métier qui ont leur écosystème en Python : bilans azotés, modèles agronomiques, rasters et télédétection, ML. *Confirmé le 2026-11-07.* | Rails 8 ; tout en Python comme Aiffel et Lyvre | Partage des types avec `zero-mobile` (TS) et le web ; SDK MCP officiel en TS ; CesiumJS et MapLibre natifs JS ; vivier de contributeurs pour les plugins. Le service Python est **sans état** : il reçoit des données, rend des résultats, ne touche pas la base. L'API l'appelle en HTTP ; son contrat est un OpenAPI généré depuis `packages/contracts`. Le squelette est posé dans les 7 jours, les méthodes viennent ensuite. |
| ADR-2 | API **Hono** + **Zod** + `@hono/zod-openapi`, ORM **Drizzle** | NestJS ; Prisma | Hono est léger et rapide à prendre en main par des agents ; Zod donne à la fois la validation, les types et l'OpenAPI ; Drizzle garde le SQL lisible et supporte PostGIS. |
| ADR-3 | **PostgreSQL 17 + PostGIS + TimescaleDB** (image `timescale/timescaledb-ha`, qui embarque PostGIS) | Base séparée pour les séries ; InfluxDB | Une seule base à opérer et à sauvegarder ; jointures spatiales et temporelles dans la même requête. |
| ADR-4 | Multi-ferme par colonne `farm_id` + **Row Level Security** | Un schéma par ferme (modèle Apartment d'Ekylibre) | Migrations simples, requêtes inter-fermes possibles pour le SaaS, isolation garantie par la base. |
| ADR-5 | Modèle temporel « **états versionnés + journaux** » (§4) | Event sourcing complet | Donne le voyage dans le temps sans le coût d'un event store en 7 jours. Le journal d'audit et la table *outbox* préparent un passage au bus d'événements. |
| ADR-6 | Événements via table **outbox** + `LISTEN/NOTIFY` ; NATS JetStream **plus tard** | NATS dès la v1 | Aucun consommateur externe dans les 7 jours. L'outbox garantit qu'aucun événement n'est perdu le jour où NATS ou les webhooks arrivent. |
| ADR-7 | Web **React 19 + Vite + TypeScript**, avec la même pile que Lyvre : **Mantine 9**, TanStack Query, React Router, Vitest et Playwright. Design system **Lyvre** sous forme de thème Mantine. *Confirmé le 2026-11-07.* | Vue 3 | Lyvre (`asso-seconde-nature/seconde-compta`) est en React 19 + Mantine 9 : on reprend son thème, ses polices et ses conventions. React rapproche aussi le web de `zero-mobile` (React Native) pour les hooks et la logique client. Lyvre utilise Leaflet ; Fourmy garde MapLibre (ADR-8) pour les tuiles vectorielles et les volumes de traces. |
| ADR-8 | **CesiumJS** pour le plan 3D et le rejeu temporel ; **MapLibre GL** pour la carte 2D de travail | Cesium seul ; deck.gl dès la v1 | Cesium a une horloge et une frise natives (CZML, `SampledPositionProperty`) : le rejeu des traces et l'état de la ferme suivent la même horloge. MapLibre reste léger pour la saisie et le mobile (déjà utilisé par `zero-mobile`). deck.gl s'ajoutera si les volumes de points l'exigent. **Alternative souveraine étudiée (2026-11-07)** : Giro3D d'Oslandia (framework Three.js, open source, utilisé pour le jumeau numérique de la Garonne). Écartée en v1 faute d'horloge/frise native pour le rejeu de traces datées — qui est justement la raison de choisir Cesium ; elle reste le repli si la dépendance à Cesium (ou à Cesium ion) devient gênante. |
| ADR-9 | Relief : **RGE ALTI de l'IGN** lu à la demande sur le **WMS-R de la Géoplateforme** en grille brute `image/x-bil;bits=32`, tuile par tuile (65 × 65, convention Cesium), servi par l'API à `CustomHeightmapTerrainProvider`. **Révisée le 2026-11-07 après le spike** : plus de téléchargement ni de stockage de dalles GeoTIFF. Grille validée contre le service d'altimétrie ponctuel (écart < 0,3 m). | Dalles RGE ALTI téléchargées et découpées ; tuiles *quantized-mesh* ; Cesium ion | Aucun stockage, aucune dépendance propriétaire, toujours à jour. La Géoplateforme limitant le débit (429), l'API plafonne la finesse demandée au niveau 16 (~4,7 m), interpole les tuiles plus fines dans leur ancêtre, regroupe et limite les appels, réessaie, et se replie sur un relief plat **à l'altitude de la ferme**, signalé à l'interface. Le 400 « LayerNotDefined » que la Géoplateforme renvoie par moments pour la couche du relief (constaté le 2026-11-12) est retenté comme un 503. |
| ADR-10 | Bâtiments : emprises Ekylibre, **hauteurs de la BD TOPO (IGN)** reprises par recouvrement d'emprise (≥ 30 %, tracé dans l'audit) ; bâtiments voisins de la BD TOPO en contexte. Cuves : **cylindres** dimensionnés depuis leur capacité (hauteur ≈ 1,6 × diamètre, plafonnée sous le toit), **placés automatiquement** en rangées dans l'emprise du bâtiment (jamais hors du bâtiment : sinon signalés), corrigibles à la souris (placement manuel prioritaire). Réalisé le 2026-11-07. | Modèles glTF dès la v1 | Ekylibre ne stocke ni hauteur ni position 3D des cuves. On génère un plan crédible automatiquement, corrigeable simplement. glTF en option ensuite. **Après la tranche** (voir §8) : génération des solides **côté serveur avec SFCGAL dans PostGIS** et diffusion en **3D Tiles** (py3dtiles). |
| ADR-11 | **Plugins hors processus** : un plugin est un service qui utilise l'API publique, reçoit les événements par webhook et déclare ses permissions dans un manifeste. Les extensions d'interface tournent dans une **iframe isolée** et dialoguent par `postMessage` via le SDK | Plugins WASM dans le processus du cœur | La frontière de processus permet les plugins **privés** sous AGPL et isole leurs données. `@fourmy/contracts` et `@fourmy/sdk` sont publiés sous **Apache-2.0**. Une clause d'exception « plugins » est ajoutée à la licence en complément. **À valider par un juriste.** Le WASM reste possible plus tard pour de petits scripts sans état. |
| ADR-12 | Migration depuis Ekylibre : l'export est la **sauvegarde de tenant** d'Ekylibre (`.zip`, voir §6.1). Son dump SQL est **restauré dans une base source jetable en lecture seule** ; le migrateur lit cette base et écrit dans Fourmy via les services de domaine | Lecture via l'API v2 d'Ekylibre | Respecte FR-MIG-4/5 (aucune connexion à l'instance en production), rejouable, complet (l'API v2 n'expose pas tout). |
| ADR-13 | Synchro mobile au **protocole de synchronisation de WatermelonDB** (`pull` par curseur, `push` des changements avec identifiants client) | API spécifique | `zero-mobile` utilise déjà WatermelonDB : l'adaptation se limite au connecteur. Les identifiants générés côté client rendent le `push` idempotent (NFR-OFF-1). |
| ADR-14 | Authentification **better-auth** : comptes locaux en auto-hébergé, **OIDC** vers le SSO commun en SaaS | Keycloak embarqué | Une seule bibliothèque pour les deux modes de distribution (FR-ACC-1/2). |
| ADR-15 | Déploiement **Docker Compose**, compatible **Dokploy** comme Aiffel | Kubernetes | Même outillage que le reste de l'écosystème ; une commande pour l'auto-hébergement (NFR-OSS-1). |
| ADR-16 | Télédétection : **client TypeScript** `packages/sentinel` appelé par le worker, sur le compte Copernicus (CDSE) **de chaque exploitant** ; statistiques (Statistical API) et images (Process API) calculées par Sentinel Hub, stockées par **version de parcelle** et par date d'acquisition. *Réalisé le 2026-11-10 (lot Y).* | Service Python `services/agro` avec rasterio et TiTiler ; WMTS Sentinel Hub en direct ; un compte Fourmy commun | Aucun raster n'est traité localement : le service Python serait un conteneur de plus pour de simples appels HTTP. Le WMTS exposerait l'identifiant d'instance et épuiserait le quota de requêtes. Un compte par exploitant respecte les conditions du portail gratuit. Le LAI, les modèles de culture et un fournisseur de secours STAC/COG passeront par `services/agro` (ADR-1). Détail : [`teledetection-design.md`](teledetection-design.md). |
| ADR-17 | Modèle de croissance **simple en TypeScript** (`packages/domain`) : stades par degrés-jours depuis le semis saisi et bilan hydrique FAO-56 à coefficient cultural unique, sur la météo journalière Open-Meteo mise en cache (`daily_weather`). *Réalisé le 2026-11-11 (lot AB).* | WOFOST/PCSE dans `services/agro` (ADR-1), avec ou sans assimilation du LAI | Décision du 2026-11-11 : stades et eau d'abord. Ces calculs tiennent en quelques centaines de lignes pures et testables, sans conteneur de plus ; WOFOST demande des paramètres variétaux et de sol que les fermes n'ont pas encore. WOFOST et l'assimilation restent prévus dans `services/agro`. Détail : [`modele-croissance.md`](modele-croissance.md). |
| ADR-18 | Échanges avec les machines par **agrirouter (API G4, REST)** : application Fourmy enregistrée une fois (identifiants **du serveur**), chaque ferme l'autorise par consentement ; cartes de modulation écrites en **TypeScript sans dépendance** (`packages/isoxml`). *Réalisé le 2026-11-11 (lot AD).* | Import des TimeLogs par clé USB (FR-TWIN-7) ; API des constructeurs (John Deere Operations Center, CLAAS…) une à une ; bibliothèque ISO-XML (ADAPT en C#, `isoxml` en JS) | Décision du 2026-11-11 : agrirouter est neutre et relie la plupart des marques (y compris John Deere depuis septembre 2026) par une seule intégration. Ses identifiants d'application ne regardent pas l'exploitant. Une grille ISO-XML de type 1 et un Shapefile tiennent en quelques centaines de lignes testées et relues par GDAL. Détail : [`modulation.md`](modulation.md). |

## 3. Vue d'ensemble

```mermaid
flowchart LR
  subgraph Clients
    WEB[Web React · Mantine<br/>MapLibre 2D · Cesium 3D]
    MOB[zero-mobile<br/>Expo · WatermelonDB]
    AIF[Aiffel<br/>plus tard, via MCP]
  end

  subgraph Fourmy
    API[apps/api<br/>Hono · REST · sync · MCP plus tard]
    WRK[apps/worker<br/>jobs · ingestion · outbox]
    DB[(PostgreSQL<br/>PostGIS · TimescaleDB)]
    SRC[(Base source Ekylibre<br/>jetable, lecture seule)]
  end

  subgraph Externes
    TRC[Traccar API]
    IGN[IGN Géoplateforme<br/>RGE ALTI · BD TOPO]
    LEX[Lexicon API]
    LYV[Lyvre<br/>plus tard]
  end

  AGRO[services/agro<br/>Python · FastAPI<br/>sans état]
  API -->|HTTP| AGRO

  WEB -->|REST JSON| API
  MOB -->|sync pull/push| API
  AIF -.->|MCP| API
  API --> DB
  WRK --> DB
  WRK -->|lecture| SRC
  WRK -->|poll positions| TRC
  WRK -->|DEM · bâtiments| IGN
  API -->|référentiels| LEX
  WRK -. outbox / webhooks .-> LYV
```

### Découpage du monorepo

```
fourmy/
├── apps/
│   ├── api/                  # Hono : routes REST, sync mobile, auth, terrain
│   ├── worker/               # jobs : import Ekylibre, Traccar, IGN, outbox
│   └── web/                  # React + Mantine : carte 2D, plan 3D, frise, registres
├── packages/
│   ├── contracts/            # Apache-2.0 — schémas Zod, types, événements, OpenAPI
│   ├── sdk/                  # Apache-2.0 — client API, manifeste plugin, bridge iframe
│   ├── db/                   # schéma Drizzle, migrations SQL, RLS, seeds
│   ├── domain/               # logique pure : temps, stocks, interventions, registres
│   ├── connector-traccar/    # client Traccar + mapping positions → traces
│   ├── migrator-ekylibre/    # lecture base source → commandes de domaine
│   ├── geo-ign/              # relief et bâtiments IGN, API Carto (PAC, cadastre)
│   ├── equipment-3d/         # avatar 3D des matériels (glTF), pur, API et navigateur
│   ├── sentinel/             # client Copernicus Data Space (Sentinel-2) : catalogue, statistiques, images
│   ├── isoxml/               # cartes de modulation : TaskData ISO 11783-10, Shapefile, zip
│   ├── agrirouter/           # client agrirouter (API G4) : consentement, points de terminaison, envoi
│   └── ui-lyvre/             # thème Mantine et composants React du design system Lyvre
├── services/
│   └── agro/                 # Python (FastAPI, uv) : méthodes agronomiques, sans état
├── fixtures/                 # jeux de données anonymisés de référence (NFR-DEV-4)
├── docker/                   # compose.dev.yml, compose.dokploy.yml
└── docs/                     # requirements, architecture, adr/
```

Règle de dépendance : `contracts` ← `domain` ← `db` ← `apps/*`.
`domain` n'importe ni la base ni le réseau, ce qui le rend testable en
isolation. Les connecteurs n'importent que `contracts`, `domain` et `db`.

## 4. Modèle de données

### 4.1 Trois natures de données

| Nature | Stockage | Exemple | Question « au 15 mars » |
|---|---|---|---|
| **États versionnés** | table d'identité + table `*_versions` avec `valid tstzrange` | parcelle, bâtiment, matériel, cuve | `WHERE valid @> '2026-03-15'` |
| **Journaux** | lignes immuables horodatées, corrections par contre-passation | mouvements de stock, interventions réalisées | `SUM(...) WHERE occurred_at <= '2026-03-15'` |
| **Séries temporelles** | hypertable TimescaleDB | positions GPS (puis capteurs) | `WHERE time BETWEEN ...` |

Chaque table métier porte `farm_id` (RLS) et des identifiants **UUID v7**,
générés côté client si besoin (mobile, migrateur), ce qui rend toutes les
écritures idempotentes.

### 4.2 Schéma conceptuel

```mermaid
erDiagram
  FARM ||--o{ CAMPAIGN : a
  FARM ||--o{ LAND_PARCEL : possède
  LAND_PARCEL ||--o{ LAND_PARCEL_VERSION : "géométrie dans le temps"
  CAMPAIGN ||--o{ PRODUCTION : contient
  PRODUCTION }o--|| LAND_PARCEL : "sur (support)"
  FARM ||--o{ PLACE : "bâtiments, locaux"
  PLACE ||--o{ PLACE_VERSION : "emprise, hauteur"
  PLACE ||--o{ CONTAINER : "cuves, silos"
  CONTAINER ||--o{ CONTAINER_VERSION : "capacité, position 3D"
  FARM ||--o{ EQUIPMENT : possède
  EQUIPMENT ||--o{ TRACKER_BINDING : "traceur dans le temps"
  TRACKER_BINDING ||--o{ POSITION : "hypertable"
  FARM ||--o{ ARTICLE : "catalogue (Lexicon + perso)"
  ARTICLE ||--o{ LOT : "lots"
  LOT ||--o{ STOCK_MOVEMENT : journal
  STOCK_MOVEMENT }o--o| CONTAINER : "lieu (cuve)"
  STOCK_MOVEMENT }o--o| PLACE : "lieu (local)"
  LOT ||--o{ LOT_LINEAGE : "assemblages"
  FARM ||--o{ INTERVENTION : journal
  INTERVENTION ||--o{ INTERVENTION_PARAMETER : "cible, intrant, sortie, outil, intervenant"
  INTERVENTION_PARAMETER }o--o| STOCK_MOVEMENT : génère
  FARM ||--o{ AUDIT_LOG : trace
  FARM ||--o{ OUTBOX_EVENT : publie
```

### 4.3 Tables clés

| Table | Colonnes principales | Notes |
|---|---|---|
| `farms`, `users`, `memberships` | `role ∈ {owner, worker}` | better-auth gère `users` et sessions |
| `campaigns` | `year`, `starts_on`, `stops_on` | |
| `land_parcels` / `land_parcel_versions` | `name`, `shape geometry(MultiPolygon,4326)`, `area_m2`, `pac_islet`, `viti jsonb` (cépage, porte-greffe, rangs, densité, plantation), `valid tstzrange` | Contrainte d'exclusion `EXCLUDE USING gist (land_parcel_id WITH =, valid WITH &&)` : jamais deux versions qui se chevauchent |
| `productions` | `campaign_id`, `land_parcel_id`, `nature` (grande culture, vigne, prairie), `species` (référence Lexicon) | |
| `places` / `place_versions` | `places.role ∈ {fallback}`, `places.retired_on` ; versions : `kind ∈ {building, room, storage}`, `footprint geometry(Polygon)`, `height_m`, `source ∈ {ign, ekylibre, manual}`, `parent_id` (local ou stockage dans un bâtiment), `ign_id` | §4.5 |
| `containers` / `container_versions` | `containers.place_id` (lieu de mise en service), `container_versions.place_id` (lieu à la date, §4.5), `kind ∈ {tank, silo, barrel}`, `capacity_l`, `shape3d jsonb` (`{x, y, z, radius, height}` en mètres dans le repère local du bâtiment), `placement ∈ {auto, manual}` | ADR-10 |
| `equipments` / `equipment_versions` | `name`, `kind`, `state` | |
| `tracker_bindings` | `equipment_id`, `source = 'traccar'`, `device_id`, `valid tstzrange` | Un traceur peut changer de matériel |
| `positions` (hypertable) | `farm_id`, `binding_id`, `time`, `point geometry(Point)`, `speed`, `heading`, `attrs jsonb` | Index `(binding_id, time)`. **RLS active ; compression reportée** : sur `timescaledb-ha` pg17, columnstore et RLS sont mutuellement exclusifs sur une hypertable — priorité à l'isolation (2026-11-07) |
| `znt_receptors` · `znt_receptor_overrides` · `znt_syncs` | `source ∈ {ign_building, ign_activity, manual}`, `category ∈ {dwelling, vulnerable, livestock, other}`, `geom geometry(4326)` ; corrections par identifiant IGN (`category` null = ignoré) ; dernier chargement et erreur | ZNT bâtiments (#222), voir `phyto.md` ; RLS par ferme |
| `articles` | `lexicon_ref` (nullable), `name`, `kind ∈ {phyto, fertilizer, seed, harvest, wine, other}`, `unit`, `amm` (phyto), `custom jsonb` | FR-STK-2 : base Lexicon + personnalisation |
| `lots` | `article_id`, `code`, `attrs jsonb` (millésime, cépages, appellation) | |
| `lot_lineage` | `child_lot_id`, `parent_lot_id`, `share` | Assemblages viticoles, traçabilité |
| `stock_movements` | `lot_id`, `place_id` ∨ `container_id`, `quantity numeric` (signée), `unit`, `occurred_at`, `cause ∈ {migration, intervention, purchase, sale, adjustment, transfer}`, `intervention_id` | Journal immuable ; stock = somme |
| `interventions` | `procedure` (référence au catalogue de procédures), `status ∈ {planned, done}`, `started_at`, `stopped_at`, `origin ∈ {web, mobile, migration, plugin}`, `client_id` ; `spraying` (jsonb : volume de bouillie l/ha, répartition `full`/`equal`, pulvérisateur ; migration 0108, issue #223) | La préparation (cuves, produits par cuve, durée) se recalcule avec `equipments.spraying` (`@fourmy/domain` spray-mix) |
| `intervention_parameters` | `role ∈ {target, input, output, tool, doer}`, `ref_type`, `ref_id`, `quantity`, `unit`, `working_zone geometry` | Reprise simplifiée des procédures d'Ekylibre |
| `audit_log` | `actor`, `origin`, `entity`, `entity_id`, `action`, `diff jsonb`, `at` | FR-TIME-3 |
| `outbox_events` | `type`, `payload jsonb`, `occurred_at`, `published_at` | ADR-6 |
| `import_runs` | `source`, `started_at`, `report jsonb` | Rapport de migration (FR-MIG-3) |
| `track_sessions` | `equipment_id`, `kind ∈ {work, transit}`, bornes, distance, couverture, `parcels jsonb`, `intervention_id`, `crew_id` | Parcours GPS calculés depuis `positions` (lots O à P) |
| `intervention_crews`, `crew_templates` | rang, libellé, matériels, intervenants, périodes | Attelages d'une intervention ; attelages types de la ferme (lots N à Q) |
| `ref_phyto_crops`, `ref_bbch_stages` | code culture, dénomination, code OEPP ; stades BBCH | Référentiels du ministère pour le registre réglementaire (lot X) ; `farms.siret/pacage`, `activities.crop_code`, `interventions.bbch` |
| `weather_stations`, `weather_measures` | fournisseur, identifiant externe, position ; mesures horaires | Stations Weenat et Sencrop de l'agriculteur (lot W) |

### 4.4 Règles de domaine (dans `packages/domain`)

- **Versionner un état** : clore la version courante (`upper(valid) = t`) et
  ouvrir la nouvelle dans la même transaction.
- **Réaliser une intervention** : écrire l'intervention, ses paramètres et
  les mouvements de stock correspondants (intrants en négatif, sorties en
  positif) dans une seule transaction, plus l'audit et l'événement outbox.
- **Corriger** une intervention réalisée : contre-passer ses mouvements et en
  écrire de nouveaux. On ne modifie jamais un mouvement.
- **Registre phyto** : vue SQL sur `interventions` (status `done`) ×
  `intervention_parameters` (role `input`) × `articles` (kind `phyto`) ×
  cibles (parcelle, surface, culture). Il est calculé, jamais saisi.
- **Contenu d'une cuve à une date** : somme des mouvements par lot sur ce
  contenant jusqu'à la date, composition déduite de `lot_lineage`.

### 4.5 Lieux (issue #230)

- **Trois natures**, portées par la version : bâtiment (contour obligatoire,
  jamais de parent), local (parent obligatoire, un bâtiment valide à la
  date), lieu de stockage (parent facultatif). Une version nouvelle s'ouvre à
  une date d'effet ; le premier jour de la version en cours, la modification
  est une correction (audit `corrected`).
- **Lieu daté d'un contenant** : `container_versions.place_id`. Déplacer une
  cuve ferme sa version le jour J (minuit UTC, comme la réforme) et en ouvre
  une copie dans le nouveau lieu, forme 3D effacée et placement automatique.
  Le contenu ne bouge pas : les mouvements sont rattachés au contenant.
- **Retrait** : `retired_on` et version fermée, en une transaction avec le
  déplacement ou la réforme des cuves, le transfert du stock (deux mouvements
  `transfer` par lot et unité) et le rattachement des locaux. L'aperçu est
  recalculé dans la transaction : s'il a changé, 409 avec le nouvel aperçu.
- **Repli** : « Stock non localisé » est retrouvé par `role = 'fallback'`
  (un par ferme), renommable, jamais retiré.
- **Suppression** définitive seulement si rien ne cite le lieu (contenants,
  mouvements, interventions, locaux).
- **Identification au clic** (`GET /places/identify`) : les emprises de la BD
  TOPO arrivent en 3D (altitude des sommets) ; l'API les ramène en 2D
  (`ST_Force2D`) avant de les valider et de les renvoyer, sinon le contrat
  les refuse. Sur la carte de création, le bâtiment retenu est tracé en
  framboise cerné de blanc, les autres propositions en jaune pointillé, avec
  une légende ; un clic sur une autre proposition la retient (recette
  Cognac, PR #254).

## 5. Interfaces

### 5.1 API REST (extrait, contrat complet dans `packages/contracts`)

Toutes les routes sont préfixées par `/api/v1/farms/:farmId` et acceptent
`?at=<ISO-8601>` quand elles renvoient un état.

| Méthode et route | Rôle | Exigences |
|---|---|---|
| `GET /snapshot?at=` | État consolidé de la ferme à une date : parcelles, productions, bâtiments, cuves et leur contenu, matériels | FR-TIME-1, US-3 |
| `GET /land-parcels?at=` · `POST` · `PATCH /:id` | Parcellaire versionné (le `PATCH` crée une version) | FR-PARC-1/2 |
| `GET /places?at=` · `GET /containers?at=` · `PATCH /containers/:id/placement` | Bâtiments, cuves, placement 3D | FR-VIZ-3, US-9 |
| `POST /places` · `PATCH /places/:id` · `POST /places/:id/versions` · `DELETE /places/:id` · `GET /places/identify?lat&lon` · `GET /places/:id/summary` · `GET /places/:id/retire-preview?on=` · `POST /places/:id/retire` · `POST /containers/:id/move` | Créer, modifier, retirer un lieu ; identifier un bâtiment IGN au clic ; déplacer une cuve | #230 |
| `GET /containers/:id/contents?at=` | Volume, composition, derniers mouvements | US-9 |
| `GET /stock?at=&article=&place=` | Stocks à une date | FR-STK-1 |
| `GET /interventions?from=&to=` · `POST` · `POST /:id/complete` | Planifier, réaliser | FR-INT-1/3 |
| `GET /registers/phyto?campaign=` (+ `?format=csv\|pdf`) | Registre phytosanitaire | FR-REG-1 |
| `GET /phyto/znt/receptors` · `POST /phyto/znt/sync` · `POST`/`DELETE /phyto/znt/receptors` · `PUT`/`DELETE /phyto/znt/overrides/:ignId` · `POST /phyto/znt/reduce` · `POST /phyto/znt/nearby` · `GET`/`PUT`/`DELETE /settings/znt` · `PUT /equipments/:id/spraying` | Bâtiments sensibles, réglage de la ZNT riverains, réduction de la zone travaillée ; le worker recharge les bâtiments IGN tous les 30 jours | #222 |
| `GET /tracks?equipment=&from=&to=&format=czml\|json` | Traces simplifiées pour le rejeu | FR-GPS-2, US-1 |
| `GET /tracks/coverage?equipment=&from=&to=` | Durée et surface par parcelle traversée | US-1 |
| `GET /tracks/latest?at=` · `GET /tracks/hitches?equipment=&from=&to=` | Dernière position de chaque matériel suivi ; outils attelés d'après les interventions | FR-MAT-85/86 |
| `GET /equipments` · `GET /equipments/:id/sheet` · `POST /equipments/:id/readings` | Matériels, fiche, relevés de compteur contrôlés | FR-MAT-4, 10 à 12 |
| `GET /equipments/:id/maintenance?at=` · `GET /maintenance/due?at=` · `GET /maintenance/parts` | Plan d'entretien et échéances à une date, tableau de bord, pièces à commander | FR-MAT-20 à 24, 42 |
| `GET /equipments/:id/avatar.glb` | Avatar 3D généré (ETag) ou importé | FR-MAT-81 à 84 |
| `GET /remote-sensing/parcels?at=&index=` · `GET /land-parcels/:id/indices?from=&to=` | NDVI de chaque parcelle à une date et dernière image ; série d'une parcelle lissée, référence des années précédentes | FR-TWIN-1/2 |
| `GET /vegetation3d?at=` · `PUT`/`DELETE /land-parcels/:id/rows` | Végétation du plan 3D (rangs, phase et hauteur du couvert, relayée par le modèle de croissance sans NDVI récent) et météo du jour ; orientation des rangs saisie | FR-TWIN-3/4 |
| `GET /crop-model?at=` · `GET /land-parcels/:id/crop-model?at=` · `PUT`/`DELETE /land-parcels/:id/soil` | Modèle de croissance : stades, bilan hydrique et signalements de la ferme ; série journalière d'une parcelle ; réserve utile et irrigation saisies ; irrigations réalisées (bloc `irrigation` des interventions) comptées dans le bilan | FR-TWIN-8, ADR-17 |
| `GET /land-parcels/:id/modulation-dates` · `POST /prescriptions/zoning` · `GET`/`POST /prescriptions` · `PUT /prescriptions/:id/rates` · `GET /prescriptions/:id/files/isoxml\|shape` · `POST /prescriptions/:id/send` · `POST /integrations/agrirouter/connect\|complete` | Cartes de modulation : zonage Sentinel-2, doses par zone, exports ISO-XML et Shapefile, envoi aux machines par agrirouter | FR-TWIN-6, ADR-18 |
| `GET /remote-sensing/anomalies?from=&to=` · `POST /remote-sensing/anomalies/dismiss` | Récoltes probables non saisies (chute du NDVI sans intervention qui retire le couvert) ; écarter un signalement | FR-TWIN-10 |
| `GET /remote-sensing/images/:date/:kind` · `GET /remote-sensing/scenes` · `GET /remote-sensing/status` · `POST /remote-sensing/history` | Images Sentinel-2 (NDVI, couleurs naturelles) pour la carte et le plan 3D ; acquisitions ; budget ; historique profond | FR-TWIN-5, ADR-16 |
| `GET /terrain/heightmap/:z/:x/:y` | Grille d'altitude pour Cesium | ADR-9 |
| `GET /sync/pull?last_pulled_at=` · `POST /sync/push` | Synchro mobile | ADR-13, FR-INT-2 |
| `POST /imports/ekylibre` · `GET /imports/:id` | Lancer et suivre une migration (admin) | FR-MIG-1/3 |

Conventions : erreurs au format `application/problem+json`, pagination par
curseur, montants absents (Fourmy ne connaît pas les prix), unités
explicites sur toute quantité.

**Autorisation** (2026-11-07) : l'utilisateur doit être membre de la ferme
de l'URL (`memberships`, sinon 403). Rôle `owner` : tout ; rôle `worker` :
lecture, interventions, synchro mobile. Réservé à `owner` : parcellaire,
placement et corrections de cuves, imports, membres et personnes. La RLS
isole les fermes entre elles ; l'appartenance décide qui entre.

**Authentification** (2026-11-07, ADR-14) : better-auth, comptes locaux
(e-mail + mot de passe, scrypt). Web : cookie de session HttpOnly, même
origine. Mobile : jeton **signé** en `Authorization: Bearer` (un jeton brut lu
en base ne suffit pas). Tables `users` (existante, étendue), `auth_sessions`,
`auth_accounts`, `auth_verifications` (migration 0007) — inaccessibles au rôle
applicatif `fourmy_app`. Inscription libre fermée par défaut ; comptes créés
par l'administrateur (`user:create`), ajoutés à la ferme par son responsable.
Secret obligatoire dès que la base n'est pas locale. L'application mobile
envoie `Origin: zeromobile://` (`FOURMY_MOBILE_ORIGINS`) : better-auth exige
une origine de confiance dès qu'une requête porte un cookie, ce que la pile
réseau d'un téléphone peut conserver. Le contrôle d'origine reste actif sous
les tests. Sur la plateforme Ekylibre (2026-12-05) : connexion aussi par le compte
Ekylibre (Keycloak, plugin `genericOAuth`, groupe `app:fourmy` exigé ; `apps/api/src/sso.ts`)
et création des fermes par billing (`docs/provisioning.md`).

**Intégrations** (2026-11-07) : les accès aux services externes (Traccar
d'abord) sont rangés **par ferme** (`integrations`, RLS), configurés par le
responsable dans l'interface. Le secret est chiffré par l'API (AES-256-GCM,
clé `FOURMY_SECRETS_KEY` hors base), jamais renvoyé ; la configuration est
testée avant d'être enregistrée ; l'adresse d'un service externe doit être
publique et en HTTPS (pas d'appel du serveur vers ses services internes). Un
worker (même image que l'API) synchronise chaque minute, sous verrou en base.
Ajouter un fournisseur : sa description (`INTEGRATION_PROVIDERS`, l'interface
en déduit le formulaire ; `category` le range dans un thème : Météo, Suivi
GPS – Matériels, OAD) et son adaptateur (`apps/api/src/integrations`).
Fournisseurs (2026-11-10) : Traccar ; OpenWeather et meteoblue (prévisions,
à la demande) ; Weenat et Sencrop (stations de l'agriculteur, synchronisées
toutes les heures).

**Registre phyto réglementaire** (2026-11-10) : `GET
/registers/phyto/official` (JSON avec champs manquants, CSV aux intitulés
standard de la notice ministérielle, JSON complet), mise en forme pure dans
`@fourmy/domain` (`officialRegisterLine`) ; détail dans `docs/phyto.md`.

**Interventions** : la réalisation transforme les paramètres en mouvements
de stock selon des règles pures du domaine (dose par hectare × surface
traitée à la date ; unité incohérente refusée ; lot le mieux pourvu ;
surconsommation acceptée mais signalée ; une sortie exige un lieu).

**Imports** : le client fournit un **nom** de base source
(`ekylibre_src_…`), jamais une URL ; le serveur source est fixé par la
configuration (`EKYLIBRE_SOURCES_URL`). Exécution asynchrone (202 + suivi).

### 5.2 Événements (contrat, publiés via l'outbox)

`land_parcel.versioned`, `intervention.planned`, `intervention.completed`,
`intervention.corrected`, `stock.moved`, `container.placed`, `container.moved`, `place.changed`,
`tracker.positions_ingested`, `import.completed`.

Format : enveloppe CloudEvents (`id`, `type`, `source`, `time`, `farmid`,
`data`). Ce sont ces événements que Lyvre, Aiffel et les plugins consommeront
après les 7 jours.

### 5.3 Synchro mobile

Implémentée le 2026-11-07. Pull : parcelles (version courante, GeoJSON,
tracé SVG, surface), articles, matériels, interventions — enregistrements
plats, instants en ms. Push : interventions seulement en v1, **tout ou rien
par intervention**, résultat par intervention (`applied` / `failed` avec
motif) adapté à l'état de synchro par intervention de zero-mobile. Conflit =
intervention modifiée sur le serveur par autre chose que le mobile depuis
son dernier pull (d'après l'audit).

```mermaid
sequenceDiagram
  participant M as zero-mobile (WatermelonDB)
  participant A as API /sync
  participant D as domain + DB
  M->>A: GET /sync/pull?last_pulled_at=T0
  A->>D: changements depuis T0 (parcelles, articles, matériels, interventions)
  A-->>M: {changes, timestamp: T1}
  Note over M: saisie hors-ligne, id = UUID v7 client
  M->>A: POST /sync/push {changes, last_pulled_at: T1}
  A->>D: upsert idempotent par client_id → mouvements de stock, audit, outbox
  A-->>M: 200 {applied, failed} (ou 409 si conflit → re-pull)
```

Le catalogue de procédures est servi par l'API : le formulaire de
pulvérisation codé en dur dans `zero-mobile` devient un formulaire piloté par
ce catalogue (pulvérisation en premier).

## 6. Composants de la première tranche

### 6.1 Migrateur Ekylibre (`packages/migrator-ekylibre`, `apps/worker`)

```mermaid
flowchart LR
  DUMP[sauvegarde tenant .zip<br/>manifest.yml · tenant.sql · files/] --> RESTORE[psql<br/>base ekylibre_src<br/>rôle lecture seule]
  RESTORE --> EXTRACT[extracteurs SQL<br/>par domaine]
  EXTRACT --> MAP[mappers<br/>Ekylibre → contrats]
  MAP --> CMD[commandes de domaine<br/>UUID v5 déterministes]
  CMD --> FDB[(Fourmy)]
  CMD --> REPORT[import_runs.report]
```

- **Identifiants déterministes** : UUID v5 dérivé de `(instance, table, id)`.
  Rejouer la migration met à jour au lieu de dupliquer.
- **Ordre** : campagnes → parcellaire (`cultivable_zones`, `cap_islets`,
  `cap_land_parcels`, `activity_productions.support_shape`, données CVI pour
  la vigne) → bâtiments et cuves (`products` de variété bâtiment ou cuve,
  `initial_shape`) → matériels → articles (variants rattachés à Lexicon) →
  stocks initiaux → interventions et leurs paramètres → mouvements.
- **Format d'entrée** (vérifié le 2026-11-07 sur les trois exports) : la
  sauvegarde de tenant d'Ekylibre, `format_version: 3`. Le zip contient
  `manifest.yml` (tenant, `database_version`, version d'Ekylibre),
  `<tenant>.sql` (dump PostgreSQL **en texte**, à restaurer avec `psql`, pas
  `pg_restore`) et `files/` (pièces jointes, imports, éditions). Le dump ne
  contient qu'un schéma, nommé comme le tenant. Le migrateur lit le nom du
  schéma dans `manifest.yml`.
- **Deux versions de schéma** à gérer : Ekylibre 4.37
  (`database_version` 20250405175301) et Ekylibre 5.0 (20261010200000). Les
  extracteurs vérifient la version et signalent les colonnes absentes.
- **Exports disponibles** (hors dépôt, dans `ressources_fourmy/old_backup_ekylibre_v5`) :

  | Tenant | Ekylibre | Taille SQL | Contenu utile |
  |---|---|---|---|
  | `phaurigot` (Pierre) | 5.0 | 150 Mo | 5 activités grandes cultures, 162 parcelles, 158 cultures, 17 matériels, 7 sessions de conduite (`ride_sets`) |
  | `entredeuxterres` (Frédéric) | 4.37 | 834 Mo | vigne et vinification, 9 parcelles, **9 cuves**, 13 réceptions de vendange, 34 sessions de conduite |
  | `ferme-des-loubes` (test) | 4.37 | 8 Mo | vigne (4 activités) et grandes cultures, 111 parcelles, 1 cuve |

- **Géométries** : les bâtiments et leurs divisions ont une emprise 2D
  (`initial_shape`) dans les trois exports ; les cuves n'en ont aucune. Le
  placement automatique des cuves (ADR-10) est donc nécessaire.
- **Rapport** : volumes par entité, lignes rejetées avec leur raison, écart
  du registre phyto entre Ekylibre et Fourmy sur une campagne de référence
  (critère d'acceptation de US-5).

### 6.2 Connecteur Traccar (`packages/connector-traccar`)

- Serveur : `traccar.osfarm.org`. Lit `GET /api/devices` et
  `GET /api/positions?deviceId&from&to` avec un jeton en lecture ; identifiants
  dans des variables d'environnement, jamais dans le dépôt. Supporte aussi
  l'**authentification HTTP Basic** en repli (c'est ce qu'utilisait Ekylibre).
  Boîtiers de Pierre : id 1, 3, 5 (tracteurs), rattachés par nom aux matériels migrés.
- **Attributs agricoles** du serveur osfarm conservés dans `positions.attrs` :
  `isWorking` (en chaîne « True »/« False »), `workingWidth`, `tool`, `field`,
  `appliedArea` (compteur cumulé du jour). La couverture utilise la **largeur
  réelle de l'outil** et ne compte que les positions au travail.
  Validé le 2026-11-07 : 16,03 ha calculés contre 15,79 ha mesurés par Traccar
  sur une journée réelle (+1,5 %).
- Import de l'historique au premier lancement, puis récupération toutes les
  minutes (fenêtre glissante, déduplication sur `(binding_id, time)`).
- `GET /tracks` simplifie les traces côté serveur (Douglas-Peucker
  par fenêtre de zoom) et produit du CZML pour Cesium.

### 6.3 Plan 3D et rejeu (`apps/web`, `packages/geo-ign`)

Réalisé le 2026-11-07 : `packages/geo-ign` (tuiles, relief WMS-R, BD TOPO,
interpolation, cache), routes `/terrain/heightmap/:z/:x/:y`, `/plan3d?at=`
et `/places/ign-heights`, page « Plan 3D » (Cesium 1.146, sans Cesium ion) :
relief et photographie aérienne IGN, parcelles drapées, bâtiments
translucides (on voit les cuves), voisins BD TOPO, cuves dont le liquide
suit la frise, rejeu de la trace du jour sur l'horloge Cesium (posée sur le
relief), mode « placer les cuves ». Le détail ci-dessous était le plan
initial ; le relief suit l'ADR-9 révisée.

Ajouté le 2026-11-08 (matériels, lot M, `packages/equipment-3d`) :
- **Avatar** : chaque matériel a un avatar glTF à l'échelle. Le tracteur
  est modelé d'après le kit Ekylibre et rendu en aplats.
- **Rejeu** : il montre l'avatar orienté selon le cap (conservé à l'arrêt),
  les outils attelés et une caméra qui suit le matériel.
- **Tracé de la trace** : posé sur les altitudes du relief, sans worker de
  géométrie.
- **Tous les matériels** : une case affiche chacun à sa dernière position
  connue.
- Détail : [`materiels.md`](materiels.md) et
  [`materiels-entretien-design.md`](materiels-entretien-design.md) §10 et
  §13.

- **Relief** : au premier affichage d'une ferme, le worker télécharge le
  RGE ALTI de l'emprise de la ferme (+ 2 km) depuis la Géoplateforme IGN et
  le stocke en GeoTIFF ; l'API découpe des grilles à la demande pour
  `CustomHeightmapTerrainProvider`.
- **Bâtiments** : emprises et hauteurs de la BD TOPO (WFS Géoplateforme)
  rapprochées des bâtiments Ekylibre par recouvrement géométrique, puis
  extrudées.
- **Cuves** : placement automatique en grille dans l'emprise du bâtiment,
  diamètre et hauteur déduits de la capacité. Le remplissage (couleur et
  hauteur du liquide) suit l'horloge Cesium. Un mode « placer les cuves »
  permet de les déplacer à la souris (`PATCH /placement`).
- **Frise** : l'horloge Cesium pilote l'application. Changer la date
  recharge `GET /snapshot?at=` (avec cache par jour) ; les traces GPS sont
  des entités CZML animées sur la même horloge.
- **Carte 2D** (MapLibre) : vue de travail pour le parcellaire, les
  interventions et le registre ; même frise, même `snapshot`.

### 6.4 Web (`apps/web`)

Réalisé le 2026-11-07 : React 19 + Vite + Mantine 9 + TanStack Query + React
Router, mêmes versions que Lyvre ; thème et jetons CSS de Lyvre repris dans
`packages/ui-lyvre` (logotype « fourmy », jauge de cuve). La date de la frise
est portée par l'URL (`?at=`) : toutes les vues et les liens partagés
montrent la ferme au même instant. Carte : MapLibre 6 sur les fonds IGN
Géoplateforme (Plan IGN, photographie aérienne), chargée à la demande ; son
worker (module ESM) est construit par Vite et déclaré par `setWorkerUrl` —
sans cela la carte ne se charge pas une fois bundlée. Libellés de procédures
générés depuis la locale française d'Ekylibre. Tests : composants (Vitest,
MSW sur `@fourmy/mocks`, Mantine `env="test"`) et parcours Playwright en CI.

Écrans de la tranche : connexion · tableau de bord ferme · carte 2D
parcellaire · plan 3D et frise · rejeu des traces · interventions (liste,
saisie, réalisation) · stocks · cuverie · registre phyto · suivi de
migration (admin).

### 6.5 Mobile (`zero-mobile`, dépôt séparé)

- Remplacer le connecteur API v2 d'Ekylibre par `@fourmy/sdk` et le protocole
  de synchro (ADR-13).
- Remplacer le formulaire de pulvérisation codé en dur par le catalogue de
  procédures.
- Garder la carte MapLibre et le cache hors-ligne existants.

## 7. Plugins (préparé, non construit dans les 7 jours)

```mermaid
flowchart LR
  subgraph Plugin["Plugin (service, toute licence)"]
    SVC[backend du plugin]
    UI[extension UI<br/>servie par le plugin]
  end
  subgraph Core["Fourmy (AGPL)"]
    API2[API publique]
    HOOK[webhooks d'événements]
    HOST[hôte d'extensions<br/>iframe sandbox]
  end
  MAN[manifeste<br/>permissions · hooks · points d'extension] --> Core
  SVC -->|jeton à portée limitée| API2
  HOOK -->|événements autorisés| SVC
  HOST -->|postMessage via @fourmy/sdk| UI
```

- **Manifeste** (`fourmy-plugin.json`) : identité, version, permissions
  (`stock:read`, `interventions:write`…), événements souscrits, points
  d'extension UI (`map.layer`, `farm.panel`, `intervention.type`).
- **Installation** : l'exploitant accepte les permissions (FR-PLG-3) ; Fourmy
  émet un jeton limité à ces permissions et à cette ferme.
- **Licence** : `@fourmy/contracts` et `@fourmy/sdk` sous Apache-2.0 ; clause
  d'exception dans la licence du cœur. **Validation juridique requise** avant
  d'annoncer les plugins privés.
- **Réécritures prévues** : Traccar (devient le premier plugin officiel après
  la tranche, son code de connecteur est déjà isolé), Weenat, Sencrop,
  viti, HVE, planning.

## 8. Après les 7 jours : points d'entrée prévus

| Sujet | Point d'entrée |
|---|---|
| **Synchro Lyvre** | Consommateur de l'outbox (`stock.moved`, `intervention.completed`) + endpoint de réception des achats et ventes de Lyvre. Fourmy reste maître des quantités. |
| **MCP / Aiffel** | Route `/mcp` (Streamable HTTP, SDK TS officiel) qui expose des outils adossés aux mêmes services de domaine et aux mêmes permissions que l'API. |
| **NATS** | Remplace `LISTEN/NOTIFY` comme transport de l'outbox, sans changer le format des événements. |
| **Capteurs** | Hypertable `measurements` sur le modèle de `positions`, standard OGC SensorThings pour l'exposition. |
| **Élevage N1** | Tables `herds` / `herd_versions` (effectifs), mouvements agrégés comme journal, pâturage = intervention ciblant une parcelle. |
| **PAC** | Vues et exports, comme le registre phyto. |
| **Fertilisation** | *Réalisée le 2026-11-11 (lots AE à AQ)* : référentiels en données TypeScript sourcées (`packages/fertilization-refs`), moteur du bilan et contrôles dans `packages/domain`, plans versionnés et cahier calculé depuis les interventions. Le bilan reste en TypeScript plutôt que dans `services/agro` : il tient en calculs purs et testables. Détail : [`fertilisation-design.md`](fertilisation-design.md), guide [`fertilisation.md`](fertilisation.md). |
| **Géométrie 3D serveur** | SFCGAL dans PostGIS (`CG_*`) pour extruder les bâtiments et construire les solides de cuves ; diffusion en 3D Tiles (py3dtiles). Remplace la fabrication côté client d'ADR-10 et reste lisible par Cesium comme par Giro3D. |

## 9. Exigences non fonctionnelles : comment elles sont tenues

| Exigence | Mécanisme |
|---|---|
| NFR-UX-1 | Tokens Lyvre dans `packages/ui-lyvre`, revue UX à chaque écran sur les fermes pilotes |
| NFR-OFF-1 | Protocole WatermelonDB, UUID v7 client, `push` idempotent |
| NFR-PERF-1 | Hypertable compressée, simplification serveur par zoom, CZML ; objectif : rejeu d'une journée de 5 matériels en moins de 2 s |
| NFR-PERF-2 | Le mobile et les petits écrans utilisent MapLibre seulement ; Cesium chargé à la demande |
| NFR-SEC-1 | RLS par ferme ; plugins hors processus, jetons à portée limitée, iframe `sandbox` |
| NFR-SEC-2 | Export complet d'une ferme (JSON + GeoJSON) ; suppression en cascade par `farm_id` |
| NFR-DEV-1..4 | §10 |

## 10. Organisation multi-agent

### 10.1 Propriété des dossiers

Chaque agent travaille dans un **worktree** séparé et ne modifie que ses
dossiers. Les contrats ne changent que par une demande à l'agent intégrateur.

| Agent | Dossiers possédés | Dépend de |
|---|---|---|
| **0 — Fondations / intégrateur** | `packages/contracts`, `packages/db`, `docker/`, CI, `apps/api` (squelette, auth) | — |
| **A — Domaine** | `packages/domain`, vues SQL des registres | 0 |
| **B — Migration** | `packages/migrator-ekylibre`, jobs d'import, `fixtures/` | 0, A |
| **C — Traccar et traces** | `packages/connector-traccar`, routes `/tracks` | 0 |
| **D — API métier et synchro** | routes de `apps/api` hors squelette, `/sync` | 0, A |
| **E — Web 2D et écrans** | `apps/web` (hors `3d/`), `packages/ui-lyvre` | 0 (contrats + mocks) |
| **F — 3D, relief, cuverie** | `apps/web/src/3d/`, `packages/geo-ign`, route `/terrain` | 0 |
| **G — Mobile** | dépôt `zero-mobile` | 0 (`@fourmy/sdk`) |

### 10.2 Séquencement

```mermaid
gantt
  dateFormat  D
  axisFormat  J%d
  section Fondations
  Contrats, schéma, squelette, CI, fixtures (0)  :a0, 1, 1d
  section Parallèle
  Domaine (A)                 :a1, 2, 2d
  Migration (B)               :b1, 2, 4d
  Traccar et traces (C)       :c1, 2, 3d
  API métier et synchro (D)   :d1, 3, 3d
  Web 2D (E)                  :e1, 2, 4d
  3D, relief, cuverie (F)     :f1, 2, 4d
  Mobile (G)                  :g1, 3, 3d
  section Validation
  Intégration et recette fermes pilotes :v1, 6, 2d
```

- **Jour 1** : l'agent 0 fige les contrats et produit des **mocks** (MSW)
  et des **fixtures** anonymisées, pour que E, F et G avancent sans attendre
  l'API réelle.
- **Jours 2 à 5** : agents parallèles ; intégration continue sur `main` par
  petites PR, CI obligatoire (typecheck, lint, tests, migrations).
- **Jours 6 et 7** : migration complète des fermes de Pierre et Frédéric,
  recette des user stories US-1 à US-5 et US-9.

### 10.3 Définition de « terminé » pour chaque agent

Typecheck et lint propres · tests unitaires du module · test d'intégration
sur les fixtures · aucune modification hors des dossiers possédés · PR
relue par l'intégrateur.

## 11. Risques et parades

| Risque | Impact | Parade |
|---|---|---|
| Relief IGN : volume et format des données plus lourds que prévu | 3D en retard | **Levé par le spike du 2026-11-07** : grille WMS-R à la demande, sans stockage. **Risque avéré ensuite : limite de débit (429)** dès qu'on zoome → finesse plafonnée au niveau 16 + interpolation, regroupement, 4 appels au plus, reprises, repli à l'altitude de la ferme (0 repli constaté ensuite) |
| Bâtiments ou cuves sans géométrie dans les exports | Plan 3D vide | Rapprochement BD TOPO + placement automatique + éditeur de placement |
| Hétérogénéité des données Ekylibre (procédures anciennes, unités) | Rejets à la migration | Rapport de rejets dès le jour 3 sur les vraies exports ; mapping itératif |
| Conflits entre agents sur les contrats | Blocages, régressions | Contrats figés au jour 1, propriété stricte des dossiers, changement de contrat par l'intégrateur seul |
| Volume de positions Traccar | Rejeu lent | Simplification serveur, fenêtres temporelles bornées. Compression Timescale incompatible avec la RLS sur hypertable (pg17) : à réintroduire via isolation applicative de `positions` ou version ultérieure de Timescale |
| Licence des plugins privés | Risque juridique | Frontière hors processus + SDK Apache-2.0 + exception de licence, à faire valider avant annonce |
| Données personnelles des pilotes données aux agents | RGPD | Fixtures anonymisées (personnes, tiers, pièces jointes) produites au jour 1 ; géométries conservées ; exports bruts hors du dépôt, réservés à la recette |

## 12. Points à confirmer avant `/sc:workflow`

1. ~~Stack~~ : TypeScript, avec un service Python sans état pour les
   méthodes agronomiques (ADR-1). *Confirmé le 2026-11-07.*
2. ~~Front~~ : React + Mantine, comme Lyvre (ADR-7). *Confirmé le 2026-11-07.*
3. ~~Format des exports~~ : sauvegarde de tenant Ekylibre (§6.1). *Vérifié
   le 2026-11-07.*
4. ~~Accès Traccar~~ : réglé le 2026-11-07. Serveur `traccar.osfarm.org`,
   jeton dédié du compte de Pierre (`TRACCAR_TOKEN_PHAURIGOT` hors dépôt),
   `GET /api/devices` et `/api/positions` en 200. Trois boîtiers (tracteurs
   Claas Arion 430 et 630, Zetor 10145) avec historique de positions.
