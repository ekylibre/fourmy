# Étude : un module PAC complet dans Fourmy

Étude du 08/12/2026. Elle dit ce que le module doit faire, pas comment le
construire (la conception viendra ensuite, dans `claudedocs/`).

## 0. Sources

| Source | Lecture |
|---|---|
| Module PAC d'un logiciel concurrent | Essayé le 08/12/2026 sur une ferme de démonstration, sans rien modifier ; export XML analysé (§1). |
| Notices du dossier PAC 2026 (telepac, page « Formulaires et notices 2026 ») | Dépouillées en deux synthèses, avec la page source de chaque point. Les tableaux ont été relus à l'image, car l'extraction de texte des PDF perd des lignes : **`notices-2026-declaration.md`** (calendrier, objets déclarés, alertes graphiques, cultures, éléments de biodiversité) et **`notices-2026-aides-bcae.md`** (aides découplées, écorégime, aides couplées, MAEC et AB, BCAE 1, 4, 6, 8, 9). |
| Fiche BCAE 7 2026 | Déjà traitée : `rapport_pac.md`. |
| Dépôt Fourmy | Inventaire de l'existant au 08/12/2026 (§2). |

Les notices de la **campagne 2027** ne sont pas publiées (elles sortent en
général au printemps). Les règles ci-dessous sont celles de 2026 : tout seuil,
date ou montant est donc un **paramètre de campagne**, pas une constante.

## 1. Ce que propose le marché

Un logiciel concurrent du bas de marché, doté d'un module PAC complet, a été
essayé le 08/12/2026 sur une ferme de démonstration. L'analyse nommée est
dans le document de positionnement interne ; seuls les enseignements
techniques sont repris ici.

### 1.1 Le parcours attendu

- **Tableau de bord** : aides estimées et leur décomposition (DPB, écorégime, redistributif), compte à rebours avant le 15 mai, note « prêt à déclarer », calendrier de la campagne.
- **Simulation de l'écorégime**, formulée en gestes concrets : « il manque X ha d'IAE pour le niveau de base, par exemple Y ha de jachère mellifère ou Z m de haie, soit environ N €/an ». C'est la fonction la plus parlante.
- **Ma déclaration** : tout ce qu'il faut recopier dans telepac, dans l'ordre (PACAGE, surfaces par code culture avec la précision, détail îlot par parcelle, éléments BCAE, DPB, aides demandées) ; exports CSV et XML ; copie vers une autre campagne.
- **Mes aides** : paramètres de calcul (DPB, convergence, redistributif, MAEC, jeune agriculteur, aide bio, ICHN avec le chargement, aides couplées animales), saisie des éléments du paysage avec leur conversion en IAE.
- **Conditionnalité** : BCAE 1 à 9, la plupart en cases à cocher.
- **Certification** : autodiagnostic HVE niveau 2.

### 1.2 Les pièges observés

- **Un export XML à la forme officielle** (`Echanges-producteur-export-2026-V1`, GML en Lambert 93), mais dont **les îlots sont recalculés** comme enveloppe convexe de leurs parcelles. Les îlots débordent alors largement de la surface agricole, se chevauchent entre eux et laissent de grandes surfaces sans parcelle. Un tel fichier lève les alertes bloquantes **IP03** (îlots qui se chevauchent de plus de 50 m²) et **IP04** (plus de 50 m² d'îlot sans parcelle) de telepac.
- **Données absentes de l'export** : précision de culture, culture secondaire, éléments du paysage. (La campagne vaut `"Courante"`, comme dans le vrai export de telepac : ce n'est pas un défaut.)
- **Aucun contrôle de géométrie.**
- **Calculs non vérifiés** : un taux de rotation BCAE 7 supérieur à 100 % ; deux dates différentes pour le début de l'interdiction de tailler les haies (la fiche BCAE 8 2026 dit le 16 mars).
- **Saisie à la main** de ce que les données pourraient prouver : non-labour, couverture des sols, haies.

### 1.3 Ce qu'on en retient

Le **parcours** est bon et doit être égalé : tableau de bord, récapitulatif,
simulation des aides, liste de vérifications. Sur le **fond**, on peut faire
mieux : un export qui passe les contrôles graphiques de telepac, des
conditions calculées à partir des interventions et de la carte, et des
règles sourcées.

## 2. Ce que Fourmy a déjà

