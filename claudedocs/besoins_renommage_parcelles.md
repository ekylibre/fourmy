# Renommer une parcelle, ses cultures et ses plantations — besoins

> Rédigé le 2026-12-16 (brainstorm). Issue #221, point 165 de
> `claudedocs/points_ouverts.md`, relevé le 08/12/2026 lors de la démonstration
> avec l'exploitant viticole pilote.
> **Statut : besoins validés le 2026-12-16 (toutes les questions tranchées,
> § 8).** Suite : conception (`/sc:design`), puis plan de lots
> (`/sc:workflow`).

## 1. Objectif

Donner un nom aux cultures (`productions`) et aux plantations de vigne
(`vine_plantings`), construit par défaut à partir de la parcelle selon une
convention de nommage réglable par filière, et permettre de renommer une
parcelle à l'écran en proposant de renommer en cascade ce qu'elle porte.
Exemples, avec les conventions par défaut :

| Filière | Élément | Nom |
|---|---|---|
| Vigne | Parcelle | Grande pièce |
| Vigne | Culture (activité Vigne) | Grande pièce - Vigne |
| Vigne | Plantation (Merlot, plantée en 2024) | Grande pièce - Vigne - Merlot 2024 |
| Vigne | Plantation (Cabernet, plantée en 2025) | Grande pièce - Vigne - Cabernet 2025 |
| Grandes cultures | Culture (activité Maïs, campagne 2025) | Bernessard - Maïs - 2025 |
| Grandes cultures | Deuxième culture de maïs la même campagne, semée le 15/06/2025 | Bernessard - Maïs - 2025 - 15/06/2025 |

Sans écraser un nom saisi à la main. Le nom ne porte pas de numéro d'ordre :
l'ordre des cultures est enregistré à part, d'après la date de semis ou de
plantation.

## 2. Situation actuelle (relevée dans le code le 16/12)

| Sujet | Constat |
|---|---|
| Nom de culture | Aucun. Chaque écran construit un libellé à l'affichage, le plus souvent le nom de l'activité (`ActivityBadge`, `certification-ab.ts`, `cap-prepare.ts`, `registers.ts`, outils MCP). |
| Nom de plantation | Aucun. `vine_planting_versions` porte le cépage, le porte-greffe, le produit (AOC), la date de plantation, pas de nom libre. |
| Lien culture → parcelle | Clé directe `productions.land_parcel_id` : une culture est sur une seule parcelle, pour une campagne. |
| Plusieurs cultures par parcelle | Oui, dans la même campagne : principale et dérobée (`attrs.cropPlan.role`, `attrs.secondary`), cultures successives (dates `started_on`, `stopped_on`). |
| Dates de semis et de plantation | `productions.started_on`, `productions.planted_on` ; `vine_planting_versions.planted_on`. |
| Vigne | Une culture par parcelle × activité × campagne, recopiée chaque campagne par `fourmy_ensure_vine_productions` ; une parcelle peut porter plusieurs plantations. |
| Renommer une parcelle à l'écran | Impossible (fiche support FY-10). L'API `PATCH /land-parcels/:id` exige aussi la géométrie et crée à chaque fois une nouvelle version de forme. |
| Historique des noms | Aucun : `land_parcels.name` est écrasé ; rien dans `audit_log`. |
| Imports | DAPLOS, Geofolia et TelePAC gardent un libellé source dans `productions.attrs.label`, jamais affiché. L'import Ekylibre ne reprend pas le nom des productions. Le CVI ne donne pas de nom aux plantations. |
| Effet d'un renommage sur les documents | Le nom de parcelle est lu à l'affichage : un renommage change déjà les registres passés réimprimés. |

## 3. Décisions prises (16/12)

