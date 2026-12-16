# Conception : créer et gérer les bâtiments (issue #230)

*Rédigée le 2026-12-16, d'après `besoins_batiments.md` (décisions D1 à D8, exigences F1 à F21, N1 à N6, récits B1 à B10). Les questions ouvertes Q1 à Q7 y sont prises avec leur défaut proposé ; tout écart est signalé « (Qn) ».*

## 1. Existant utile

| Élément | Où | Ce qu'on garde, ce qui change |
|---|---|---|
| `places (id, farm_id, name)` et `place_versions (kind, footprint Polygon, height_m, source, valid)`, exclusion de chevauchement par lieu | migration 0000 | Tables gardées ; ajout de colonnes (§ 3). |
| `containers.place_id` (non daté) et `container_versions (valid, shape3d, placement)` | 0000 | Le lieu passe dans `container_versions` (D8). |
| `stock_movements.place_id`, cause `transfer` déjà autorisée | 0000 | Sert au transfert de stock au retrait (F17). Le vin est rangé par `container_id`, `place_id` nul : il suit la cuve sans mouvement. |
| Lieu de repli « Stock non localisé », retrouvé **par son nom** | `repos/interventions.ts` `fallbackPlace` | Retrouvé par un rôle (§ 3) : sinon le renommer en recréerait un. |
| Tuiles IGN `buildings` (BD TOPO, zoom 14, cache disque) et `ignBuildingsAround` | `ign/store.ts`, `repos/plan3d.ts` | Réutilisées pour l'identification au clic (§ 4.2). |
| Identification au clic d'une parcelle (`GET /land-parcels/identify`) et `ParcelCreatePage` | `repos/parcel-sheet.ts`, web | Modèle du parcours « clic sur la carte → propositions → choix ». |
| Éditeur carto `CartoEditor` (terra-draw, outil `draw`) | `web/src/carto` | Dessin du contour (F3, F4). |
| `listPlacesAt`, `GET /places`, snapshot `places` | `repos/places.ts`, `routes/inventory.ts` | Étendus (parent, IGN, retrait). |
| Synchronisation mobile (`places`, `containers` avec `c.place_id`) | `repos/sync.ts` | Lit le lieu de la version courante. |
| Reprise Ekylibre : upsert de `places`, `place_versions`, `containers`, `container_versions` | `migrator-ekylibre/src/migrate.ts` | Compatible (§ 3.3). |

Base de dev locale : 10 bâtiments (8 avec contour, 2 sans), 12 locaux, 6 lieux de stockage, 18 contenants dans 4 lieux ; aucune hauteur saisie.

## 2. Vue d'ensemble

```
Web                                   API (Hono, owner pour écrire)                Base (RLS par ferme)
─────────────────────────────────     ─────────────────────────────────────        ──────────────────────────
Ma ferme › Bâtiments ─┐               GET  /places/identify?lat&lon  ── tuiles IGN  places (+ role, retired_on)
Chai (Nouveau bât.)  ─┤ PlaceCreate   POST /places                                  place_versions (+ parent_id,
Carte (Nouveau bât.) ─┤   Modal ─────▶PATCH /places/:id         (renommer)            ign_id)
Stocks (Nouv. lieu)  ─┘               POST /places/:id/versions (à une date)        container_versions (+ place_id)
                                      GET  /places/:id/retire-preview?on=           stock_movements (transfer)
PlaceRetireModal ───────────────────▶ POST /places/:id/retire                       audit_log, outbox_events
MoveContainerModal ─────────────────▶ POST /containers/:id/move
                                      DELETE /places/:id        (jamais cité)
```

## 3. Données (migration `0104_places_editing.sql`)

### 3.1 Colonnes ajoutées

```sql
-- Local et lieu de stockage rattachés à un bâtiment (D5), daté avec la version.
ALTER TABLE place_versions ADD COLUMN parent_id uuid REFERENCES places(id);
-- Bâtiment BD TOPO d'origine (F2 : signaler un bâtiment IGN déjà repris).
ALTER TABLE place_versions ADD COLUMN ign_id text;
ALTER TABLE place_versions ADD CONSTRAINT place_versions_parent_kind
  CHECK (kind <> 'building' OR parent_id IS NULL);

-- Lieu créé par Fourmy (Q3), retrouvé par son rôle et non par son nom.
ALTER TABLE places ADD COLUMN role text CHECK (role IN ('fallback'));
CREATE UNIQUE INDEX places_role_uq ON places (farm_id, role) WHERE role IS NOT NULL;
UPDATE places SET role = 'fallback' WHERE name = 'Stock non localisé';   -- un par ferme au plus
-- Date de retrait (lecture simple, comme containers.retired_on).
ALTER TABLE places ADD COLUMN retired_on date;

-- Lieu daté d'un contenant (D8).
ALTER TABLE container_versions ADD COLUMN place_id uuid REFERENCES places(id);
UPDATE container_versions v SET place_id = c.place_id FROM containers c WHERE c.id = v.container_id;
ALTER TABLE container_versions ALTER COLUMN place_id SET NOT NULL;
CREATE INDEX container_versions_place_idx ON container_versions (place_id);
```

