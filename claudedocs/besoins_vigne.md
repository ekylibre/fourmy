# Vigne et chai — expression des besoins

*Brainstorm du 05/12/2026, complété le même jour (Q1 à Q6). Étapes suivantes : `/sc:design` (conception), puis `/sc:workflow` (plan en lots).*

## 1. Contexte

Demande : développer la **partie Vigne** de Fourmy à partir des données d'une ferme pilote viticole :
- importer le **CVI** (avec le cadastre) et les **déclarations PAC** ;
- saisir les **interventions viticoles** jusqu'à la **récolte** ;
- poursuivre au **chai**.

L'assistant de premier démarrage s'adapte quand la ferme a une activité viticole. Le développement est testé sur les données réelles de la ferme pilote, **qui ne vont jamais dans le dépôt** (voir §5).

### 1.1 La ferme pilote

Exploitation viticole des Charentes, certifiée HVE niveau 3. La chaîne de Fabien :
1. parcelle et implantation (déclaration de plantation, FranceAgriMer) ;
2. travaux manuels, mécaniques et traitements ;
3. récolte (cahier d'entrée) ;
4. vinification (suivi, entrées et sorties, déclaration de récolte) ;
5. transformation (distillation) ;
6. stockage (entonnage en fûts ou cuves) ;
7. ventes.

Fichiers fournis :

| Fichier | Contenu |
|---|---|
| CVI, « Données foncier – fiche de compte » (CSV `;`, UTF-8, 23 colonnes) | 246 plantations sur 157 parcelles cadastrales, 5 communes, **87,81 ha** plantés |
| Dossier PAC 2025 (XML TelePAC) | 90 îlots, 100 parcelles : vigne `VRC` (89,56 ha), jachère `JAC`, `TRU`, `SNE` |
| Dossier PAC 2026 (XML TelePAC) | Mêmes îlots : `VRC` (88,61 ha), blé tendre d'hiver `BTH` (10,55 ha), `JAC`, `TRU` |

Ce que montrent les données :
- **Cépages** : Ugni blanc (233 plantations), Colombard (7), Montils (4), Merlot (2).
- **Produits** :
  - vin pour le Cognac Petite Champagne (209) ;
  - vin pour le Cognac ou les eaux-de-vie des Charentes (27) ;
  - vin sans indication géographique (6) ;
  - Charentais rouge (2) ;
  - Pineau des Charentes (2).
- **La plupart des plantations partent à la distillation.**
- **Plusieurs plantations par parcelle cadastrale** : 52 parcelles en portent 2 à 10 (cépages, années ou écartements différents).
- **Porte-greffe absent** sur 128 lignes sur 246 (vieilles vignes).
- **Année de plantation inconnue** sur 3 lignes : la campagne vaut `9999-9999` et la date de plantation est fictive.
- **Plantations de 1948 à 2026.**
- **Écartements** en cm : 110 × 300 le plus souvent, aussi 130 × 300, 125 × 250, etc.
- **CVI et PAC concordent** à 0,9 % près (87,81 contre 88,61 ha), sur les mêmes communes.
- **Ferme mixte** : du blé en 2026. Grandes cultures et vigne doivent coexister.

### 1.2 Le format CVI de 2026 n'est pas celui d'Ekylibre

Ekylibre lisait un CSV ressaisi à la main depuis le PDF du CVI : `CVI_ID`, `Feuille`, `Reference_Parcelle`, `Superficie_ha/_ar/_ca`, `Etat`, `Mode_Faire_Valoir`… Le fichier de 2026 vient du portail des Douanes. Il est différent :

| Colonne 2026 | Exemple | Remarque |
|---|---|---|
| Numéro d'exploitation | (CVI, 10 caractères) | Rapproché du CVI de la fiche « Ma ferme » |
| Raison sociale, SIRET | | Contrôle d'identité de la ferme |
| Référence cadastrale de la parcelle | `170999    A0123`, `170999   ZB0045` | INSEE sur 6 caractères, puis section sur 1 ou 2 lettres et numéro sur 4 chiffres, avec des espaces de remplissage |
| Contenance cadastrale | `0,4545` (ha, virgule) | Surface de la parcelle cadastrale entière |
| Code INSEE, commune, lieu-dit | `17999`, (commune), (lieu-dit) | INSEE déjà sur 5 caractères dans cette colonne |
| Numéro d'ordre de la plantation | `00001`, `00002` | Identifie la plantation dans la parcelle |
| Superficie de la plantation | `0,2476` (ha) | |
| Date de plantation ou surgreffage, campagne de plantation | `15/05/2007`, `2006-2007` | `9999-9999` = inconnue |
| Code et libellé du cépage, couleur | `1631`, `UGNI BLANC B`, `Blanc` | Code des Douanes |
| Code et libellé du porte-greffe | `9982`, `RESSEGUIER SÉLECTION BIROLLEAU 1` | Souvent vide |
| Code et libellé du produit | `1B608E`, « Vin destiné à l'élaboration de Cognac… » | Code produit des Douanes : pas besoin de rapprochement flou |
| Écarts entre pieds et entre rangs | `110`, `300` (cm) | |
| Motif d'encépagement | « Replantation anticipée », « Surgreffage »… | Historique de l'autorisation |
| Service gestionnaire | « Service de viticulture de Cognac » | |

Les colonnes `Etat` (plantée ou arrachée) et `Mode_Faire_Valoir` ont disparu : le fichier ne liste que les plantations en place.

### 1.3 Dans Fourmy aujourd'hui

Un socle existe, mais il n'est alimenté que par la migration Ekylibre.

| Domaine | Existe | Manque |
|---|---|---|
| Familles d'activité | `vine_farming` (Viticulture), `wine_making` (Vinification) ; nature de production `vine` | L'import TelePAC force la famille `plant_farming` : **une vigne importée devient une grande culture** (`import-reconcile.ts`) |
| Parcelle | `land_parcel_versions.viti` (jsonb : cépage, porte-greffe, écartements, densité, date de plantation), dans des versions datées avec filiation | Pas d'entité **plantation** : un seul jeu d'attributs par parcelle ; aucun écran ne les saisit ni ne les montre |
| Cadastre | `parcel_references` de kind `cadastre`, recherche IGN **par géométrie** | Pas de recherche par référence (INSEE, section, numéro) |
| Import TelePAC | Îlots, parcelles, codes culture, surfaces, SNA, ZDH | Ne lit pas `precision` (VRC 001 ou 003), `inter-rang` ni la densité |
| Interventions vigne | 26 procédures `vine_*` au catalogue (taille, relevage, rognage, traitements, vendange manuelle et mécanique…) | Hors catalogue mais libellées : effeuillage, éclaircissage, prétaille, entretien du palissage, antigel, marcottage, arrachage de pieds, désherbage chimique, fertilisation foliaire, irrigation… |
| Stades | BBCH vigne du référentiel officiel (`SP_27001_*`), champ `bbch` de l'intervention | Modèle de croissance en degrés-jours depuis le semis, inadapté à la vigne |
| Chai | Cuves datées (`containers`), lots avec filiation (`lot_lineage`), mouvements de stock, page Cuverie en lecture, cuves dans le plan 3D, cuve comme destination d'une récolte | **Pas d'API pour créer une cuve.** Procédures de chai (pressurage, transfert, assemblage, sulfitage, mise en bouteille) **seulement libellées**. `lot_lineage` jamais écrit. Volume additionné sans tenir compte de l'unité (kg compté comme litres) |
| Unités | l, hl, kg, t | Pas de % vol, ni d'hl d'alcool pur, ni de densité de moût |
| Lexique | Rien pour la vigne | Lexicon publie : `vine_varieties` (FranceAgriMer, réservé aux adhérents), `quality_and_origin_signs` (INAO), `phenological_stages`, `cadastre` |
| Assistant de premier démarrage | Étapes farm, files, preview, matching, settings, import, done ; activités tirées des fichiers | Aucune voie viticole |
| Exigences v1 | FR-VITI-1 à 4 (cuverie, soutirages, assemblages, déclaration de récolte, registre de cave, DRM) dans `docs/requirements.md` | Non réalisées |

### 1.4 Ce qu'Ekylibre a appris (Ekyviti)

Les acquis repris :
- **Normalisation des données** :
  - code INSEE sur 6 caractères : on retire le 3ᵉ caractère, `170999` devient `17999` ;
  - zéros de tête du numéro de parcelle ;
  - `9999` = année inconnue.
- **Regroupement** des plantations voisines et homogènes en parcelles : appellation, cépage, écartements.
- **Calculs** :
  - densité = 10 000 / (inter-rang × inter-pied, en m) ;
  - pieds théoriques = densité × surface.
- **Deux surfaces conservées** : déclarée (CVI) et calculée (géométrie).
- **Réception de vendange** :
  - ticket, quantité en kg ou hl, parcelles d'origine avec leur part, cuves de destination, pressoir ;
  - TAV probable obligatoire, analyses facultatives.
- **Une liste complète de procédures viticoles** (v6), validée par des viticulteurs pilotes.

Les erreurs à ne pas refaire :
- **« Une culture = un cépage + une année »** éclatait le parcellaire. Il fallait des groupements pour saisir une intervention et un script de renommage pour s'y retrouver. → Dans Fourmy, des plantations **sous** la parcelle (décision V2).
- **Les sous-parcelles reprenaient la forme de toute la parcelle cadastrale** (polygones superposés). → Une plantation n'a pas de forme propre, mais une surface déclarée (V3).
- **La répartition d'une réception au prorata des surfaces** ne reflétait pas les rendements réels. → Répartition modifiable (§4.6).
- **Le rapprochement flou des appellations** (similarité ≥ 0,5) donnait de faux positifs. → Le code produit des Douanes suffit.
- **Rien n'avait été fait au-delà de la réception** : pas de comparaison avec TelePAC, de stades, de ZNT viticoles, de fiche de vinification, de registre de cave ni de déclarations.

## 2. Objectifs

1. **Démarrer une ferme viticole en quelques minutes** : déposer le CVI et la PAC suffit pour obtenir le parcellaire viticole, les plantations, les activités et les productions de la campagne.
2. **Saisir toute l'année au vignoble**, de la taille à la vendange, sur des parcelles telles que le vigneron les travaille, avec la traçabilité jusqu'à la plantation (cépage, âge).
3. **Suivre la vendange jusqu'au chai** : chaque cuve sait de quelles parcelles et de quels cépages vient son contenu.
4. **Suivre le chai jusqu'à l'eau-de-vie** : vinification, soutirages et assemblages, analyses, distillation, entonnage et vieillissement en fûts, avec les volumes en hl et en hl d'alcool pur.
5. **Préparer les obligations** (déclaration de récolte, registre de cave) sans les produire dans cette tranche (§7).

## 3. Décisions (05/12/2026)

| # | Décision |
|---|---|
| V1 | **Périmètre du chai** : réception de vendange, pressurage, vinification, soutirages et assemblages, analyses, **distillation et entonnage en fûts**. Les ventes restent dans **Lyvre**. |
| V2 | **Plantations sous la parcelle** : la **parcelle viticole** est l'unité de travail (cible des interventions, forme sur la carte). Elle contient une ou plusieurs **plantations**, l'unité du CVI : cépage, porte-greffe, date, écartements, surface, produit, références cadastrales. Une plantation est datée (plantée, surgreffée, arrachée). |
| V3 | **Géométrie : PAC et cadastre** : la forme de la parcelle viticole vient de la parcelle PAC `VRC`. Les parcelles cadastrales du CVI sont retrouvées par leur référence (IGN) et rattachées comme références. Les écarts de surface CVI–PAC–cadastre sont signalés, jamais corrigés en silence. |
| V4 | **Assistant de premier démarrage : détection par les fichiers** : un CVI déposé, ou une PAC qui contient de la vigne, ouvre l'étape « Vigne ». Une ferme sans vigne ne voit aucune question de plus. |
| V5 | **Données de la ferme pilote** : rangées hors du dépôt (voir §5). Les tests automatisés s'appuient sur des données synthétiques ou anonymisées. |
| V6 | **Distillation à la propriété** (réponse à Q1) : la ferme distille elle-même, avec ses alambics. La livraison de vin ou d'eau-de-vie à un tiers reste possible, mais secondaire. |
| V7 | **Compte d'âge suivi** (réponse partielle à Q2) : chaque lot d'eau-de-vie porte son compte d'âge. Le nombre de fûts et leur identification ne sont pas encore connus : Fourmy doit gérer des fûts identifiés un par un et les créer en série. |
| V9 | **Règles d'appellation : avertir, jamais bloquer** (réponse à Q3) : les règles du cahier des charges Cognac (§4.11) produisent des avertissements à la saisie et dans un tableau de conformité. Elles ne bloquent pas l'enregistrement. |
| V10 | **Campagne viticole N = 1ᵉʳ novembre N-1 → 31 octobre N** (réponse à Q4). La vendange de septembre-octobre N est dans la campagne N. Le **millésime** (année de la vendange) est un attribut du lot, distinct de la campagne : la distillation de novembre N à mars N+1 tombe dans la campagne N+1 mais porte sur le millésime N. |
| V11 | **Entrée en production selon l'appellation** (réponse à Q5) : la règle vient du cahier des charges du produit. Pour le Cognac, une jeune vigne entre en production la **2ᵉ année qui suit l'année de plantation**, si elle est plantée avant le 31 juillet ; plantée après, elle compte l'année suivante. Pour un produit sans règle connue, le délai est réglable par la ferme. |
| V8 | **Réception au poids et au volume** (réponse à Q6) : un ticket peut porter le poids, le volume ou les deux. La valeur absente est calculée par un taux paramétrable et marquée « estimée ». |

## 4. Besoins fonctionnels

### 4.1 Import du CVI

- **R-CVI-1. Reconnaître le fichier.** Le CSV « fiche de compte » du portail des Douanes est reconnu à ses en-têtes. L'ancien format d'Ekylibre n'est pas à prendre en charge, sauf avis contraire (Q8).
- **R-CVI-2. Contrôler l'identité.** Le numéro d'exploitation est comparé au CVI de « Ma ferme », le SIRET à celui de la ferme :
  - champ vide dans « Ma ferme » : on propose de le remplir ;
  - valeurs différentes : on avertit sans bloquer.
- **R-CVI-3. Lire chaque ligne comme une plantation.** Une ligne donne :
  - la référence cadastrale normalisée : INSEE sur 5 caractères, préfixe, section, numéro ;
  - le lieu-dit, le numéro d'ordre et la surface (ha) ;
  - la date et la campagne de plantation (`9999` devient « inconnue ») ;
  - le cépage (code et libellé), le porte-greffe (facultatif), le produit (code et libellé) ;
  - les écartements (cm) et le motif d'encépagement.
  - Les surfaces et les contenances s'écrivent avec une virgule décimale.
- **R-CVI-4. Retrouver les parcelles cadastrales.** Chaque référence est cherchée auprès de l'IGN (forme et contenance). Une référence introuvable (parcelle divisée ou renumérotée) est signalée : l'utilisateur peut la corriger, et la correction vaut pour toutes les plantations de cette référence.
- **R-CVI-5. Contrôler la cohérence** :
  - total des plantations d'une parcelle cadastrale ≤ sa contenance ;
  - écartements plausibles ;
  - date antérieure à la campagne ;
  - cépage et produit cohérents par leur couleur.
  - Une anomalie avertit sans bloquer.
- **R-CVI-6. Réimporter.** Un CVI plus récent met à jour les plantations sans dupliquer : la clé est la référence cadastrale et le numéro d'ordre. Une plantation qui disparaît du CVI est proposée comme **arrachée** à une date à confirmer. Une nouvelle plantation est ajoutée. Les écarts sont montrés avant d'appliquer.
- **R-CVI-7. Aperçu avant application**, comme pour les autres imports : plantations, parcelles cadastrales trouvées ou non, surfaces, anomalies.

### 4.2 Import PAC pour la vigne

- **R-PAC-1.** Un code culture viticole (`VRC` et les autres codes vigne de la nomenclature PAC) donne une production de famille `vine_farming` et de nature `vine`. Il ne retombe plus en grande culture.
- **R-PAC-2.** La `precision` du code culture est lue et conservée : pour `VRC`, `001` et `003` indiquent la destination du raisin (à vérifier dans la nomenclature, Q7). L'`inter-rang` est conservé aussi.
- **R-PAC-3.** Les autres cultures de la même PAC (blé, jachères) s'importent comme aujourd'hui. Une ferme mixte a ses activités viticoles et ses grandes cultures.
- **R-PAC-4.** Une campagne PAC de vigne reconduit la parcelle viticole et sa production sans recréer de parcelle : la vigne est pérenne.

### 4.3 Rapprochement CVI × PAC × cadastre (parcelles viticoles)

- **R-RAP-1.** Chaque plantation est rattachée à la parcelle PAC `VRC` qui recouvre sa parcelle cadastrale (recouvrement géométrique). Les cas sont présentés :
  - rattachée sans ambiguïté ;
  - ambiguë (cadastrale à cheval sur plusieurs parcelles PAC) : choix proposé, à confirmer ;
  - orpheline (aucune parcelle PAC : vigne non déclarée, jeune plantation, erreur) : une parcelle est créée sur la forme cadastrale, ou la plantation est rattachée à la main.
- **R-RAP-2.** Une parcelle PAC `VRC` sans plantation CVI est signalée.
- **R-RAP-3.** Par parcelle viticole, on montre trois surfaces avec leur écart : PAC (surface encépagée), somme des plantations CVI, cadastre (contenances).
- **R-RAP-4.** L'utilisateur peut **regrouper ou séparer** des parcelles viticoles (découpe, fusion, filiation existantes) et **déplacer** une plantation d'une parcelle à une autre.
- **R-RAP-5.** Le nom proposé d'une parcelle viticole vient du lieu-dit. Quand le lieu-dit se répète, on ajoute le cépage dominant ou un numéro. Le nom se modifie.

### 4.4 Parcelle viticole et plantations

- **R-PLT-1. La fiche d'une parcelle viticole** montre :
  - la surface et les plantations (cépage, porte-greffe, année, âge, écartements, densité, surface, produit, références cadastrales) ;
  - le **cépage dominant** et l'âge moyen pondéré par la surface ;
  - le nombre de pieds théorique (densité × surface).
- **R-PLT-2. La carte** colore les parcelles viticoles par cépage, par âge ou par produit (appellation ou destination).
- **R-PLT-3. Vie d'une plantation** :
  - plantation (nouvelle ou replantation) ;
  - surgreffage : changement de cépage à une date, avec l'historique gardé ;
  - complantation : pieds remplacés ;
  - arrachage, total ou partiel en surface.
  - Chacun de ces événements vient d'une intervention ou d'un réimport du CVI.
- **R-PLT-4. Jeunes vignes** (V11) :
  - chaque plantation porte sa **première campagne de production**, calculée par la règle de son produit : pour le Cognac, l'année de plantation + 2 si la plantation est faite avant le 31 juillet, + 3 sinon ;
  - avant cette campagne, la plantation est **non productive**. Elle est exclue de la surface en production, du rendement et du calcul du rendement maximal ;
  - la fiche de la parcelle sépare la surface en production de la surface de jeunes vignes ;
  - la date de plantation peut être corrigée ; une date inconnue (`9999`) est traitée comme une vigne en production, avec un avertissement ;
  - dans les données pilotes, 1,97 ha de jeunes vignes Cognac ne sont pas en production en 2026 : 1,27 ha entrent en 2027 et 0,70 ha en 2028.
- **R-PLT-5. Campagne viticole** (V10) : du 1ᵉʳ novembre N-1 au 31 octobre N. Une seule production par parcelle viticole et par campagne, reconduite d'année en année. La taille d'hiver (décembre à mars) appartient donc à la campagne de la vendange qui suit.
  - Les grandes cultures d'une ferme mixte gardent leurs propres bornes de campagne.
  - Le **millésime** est porté par les lots (vendange, vin, eau-de-vie), indépendamment de la campagne.

### 4.5 Interventions au vignoble

- **R-INT-1. Catalogue.** Compléter le catalogue avec les procédures de la liste viticole v6 qui manquent, réparties dans ses 8 familles :
  - entretien du vignoble ;
  - fertilisation ;
  - protection ;
  - entretien du sol ;
  - vendanges ;
  - implantation ;
  - irrigation ;
  - palissage.
  - Procédures à ajouter : prétaille, effeuillage, éclaircissage, retrait des pieds morts, marcottage, fertilisation foliaire, capsules de biocontrôle et confusion sexuelle, protection antigel, manchons et filets, décompactage, désherbage chimique, terrassement, surgreffage, irrigation et fertirrigation, entretien, tension et destruction du palissage.
  - On garde les **6 formes** existantes (travail, traitement, fertilisation, semis, récolte, entretien). Aucun nouveau formulaire par procédure.
- **R-INT-2. Options métier** (actions) dans la saisie :
  - taille : Guyot simple ou double, cordon, gobelet, formation, finition ;
  - relevage : 1ᵉʳ, 2ᵉ, finition ;
  - épamprage : pied, tête, dédoublage ;
  - rognage : écimage, rognage, tressage ;
  - inter-rang : tous les rangs ou un rang sur deux.
- **R-INT-3. Cibles.** Une intervention vise une ou plusieurs parcelles viticoles, en entier ou en partie (surface travaillée). Elle peut viser **certaines plantations** d'une parcelle (complantation d'une plantation, vendange d'un cépage).
- **R-INT-4. Traitements.** Le contrôle réglementaire existant s'applique avec la culture vigne :
  - usages E-Phy, doses, ZNT, délais avant récolte, IFT vigne (références HVE), cuivre (AB) ;
  - stade BBCH vigne proposé à la saisie.
- **R-INT-5. Vendange** (manuelle ou mécanique) :
  - quantité en **kg ou hl**, par parcelle et, si besoin, par plantation ou cépage ;
  - destination : un **ticket de réception** au chai (§4.6), ou une sortie directe (vente de raisin, coopérative).
- **R-INT-6. Observations au vignoble** : stade phénologique observé (BBCH, Baggiolini), comptage des pieds manquants ou morts, contrôles de maturité (poids des baies, sucre, TAV probable, acidité totale, pH, acide malique).
- **R-INT-7.** Les itinéraires techniques, le temps de travaux et l'assolement traitent la vigne comme une culture **pérenne** : pas de dates de semis, une reconduction annuelle.

### 4.6 Réception de vendange

- **R-REC-1. Ticket de réception** : numéro, date et heure, poids (kg) **et/ou** volume (hl) (V8), vendange manuelle ou mécanique, transport (benne, durée), quai, observations.
- **R-REC-2. Origine.** Les parcelles viticoles, et si besoin les plantations ou cépages d'origine, avec leur part. La répartition est proposée au prorata des surfaces, **modifiable**, et la somme doit valoir le total.
- **R-REC-3. Destination.** Une ou plusieurs cuves, avec la quantité dans chacune (hl), et le pressoir (programme, heure de début) quand il y en a un.
- **R-REC-4. Analyse** : TAV probable **obligatoire**. Facultatifs : pH, acidité totale, acide malique, azote assimilable, état sanitaire, température, dégustation, bulletin PDF joint.
- **R-REC-5. Poids et volume** (V8) :
  - les deux sont mesurés : les deux sont enregistrés, et le taux réel (kg/hl) est calculé et montré ;
  - un seul est mesuré : l'autre est calculé par le taux de la ferme et marqué **« estimé »** ;
  - le taux est paramétrable par la ferme, et si besoin par cépage ou par mode de vendange ; 130 kg/hl par défaut, à ajuster ;
  - le taux utilisé est enregistré sur le ticket ; changer le taux plus tard ne modifie pas les tickets passés ;
  - le récapitulatif de vendange (R-REC-7) distingue les valeurs mesurées des valeurs estimées.
- **R-REC-6. Traçabilité.** Le lot créé dans la cuve hérite des origines du ticket (parcelles, plantations, cépages, millésime, produit). Un assemblage de cuves fait suivre ces origines au prorata.
- **R-REC-7. Récapitulatif de vendange** par parcelle, cépage, produit et cru :
  - quantités, rendement (hl/ha et kg/ha) sur la **surface en production** (R-PLT-4), TAV moyen pondéré ;
  - pour le Cognac, volume ramené à 10 % vol et hl d'alcool pur, comparés au rendement annuel maximal (CG-8) ;
  - c'est la base de la future déclaration de récolte et de la déclaration de revendication.

### 4.7 Chai : vinification

- **R-CHAI-1. Gérer les contenants.** Créer, modifier et réformer des cuves et des fûts :
  - nom, type (cuve inox, béton, fibre, fût, foudre), capacité, emplacement (bâtiment), matériau ;
  - pour un fût : origine du bois, chauffe, année ; un fût neuf ou roux change le vieillissement.
  - Aujourd'hui, seule la migration crée des cuves.
- **R-CHAI-2. Opérations de chai.** Ce sont des interventions dont la cible est une cuve ou un lot :

| Opération | Entrée → sortie | Points métier |
|---|---|---|
| Encuvage | Ticket → cuve | §4.6 |
| Pressurage | Raisin ou vendange → jus de goutte et de presse, marc | Rendement de presse ; marc vers une destination (distillerie, épandage) |
| Débourbage, levurage, fermentation | Moût → vin | Intrants œnologiques (g/hl, n° de lot) ; suivi densité et température |
| Soutirage partiel ou total | Cuve → cuve | Volume, pertes ; lies vers distillation ou destruction |
| Assemblage | N cuves → 1 cuve | Composition par lots d'origine |
| Ajout d'intrants (levures, enzymes, sulfites…) | Cuve | Dose, n° de lot ; **règles propres au vin destiné au Cognac** (§4.11) |
| Analyse du vin | Cuve | TAV, acidité totale et volatile, SO₂ libre et total, pH, sucres, acide malique |
| Perte ou ajustement d'inventaire | Cuve | Motif, tracé dans l'audit |

- **R-CHAI-3. Suivi de fermentation.** Des relevés quotidiens par cuve (densité, température) sont montrés en courbe.
- **R-CHAI-4. Unités.** Les volumes en l ou hl ne se mélangent jamais aux masses. La vendange en kg devient des hl par le taux du ticket ou par le pressurage. On corrige le calcul actuel, qui additionne les quantités sans tenir compte de l'unité.
- **R-CHAI-5. Cuverie** (page existante) : on passe de la lecture à la saisie. Les opérations se lancent depuis une cuve, et la composition (millésime, cépages, parcelles) est visible à toute date.

### 4.8 Chai : distillation et eaux-de-vie

- **R-DIS-1. Distillation.** Une opération transforme du vin, et éventuellement des lies, en eau-de-vie. Elle est suivie par alambic et par chauffe :
  - **première chauffe** : vin → brouillis (avec têtes et queues) ;
  - **bonne chauffe** : brouillis → cœur (eau-de-vie), avec têtes, secondes et queues, recyclées ou non.
  - Volumes en hl, TAV en % vol, **hl d'alcool pur** à chaque étape.
  - La distillation se fait **à la propriété** (V6). Chaque alambic est un matériel de la ferme : nom, capacité de la chaudière (hl), numéro.
  - Une chauffe : date et heure de début et de fin, alambic, cuve ou lot d'entrée, volumes et TAV de chaque fraction, destination de chaque fraction (cuve, fût, recyclage dans une chauffe suivante).
  - Les fractions recyclées (têtes, secondes) gardent leur lien avec la chauffe d'origine, pour suivre l'alcool pur d'une chauffe à l'autre.
  - Bilan de campagne de distillation : vin distillé (hl, hl AP), eau-de-vie produite (hl AP), rendement.
- **R-DIS-2. Sortie vers un tiers** (cas secondaire, V6) : du vin ou de l'eau-de-vie qui part chez un négociant ou un bouilleur est une sortie de cuve ou de fût (volume, TAV, hl AP). La vente reste dans Lyvre.
- **R-DIS-3. Entonnage et vieillissement** :
  - remplissage des fûts depuis une cuve d'eau-de-vie ;
  - transferts entre fûts, réduction (ajout d'eau), assemblage ;
  - pertes par évaporation (« part des anges ») constatées à l'inventaire.
  - Chaque fût connaît son contenu en hl et en hl AP, son millésime et son **compte d'âge** (V7).
  - Fûts **identifiés un par un**, avec une **création en série** (« Fût 001 » à « Fût 120 », même capacité et même bois). Fourmy doit rester fluide avec plusieurs centaines de fûts.
  - **Compte d'âge** :
    - il se calcule à partir de la date de distillation, selon la règle du Cognac : compte 00 jusqu'au 31 mars qui suit la vendange, puis un compte de plus chaque 1ᵉʳ avril ;
    - un assemblage prend le compte le plus jeune de ses composants ;
    - la règle exacte est à vérifier (Q2).
- **R-DIS-4. Stocks en alcool pur.** Le stock d'eau-de-vie de la ferme se lit en hl AP par compte d'âge, par contenant et par emplacement, à toute date.
- **R-DIS-5. Pineau des Charentes** (2 plantations) : mutage du moût par de l'eau-de-vie, en assemblage de lots. Sa priorité est à confirmer (Q9).

### 4.9 Assistant de premier démarrage

- **R-ONB-1. Détection.** Un fichier CVI déposé, ou une PAC avec des codes vigne, ajoute à l'assistant une étape **« Vigne »** entre le rapprochement et les réglages.
- **R-ONB-2. L'étape « Vigne »** :
  - rapprochement CVI × PAC × cadastre (§4.3), parcelle par parcelle sur la carte, avec les trois listes : rattachées, ambiguës, orphelines ;
  - regroupement et noms des parcelles ;
  - activités proposées : par destination du produit (Cognac, Pineau, vin…) ou une seule activité « Viticulture » (Q10) ;
  - production de la campagne en cours.
- **R-ONB-3. Chai** (facultatif) : déclarer ses bâtiments, cuves, fûts (création en série) et alambics, en saisie rapide ou par import d'un tableau. On peut passer cette étape et la faire plus tard.
- **R-ONB-4.** Les **fermes mixtes** passent par les deux voies : grandes cultures (DAPLOS, Geofolia, PAC) et vigne. L'ordre des imports garantit qu'une parcelle de vigne n'est pas d'abord créée comme grande culture.

### 4.10 Référentiels

- **R-REF-1. Cépages et porte-greffes.** Leurs codes Douanes et libellés, tels qu'ils viennent du CVI. Le jeu `vine_varieties` de Lexicon (FranceAgriMer, réservé aux adhérents) les enrichit quand la clé est disponible : couleur, aptitudes, précocité.
- **R-REF-2. Produits et appellations.** Le code produit des Douanes est gardé tel quel. Le lien avec le jeu INAO `quality_and_origin_signs` de Lexicon est fait si le code s'y retrouve.
- **R-REF-3. Stades phénologiques de la vigne.** BBCH (déjà présent), Baggiolini et Eichhorn-Lorenz, avec une photo de référence (Lexicon `phenological_stages`).

### 4.11 Règles du cahier des charges Cognac (avertissements)

Source : cahier des charges de l'AOC « Cognac », « Eau-de-vie de Cognac » ou « Eau-de-vie des Charentes », homologué par l'arrêté du 10 octobre 2022 (JORF du 16 octobre 2022, NOR AGRT2226500A).

Ces règles s'appliquent aux plantations dont le produit est destiné au Cognac. D'après V9, chacune **avertit**, sans bloquer, là où elle se constate. Elles sont décrites comme des données (seuils datés, source citée), pour qu'on puisse en ajouter d'autres (Pineau, autres appellations) sans changer le code.

| # | Règle | Où l'avertissement apparaît |
|---|---|---|
| CG-1 | Cépages : colombard, folle blanche, montils, sémillon, ugni blanc ; folignan limité à 10 % de l'encépagement | Import CVI, fiche de la parcelle |
| CG-2 | Densité d'au moins 2 200 pieds/ha ; écartement entre rangs d'au plus 3,50 m | Import CVI, plantation |
| CG-3 | Taille obligatoire chaque année | Tableau de conformité : parcelle sans taille dans la campagne |
| CG-4 | Au plus 80 000 yeux francs par hectare | Taille, si la charge en bourgeons est saisie |
| CG-5 | Entrée en production des jeunes vignes (V11) | Vendange d'une plantation non productive |
| CG-6 | Pieds morts ou manquants : au plus 20 % (densité ≤ 2 500), 25 % (2 500 à 2 900), 35 % (> 2 900) | Comptage des pieds (R-INT-6) |
| CG-7 | Désherbage chimique total interdit ; inter-rangs entretenus mécaniquement ou physiquement ; pas de désherbage chimique des tournières | Traitement herbicide, désherbage chimique |
| CG-8 | Rendement annuel maximal en hl de vin par ha à 10 % vol, fixé chaque année (butoir 160 hl/ha) et calculé par cru | Récapitulatif de vendange (R-REC-7) |
| CG-9 | Pas de pompe centrifuge à palettes pour transférer la vendange ; pas de presse continue | Réception, pressurage (selon le type du matériel) |
| CG-10 | Aucun enrichissement ; pas d'anhydride sulfureux pendant les fermentations | Ajout d'intrants en cuve |
| CG-11 | Vin à distiller : TAV de 7 à 12 % vol ; acidité volatile ≤ 12,25 meq/l | Distillation (dernière analyse de la cuve) |
| CG-12 | Distillation terminée au plus tard le 31 mars qui suit la vendange | Chauffe datée après le 31 mars du millésime + 1 |
| CG-13 | Alambic charentais : chaudière ≤ 30 hl, charge ≤ 25 hl par chauffe (tolérance 5 %) ; jusqu'à 140 hl et 120 hl de charge si la chaudière ne sert qu'à la première chauffe | Fiche de l'alambic, chauffe |
| CG-14 | Eau-de-vie ≤ 73,7 % vol à 20 °C à la fin de la double distillation ; Esprit de Cognac de 80 à 85 % | Bonne chauffe |
| CG-15 | Changement de cru : têtes et secondes réincorporées dans un autre cru limitées à 8 % de la charge | Chauffe qui recycle des fractions d'un autre cru |
| CG-16 | Vieillissement en chêne, sans interruption, commencé au plus tard un mois après la fin de la campagne de distillation ; la réserve climatique individuelle ne vieillit pas | Entonnage, contenant d'eau-de-vie qui n'est pas en chêne |

Échéances à rappeler, sans produire les déclarations (§7) :
- déclaration d'affectation des parcelles, avant le 1ᵉʳ juillet pour la récolte suivante ;
- déclaration de revendication, avant le 1ᵉʳ mai qui suit la récolte, en volume d'alcool pur à 10 % vol ;
- libération de la réserve climatique individuelle, avant le 23 avril.

Le cahier des charges exige aussi une **comptabilité matières** et un **registre de distillation**. Les chauffes (R-DIS-1) et les mouvements de chai en sont la base.

## 5. Besoins non fonctionnels

- **NF-1. Confidentialité des données pilotes.** Les fichiers réels (CVI, PAC) sont rangés dans `~/projects/ekylibre/donnees-fabien/`, **hors du dépôt**. Aucun fichier réel, extrait, identifiant (CVI, PACAGE, SIRET, nom, adresse, courriel) ni géométrie réelle ne va dans le code, les fixtures, les tests, les captures du site, les messages de commit ou les PR.
  - Les fixtures de test sont **synthétiques**. Elles reproduisent le format exact et les cas difficiles : plusieurs plantations par parcelle, `9999`, porte-greffe vide, référence cadastrale à section sur 2 lettres, plantation orpheline.
  - Les essais sur les données réelles se font en local et sur l'environnement de dev, jamais en production sans l'accord de Fabien.
- **NF-2. Rejouable.** Réimporter le même fichier ne change rien. Réimporter un CVI plus récent ne fait que des mises à jour (R-CVI-6).
- **NF-3. Daté.** Plantations, contenants et contenus suivent le modèle daté de Fourmy : on peut revoir le vignoble et le chai à n'importe quelle date.
- **NF-4. Volume.** Un CVI de 250 lignes s'importe en moins de 30 s, appels IGN compris (avec cache). L'interface reste fluide pour 1 000 plantations.
- **NF-5. Hors ligne et mobile.** La saisie des interventions au vignoble et des tickets de réception fonctionne sur mobile, comme les interventions actuelles. La synchronisation est à étendre aux nouvelles entités.
- **NF-6. API et MCP.** Les plantations, la réception et les cuves sont lisibles par l'API ouverte et le serveur MCP. Les opérations peuvent être **proposées** par un assistant puis validées (dictée d'une réception : « 55 hl des Grands Champs, cuve 3, TAV 9,8 »).
- **NF-7. Conventions.** Code, routes et tables en anglais ; interface, commentaires et documentation en français. Les opérations de chai sont des interventions, pas un module parallèle.

## 6. Récits utilisateur et critères d'acceptation

**US-V1. Démarrer avec mon CVI et ma PAC.** *En tant que viticulteur, je dépose mon CVI et ma PAC pour retrouver mon vignoble sans rien ressaisir.*
- Avec les fichiers de la ferme pilote :
  - les 246 plantations sont créées ;
  - 157 références cadastrales sont cherchées, et celles qui sont introuvables sont listées ;
  - les plantations sont rattachées aux parcelles `VRC` 2026 ;
  - la surface totale des plantations vaut 87,81 ha, celle des parcelles viticoles 88,61 ha, et l'écart est affiché.
- Les 3 plantations `9999` sont marquées « année inconnue » sans bloquer l'import.
- Les jeunes vignes Cognac plantées en 2025 et 2026 apparaissent non productives en 2026 (1,97 ha), avec leur première campagne de production (2027 ou 2028).
- Le blé 2026 est importé en grande culture, la vigne en `vine_farming`.

**US-V2. Voir une parcelle avec ses plantations.** *En tant que viticulteur, j'ouvre une parcelle et je vois ce qui y est planté.*
- Une parcelle qui recouvre une parcelle cadastrale à plusieurs plantations les liste toutes, avec surface, cépage, porte-greffe, âge, densité.
- La carte peut colorer les parcelles par cépage et par âge.

**US-V3. Réimporter le CVI de l'an prochain.**
- Une plantation absente du nouveau CVI est proposée comme arrachée. Une nouvelle plantation est ajoutée. Rien n'est dupliqué.

**US-V4. Saisir une taille, un relevage, un traitement.**
- La taille propose les systèmes de taille. Le relevage propose 1ᵉʳ, 2ᵉ ou finition.
- Un traitement sur vigne contrôle les usages vigne et la ZNT, et compte l'IFT vigne.
- On peut viser plusieurs parcelles d'un coup.

**US-V5. Vendanger et réceptionner.** *En tant que chef de culture, je saisis un ticket de vendange.*
- Un ticket pesé à 12 000 kg et jaugé à 90 hl garde les deux mesures et montre le taux réel (133 kg/hl). Un ticket seulement pesé affiche un volume **estimé**.
- Un ticket de 12 000 kg venant de deux parcelles, encuvé en cuve 3 avec un TAV probable de 9,8 % :
  - crée un lot en cuve 3 de 12 000 / taux hl ;
  - garde les origines par parcelle, plantation et cépage ;
  - apparaît dans le récapitulatif de vendange avec le rendement par parcelle.
- Une répartition dont la somme ne vaut pas le total est refusée.

**US-V6. Soutirer et assembler.**
- Après un soutirage et un assemblage de deux cuves, la cuve de destination affiche une composition (parcelles, cépages, millésime) cohérente au prorata des volumes. Le volume tient compte des pertes saisies.

**US-V7. Distiller et entonner.**
- Une distillation consomme le vin d'une cuve et produit une eau-de-vie en hl et en hl AP.
- L'entonnage la répartit en fûts.
- L'état des stocks d'eau-de-vie donne les hl AP par fût, par emplacement et par compte d'âge.

**US-V8. Assistant pour une ferme viticole.**
- Déposer un CVI ouvre l'étape « Vigne ». Une ferme sans CVI ni code vigne PAC ne la voit pas.
- On peut terminer l'assistant sans déclarer le chai et y revenir.

## 7. Hors périmètre de cette tranche

- Ventes et facturation (Lyvre).
- **Déclarations aux Douanes** : déclaration de récolte, DRM, registre de cave au format réglementaire. Les données sont préparées (R-REC-7, R-DIS-4), mais les documents ne sont pas produits. À planifier ensuite (FR-VITI-3 et 4).
- Mise en bouteille et conditionnement.
- Tournières et dessin des rangs. La parcelle PAC suffit.
- Modèle de croissance et calcul de stades propres à la vigne. Les stades sont observés et saisis.
- Estimations avancées : charge en bourgeons, rendement potentiel, mortalité selon l'âge.

## 8. Questions ouvertes

| # | Question | Pour qui |
|---|---|---|
| Q1 | ~~Distillation~~ → **réglée** (V6) : à la propriété. Reste à connaître le nombre d'alambics et leur capacité. | Fabien |
| Q2 | **Compte d'âge et fûts** : le suivi est décidé (V7). Restent à obtenir : le nombre de fûts, leur identification (numéro peint, marque), leurs capacités, et la règle exacte de compte d'âge que Fabien applique (date de passage, assemblages). | Fabien |
| Q3 | ~~Bloquer ou avertir~~ → **réglée** (V9) : avertir. | — |
| Q4 | ~~Bornes de la campagne~~ → **réglée** (V10) : 1ᵉʳ novembre N-1 au 31 octobre N. | — |
| Q5 | ~~Entrée en production~~ → **réglée** (V11) : règle du cahier des charges Cognac. | — |
| Q13 | **Rendement annuel Cognac** (hl vol/ha à 10 % vol, fixé chaque année par arrêté) : saisi par la ferme à chaque campagne, ou tiré d'une source publique ? | Équipe |
| Q14 | **Réserve climatique individuelle** (au-delà du rendement annuel, limitée à 10 hl AP/ha cumulés, sans vieillissement) : Fabien en constitue-t-il une ? Faut-il la suivre dans cette tranche ? | Fabien |
| Q15 | **Cru de chaque plantation** (Petite Champagne, Fins Bois…) : le code produit du CVI suffit-il, ou faut-il le déduire de la commune (aire délimitée INAO) ? | Équipe |
| Q6 | ~~Poids ou volume~~ → **réglée** (V8) : les deux sont prévus. Reste à connaître le taux kg/hl habituel de la ferme. | Fabien |
| Q7 | **Précision PAC `VRC` 001 / 003** et autres codes vigne : signification exacte dans la nomenclature 2026 (raisin de cuve, eau-de-vie, AOP…) ? | Équipe (nomenclature TelePAC) |
| Q8 | **Ancien format CVI** (Ekylibre, ressaisi depuis le PDF) : faut-il aussi le lire, pour d'autres fermes viticoles ? | Équipe |
| Q9 | **Pineau des Charentes et vin rouge** (4 plantations) : dans cette tranche ou plus tard ? | Fabien |
| Q10 | **Activités viticoles** : une seule activité « Viticulture », ou une par destination (Cognac, Pineau, vin) pour comparer les marges ? | Fabien / équipe |
| Q11 | **Accès au jeu `vine_varieties`** de Lexicon (réservé aux adhérents) : la ferme pilote ou l'instance de dev a-t-elle la clé ? Sinon, on se limite aux libellés du CVI. | Équipe |
| Q12 | **Matériel de chai** (pressoir, alambic, pompes) : à suivre comme matériels Fourmy (entretien, compteurs) dans cette tranche ? | Fabien |