| # | Décision |
|---|---|
| D1 | **Cultures et plantations** reçoivent un nom, avec la même règle de cascade. |
| D2 | **Cascade au choix de l'utilisateur** : la fenêtre de renommage liste ce qui est concerné, par campagne, et l'utilisateur coche ce qu'il renomme. |
| D3 | Le nom de culture est affiché sur la **fiche parcelle et l'assolement**, dans le **formulaire d'intervention**, dans les **registres et exports** et dans le **connecteur Claude (MCP)**. |
| D4 | Renommage depuis la **fiche parcelle**, la **liste ou la carte du parcellaire**, l'**assolement**, et **renommage d'une culture seule** (Q4). |
| D5 | **Noms hiérarchiques, sans numéro** : culture = parcelle + activité ; plantation = nom de la culture + cépage + année de plantation (Q3). L'**activité** suffit, pas besoin de l'espèce (Q9). |
| D6 | **Convention de nommage réglable par ferme et par filière** (grandes cultures, vigne), à partir de variables (Q11). |
| D7 | **Pas de recalcul automatique** : un nom est construit à la création, puis seulement quand l'utilisateur le demande (Q8). |
| D8 | **Ordre des cultures** enregistré à part, d'après la **date de semis ou de plantation** ; il n'entre pas dans le nom (Q2, Q8). |
| D9 | **Registres passés** : les noms actuels suffisent tant que l'application est en test (Q1). |
| D10 | **Doublons** : quand deux cultures auraient le même nom, la **date de semis** s'ajoute à la fin, par exemple « Bernessard - Maïs - 2025 - 15/06/2025 » (Q5). |
| D11 | **Changement de convention** : proposer d'appliquer le nouveau modèle aux noms par défaut existants, avec la fenêtre à cocher (Q10). |
| D12 | **Recherche** d'une parcelle par le nom d'une culture ou d'une plantation dès le premier lot (Q6). |
| D13 | **Imports** : nom par défaut ; le libellé source n'est pas repris comme nom (Q7). |

## 4. Exigences fonctionnelles

### 4.1 Nom des cultures et des plantations

- **F1** Chaque culture et chaque plantation a un nom.
- **F2** Nom par défaut, construit avec la convention de la ferme pour la
  filière de la culture (§ 4.6).
- **F3** Un nom est soit **par défaut** (construit avec la convention), soit
  **saisi à la main**. Un nom saisi à la main n'est jamais modifié par une
  cascade, sauf si l'utilisateur coche la ligne pour le forcer.
- **F4** Revenir au nom par défaut est possible : le nom est reconstruit
  avec la convention en vigueur, sur l'élément concerné seulement.
- **F5** Les cultures et plantations existantes reçoivent le nom par défaut
  à la mise en service, sans action de l'utilisateur.
- **F6** Une culture recopiée d'une campagne à l'autre (vigne, prairie
  pluriannuelle) garde son nom, y compris un nom saisi à la main.
- **F7** Un nom n'est jamais recalculé de lui-même (D7) : ni à l'ajout, au
  changement ou à la suppression d'une autre culture ou plantation, ni au
  changement d'activité, de cépage ou de date, ni au changement de
  convention (la proposition de D11 demande l'accord de l'utilisateur).
- **F8** Une partie manquante est omise avec son séparateur : une plantation
  sans date de plantation s'appelle « Grande pièce - Vigne - Merlot ».
- **F9** Doublons (D10) : si le nom construit est déjà porté par une autre
  culture de la même parcelle et de la même campagne, la date de semis
  (JJ/MM/AAAA) s'ajoute à la fin. Sans date de semis, le doublon est
  accepté et signalé à l'écran.
- **F10** Ordre (D8) : les cultures d'une parcelle et d'une campagne, et
  les plantations d'une culture, sont rangées par date de semis ou de
  plantation ; celles sans date viennent après. Cet ordre sert à
  l'affichage, jamais au nom.

### 4.2 Renommer une parcelle

- **F11** Renommer une parcelle ne change que son nom : pas de nouvelle
  version de forme, pas de saisie de la géométrie.
- **F12** Points d'entrée : en-tête de la fiche parcelle, liste du
  parcellaire, carte (action sur la parcelle sélectionnée), assolement.