Si deux lieux « Stock non localisé » existent dans une ferme, la migration ne marque que le plus ancien (`DISTINCT ON (farm_id) … ORDER BY created_at`).

### 3.2 Règles qui restent dans l'API

- **Contour obligatoire pour un bâtiment (D4)** : vérifié à la création et à chaque nouvelle version de nature `building`. Pas de contrainte en base : 2 bâtiments repris d'Ekylibre n'ont pas de contour et doivent rester modifiables (renommage, retrait).
- **Parent** : un local a un parent (F4), qui est un bâtiment valide à la date ; un lieu de stockage peut en avoir un (F5). Pas de cycle possible : seul un bâtiment peut être parent et il n'a pas de parent.
- **Polygone** : `footprint` reste `geometry(Polygon)`. Un bâtiment IGN en `MultiPolygon` est réduit à son plus grand polygone (`ST_GeometryN` trié par aire) ; s'il en a plusieurs de taille comparable, l'utilisateur est prévenu.
- **Nom** : pas d'unicité imposée ; un doublon de nom actif est signalé à la création (B9 montre que ça arrive).

### 3.3 `containers.place_id` devient le lieu de mise en service

- Toute lecture à une date passe par `container_versions.place_id` : `listContainersAt`, `containerContentsAt`, `plan3dAt`, le snapshot, le chai, la synchronisation mobile.
- `containers.place_id` reste, avec le sens « lieu à la mise en service ». Un déclencheur `BEFORE INSERT ON container_versions` remplit `place_id` à partir de `containers.place_id` quand il est nul. Ainsi la reprise Ekylibre et les tests qui insèrent des versions sans lieu continuent de marcher.
- La reprise Ekylibre, rejouée, réécrit `containers.place_id` mais pas `container_versions.place_id` (son `ON CONFLICT` ne le touche pas) : un déplacement fait dans Fourmy n'est pas défait.

### 3.4 Retrait d'un lieu

Retirer au jour `on` ferme la version courante (`upper(valid) = on 00:00 Europe/Paris`) et pose `places.retired_on`. L'historique reste : `listPlacesAt` à une date antérieure rend encore le lieu. Pour la synchronisation mobile, `places.updated_at` est mis à jour.

### 3.5 Index et performances

`place_versions` a déjà un index GiST sur le contour. On ajoute un index sur `container_versions (place_id)`. L'aperçu de retrait lit au plus quelques centaines de contenants et de lots : pas de besoin particulier.

## 4. API

Toutes les routes sont sous `/farms/:farmId`. Les écritures exigent `requireOwner` (N1). Chaque écriture ajoute une ligne `audit_log` (N2) et un `outbox_events` `place.*` ou `container.moved`. Les écritures ne sont ouvertes ni à l'API externe ni au MCP (N6) ; les lectures existantes y restent.

### 4.1 Lecture

- `GET /places?at=` (existant) : chaque version gagne `parentId` et `ignId`, et le lieu gagne `role` et `retiredOn`.
- `GET /places/:id/summary?at=` : contenants en service (avec volume), stock par lot, locaux enfants, interventions récentes. Il alimente la ligne dépliée de Ma ferme et le panneau de la carte (F8, F10).

### 4.2 Identifier un bâtiment au clic (F2, N4)

`GET /places/identify?lat=&lon=`

```ts
{
  ign: { ignId: string; footprint: Polygon; heightM: number | null; areaM2: number;
         knownPlaceId: string | null }[];       // bâtiments BD TOPO qui contiennent le point
  places: { id: string; name: string; kind: PlaceKind }[];   // lieux de la ferme qui contiennent le point
  ignUnavailable: boolean;                     // IGN injoignable : le web propose le dessin (B2)
}
```