| Domaine | État |
|---|---|
| Import TelePAC (IM3) | ✅ `packages/importers/src/telepac.ts`. Lit îlots, parcelles, culture, précision, inter-rang, culture secondaire (stockée sans effet), surface admissible, SNA, ZDH. Rapproche des parcelles existantes (recouvrement ≥ 0,8), écrit `parcel_references` (`cap_islet`, `cap`) et `farm_landscape_features`. |
| Champs ignorés à l'import | Prairies permanentes (`retournement-pp`, `reconversion-pp`), `engagements-maec`, `declare-IAE`, `date-labour`, semences/fermiers, longueur IAE, nombre d'arbres, demandes d'aides, effectifs animaux. |
| Nomenclature | `lexicon_cap_codes` : 143 codes 2026, sans catégorie TA/PP/CP ni catégorie écorégime. |
| Contrôles | BCAE 7 complète sur l'assolement prévisionnel (`packages/domain/src/crop-plan/checks/bcae7.ts`), plus Natura 2000 (prairie retournée). Aucune autre BCAE. |
| Données géographiques | RPG par API Carto (2015 à 2024), BD TOPO (eau pour les ZNT ; haies pour le plan 3D seulement), Natura 2000 et aires de captage (Lexicon), zone vulnérable par commune (Adour-Garonne). |
| Autres modules utiles | Interventions (labour, semis de couverts, phyto, taille), assolement prévisionnel, contrôles AB et HVE niveau 3 avec leurs IAE, vigne (VRC et codes associés, inter-rang), Lyvre pour la trésorerie. |
| **Absent** | Export TelePAC (aucune reprojection vers Lambert 93), modèle d'îlot, déclaration, demandes d'aides, DPB, écorégime, ancienneté des prairies permanentes, BCAE 1, 4, 6, 8, 9, saisie de `activities.cap_code` (colonne présente, jamais écrite). |

Petites dettes repérées en route :
- le registre phyto laisse vides `numIlot`, `numParcelle` et `codeCommuneInsee`, alors que l'import TelePAC les connaît ;
- l'outil MCP `fiche_parcelle` nomme `declaree_pac` un champ qui désigne l'historique importé, pas une déclaration PAC.

## 3. Objectifs

1. **Préparer toute la déclaration dans Fourmy** et produire un fichier d'échange que telepac accepte **sans alerte bloquante**.
2. **Dire à l'agriculteur ce qu'il touchera et comment gagner plus** : aides estimées, niveau d'écorégime, écart au niveau supérieur et moyens de le combler, à partir de l'assolement prévisionnel.
3. **Prouver la conditionnalité avec les données** (interventions, carte, couches officielles) plutôt qu'avec des cases à cocher.
4. **Ne jamais déclarer à la place de l'agriculteur** : Fourmy prépare, l'agriculteur dépose sur telepac. Les estimations sont signalées comme telles.

Le message à porter : *« l'export qui passe les contrôles de telepac du premier
coup, et chaque aide expliquée »*.

## 4. Exigences fonctionnelles, par lot

