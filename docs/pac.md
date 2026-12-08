# Déclaration PAC (telepac)

Lots PA0 à PA7, commencés le 08/12/2026 ; ce document est complété à chaque lot.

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
(409) : il faut réimporter le dossier. L'export d'un brouillon préparé dans
Fourmy viendra avec PA6, après les contrôles de PA5. Le schéma XSD de la
campagne n'étant pas encore disponible, le fichier n'est pas validé contre
lui.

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
