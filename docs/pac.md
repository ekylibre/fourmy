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