Les lots sont classés par valeur pour la campagne 2027 (télédéclaration
d'avril au 15 mai 2027). TP1 et TP2 vont ensemble : on n'exporte que ce qu'on
a contrôlé.

### TP1. Référentiel de la déclaration

- **FR-TP1-1 Îlots** : un îlot a une identité stable d'une campagne à l'autre : numéro dans le dossier, numéro de l'îlot de référence (12 chiffres) ou mention « nouvel îlot », commune, **contour réel**. Il est créé à l'import TelePAC (contour du fichier) ou dessiné. Il n'est **jamais** recalculé à partir de ses parcelles.
- **FR-TP1-2 Parcelles PAC** : chaque parcelle PAC appartient à un îlot et porte :
  - culture principale (code et précision) ;
  - culture secondaire (code ou `A00` « sans objet ») ;
  - production de semences ;
  - variété quand elle est demandée (chanvre, par exemple) ;
  - case IAE pour les jachères et bordures, avec la case d'interdiction des phytos, obligatoire pour une jachère IAE ;
  - parcelle de rattachement pour une bordure.

  La parcelle PAC est **déduite de l'assolement** (production, parcelle Fourmy, campagne) et peut être ajustée.
- **FR-TP1-3 Éléments du paysage** : les SNA et ZDH importées sont reprises dans la déclaration suivante et peuvent être modifiées (motif et année de validité, comme dans telepac). Une haie de la BD TOPO absente des SNA est **proposée** à la déclaration.
- **FR-TP1-4 Nomenclature** : la liste des cultures 2026 est complète : 143 codes, précisions à 3 chiffres, catégorie TA/PP/CP/NA, catégorie écorégime, liste 1.3 des légumineuses (22 codes). Cette liste remplace la reconstitution `BCAE7_ANNEX2_LEGUMES` (point ouvert 128).
- **FR-TP1-5 Ancienneté de l'herbe** : chaque surface en herbe a un compteur d'années (prairie temporaire ou jachère, prairie permanente au-delà de 5 ans révolus), tiré de l'historique importé (TelePAC, RPG, Geofolia, DAPLOS) et de l'assolement.
- **FR-TP1-6 Identité** : PACAGE, SIRET, forme juridique et, pour un GAEC, la liste des associés et leur part (transparence), qui sert au redistributif (TP5).
- **Critères d'acceptation** :
  - un dossier TelePAC importé puis réexporté sans modification redonne les mêmes îlots, parcelles, cultures, surfaces et éléments du paysage, aux arrondis près ;
  - un brouillon d'assolement 2027 produit les parcelles PAC 2027 sans saisie de plus.

### TP2. Contrôles graphiques avant export

Les contrôles de telepac (notice RPG 2026 p.33-48), avec **les mêmes codes et
les mêmes seuils**, pour que l'agriculteur retrouve dans Fourmy ce que telepac
lui dirait :

| Bloquants | Informatifs |
|---|---|
| IP03 îlots qui se chevauchent sur plus de 50 m² | IP08 îlots contigus (arête commune) |
| IP14 parcelles qui se chevauchent sur plus de 50 m² | IP07 parcelles contiguës de mêmes caractéristiques |
| IP04 plus de 50 m² d'îlot sans parcelle | RP02 îlot de moins de 0,5 are (compté nul) |
| IP15 parcelle hors de son îlot (à rogner) | RP03 parcelle de moins de 50 m² (comptée 0 ha) |
| n° 610 culture non renseignée | ZC01, ZC03, ZC03b, ZC05, ZC07 : âge de l'herbe incohérent avec le code (avec FR-TP1-5) |
| IP10 bordure qui ne touche pas sa parcelle de rattachement | SN18 SNA contiguës de même type |
| PP02 prairie permanente non couverte par une ZDH | SN06 forêt de moins de 50 ares |
| SN22 SNA superposées | PP09 ZDH qui se chevauchent |
| SN17 largeur de haie inconnue ; SN19 plus de 100 arbres/ha présumés ; SN06 haie de plus de 20 m, bosquet ou mare de plus de 50 ares | |

- **FR-TP2-1** : chaque alerte est montrée sur la carte (clic, centrage sur la zone), avec le libellé de telepac et la correction proposée. Fourmy applique les corrections automatiques que telepac fait lui-même : rogner les parcelles qui dépassent de l'îlot (IP15), créer une parcelle sur une partie d'îlot non couverte (IP04).
- **FR-TP2-2 Au-delà de telepac** : Fourmy contrôle aussi le chevauchement avec les **îlots de référence voisins** (RPG), que telepac ne contrôle pas et laisse à l'œil de l'agriculteur (notice RPG p.14). Fourmy vérifie aussi l'écart entre surface déclarée et surface de la parcelle Fourmy (plus de 5 %, déjà calculé à l'import).
- **FR-TP2-3** : les calculs de surface se font dans la projection légale (Lambert 93 en métropole), arrondis comme telepac (are pour l'îlot, 2 décimales en ha).
- **Critères d'acceptation** :
  - un fichier aux îlots recalculés en enveloppe convexe (§1.2), importé dans Fourmy, lève IP03 et IP04 ;
  - le dossier de la ferme pilote ne lève aucune alerte bloquante.

### TP3. Récapitulatif et fichier d'échange

- **FR-TP3-1 Récapitulatif** : page « Ma déclaration », dans l'ordre de telepac : exploitation, îlots et parcelles, éléments du paysage, DPB, aides demandées, effectifs animaux. Exportable en PDF et en CSV.
- **FR-TP3-2 Fichier d'échange XML** au format « Echanges-producteur » de la campagne, avec :
  - les vrais contours des îlots ;
  - les parcelles, précision et culture secondaire ;
  - les attributs IAE ;
  - les SNA et ZDH ;
  - l'en-tête comme celui de telepac (`campagne="Courante"`, `fichier-xsd` de la campagne).

  L'export est **refusé** tant qu'une alerte bloquante de TP2 reste ouverte.
- **FR-TP3-3 Liste de vérifications** avant dépôt : PACAGE, codes, îlots complets, éléments du paysage, niveau d'écorégime choisi, BCAE. Chaque point renvoie à l'écran qui le règle.
- **FR-TP3-4 Après le dépôt** : l'agriculteur réimporte son dossier telepac déposé. Fourmy montre l'écart avec ce qu'il avait préparé, qui sert ensuite de référence pour la campagne suivante.
- **Critère d'acceptation** : sur la ferme pilote, l'aller-retour Fourmy → fichier → import Fourmy redonne la même chose. Un essai réel dans telepac, si le dépôt de fichier par l'exploitant y est possible (question Q1), confirme l'absence d'alerte bloquante.

### TP4. Écorégime : niveau atteint et chemin vers le niveau supérieur

D'après la notice « aides découplées » 2026 (p.4-14) :

- **FR-TP4-1 Voie des pratiques**, calculée pour chaque catégorie présente :
  - **TA** : barème à points (prairies temporaires et jachères IAE, légumineuses, céréales, oléagineux et plantes sarclées plafonnées à 4 points, autres cultures, prairies permanentes rapportées à la SAU, bonus « moins de 10 ha de TA »). 4 points pour la base, 5 pour le niveau supérieur. Hiver ou printemps selon le semis avant ou après le 31/12.
  - **PP** : taux de non-labour du 1/9 au 31/8, au moins 80 % pour la base, 90 % pour le niveau supérieur. Les prairies sensibles ne comptent que si elles ne sont pas traitées. Le taux est **calculé à partir des interventions** (labour, semis, traitements) et non déclaré.
  - **CP** (vigne, vergers) : couverture de l'inter-rang, moyenne pondérée par la surface, au moins 75 % pour la base, 95 % pour le niveau supérieur. Elle vient de l'**inter-rang** du module vigne et des interventions d'enherbement.
  - Niveau de l'exploitation = minimum des niveaux des catégories. Une catégorie de moins de 5 % de la surface admissible est exonérée.
- **FR-TP4-2 Voie de la certification** : AB sur toute l'exploitation ; HVE pour le niveau supérieur ; CE2+ pour la base. Fourmy l'alimente avec ses modules AB et HVE (statut, dates), en tenant compte de l'exclusion du niveau AB quand la CAB ou la MAB couvre toute la surface.
- **FR-TP4-3 Voie des éléments favorables à la biodiversité** : surface équivalente IAE rapportée à la SAU, au moins 7 % pour la base, 10 % pour le niveau supérieur. Coefficients de la notice B p.4-7 :
  - jachère ×1, jachère mellifère ×1,5 ;
  - bordure 9 m²/m, haie 20 m²/m, alignement 10 m²/m, fossé 10 m²/m, mur 1 m²/m ;
  - arbre 30 m² ;
  - bosquet et mare ×1,5.

  Les longueurs ne comptent que le long des parcelles de l'exploitation, et une longueur mitoyenne est divisée par deux. **Bonus haies** : 20 €/ha si les haies font au moins 6 % de la SAU et 6 % des terres arables, avec le Label Haie. Le bonus ne se cumule pas avec la voie IAE.
- **FR-TP4-4 Comparaison des trois voies** : Fourmy dit quelles voies sont remplies et laquelle rapporte le plus. Une seule voie peut être cochée dans telepac.
- **FR-TP4-5 « Ce qu'il vous manque »** : pour la voie choisie, l'écart au niveau suivant et 2 ou 3 façons concrètes de le combler, chacune **appliquée au brouillon d'assolement** pour voir son effet sur les marges (temps 3 de l'assolement) et sur les autres contrôles (BCAE 7, HVE). C'est le point où Fourmy dépasse le marché : la proposition se teste sur le prévisionnel au lieu d'être un simple chiffre.
- **Critères d'acceptation** :
  - les deux exemples chiffrés de la notice (15 ha de TA, 5 points, niveau supérieur ; SAU de 38 ha, 4 points, base) donnent le même résultat ;
  - la ferme pilote obtient le niveau que lui a donné telepac en 2026.

