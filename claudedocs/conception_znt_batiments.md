# ZNT bâtiments et zone travaillée réduite : conception (issue #222)

*Conception du 16/12/2026, d'après `claudedocs/besoins_znt_batiments.md` (F1 à F20, N1 à N7, récits Z1 à Z11). Suit #230 (lieux de la ferme, PR #235). Plan de réalisation : [`workflow_znt_batiments.md`](workflow_znt_batiments.md).*

## 1. Existant utile

| Sujet | Où | Ce qu'on reprend |
|---|---|---|
| ZNT eau | `water_items`, `water_syncs` (0009), `syncFarmWater` (`repos/phyto.ts:421`), tâche « eau » du worker tous les 30 jours, `POST /phyto/water/sync` | Même chaîne pour les bâtiments : chargement IGN sur l'emprise des parcelles, cache en base, distance KNN puis `ST_Distance` en géographie. |
| Contexte d'une parcelle | `parcelContext` (`repos/phyto.ts:142`) : zone = zone de travail sinon parcelle à la date ; `waterLoaded`, `waterDistanceM`, `waterName` | On ajoute les distances aux bâtiments sensibles, par catégorie. |
| Règle ZNT eau | `checkTreatment` (`domain/phyto-rules.ts:309`), indicateur `znt`, `zntM` | Nouvel indicateur `znt_buildings`, calculé par une fonction pure du domaine. |
| Contrôle stocké | `interventions.compliance` (jsonb), `recordCompliance` ; calcul à la saisie web (`POST /phyto/check`), à la planification, à la réalisation, aux propositions (`dryRunChecks`), à la synchro mobile (`push`) | Tous les appelants passent par `checkCompliance` : un seul point à étendre, qui couvre F18, F19 et F20 côté serveur. |
| Bande sur la carte | `GET /interventions/:id/water`, `POST /phyto/water/buffer`, `ParcelPicker` et `ParcelMap` (`water`, `buffer`) | Même principe pour la bande bâtiments, dans une couleur distincte. |
| Zone travaillée | `intervention_parameters.working_zone`, `attrs.workedAreaM2` ; surface traitée = travaillée, sinon zone, sinon parcelle (`treatedAreaHa`, `interventions.ts:925`) ; la dose par ha et les quantités de stock en dépendent | La réduction écrit une zone de travail ordinaire : tout le reste suit. |
| Bâtiments IGN | `fetchBuildings` (`geo-ign/bdtopo.ts`), couche `BDTOPO_V3:batiment` ; garde emprise, hauteur et RNB, pas l'usage | On lit en plus `usage_1`, `usage_2` et `etat_de_l_objet`. |
| Lieux de la ferme | `places`, `place_versions` (#230) | Nouvel attribut daté `usage` sur la version. |
| Réglages de la ferme | `farm_settings`, une colonne jsonb par bloc ; modèle le plus proche : `spraying` (`/settings/spraying`) | Nouveau bloc `znt`. |
| Pulvérisateurs | `isSprayer` (`domain/applicators.ts:35`) ; attributs propres à un matériel sur le modèle de `equipments.cellar` (`PUT /equipments/:id/cellar`) | Nouvelle colonne `spraying jsonb` (réduction de dérive). |
| Danger des produits | `phyto_risks` (codes H) ; le classement CMR n'existe que dans la certification HVE (`cmrClassOf`, `certification-hve.ts:107`) | Le contrôle lit les codes H340, H350 et H360 du produit (CMR1). |
| Culture haute | Pas de notion. Existent : lignée taxonomique (`parcelContext`), secteur `vine` du nommage (#221), famille d'activité | Classement par la lignée, corrigeable par activité. |
| Registre phyto | Vue `phyto_register` (0102) : surface = surface de la parcelle, pas la surface travaillée ; le registre officiel (`registers.ts:88`) prend déjà la surface travaillée | On aligne la vue sur la surface travaillée (F15). |

**Point de vigilance.** La ZNT eau non respectée est de niveau `danger`. Sur le web, une intervention réalisée avec un `danger` ne s'enregistre pas sans motif. Pour respecter la décision « alerte, enregistrable » (besoins § 3), la ZNT bâtiments prend le niveau **`warning`** : elle s'enregistre sans motif (D1, à confirmer).

## 2. Vue d'ensemble

```
            IGN BD TOPO (WFS)                         Lieux de la ferme (#230)
   bâtiment (usage) · zone d'activité (nature)        place_versions.usage
                 │  worker « bâtiments », 30 j                 │
                 ▼                                             │
      znt_receptors (cache IGN + saisies)                      │
      + znt_receptor_overrides (corrections)                   │
                 │                                             │
                 └──────────────► parcelContext ◄──────────────┘
                                  distances par catégorie
                                        │
 farm_settings.znt ──┐                  │
 equipments.spraying ┴──► domaine : receptorZnt(produit, culture, pulvérisateur, réglage)
                                        │
                                        ▼
                    checkTreatment → indicateur znt_buildings (warning)
                                        │
             ┌──────────────────────────┼───────────────────────────┐
             ▼                          ▼                           ▼
   fiche web (bande, proposition)   prévues, MCP, mobile       POST /phyto/znt/reduce
                                    (même contrôle stocké)     → zone de travail réduite
```

## 3. Décisions de conception

| # | Décision | Pourquoi |
|---|---|---|
| D1 | Indicateur `znt_buildings` de niveau **`warning`** quand une distance n'est pas tenue ; `warning` aussi quand les bâtiments ne sont pas chargés ; `ok` sinon. | Décision « alerte, enregistrable » ; le niveau `danger` de l'eau exigerait un motif. **À confirmer.** |
| D2 | Une seule table `znt_receptors` pour tout ce qui porte une ZNT hors eau : bâtiments IGN, zones d'activité IGN, saisies de l'exploitant. Les lieux de la ferme restent dans `places` et sont lus à la volée. | Une seule requête de distance ; la ferme garde ses lieux datés (#230). |
| D3 | Les corrections de l'exploitant sur un objet IGN (reclasser, ignorer) vivent dans `znt_receptor_overrides`, par identifiant IGN, et survivent au rechargement. | Le cache IGN est effacé puis réécrit à chaque synchro, comme l'eau. |
| D4 | Un bâtiment IGN recouvert à plus de 50 % par un lieu de la ferme est **remplacé** par ce lieu (et son usage). | Ne pas compter deux fois la maison de l'exploitant : riverain d'après l'IGN, habitation de la ferme d'après Fourmy. Même seuil que l'identification au clic (#230). |
| D5 | Les règles de distance sont une fonction pure du domaine, `receptorZnt`, qui porte la date et la référence du texte appliqué (`ZNT_RULES_VERSION`). | N2 : une évolution réglementaire se fait en un seul endroit, testé. |
| D6 | La réduction de la zone travaillée est **calculée à la demande** (`POST /phyto/znt/reduce`), puis écrite comme une zone de travail ordinaire, avec une marque `attrs.zntReduction`. | F14 à F17 : proposition à accepter ; la marque dit si la zone vient d'une réduction (on peut la recalculer) ou si elle a été retouchée à la main. |
| D7 | La vue `phyto_register` prend la surface travaillée (`workedAreaM2`, sinon zone de travail, sinon parcelle). | F15 ; aligne la vue sur le registre officiel, qui le fait déjà. |
| D8 | Le mobile reçoit l'alerte par le contrôle stocké, déjà calculé au `push` ; l'API expose la bande et la réduction. L'écran mobile, dans le dépôt `zero-mobile`, fait l'objet d'un ticket séparé. | Le code mobile n'est pas dans ce dépôt. |

## 4. Données (migration `0105_znt_receptors.sql`)

### 4.1 Tables

```sql
-- Bâtiments et lieux sensibles autour des parcelles (cache IGN + saisies).
CREATE TABLE znt_receptors (
  id         text NOT NULL,                 -- cleabs IGN, ou uuid pour une saisie
  farm_id    uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  source     text NOT NULL CHECK (source IN ('ign_building', 'ign_activity', 'manual')),
  category   text NOT NULL CHECK (category IN ('dwelling', 'vulnerable', 'livestock', 'other')),
  ign_usage  text,                          -- usage ou nature IGN, pour l'affichage et le reclassement
  name       text,                          -- toponyme IGN d'un établissement (jamais une personne)
  geom       geometry(Geometry, 4326) NOT NULL,
  created_by uuid,                          -- saisie
  created_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (farm_id, id)
);
CREATE INDEX znt_receptors_geom_idx ON znt_receptors USING gist (geom);

CREATE TABLE znt_receptor_overrides (
  farm_id    uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  ign_id     text NOT NULL,
  category   text CHECK (category IN ('dwelling', 'vulnerable', 'livestock', 'other')), -- NULL = ignorer
  note       text,
  updated_by uuid,
  updated_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (farm_id, ign_id)
);

CREATE TABLE znt_syncs (                   -- comme water_syncs
  farm_id   uuid PRIMARY KEY REFERENCES farms(id) ON DELETE CASCADE,
  bounds    geometry(Polygon, 4326),
  items     int NOT NULL DEFAULT 0,
  synced_at timestamptz,
  last_error text
);
```

RLS `farm_isolation` et droits à `fourmy_app` sur les trois tables. Fonction `fourmy_znt_due()` (jamais chargé ou chargé il y a plus de 30 jours, ferme active), sur le modèle de `fourmy_water_due()` (0098).

### 4.2 Colonnes ajoutées

| Table | Colonne | Sens |
|---|---|---|
| `place_versions` | `usage text CHECK (usage IN ('dwelling','livestock','storage','cellar','workshop','other'))` | Usage d'un lieu de la ferme, daté comme le reste de la version (F4). NULL = non renseigné, sans ZNT. |
| `equipments` | `spraying jsonb` | `{ "driftReductionPct": 66 \| 75 \| 90 }` ; NULL = aucune réduction (F8). |
| `farm_settings` | `znt jsonb NOT NULL DEFAULT '{}'` | Réglage de la ferme (§ 4.3). |

### 4.3 Réglage `farm_settings.znt`

```ts
{
  charter: { department: string; approvedOn: string } | null;   // charte départementale (F7)
  farmDwelling: "rule" | number;      // habitation de la ferme : règle riverains (défaut) ou distance fixe
  livestockM: number;                 // défaut 0 (question ouverte 3)
  vulnerableM: number;                // défaut 10, jamais réduit par le matériel (question ouverte 4)
  otherM: number;                     // autres catégories, défaut 0
  products: Record<amm, {
    authorizationM?: number;          // distance de l'autorisation (question ouverte 1), non réductible
    endocrine?: boolean;              // perturbateur endocrinien (question ouverte 2)
    extraM?: number;                  // distance plus grande voulue par la ferme
  }>;
  highCropActivities?: Record<activityId, boolean>; // correction du classement « culture haute » (question ouverte 6)
}
```

### 4.4 Catégories IGN

- **Bâtiment** (`BDTOPO_V3:batiment`) :
  - `usage_1` ou `usage_2` = « Résidentiel » → `dwelling` ;
  - « Agricole » → `other`, car l'IGN ne distingue pas l'élevage : reclassement à la main (F2) ;
  - le reste → `other` ;
  - les bâtiments « En projet », « En ruine » ou « Démoli » (`etat_de_l_objet`) sont écartés.
- **Zone d'activité ou d'intérêt** (`BDTOPO_V3:zone_d_activite_ou_d_interet`) : les natures d'enseignement, de petite enfance, de santé et d'hébergement de personnes âgées ou handicapées → `vulnerable`. La liste exacte des natures se fige au premier lot, en lisant les valeurs du WFS sur la ferme pilote ; elle vit dans `packages/geo-ign`.
- Emprise chargée : emprise des parcelles (toutes dates) élargie de 60 m, soit la ZNT réglable maximale de 50 m plus une marge.

## 5. Règles (domaine)

### 5.1 `receptorZnt`

```ts
type ReceptorCategory = "dwelling" | "vulnerable" | "livestock" | "other";
interface ZntInput {
  product: { amm: string; hazardCodes: string[] };
  highCrop: boolean;
  sprayer: { driftReductionPct: number | null } | null;
  settings: FarmZntSettings;
}
interface ZntDistance { category: ReceptorCategory; distanceM: number; reduced: boolean; reason: string }
export function receptorZnt(input: ZntInput): ZntDistance[];
export const ZNT_RULES_VERSION = "arrêté du 27/12/2019 modifié (26/07/2022, 14/03/2023), à vérifier";
```

**Riverains** (`dwelling`, et l'habitation de la ferme si `farmDwelling = "rule"`) :
1. distance de l'autorisation si elle est saisie : retenue, non réductible ;
2. sinon 20 m, non réductible, si le produit est CMR1 (H340, H350, H350i, H360 et ses variantes F, D, FD, Fd, Df) ou déclaré perturbateur endocrinien ;
3. sinon 10 m pour une culture haute, 5 m pour les autres ;
4. réduction si la ferme a une charte **et** que le pulvérisateur de l'intervention porte une réduction de dérive : 10 → 5 m (66 % ou 75 %), 10 → 3 m (90 %), 5 → 3 m (66 % et plus) ;
5. `extraM` du produit : la distance retenue ne descend pas en dessous.

**Lieux vulnérables** : `max(vulnerableM, distance riverains non réduite)`, jamais réduite.

**Élevage, autres** : `livestockM` et `otherM` ; 0 = pas de ZNT, catégorie ignorée.

**Raison** (F9) : texte construit par la règle, par exemple « 10 m (culture haute, sans mention dans l'autorisation), réduite à 5 m (charte de la Charente, pulvérisateur à 66 %) ».

### 5.2 Culture haute

`isHighCrop(lineage, activityId, settings)` est vrai si la lignée contient l'un des genres suivants, sauf correction `highCropActivities` : *Vitis*, *Malus*, *Pyrus*, *Prunus*, *Cydonia*, *Juglans*, *Corylus*, *Castanea*, *Olea*, *Actinidia*, *Rubus*, *Ribes*, *Vaccinium*, *Humulus*. La liste vit dans le domaine.

### 5.3 Dans `checkTreatment`

- `ParcelContext` gagne `receptorsLoaded: boolean` et `receptors: { category; distanceM; label }[]` : le plus proche de chaque catégorie, à moins de 60 m.
- `TreatmentCheck` gagne `receptorZnt: ZntDistance[]`, optionnel dans le contrat comme `zntM`.
- Nouvel indicateur `znt_buildings`, ajouté au contrat et au domaine :
  - `warning` si une catégorie a un bâtiment plus près que sa distance : « Habitation à 7 m de Les Ormes, ZNT de 10 m (culture haute, sans mention dans l'autorisation). » ;
  - `warning` si rien n'est chargé : « Bâtiments IGN non chargés autour de la ferme, distance non vérifiée. » ;
  - `ok` sinon, avec la distance retenue et le bâtiment le plus proche.
- Le pulvérisateur retenu est celui de l'intrant (`attrs.equipmentId`), sinon l'outil de l'intervention reconnu par `isSprayer`, sinon aucun (pas de réduction).

## 6. API

### 6.1 Bâtiments sensibles

| Route | Droit | Rôle |
|---|---|---|
| `GET /phyto/znt/receptors?bbox=` | lecture | GeoJSON des récepteurs (IGN corrigés, saisies, lieux de la ferme avec usage), pour la carte et l'écran de réglage. |
| `POST /phyto/znt/sync` | propriétaire | Recharge depuis l'IGN, comme `/phyto/water/sync`. |
| `POST /phyto/znt/receptors` | propriétaire | Saisie : `{ category, geometry (Point ou Polygon), name? }` (F3). |
| `DELETE /phyto/znt/receptors/:id` | propriétaire | Retire une saisie. |
| `PUT /phyto/znt/overrides/:ignId` | propriétaire | `{ category \| null, note? }` : reclasser ou ignorer un objet IGN (F2). |
| `GET`/`PUT /settings/znt` | lecture / propriétaire | Réglage du § 4.3, avec audit, sur le modèle de `/settings/spraying`. |
| `PUT /equipments/:id/spraying` | propriétaire | `{ driftReductionPct: 66 \| 75 \| 90 \| null }`, sur le modèle de `/equipments/:id/cellar`. |

Un lieu de la ferme reçoit son usage par `POST /places/:id/versions { on, usage }` (#230), sans nouvelle route.

### 6.2 Bande et réduction

- `GET /interventions/:id/water` est étendu : le contrat `InterventionWaterMap` gagne `buildings: { buffer: Geometry | null; receptors: FeatureCollection }`, en plus de l'eau. Pas de nouvelle route : la fiche fait déjà cet appel.
- `POST /phyto/water/buffer` accepte `receptorZnt` en plus de `zntM` et renvoie les deux bandes, pour une intervention non enregistrée.
- `POST /phyto/znt/reduce` :

```ts
// entrée
{ at: string; targets: { parcelId: string; workingZone?: Polygon | MultiPolygon }[];
  zntWaterM: number | null; receptorZnt: ZntDistance[] }
// sortie, par cible
{ targets: { parcelId; zone: MultiPolygon | null; areaM2: number; removedM2: number; fromM2: number }[] }
```

Calcul PostGIS en géographie :
- zone = zone de travail, sinon parcelle à la date ;
- bandes = `ST_Buffer(geom::geography, d)` de l'eau (hors fossés) et de chaque récepteur, selon sa catégorie ;
- résultat = `ST_Difference(zone, ST_Union(bandes))`, sans les morceaux de moins de 1 m² ;
- `zone = null` si rien n'est retiré.

### 6.3 Écriture de la zone réduite

Le client renvoie la zone dans `targets[].workingZone` avec `attrs.zntReduction = { at, waterM, receptorZnt, fromM2 }`. `writeBody` garde la marque telle quelle ; le web l'efface dès que l'exploitant retouche la zone à la main (F17).

Assistant (F19) : `proposals` accepte `reduceZnt: true`. À l'acceptation, le serveur applique le calcul du § 6.2 avant `planInTx` ou `completeInTx`.

### 6.4 Registre

Une migration redéfinit la vue `phyto_register` : surface = `coalesce((attrs->>'workedAreaM2')::numeric, ST_Area(working_zone::geography), lpv.area_m2)` (D7).

### 6.5 Contrats (`@fourmy/contracts`)

- `complianceIndicator.code` gagne `znt_buildings` ; `treatmentCheck` gagne `receptorZnt?`.
- Nouveaux : `farmZntSettings`, `zntReceptorWrite`, `zntOverrideWrite`, `equipmentSpraying`, `zntReduceRequest`, `zntReduceResult`.
- `InterventionWaterMap` gagne `buildings?`.
- `placeUsage` dans `placeVersion` et `placeVersionWrite`.

## 7. Web

- **Réglages › Pulvérisation** : nouveau panneau « ZNT bâtiments » à côté des seuils (`SprayingSettingsPanel`). Il règle la charte, les distances par catégorie, les produits (distance de l'autorisation, perturbateur endocrinien, distance plus grande) et les cultures hautes par activité.
- **Matériels** : sur un pulvérisateur, champ « Réduction de dérive » (aucune, 66 %, 75 %, 90 %).
- **Ma ferme › Bâtiments** (#230) : colonne et champ **Usage** dans `PlaceCreateModal` et `PlaceEditModal`.
- **Carte des bâtiments sensibles** (Réglages › Pulvérisation) :
  - récepteurs colorés par catégorie ;
  - un clic permet de reclasser ou d'ignorer ;
  - ajout d'un lieu vulnérable (point ou contour) ;
  - bouton « Recharger depuis l'IGN ».
- **Fiche d'intervention** (`InterventionForm`, `ParcelPicker`, `InterventionPage`) :
  - bande bâtiments en orange, distincte de la bande eau rouge, avec les récepteurs concernés mis en évidence (F12) ;
  - dans `CompliancePanel`, sous l'indicateur ZNT : bouton **Réduire la zone travaillée**, qui ouvre un aperçu (nouvelle surface, écart) puis propose **Appliquer** ou **Garder la parcelle entière** (F14 à F16) ;
  - une zone réduite porte un badge « réduite (ZNT) », retiré si on la retouche.
- **Interventions prévues** : même panneau, même bouton (F18).
- **Propositions de l'assistant** : l'alerte s'affiche dans la proposition, avec une case « réduire la zone travaillée » à l'acceptation (F19).

## 8. Sécurité et données

- RLS sur les trois tables ; écriture réservée au propriétaire (N6).
- Les nouvelles routes vont dans `CLOSED_ROUTES` de l'API ouverte, sauf la lecture des récepteurs, rattachée au module phyto.
- Aucune donnée personnelle (N5) : emprise, usage IGN et nom d'établissement seulement. Une saisie de l'exploitant n'a qu'une catégorie et un libellé libre, avec un rappel « pas de nom de personne ».

## 9. Performance

- Distance : requête KNN (`<->`, `LIMIT 20`) puis `ST_Distance` en géographie, par catégorie, comme l'eau. Avec l'index GiST, moins de 50 ms par parcelle (N1).
- Chargement IGN : le WFS est paginé (500 objets par page) ; une ferme de 100 ha donne quelques centaines de bâtiments.
- `reduce` : une requête par intervention, avec des unions limitées aux objets à moins de 60 m des cibles.

## 10. Tests

- **Domaine** :
  - `receptorZnt` : riverains à 5, 10 et 20 m, distance de l'autorisation, perturbateur endocrinien, charte et dérive à 66 % ou 90 %, sans charte, lieu vulnérable non réduit, `extraM` ;
  - `isHighCrop` ;
  - indicateur `znt_buildings` : distance non tenue, tenue, bâtiments non chargés.
- **API** (intégration, faux IGN) :
  - synchro et catégories ; remplacement par un lieu de la ferme (D4) ; corrections conservées après rechargement ;
  - contrôle à la saisie, à la planification, à la proposition et au `push` mobile ;
  - `reduce` avec l'eau et un bâtiment ensemble (Z8) ;
  - zone réduite écrite, puis surface, dose, IFT et registre (Z7) ;
  - droits.
- **Web** : réglage, usage d'un lieu, réduction de dérive, bouton « Réduire la zone travaillée » avec aperçu, badge retiré à la retouche.
- **E2E** : pulvérisation sur une parcelle proche d'une habitation (saisie à la main en CI), réduction acceptée, surface du registre.

## 11. Documentation

- Nouvelle fiche support « ZNT riverains et bâtiments » (numéro à prendre au lot ZB6). Mises à jour : la fiche phyto existante pour le contrôle, FY-73 (usage d'un bâtiment), la fiche Matériels (réduction de dérive). Rappel N7 : pas un conseil juridique, renvoi à la charte et à l'arrêté.
- `docs/phyto.md` : section « ZNT bâtiments », avec les règles et la version du texte.

## 12. Découpage proposé (pour `/sc:workflow`)

| Lot | Contenu | Taille |
|---|---|---|
| ZB1 | Migration 0105, `fetchReceptors` (bâtiments avec usage, zones d'activité), synchro, worker, routes de lecture et de recharge, corrections et saisies. | L |
| ZB2 | Domaine : `receptorZnt`, `isHighCrop`, indicateur `znt_buildings` ; `parcelContext` étendu ; réglage `/settings/znt` ; `equipments.spraying` ; usage des lieux. | L |
| ZB3 | Bandes et réduction : `water` et `water/buffer` étendus, `POST /phyto/znt/reduce`, marque `zntReduction`, vue `phyto_register`. | M |
| ZB4 | Web : réglages, matériels, usage des lieux, carte des bâtiments sensibles. | M |
| ZB5 | Web : fiche d'intervention et interventions prévues (bande, panneau, réduction). | M |
| ZB6 | Assistant (`reduceZnt`), mobile côté API (contrôle stocké, ticket `zero-mobile`), documentation, e2e, recette. | S |

Chemin critique : ZB1 → ZB2 → ZB3 → ZB5 → ZB6.

## 13. Risques

| Risque | Parade |
|---|---|
| Règles réglementaires mal datées ou changées. | `ZNT_RULES_VERSION` affiché dans le contrôle, vérification sur Légifrance avant ZB2, règles dans une seule fonction testée. |
| Usage IGN faux (grange habitée, maison vide). | Reclassement à la main conservé (D3), message qui nomme l'usage IGN. |
| Lieux vulnérables mal couverts par l'IGN. | Saisie à la main (F3) ; la fiche support le dit. |
| Zone réduite en miettes (bande qui coupe la parcelle). | Morceaux de moins de 1 m² retirés ; l'aperçu montre la forme avant d'appliquer. |
| La surface du registre change (D7) sur des interventions passées. | Seules celles qui ont une zone de travail changent ; noté dans la PR et testé. |
| Mobile non couvert dans ce dépôt. | Alerte servie par l'API dès ZB2 ; ticket `zero-mobile` pour l'écran (D8). |
| WFS IGN lent ou indisponible. | Même tolérance que l'eau : erreur gardée dans `znt_syncs.last_error`, indicateur « non vérifié ». |

## 14. Questions à trancher

1. **D1** : la ZNT bâtiments en `warning` (enregistrable sans motif), alors que l'eau est en `danger` (motif exigé pour une intervention réalisée sur le web). Défaut : `warning`.
2. **Registre (D7)** : la surface de la vue `phyto_register` passe à la surface travaillée pour toutes les interventions qui ont une zone de travail, y compris les passées. Défaut : oui.
3. **Mobile (D8)** : un ticket séparé pour l'écran mobile dans `zero-mobile`. Défaut : oui, ouvert à la fin de ZB6.
4. Les questions ouvertes 1 à 8 des besoins sont reprises avec leurs défauts (§ 4.3 et § 5).
