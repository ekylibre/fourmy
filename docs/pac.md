# Déclaration PAC (telepac)

Lots PA0 à PA7, réalisés le 08/12/2026.

- Étude : [`docs/pac/etude_module_telepac.md`](pac/etude_module_telepac.md), synthèses des notices 2026 dans `docs/pac/`.
- Conception : [`claudedocs/conception_pac.md`](../claudedocs/conception_pac.md).
- Plan et réalisation lot par lot : [`claudedocs/workflow_pac.md`](../claudedocs/workflow_pac.md).

## Déclaration déposée (lot PA2)

Importer le dossier PAC exporté de telepac (Imports → fichier XML
« Echanges-producteur », voir [`imports.md`](imports.md)) crée la
**déclaration déposée** de la campagne :

- îlots (numéro, îlot de référence, commune) ;
- parcelles PAC : code culture, précision, culture secondaire, production de
  semences, IAE, inter-rang, parcelle de rattachement des bordures, surface
  admissible ; chacune est reliée à la parcelle et à la culture de la ferme ;
- surfaces non agricoles (SNA) et zones de densification des haies (ZDH),
  reliées aux éléments du paysage de la ferme.

Les coordonnées Lambert 93 du fichier sont gardées telles quelles, ainsi que
tout ce que Fourmy ne lit pas encore (demandeur, effectifs animaux, demandes
d'aides, engagements MAEC…). Réimporter le dossier remplace la déclaration
déposée de la campagne ; annuler l'import la retire.

| Route | Réponse |
|---|---|
| `GET /cap/declarations` | déclarations de la ferme par campagne, avec le nombre d'îlots et de parcelles |
| `GET /cap/declarations/:year?status=filed` | une déclaration : îlots, parcelles et éléments en GeoJSON WGS 84, surfaces graphiques calculées en Lambert 93 |

Les fermes importées avant la migration `0100` ont une déclaration reprise des
références PAC (`backfilled: true`), sans coordonnées d'origine ni XML :
**réimporter le dossier telepac** la complète.

## Réexport du dossier (lot PA3)

`GET /cap/declarations/:year/export.xml` rend le dossier de la déclaration
déposée au format d'échange telepac :

- ISO-8859-1, comme telepac ; un caractère hors Latin-1 (`œ`, apostrophe
  typographique…) est remplacé, et listé dans l'en-tête `x-export-warnings` ;
- GML 2 en Lambert 93, coordonnées au millimètre (celles du fichier
  d'origine) ;
- éléments dans l'ordre du vrai export, avec ce que Fourmy ne lit pas remis à
  sa place : réimporter le fichier réexporté redonne la même déclaration.

Une déclaration reprise (sans dossier d'origine) n'est pas réexportable
(409) : il faut réimporter le dossier. Le brouillon préparé dans Fourmy
s'exporte aussi (lot PA5). Le schéma XSD de la campagne n'étant pas
disponible, le fichier n'est pas validé contre lui : c'est l'import dans
telepac qui fait foi (voir « Recette » plus bas).

## Préparation depuis l'assolement (lot PA4)

`POST /cap/declarations/:year/prepare` (responsable de la ferme) construit le
**brouillon** de la campagne sans saisie :

- `{"mode": "create"}` : îlots, SNA et ZDH repris de la dernière déclaration
  déposée (N-1 d'ordinaire) ; une parcelle PAC par parcelle de la ferme
  (version au **1er juin N**) et par îlot qu'elle recoupe sur plus de 50 m² ;
- `{"mode": "update"}` : après une nouvelle validation de l'assolement, seules
  les parcelles PAC tirées de l'assolement sont recalculées ; îlots,
  parcelles dessinées, bordures et paysage ne bougent pas.

Pour chaque parcelle PAC :

| Champ | Origine |
|---|---|
| Culture | code PAC de la culture en place au 1er juin : celui de l'import, sinon celui de l'activité (`capCode`, modifiable dans l'activité), sinon celui de sa production de référence |
| Précision | celle de la parcelle de même emprise l'an passé si la culture n'a pas changé ; sinon la précision par défaut, **à vérifier** |
| Culture secondaire | couvert semé au plus tard le 15/11 et en place jusqu'au 15/02 ; sans couvert, `A00` (terres arables seulement) ; mélange sans code déduit : **à choisir** |
| Numéro | celui de la parcelle de même emprise (recouvrement mutuel ≥ 80 %), sinon le premier libre |
| Âge de l'herbe | années consécutives en herbe, d'après les déclarations déposées, les cultures saisies ou importées et les références RPG |

- Une culture hors de tout îlot donne un **nouvel îlot** proposé (« nouvelle
  surface »), à accepter ou à rattacher à un îlot existant.
- Bordures et jachères IAE de l'an passé sont reprises avec leurs cases si
  leur emprise n'est pas reprise par une parcelle de la ferme.
- Les engagements de l'an passé non lus par Fourmy (MAEC…) suivent la
  parcelle quand la culture n'a pas changé.
- Les haies de la BD TOPO près des îlots sans SNA à moins de 5 m sont
  **proposées** dans la réponse (`report.hedges`), pas ajoutées.

Les points à vérifier (`toCheck`) et l'âge de l'herbe (`grassAge`) sont rendus
avec chaque parcelle. La déclaration note d'où elle a été préparée
(`preparedFrom` : déclaration de départ, version de l'assolement).

## Contrôles et corrections (lot PA5)

`GET /cap/declarations/:year/checks?status=draft|filed` recalcule les contrôles
d'une déclaration ; `neighbours=1` interroge en plus le RPG publié. Chaque
constat garde le code de l'alerte telepac (`pac.IP03`, `pac.SN06`…), le
niveau (`danger` pour une alerte bloquante, `warning` pour une informative),
les objets en cause (`refs.capIds`) et l'emprise à centrer sur la carte
(`location.bbox`, WGS 84). Les calculs se font en Lambert 93.

| Alerte | Contrôle | Seuil |
|---|---|---|
| IP03 / IP14 | îlots, parcelles en chevauchement | plus de 50 m² en commun |
| IP04 | îlot non couvert par ses parcelles | plus de 50 m² |
| IP15 | parcelle hors de son îlot | plus de 1 m² |
| IP10 | bordure qui ne touche pas sa parcelle de rattachement | 5 cm |
| PP02 | prairie permanente sans ZDH | plus de 50 m² |
| SN22 | SNA de même type superposées | plus de 1 m² |
| SN17 | largeur de haie incalculable | — |
| SN19 | arbres isolés par hectare de parcelle | plus de 100 |
| SN06 | bosquet de plus de 50 ares ; haie de plus de 20 m de large ; forêt de moins de 50 ares (informative) | — |
| IP08, IP07, SN18 | îlots, parcelles de mêmes caractéristiques, SNA de même type contigus | limite commune de plus de 1 m |
| RP02 / RP03 | îlot de moins d'un are, parcelle de moins de 50 m² | — |
| PP09 | ZDH superposées | plus de 1 m² |
| 610, précision, ZC01 à ZC07 | attributs (domaine, `capAttributeFindings`) | âge de l'herbe : 5 ans |

Au-delà de telepac :

- **écart de surface** : les parcelles PAC d'une parcelle de la ferme
  s'écartent de plus de 5 % de sa surface au 1er juin (`pac.area-gap`) ;
- **îlots voisins** : une parcelle du RPG publié (2024) recoupe un îlot sur
  plus de 50 m² mais se trouve surtout hors des îlots de la ferme
  (`pac.rpg-neighbour`, informatif : le RPG a plusieurs années de retard).

Limites :

- la largeur d'une haie n'est pas dans le dossier : Fourmy la calcule (le
  rectangle de même surface et même périmètre) quand elle n'est pas saisie ;
- le nombre d'arbres d'un alignement n'est pas dans le dossier : la partie de
  SN19 qui le concerne n'est pas vérifiée ;
- la **mare de plus de 50 ares** (n°816) n'est pas contrôlée : les codes des
  types de SNA ne sont pas publiés, et le dossier pilote, accepté par telepac,
  porte un B3 de 61 ares. B3 n'est donc pas, ou pas seulement, la mare de la
  table déduite à l'import.

### Écritures sur le brouillon

Le brouillon (jamais la déclaration déposée) se modifie par le responsable de
la ferme :

- `POST /cap/declarations/:year/islets|parcels|landscape` ;
- `PATCH /cap/declarations/:year/islets|parcels|landscape/:id` ;
- `DELETE /cap/declarations/:year/islets|parcels|landscape/:id` (un îlot
  emporte ses parcelles).

Chaque écriture porte la révision lue en `If-Match` (428 sans, 412 si elle est
périmée, avec la révision courante), incrémente la révision (`ETag`) et rend
les contrôles recalculés dans la même transaction. Changer le contour d'un
îlot exige un motif (`changeReason`) et le marque `modified`. Les écritures
sont journalisées (`audit_log`).

### Corrections proposées

`POST /cap/declarations/:year/fixes`, journalisées (`fix:IP15`…) :

| Alerte | Correction |
|---|---|
| IP15 | la parcelle est rognée à son îlot |
| IP04 | la partie de l'îlot sans parcelle devient une parcelle, culture à renseigner (n°610) |
| IP14 | la partie commune est retirée de `trimId` ; `keepId` reste entière |

### Export du brouillon

`export.xml?status=draft` exporte le brouillon s'il ne porte aucune alerte
bloquante ; sinon 409 avec la liste (`findings`). La déclaration déposée est
toujours réexportée telle quelle.

## Écrans (lot PA6)

Menu **Réglementaire → PAC** : la campagne à préparer (la suivante à partir du
15 septembre), page `/f/:ferme/pac/:année`. Sans déclaration, le bouton
« Préparer la déclaration N » crée le brouillon depuis l'assolement et la
déclaration déposée de l'an passé. Quand brouillon et déposée existent, un
sélecteur passe de l'un à l'autre ; la déposée est en lecture seule.

- **Carte** : îlots (contour blanc), parcelles PAC colorées par code culture,
  SNA, ZDH, pastilles d'alerte (rouge : bloquante, orange : informative). Un
  clic ouvre la fiche de l'objet : culture, précision (liste de la notice),
  culture secondaire, bordure et parcelle de rattachement, jachère IAE et
  engagement « sans phyto » ; largeur d'une haie. « Modifier le contour »
  d'un îlot charge ses sommets dans l'éditeur carto ; le motif est exigé.
- **Alertes** : bloquantes puis informatives, avec « Que faire » tiré de la
  notice ; « Centrer » cadre la carte sur la zone, « Corriger » applique la
  correction proposée (IP15, IP04, IP14).
- **Ma déclaration** : récapitulatif dans l'ordre de telepac (terres arables,
  prairies permanentes, cultures permanentes, puis le reste ; surfaces par
  code et précision), vérifications avant dépôt, exports : dossier telepac
  (XML, désactivé tant qu'il reste une alerte bloquante), récapitulatif
  (CSV), impression (`/f/:ferme/print/pac/:année`, puis « Enregistrer en PDF »).
- Bandeau « Assolement modifié depuis la préparation » quand la version de
  l'assolement a changé ou qu'il a été rouvert, avec « Recalculer depuis
  l'assolement ».

Lecture pour les membres, écriture du brouillon par le responsable de la
ferme. Hors ligne, les lectures restent consultables pour une ferme gardée
hors ligne (cache du service worker), sans écriture.

Les vérifications rappellent que le demandeur, les effectifs et les demandes
d'aides du brouillon viennent de la déclaration de départ : à revoir dans
telepac, Fourmy ne les modifie pas.

## Retour après dépôt et registre (lot PA7)

Le parcours d'une campagne :

1. préparer le brouillon (Réglementaire → PAC), corriger les alertes ;
2. exporter le dossier telepac (XML) et l'**importer dans telepac**
   (l'agriculteur, depuis son espace) ; telepac refait ses contrôles ;
3. après le dépôt, exporter le dossier de telepac et le **réimporter dans
   Fourmy** (Imports).

Au réimport, si un brouillon de la même campagne existe :

- l'**aperçu** de l'import montre l'écart entre le brouillon et le dossier
  déposé : îlots et parcelles (« îlot.parcelle ») ajoutés ou retirés dans
  telepac, cultures changées, surfaces qui diffèrent de plus de 1 % ; ou
  « Aucun écart » ;
- à l'import, le brouillon passe en **brouillon archivé** : en lecture seule,
  sans export XML, avec l'écart gardé (`archived.diff` de
  `GET /cap/declarations/:year?status=archived`, page PAC → « Brouillon
  archivé ») ;
- annuler l'import rend le brouillon, sauf si un autre a été préparé depuis.

Les îlots se reconnaissent à leur numéro, les parcelles à leur numéro dans
l'îlot : telepac garde ceux du fichier importé.

Le réimport met aussi à jour :

- le **numéro d'îlot** des parcelles de la ferme reliées (fiche parcelle,
  assistant IA), si aucune campagne plus récente n'est déposée ;
- le **registre phytosanitaire** réglementaire de l'année : `numIlot`,
  `numParcelle` et `codeCommuneInsee` sont lus dans la déclaration déposée
  (la parcelle PAC reliée à la parcelle traitée, sinon celle qui la recouvre
  le plus). Sans déclaration déposée, les coordonnées GPS restent la
  localisation.

L'outil `fiche_parcelle` de l'assistant IA nomme `historique_importe` (et non
plus `declaree_pac`) la culture d'une campagne passée reprise d'un fichier.

### Recette

- **Automatique** (test d'intégration, fichier pilote anonymisé) : import du
  dossier 2026 → assolement 2027 → brouillon 2027 sans alerte bloquante →
  export → réimport du fichier comme dossier déposé → écart vide, brouillon
  archivé. La même boucle tourne dans le parcours e2e, par les écrans.
- **Dans telepac** (à faire par l'agriculteur, au printemps 2027) : importer
  le fichier préparé, noter les alertes informatives, déposer, puis
  réimporter le dossier déposé et lire l'écart.