### TP5. Estimation des aides

- **FR-TP5-1 Barèmes par campagne** : les montants unitaires (DPB, redistributif, niveaux de l'écorégime, aide complémentaire JA, aides couplées, CAB/MAB) sont des **paramètres annuels** avec leur source et leur date. **Les notices 2026 ne donnent pas ces montants**, sauf le bonus haies et les aides couplées végétales (indicatifs, par exemple légumineuses fourragères 148 €/ha, à graines 105 €/ha, blé dur 110 €/ha, maraîchage 1 580 €/ha). Les montants publiés par arrêté ou ceux de l'année passée sont affichés comme « estimation ».
- **FR-TP5-2 Calcul** :
  - DPB activés × valeur ;
  - redistributif sur les 52 premiers hectares, par associé actif en GAEC (part × surface, plafond de 52 ha) ;
  - écorégime au niveau de TP4 sur toute la surface admissible ;
  - aides couplées des cultures éligibles de l'assolement ;
  - JA, bio, MAEC, ICHN et aides animales saisis.
- **FR-TP5-3 Lien avec l'économie** : les aides couplées végétales vont dans la marge de leur culture (comme sur le marché), les aides découplées dans le résultat de la ferme. Les versements prévus (avance mi-octobre, solde en décembre) sont transmis à Lyvre pour la trésorerie.
- **Critère d'acceptation** : sur la ferme pilote, l'écart entre l'estimation 2026 et le relevé telepac 2026 est connu et expliqué ligne par ligne.

### TP6. Conditionnalité calculée

D'après les fiches BCAE 2026 (`notices-2026-aides-bcae.md` §5) :

| BCAE | Ce que Fourmy calcule | Ce qui reste déclaratif |
|---|---|---|
| 1 Prairies permanentes | Aucune région n'est activée en 2026 : alerte sur les prairies de compensation des Hauts-de-France (5 ans), retournement d'une prairie permanente détecté par les interventions | autorisation préfectorale |
| 4 Bandes tampons | Bande de 5 m (jusqu'à 10 m en zone vulnérable) autour des **cours d'eau BCAE** : surface sur la carte, alerte si une intervention phyto, de fertilisation ou de travail du sol la touche | — |
| 6 Couverture des sols | 6 semaines de couvert entre le 1/9 et le 30/11 en interculture longue hors zone vulnérable, jachère couverte du 31/5 au 31/8 : vérifiées sur les semis et destructions | — |
| 7 Rotation | ✅ existant | — |
| 8 Paysage | **Alerte calendaire** sur toute intervention de taille de haie ou d'arbre du 16/3 au 15/8 ; variation du linéaire de haies d'une campagne à l'autre | déplacement de haie autorisé |
| 9 Prairies sensibles | Ni labour ni conversion sur la couche des prairies sensibles ; dérogation des systèmes herbagers (au moins 75 % de prairies permanentes, plafonds de 25 % et de 40 ha) | — |

- **FR-TP6-1** : les exemptions sont appliquées : exploitation entièrement en AB exemptée pour les BCAE 1, 4 et 6, mais **pas** pour les BCAE 8 et 9 ; pas de contrôle sous 10 ha de SAU, mais l'obligation reste due.
- **FR-TP6-2** : chaque constat dit sa règle, sa source (fiche et page) et, quand elle existe, la grille de réduction applicable, comme les feux du contrôle phyto.
- **FR-TP6-3** : les contrôles de la campagne en cours se font **à la saisie de l'intervention** (taille de haie en période interdite, phyto sur une bande tampon), pas seulement dans l'écran PAC.

### TP7. Calendrier et rappels

- Dépôt le 15 mai, sans pénalité jusqu'au 18 mai, puis −1 % par jour ouvré, plus aucun paiement après le 9 juin ; modifications sans pénalité jusqu'au 20 septembre (conseillées avant le 15 juillet).
- Fenêtres de la culture principale (1/3 au 15/7) et de la culture secondaire (15/11 au 15/2).
- Ces dates sont des paramètres de campagne. Elles apparaissent dans le tableau de bord et en notification (et dans Aiffel par le MCP).

### TP8. Branchements

- **FR-TP8-1** : le registre phyto reçoit `numIlot`, `numParcelle` et `codeCommuneInsee` depuis TP1.
- **FR-TP8-2 MCP** :
  - outil `pac` : niveau d'écorégime, aides estimées, alertes ouvertes, échéances ;
  - le champ `declaree_pac` est renommé.
- **FR-TP8-3** : le code PAC d'une activité (`activities.cap_code`) devient modifiable.
- **FR-TP8-4 Effectifs animaux** à déclarer (hors bovins, présents 30 jours en incluant le 31 mars), avec les coefficients UGB, quand l'élevage existera dans Fourmy. D'ici là, saisie simple.

## 5. Exigences non fonctionnelles

- **Traçabilité** : chaque règle, seuil et montant porte sa source (notice, page, campagne). Comme pour la BCAE 7, les référentiels vivent dans `packages/certification-refs`, testés sur les exemples des notices.
- **Changement de campagne** : passer de 2026 à 2027 consiste à ajouter un référentiel, pas à modifier le code des contrôles.
- **Honnêteté** : toute estimation est signalée (« estimation, telepac calcule la valeur officielle ») ; Fourmy ne transmet rien à l'administration.
- **Géométrie** : calculs en projection légale, tolérances de telepac, aucune modification de contour sans action de l'utilisateur, sauf les deux corrections que telepac fait lui-même.
- **Performance** : les contrôles d'une ferme de 300 ha et 100 îlots tournent en moins de 2 s, pour être relancés à chaque modification.
- **Hors ligne** : le récapitulatif et les alertes se consultent hors ligne (service worker) ; l'export se fait en ligne.

## 6. Ordre proposé

| Étape | Lots | Pourquoi |
|---|---|---|
| 1 | TP1 + TP2 + TP3 | L'export contrôlé est un critère des grilles de choix du marché (import TelePAC, contrôle topologique, export .xml) et le point faible observé (§1.2). L'import existe déjà : la moitié du chemin est faite. À livrer avant l'ouverture de telepac (avril 2027). |
| 2 | TP4 | L'argument commercial (« ce qu'il vous manque, testé sur votre assolement ») ; il réutilise BCAE 7, HVE, AB et les interventions. |
| 3 | TP5 + TP7 | Le tableau de bord des aides, à parité avec le marché. |
| 4 | TP6 | La conditionnalité prouvée ; BCAE 4 et 9 dépendent de couches à trouver (Q4). |
| En continu | TP8 | Petites corrections indépendantes. |

## 7. Questions ouvertes

1. **Le dépôt d'un fichier dans telepac** : les notices 2026 ne parlent que de l'import par un **organisme de services** (alertes IP16 et IP16b), et le schéma XSD du fichier d'échange n'est pas sur la page publique. L'agriculteur peut-il importer lui-même un fichier dans son dossier ? Sinon, Fourmy sert-il de récapitulatif à recopier, ou Ekylibre devient-il organisme de services (délégation de télédéclaration) ? **C'est la question qui décide de la valeur de TP3** ; à vérifier avec un compte telepac ou auprès d'une DDT.
2. **Le schéma XSD officiel** : Fourmy a un dossier réel (ferme pilote), pas le XSD. Où se le procurer (espace telepac « import/export », éditeurs partenaires) ?
3. **Les montants unitaires** (DPB, écorégime, redistributif, JA) : prendre ceux de l'arrêté de la campagne quand il paraît, et ceux de l'année passée en attendant ?
4. **Les couches officielles** : cours d'eau BCAE 2026 (BCAE 4), prairies sensibles (BCAE 9), îlots de référence de l'année (TP2), RPG après 2024 (l'API Carto s'arrête en 2024). Lexicon ou Géoplateforme ?
5. **Le périmètre** : DOM exclus en v1 ? Les aides animales attendent-elles le module élevage ?
6. **La délégation** : un conseiller ou un centre de gestion qui prépare la PAC pour plusieurs fermes (le « lien avec le technicien » des grilles de choix) entre-t-il dans ce module ou dans le futur rôle de conseiller ?

## Annexes

- `notices-2026-declaration.md` : calendrier, objets déclarés, alertes graphiques (codes, numéros, seuils), constantes géométriques, cultures et précisions, éléments de biodiversité.
- `notices-2026-aides-bcae.md` : DPB, redistributif, JA, écorégime (les trois voies, barème, exemples), aides couplées, MAEC et AB, BCAE 1, 4, 6, 8, 9 et grilles de réduction, effectifs animaux.
- `rapport_pac.md` : BCAE 7.