- **F13** Si la parcelle porte des cultures ou des plantations, la fenêtre
  propose la cascade :
  - liste groupée par campagne (cultures, avec leurs plantations) ;
  - pour chaque ligne : nom actuel, nom proposé (convention appliquée au
    nouveau nom de parcelle), case à cocher ;
  - cochées par défaut : les noms par défaut de la campagne en cours et des
    suivantes, avec leurs plantations ;
  - décochées et signalées : les noms saisis à la main (cochables pour
    les forcer) ;
  - un « tout cocher / tout décocher » par campagne.
- **F14** Renommer une culture en cascade propose aussi ses plantations, dont
  le nom commence par celui de la culture.
- **F15** L'utilisateur peut renommer la parcelle sans aucune cascade.
- **F16** Le nom de parcelle ne peut pas être vide.
- **F17** Seul le rôle autorisé aujourd'hui à modifier le parcellaire
  (propriétaire de la ferme) peut renommer.

### 4.3 Renommer une culture ou une plantation seule

- **F18** Depuis la fiche parcelle (ligne de la culture de chaque campagne,
  ligne de la plantation) et depuis l'assolement (cultures de la campagne
  affichée) : renommer, ce qui en fait un nom saisi à la main (F3), ou
  revenir au nom par défaut (F4). Renommer une culture propose la cascade
  sur ses plantations (F14).

### 4.4 Affichage et recherche

- **F19** Fiche parcelle : nom de chaque culture par campagne, dans l'ordre
  de F10 ; nom de chaque plantation sous sa culture.
- **F20** Assolement : nom de la culture.
- **F21** Formulaire d'intervention : dans le choix des cibles, le nom de
  la culture en place à la date de l'intervention, à côté de la parcelle.
- **F22** Registres et exports : registre phyto (vue et édition
  réglementaire), cahier de fertilisation, certification AB. Le nom de
  la culture complète le nom de la parcelle sans le remplacer.
- **F23** Connecteur MCP : `parcelles`, `fiche_parcelle`, `assolement`,
  `registre_phyto`, et outils vigne pour les plantations.
- **F24** Recherche (D12) : partout où l'on cherche une parcelle (liste du
  parcellaire, choix des cibles d'une intervention, assolement), la saisie
  trouve aussi les parcelles dont une culture ou une plantation porte ce
  nom.

### 4.5 Imports et créations

- **F25** Une culture ou une plantation créée par import (DAPLOS, Geofolia,
  TelePAC, Ekylibre, CVI) reçoit le nom par défaut ; le libellé source reste
  dans `attrs.label` sans servir de nom (D13).
- **F26** Les opérations de l'assolement qui créent des parcelles (découpe,
  fusion, report) et la recopie des cultures de vigne d'une campagne à
  l'autre donnent le nom par défaut aux cultures nouvelles, sauf F6.

### 4.6 Convention de nommage

- **F27** Réglage de la ferme, **par filière** (D6) : grandes cultures et
  vigne. Chaque filière a un modèle pour les cultures ; la vigne a en plus
  un modèle pour les plantations. Un aperçu montre le résultat sur une
  parcelle de la ferme.
- **F28** La filière d'une culture est celle de son activité (famille
  `vine_farming` → vigne ; les autres → grandes cultures, § 8, note N-a).
- **F29** Variables disponibles :
  - culture : `{parcelle}`, `{activité}`, `{campagne}`, `{date de semis}` ;
  - plantation : `{culture}`, `{parcelle}`, `{activité}`, `{cépage}`,
    `{année de plantation}`, `{porte-greffe}`, `{produit}` (AOC/IGP).
- **F30** Modèles par défaut :
  - grandes cultures, culture : `{parcelle} - {activité} - {campagne}` ;
  - vigne, culture : `{parcelle} - {activité}` ;
  - vigne, plantation : `{culture} - {cépage} {année de plantation}`.