- On lit la tuile `buildings` de zoom 14 qui contient le point (`getTile`, cache disque puis IGN), on garde les bâtiments qui contiennent le point, et à défaut le plus proche à moins de 15 m.
- `knownPlaceId` signale un bâtiment IGN déjà repris : soit par `ign_id`, soit parce qu'un lieu de la ferme le recouvre à plus de 50 %, même calcul que `enrichHeightsFromIgn`.
- Si l'IGN ne répond pas (`IgnUnavailable`), la route renvoie 200 avec `ignUnavailable: true` : jamais de blocage.

### 4.3 Créer, renommer, modifier

```
POST /places
  { name, kind: "building"|"room"|"storage", parentId?, since: "YYYY-MM-DD",
    footprint?: Polygon, heightM?: number, ignId?: string }
  → 201 PlaceAt
```

- La source vaut `ign` si un `ignId` est fourni, `manual` sinon.
- Erreurs 422 : bâtiment sans contour ; local sans parent ; parent qui n'est pas un bâtiment valide à `since` ; contour invalide (`ST_IsValid`) ; hauteur ≤ 0.

```
PATCH /places/:id                { name }                           → PlaceAt   (F12, non daté)
POST  /places/:id/versions       { on, kind?, parentId?, footprint?, heightM? }  → PlaceAt   (F13)
```

- Si `on` est la date de début de la version courante, la version est corrigée en place (audit `corrected`).
- Sinon, la version courante est fermée à `on` et une nouvelle version, copiée puis modifiée, s'ouvre à cette date.
- `on` antérieur au début de la version courante : 422 (on ne réécrit pas les versions passées).
- Après chaque écriture de lieu, on vide le cache d'emprise du plan 3D (`farmExtent`) : nouvelle fonction exportée `forgetFarmExtent(farmId)`.

### 4.4 Déplacer un contenant (D8, F19)

`POST /containers/:id/move  { placeId, on }` → `ContainerAt`

- Les règles :
  - la version courante doit avoir commencé avant `on` ;
  - aucune version ne doit commencer après `on` ;
  - le lieu de destination doit être valide à `on` et ne pas être un lieu repris par `role` (on ne range pas une cuve dans « Stock non localisé »).
- Le déplacement ferme la version courante à `on`, puis ouvre une copie avec le nouveau `place_id`, `shape3d = NULL` et `placement = 'auto'` : la cuve est à replacer dans le plan 3D (B8). Il met aussi à jour `containers.updated_at` pour le mobile.
- Le contenu ne bouge pas : les mouvements sont rattachés à la cuve, pas au lieu (F17).
- `PATCH /containers/:id { placeId }` existe déjà. Il garde son sens de **correction** (erreur de saisie) : il change le `place_id` de la version courante et trace un audit `corrected`. L'écran ne le propose plus ; le chai propose « Déplacer ».

### 4.5 Retirer un lieu (D7, F15 à F17)

`GET /places/:id/retire-preview?on=`

```ts
{
  on: string;
  containers: { id; name; volumeL; suggestedPlaceId }[];   // en service à `on`
  stock: { lotId; lotCode; articleName; quantity; unit }[]; // solde > 0 au lieu à `on`
  children: { id; name; kind }[];                           // locaux et stockages rattachés à `on`
  blockers: { kind: "later_movement"|"later_intervention"|"later_version"|"fallback"; label }[];
}
```

- Ce qui bloque le retrait :
  - des mouvements au lieu après `on` ;
  - des interventions qui ciblent le lieu (`intervention_parameters.ref_type = 'place'`) après `on` ;
  - une version du lieu ou d'un de ses contenants qui commence après `on` ;
  - le lieu de repli tant qu'il porte du stock.
- `suggestedPlaceId` : le parent du lieu s'il en a un, sinon le bâtiment actif le plus proche.

```
POST /places/:id/retire
  { on,
    containers: { id, to: { placeId } | { retire: true } }[],
    stock: { placeId } | null,
    children: { id, to: { parentId } | { retire: true } }[] }   // (Q4)
  → { place: PlaceAt, moved: number, transferred: number, retired: number }
```

Tout se fait dans **une transaction** :

1. Recalculer l'aperçu. S'il ne correspond pas à la demande (un contenant ou un lot apparu ou disparu, un bloqueur), renvoyer 409 avec le nouvel aperçu. C'est le même principe que le renommage (#221).
2. Déplacer chaque contenant (§ 4.4) ou le réformer (`retireContainer`, qui refuse une cuve pleine).
3. Transférer le stock : pour chaque lot et unité, deux mouvements `cause = 'transfer'` à `on`, `-q` au lieu retiré et `+q` au lieu de destination.
4. Rattacher chaque enfant à son nouveau parent (nouvelle version à `on`) ou le retirer de la même façon, sans récursion au-delà d'un niveau : un local n'a pas d'enfant.
5. Fermer la version du lieu et poser `retired_on`.