- **F31** Un modèle invalide (variable inconnue, résultat vide) est refusé
  à l'enregistrement, avec un message.
- **F32** Changer un modèle (D11) ouvre, après l'enregistrement, la fenêtre
  à cocher de F13 sur tous les noms par défaut de la filière : nom actuel,
  nom selon le nouveau modèle ; rien n'est coché d'office pour les
  campagnes passées.
- **F33** Seul le propriétaire de la ferme règle la convention.

## 5. Exigences non fonctionnelles

- **N1** Traçabilité : chaque renommage (parcelle, culture, plantation) et
  chaque changement de convention est noté dans `audit_log` : ancien nom,
  nouveau nom, auteur, date.
- **N2** Atomicité : le renommage de la parcelle et la cascade cochée
  réussissent ou échouent ensemble ; de même pour l'application d'une
  nouvelle convention.
- **N3** Documents déjà produits : un registre réimprimé affiche les noms
  actuels, comme aujourd'hui pour la parcelle (D9).
- **N4** Performances : la fenêtre de cascade s'affiche en moins d'une
  seconde pour une parcelle de 20 campagnes et 30 plantations ;
  l'application d'une convention à une ferme de 500 parcelles prend moins
  de 10 secondes.
- **N5** API ouverte : le renommage, les noms et la convention passent par
  l'API publique, avec les mêmes droits que l'écran.
- **N6** Documentation : fiche support FY-10 mise à jour (le renommage
  devient possible), nouvelle fiche sur le nom des cultures et la
  convention de nommage.

## 6. Récits utilisateur et critères d'acceptation

**R1. Renommer une parcelle de vigne**
Étant donné « Parcelle 12 » portant en 2026 une culture Vigne avec deux
plantations (Merlot 2024, Cabernet 2025), aux noms par défaut, quand je la
renomme « Grande pièce » depuis sa fiche en gardant la cascade proposée,
alors la parcelle s'appelle « Grande pièce », la culture « Grande pièce -
Vigne », les plantations « Grande pièce - Vigne - Merlot 2024 » et
« Grande pièce - Vigne - Cabernet 2025 », et aucune nouvelle version de
forme n'est créée.

**R2. Un nom saisi à la main n'est pas écrasé**
Étant donné une plantation renommée à la main « Vieilles vignes », quand je
renomme la parcelle, alors la ligne « Vieilles vignes » apparaît décochée
et signalée « nom saisi à la main » ; si je ne la coche pas, elle garde son
nom.

**R3. Choisir les campagnes**
Étant donné une parcelle avec des cultures de 2024 à 2027, quand je la
renomme, alors les campagnes en cours et suivantes sont cochées, les
précédentes non ; je peux cocher 2024 et 2025 pour les renommer aussi.

**R4. Deux cultures différentes la même campagne**
Étant donné « Les Ormes » portant en 2026 un blé semé le 15/10/2025 et une
dérobée de moutarde semée le 20/07/2026, alors leurs noms par défaut sont
« Les Ormes - Blé tendre - 2026 » et « Les Ormes - Moutarde - 2026 », et la
fiche les affiche dans cet ordre.

**R5. Deux cultures de la même activité la même campagne**
Étant donné « Bernessard » portant en 2025 un maïs déjà nommé « Bernessard -
Maïs - 2025 », quand j'ajoute un second maïs semé le 15/06/2025, alors il
s'appelle « Bernessard - Maïs - 2025 - 15/06/2025 ».

**R6. Pas de recalcul**
Étant donné « Grande pièce - Vigne - Merlot 2024 », quand j'ajoute une
plantation de Syrah sur la parcelle, alors le nom de la plantation de
Merlot ne change pas et la nouvelle s'appelle « Grande pièce - Vigne -
Syrah 2026 ».

**R7. Renommer sans cascade**
Quand je renomme une parcelle en décochant tout, alors seul le nom de la
parcelle change.

**R8. Renommer une culture seule, depuis l'assolement**
Quand je renomme la culture 2026 « Les Ormes - Blé tendre - 2026 » en
« Ormes bio » depuis l'assolement, alors son nom est saisi à la main ;
renommer ensuite la parcelle ne le propose pas coché.

**R9. Changer la convention**
Quand le propriétaire règle le modèle des cultures de grandes cultures sur
`{campagne} {parcelle} {activité}`, alors l'aperçu montre « 2026 Les Ormes
Blé tendre » ; à l'enregistrement, la fenêtre propose les noms par défaut
existants de grandes cultures avec leur nouveau nom ; ceux que je ne coche
pas gardent leur nom ; les cultures de vigne ne sont pas concernées.

**R10. Recherche**
Quand je tape « Merlot » dans la recherche du parcellaire, alors « Grande
pièce » apparaît, grâce à sa plantation « Grande pièce - Vigne - Merlot
2024 ».

**R11. Import**
Quand j'importe un fichier Geofolia dont la culture s'appelle « MAIS GRAIN
IRRIGUE », alors la culture créée s'appelle selon la convention
(« Bernessard - Maïs - 2025 ») et le libellé source reste consultable dans
les données d'import.

**R12. Affichage**
Étant donné une culture nommée « Grande pièce - Vigne », alors ce nom
apparaît sur la fiche parcelle, dans l'assolement, dans le choix des
cibles d'une intervention à une date où elle est en place, dans le
registre phyto et dans la réponse de l'outil MCP `fiche_parcelle`.

**R13. Traçabilité**
Après un renommage avec cascade, `audit_log` contient une ligne par nom
changé.

## 7. Hors périmètre

- Nom figé à la date de l'intervention dans les registres (D9) : à revoir
  à la sortie de la phase de test.
- Historique des noms affiché à l'écran (seul `audit_log` le garde).
- Renommage en masse de plusieurs parcelles (hors application d'une
  convention, F32).
- Filières autres que grandes cultures et vigne (maraîchage, arboriculture,
  élevage) : rattachées aux grandes cultures pour le moment.
- Application mobile (le web seulement, comme la doc support).

## 8. Questions tranchées (16/12)

| # | Question | Réponse |
|---|---|---|
| Q1 | Registres passés : nom figé à la date de l'intervention ? | Pas important pour le moment, l'application est en test → D9 |
| Q2 | Ordre des cultures | Date de semis ou de plantation → D8, F10 |
| Q3 | Forme du nom | Parcelle → culture (activité) → plantation (cépage, année) → D5 |
| Q4 | Renommer depuis l'assolement | Oui → D4, F18 |
| Q5 | Doublons | Ajouter la date de semis à la fin : « Bernessard - Maïs - 2025 - 15/06/2025 » → D10, F9 |
| Q6 | Recherche par nom de culture ou de plantation | Oui, dès le premier lot → D12, F24 |
| Q7 | Imports : nom par défaut ou libellé source | Nom par défaut → D13, F25 |
| Q8 | Recalcul | Nommer sans recalculer ; ordre enregistré à part ; convention réglable → D6, D7, D8 |
| Q9 | Activité ou espèce | L'activité suffit → D5 |
| Q10 | Appliquer une nouvelle convention à l'existant | Oui, avec la fenêtre à cocher → D11, F32 |
| Q11 | Variables, modèle par filière | Oui, par filière (grandes cultures, vigne) → D6, F27 à F30 |

**Notes de rédaction à confirmer en conception :**

- **N-a** La filière d'une culture se déduit de la famille de son activité
  (F28) ; les familles autres que la vigne suivent la convention des
  grandes cultures.
- **N-b** L'exemple de Q5 contient la campagne (« 2025 ») : elle est donc
  dans le modèle par défaut des grandes cultures (F30), et la date de semis
  ne s'ajoute qu'en cas de doublon (F9). Si la date doit figurer dans tous
  les noms de grandes cultures, il suffit d'ajouter `{date de semis}` au
  modèle par défaut.