Les étapes 2 et 3 réutilisent les fonctions internes, sur la même transaction (`tx`), pour ne pas ouvrir de transactions imbriquées. `retireContainer` et le déplacement sont factorisés en fonctions qui prennent `tx`.

### 4.6 Supprimer (F18)

`DELETE /places/:id` renvoie 204, ou 409 avec la liste de ce qui cite le lieu :
- un contenant (n'importe quelle version) ;
- un mouvement de stock ;
- une intervention ;
- un enfant ;
- le rôle `fallback`.

Les versions partent en cascade. L'audit `deleted` garde le nom et la dernière version.

### 4.7 Contrats (`@fourmy/contracts`)

- `entities/batiments.ts` :
  - `placeVersion` gagne `parentId?` et `ignId?` ;
  - `placeAt` gagne `role?` et `retiredOn?` ;
  - nouveau `placeKindLabels` : `{ building: "Bâtiment", room: "Local", storage: "Lieu de stockage" }`.
- Nouveau `places.ts` : `placeCreate`, `placeRename`, `placeVersionWrite`, `placeIdentify`, `placeSummary`, `placeRetirePreview`, `placeRetire`, `containerMove`.
- `packages/mocks` : gestionnaires MSW correspondants.

## 5. Web

### 5.1 Composants

`apps/web/src/features/places/` :

| Composant | Rôle |
|---|---|
| `PlaceCreateModal` | Parcours unique de création, en trois étapes. 1. Nature et nom. 2. Position : carte avec `onMapClick` qui appelle `/places/identify` et affiche les propositions IGN (contour surligné, hauteur, « déjà dans Fourmy »), ou bouton « Dessiner le contour » qui passe le `CartoEditor` en outil `draw`. Pour un local, choix du parent ; contour facultatif, dessin centré sur le parent. 3. Hauteur (pré-remplie depuis l'IGN, modifiable) et date de mise en service. Props : `defaultKind`, `defaultParentId`, `onCreated(place)`. |
| `PlacesTab` | Ma ferme › Bâtiments : arbre bâtiments, locaux, stockages à la date de la frise, avec nature, surface, hauteur et contenu. Carte des contours, action par ligne (Renommer, Modifier, Déplacer le contenu, Retirer, Supprimer si jamais cité). |
| `PlaceEditModal` | Contour, hauteur, nature et parent à une date d'effet (F13). La carte réutilise `CartoEditor` en outil `select` sur le contour courant. |
| `PlaceRetireModal` | Date, aperçu de retrait, destination par ligne (contenant, stock, enfants), message des bloqueurs. Gère le 409 en réaffichant l'aperçu. |
| `MoveContainerModal` | Destination et date ; rappel « à replacer dans le plan 3D ». |
| `usePlaces(at)` | Lecture du snapshot ou de `/places` ; invalide snapshot, chai, plan 3D et stocks après une écriture. |

### 5.2 Points d'entrée (D1)

- **Ma ferme** : nouvel onglet `places`, « Bâtiments », entre « Sites et cartes » et « Données IGN », visible de tous (lecture seule pour un salarié).
- **Chai** (`CellarPage`) : le texte « Ajoutez d'abord un bâtiment… » est remplacé par un bouton « Nouveau bâtiment ». Le sélecteur « Bâtiment » de `ContainerModal` et de `BatchModal` gagne une option « Nouveau bâtiment… » ; après création, le formulaire reprend avec ce bâtiment. Le menu d'un contenant gagne « Déplacer ».
- **Carte** (`MapPage`) :
  - un bouton « Nouveau bâtiment » ouvre `PlaceCreateModal` sur la vue courante ;
  - un clic sur un lieu de la couche existante ouvre un panneau (nom, nature, résumé) avec ses actions ;
  - la recherche de parcelle (RN7) gagne les lieux.
- **Stocks** (`StockPage`) : « Nouveau lieu de stockage » (`defaultKind = "storage"`). Le stock n'a pas d'autre écran d'entrée rangé par lieu : les lieux créés servent à la provenance d'un intrant dans l'intervention (`from.placeId`, déjà présent) et au transfert de retrait. C'est un écart à F11 : il n'y a pas de saisie d'entrée en stock à brancher.

### 5.3 Plan 3D

- Rien à changer pour les bâtiments : `plan3dAt` lit déjà `listPlacesAt`, et une hauteur nulle donne 6 m signalés « estimée ».
- Les cuves se rangent dans le bâtiment de leur version à la date (`v.place_id`).
- Le placement manuel d'une cuve dans un local cherche le contour du local, et à défaut celui de son parent.

## 6. Sécurité

- RLS : les nouvelles colonnes sont couvertes par les politiques existantes (`places` par `farm_id`, `place_versions` et `container_versions` par jointure). Chaque `parentId`, `placeId` et `ignId` reçu est vérifié dans la ferme sous `withFarm`.
- Identification IGN : les coordonnées sont vérifiées (bornes, nombres). Elle ne lit que les tuiles publiques, sans donnée de la ferme vers l'IGN au-delà de la tuile demandée (N3).
- Contours reçus : au plus 2 000 sommets, `ST_IsValid`, surface au plus 5 ha, ce qui évite un contour aberrant.

## 7. Tests

| Niveau | Fichier | Couvre |
|---|---|---|
| API | `places.integration.test.ts` | B1 : créer un bâtiment depuis l'IGN avec une tuile simulée, puis créer une cuve dedans. B2 : `ignUnavailable` et dessin. B3 et B4 : locaux, parents et règles 422. B5 : renommer. B6 : version datée. B9 : suppression et 409. B10 : 403 salarié. |
| API | `places-retire.integration.test.ts` | B7 : deux cuves pleines et stock, puis aperçu, retrait, volumes à deux dates, transfert et bloqueurs. 409 si l'aperçu est périmé. |
| API | `containers-move.integration.test.ts` | B8 : lieu d'une cuve à deux dates, `shape3d` remis à zéro, contenu inchangé, mobile (`sync`) à jour. Plan 3D à deux dates. |
| API | existants | `containers`, `plan3d`, `sync`, `cellar-operations`, `interventions` (repli retrouvé par rôle, même renommé) : doivent passer sans changement. |
| Web | `places.test.tsx` | Parcours de création (propositions IGN, dessin), onglet Ma ferme, retrait avec aperçu, bouton du chai. |
| E2E | `e2e/places.spec.ts` | Ferme neuve, Chai, Nouveau bâtiment (dessin), cuve créée. |

## 8. Documentation

- FY-32 :
  - remplacer la ligne du tableau des problèmes et l'étape 1 de « Créer les contenants » ;
  - ajouter « Déplacer un contenant ».
- FY-06 : la reprise fournit les bâtiments, mais on peut aussi les créer.
- FY-12 : les hauteurs et le placement des cuves après un déplacement.
- Nouvelle fiche **FY-73 « Bâtiments et lieux de stockage »** (parcellaire), à inscrire dans le README de la section.
- `docs/` : section « Lieux » du modèle de données (versions, parent, lieu daté des contenants).

## 9. Découpage proposé (pour `/sc:workflow`)

| Lot | Contenu | Dépend de |
|---|---|---|
| BA1 | Migration 0104 et lectures à la date du lieu d'un contenant : `containers.ts`, snapshot, `plan3d`, `sync`. Repli retrouvé par rôle. | — |
| BA2 | API : créer, renommer, versions, supprimer, identifier (IGN), contrats et mocks. | BA1 |
| BA3 | Web : `PlaceCreateModal`, onglet Ma ferme, entrée du chai (débloque B1). | BA2 |
| BA4 | Déplacer un contenant : API et web (chai, plan 3D). | BA1 |
| BA5 | Retrait avec aperçu et déplacements : API et web. | BA2, BA4 |
| BA6 | Entrées carte et stocks, recherche des lieux. | BA3 |
| BA7 | Documentation et fiches support, e2e. | BA3 à BA6 |

BA1 à BA3 suffisent à débloquer une ferme qui démarre sans reprise.

## 10. Risques

| Risque | Parade |
|---|---|
| Une lecture oubliée garde `containers.place_id` et montre le lieu actuel au lieu de celui d'alors. | Recherche systématique de `place_id` dans `apps/api/src` au lot BA1. Test du chai et du plan 3D à deux dates. |
| Une reprise Ekylibre rejouée après un déplacement. | `container_versions.place_id` hors de l'`ON CONFLICT` (§ 3.3). Test de rejeu. |
| Un bâtiment IGN multipolygone, ou un clic entre deux bâtiments. | Réduction au plus grand polygone, tolérance de 15 m, choix explicite parmi plusieurs propositions. |
| Retrait concurrent d'une saisie de chai. | Une seule transaction, aperçu recalculé, 409. Verrou `FOR UPDATE` sur les versions des contenants concernés. |
| Le cache d'emprise du plan 3D est périmé après création. | `forgetFarmExtent` appelé après chaque écriture de lieu. |
