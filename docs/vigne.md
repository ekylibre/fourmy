# Vigne

Module viticole de Fourmy : du casier viticole informatisé (CVI) et des
déclarations PAC jusqu'aux plantations, aux interventions au vignoble, à la
vendange et au chai, avec le cahier des charges Cognac. La vinification, la
distillation et les eaux-de-vie sont décrites dans [chai.md](chai.md).
Besoins, conception, plan et journal des lots VI1 à VI14 :
`claudedocs/besoins_vigne.md`, `claudedocs/conception_vigne.md`,
`claudedocs/workflow_vigne.md`.

Parcours d'une ferme viticole :

1. **Importer** les déclarations PAC puis le CVI (assistant de premier
   démarrage ou *Imports*) : parcelles, productions de vigne, plantations
   rattachées aux parcelles (§ Import du CVI) ;
2. **Vérifier** les plantations (fiche parcelle, *Vigne → Plantations*, carte)
   et les réglages (*Ma ferme → Vigne*) ;
3. **Déclarer le chai** : bâtiments, cuves, fûts, alambics, pressoirs ;
4. **Saisir les travaux** au vignoble (taille, désherbage, traitements…) ;
5. **Vendanger** avec un ticket de réception : lots de vendange en cuve ;
6. **Vinifier** (pressurage, fermentation, soutirages), **distiller** et
   **entonner** ([chai.md](chai.md)) ;
7. **Suivre la conformité** au cahier des charges (*Réglementaire →
   Conformité Cognac*) et le stock d'eau-de-vie par compte d'âge.

## Import du CVI

La fiche de compte du CVI (export CSV des Douanes) se dépose dans
l'assistant de démarrage ou dans la page **Imports**. Chaque ligne est une
plantation : référence cadastrale, numéro d'ordre, cépage, porte-greffe,
surface, date ou campagne de plantation, écartements, produit
(appellation, cru).

- Les parcelles cadastrales citées sont cherchées par leur référence (API
  Carto de l'IGN, mise en cache) puis rapprochées des parcelles de la ferme
  et de la déclaration PAC.
- L'assistant montre une étape **Vigne** quand un CVI est déposé :
  chiffres, carte des parcelles cadastrales par statut (sûre, à vérifier, à
  créer), choix par parcelle (rattacher, créer, regrouper sous un nom,
  laisser sans parcelle), dates d'arrachage des plantations disparues du CVI,
  confirmation que le CVI est bien celui de la ferme.
- Un écart de surface est signalé, jamais bloquant.
- Réimporter un CVI met à jour les plantations en place : une plantation
  changée reçoit une nouvelle version datée, l'ancienne reste dans
  l'historique. Annuler l'import retire ce qu'il a créé.

## Plantations

Une plantation appartient à une parcelle de la ferme (ou à aucune, le temps
de la rattacher). Elle est versionnée dans le temps : à une date donnée, on
lit la version en vigueur. La campagne viticole N va du 1ᵉʳ novembre N-1 au
31 octobre N.

### Entrée en production

Une jeune vigne n'est pas vendangée tout de suite :

- **Cognac** (produits de l'appellation) : première vendange la 2ᵉ année
  qui suit la plantation si elle est faite au plus tard le 31 juillet, un an
  plus tard sinon ;
- **autres produits** : la règle de la ferme (réglages vigne), par défaut
  la même ;
- une **première vendange saisie** sur la plantation remplace la règle ;
- sans date de plantation au CVI, la plantation est comptée en production
  (et signalée).

### Fiche parcelle, onglet « Plantations »

Visible quand la parcelle porte des plantations à la date de la frise :

- surface plantée, en production, de jeunes vignes ; cépage dominant ; âge
  moyen ; densité et nombre de pieds théorique ;
- **les surfaces de la parcelle**, avec leur écart à la surface plantée :
  plantations du CVI, vigne déclarée à la PAC (dernière campagne connue),
  contenances cadastrales (parcelles entières), dessin de la parcelle ;
- le tableau des plantations : cadastre et numéro d'ordre, cépage,
  porte-greffe, année et âge, écartements, densité, surface, produit, entrée
  en production.

Le responsable de la ferme, depuis le menu d'une ligne :

- **corrige ou surgreffe** : nouvelle version à la date d'effet choisie
  (cépage, porte-greffe, surface, date de plantation, écartements, première
  vendange, motif) ;
- **change de parcelle** une plantation (ou la laisse sans parcelle) ;
- **arrache** tout ou partie (surface restante).

Chacun lit l'**historique** des versions.

### Vigne → Plantations

Toutes les plantations de la ferme à la date de la frise, avec surfaces
plantée, en production et de jeunes vignes, plantations sans parcelle ;
recherche (cépage, produit, cadastre, parcelle) et vue (toutes, jeunes
vignes, sans parcelle). Le menu **Vigne** n'apparaît que si la ferme a une
activité viticole.

- **Filtres** (#255) : cépages (choix multiple, avec leur nombre), année de
  plantation et densité (curseurs à deux poignées, pas de 100 pieds/ha,
  utilisables au clavier). Une plage resserrée exclut les plantations sans
  date ou sans densité, et en donne le nombre. Les tuiles suivent les
  filtres (la vue mise à part) ; « Filtres actifs : N plantations sur M » et
  **Tout afficher** remettent la liste entière.
- **Colonnes affichées** et **tri** par clic sur l'en-tête (croissant,
  décroissant, ordre d'origine ; texte dans l'ordre français, cadastre dans
  l'ordre naturel, inconnues en fin), ici et dans l'onglet de la fiche
  parcelle. Le choix des colonnes est gardé sur le poste, à part pour chaque
  écran.
- **Adresse** : recherche, vue, filtres et tri y sont gardés (`q`, `vue`,
  `cepage`, `annee=2000-2010`, `densite=3000-3500`, `tri=-surface`) ; un lien
  ouvert à une autre date est ramené aux bornes du jour.

Le tri (`app/sort.ts`, `components/SortableTh.tsx`) est commun et peut
servir à d'autres listes.

### Carte

La carte 2D propose, pour une ferme qui a des plantations, des couches
**Cépage** (dominant), **Âge** (moyen, par tranche) et **Produit**
(dominant), avec leur légende et leurs surfaces. Les parcelles sans vigne
restent grises. Le cépage affiché d'une parcelle vient des plantations,
sinon des données reprises d'Ekylibre.

## Interventions au vignoble

Le catalogue des procédures couvre le travail de la vigne : taille et
pré-taillage, épamprage, relevage, palissage, rognage, effeuillage,
éclaircissage, entretien du sol et de l'inter-rang, désherbage chimique,
protection contre le gel, surgreffage, plantation, complantation,
arrachage, irrigation et fertirrigation, vendanges manuelle et mécanique.

- **Options métier** : certaines procédures proposent un choix (plusieurs
  valeurs possibles), gardé avec l'intervention : mode de taille (Guyot
  simple ou double, cordon de Royat, gobelet, formation, finition), faces
  effeuillées, écimage ou rognage, moyen de lutte contre le gel, **zone
  désherbée** (rang, inter-rangs, tournières, en plein). Pour une
  pulvérisation, la zone n'est proposée qu'avec le motif « Herbicide ».
- **Taille** : nombre d'yeux francs laissés par pied (facultatif).
- **Plantations travaillées** : sur une parcelle de vigne, on peut ne
  retenir que certaines plantations ; la surface travaillée devient la
  somme de leurs surfaces (doses, IFT, temps de travaux). Sans choix,
  l'intervention porte sur toute la parcelle. Chaque plantation se lit
  « cépage année · surface · référence cadastrale » (« année inconnue »
  sans date ; un nom saisi s'ajoute), triées par cépage puis année.
- **Traitements** : une parcelle de vigne a la culture « Vigne » ; les
  usages E-Phy, l'IFT, la ZNT et les stades BBCH de la vigne s'appliquent
  comme pour les autres cultures.

## Cahier des charges Cognac

Les règles du cahier des charges de l'AOC Cognac (arrêté du 10 octobre
2022) sont écrites comme des données citées
(`packages/certification-refs/src/appellations/cognac-2022.ts`). Elles
**avertissent sans jamais bloquer** et ne concernent que les plantations
dont le produit est destiné au Cognac.

| Règle | Contrôle | Où |
| --- | --- | --- |
| CG-1 | cépages admis ; folignan au plus 10 % de l'encépagement de la ferme | onglet Plantations |
| CG-2 | au moins 2 200 pieds/ha, au plus 3,50 m entre rangs (vignes plantées avant le 21/09/2009 admises jusqu'à la récolte 2040) | onglet Plantations |
| CG-3 | taille chaque année | tableau de conformité : parcelle en production sans taille dans la campagne |
| CG-4 | au plus 80 000 yeux francs par hectare (yeux par pied × densité) | saisie d'une taille |
| CG-5 | une jeune vigne pas encore en production ne vendange pas pour l'appellation | saisie d'une vendange |
| CG-6 | pieds morts ou manquants : 20, 25 ou 35 % selon la densité | tableau de conformité : dernier comptage des pieds de la parcelle (contrôle de maturité) |
| CG-7 | désherbage chimique seulement sur le rang | désherbage chimique, pulvérisation herbicide |
| CG-8 | rendement annuel maximal, calculé par cru (butoir de 160 hl/ha à 10 % vol) | page Vendanges, tableau de conformité |
| CG-9 | pas de pompe centrifuge à palettes pour transférer la vendange ; pas de pressoir continu | vendange, pressurage (type du matériel outil) |
| CG-10 | aucun enrichissement ; pas d'anhydride sulfureux pendant les fermentations | ajout œnologique (voir [chai.md](chai.md)) |
| CG-11 | vin à distiller de 7 à 12 % vol, acidité volatile d'au plus 12,25 meq/l | première chauffe |
| CG-12 | distillation terminée le 31 mars qui suit la vendange | chauffe |
| CG-13 | alambic charentais : chaudière ≤ 30 hl, charge ≤ 25 hl (± 5 %) ; 140 et 120 hl en première chauffe seulement | chauffe (fiche de l'alambic) |
| CG-14 | eau-de-vie au plus à 73,7 % vol | bonne chauffe |
| CG-15 | têtes et secondes d'un autre cru ≤ 8 % de la charge | chauffe qui recycle |
| CG-16 | vieillissement en chêne, commencé au plus tard un mois après la fin de la campagne | entonnage |

Dans le formulaire, les constats apparaissent dans le bloc « Appellation
(Cognac) » pendant la saisie ; ils sont gardés avec l'intervention et
affichés sur sa fiche.

### Tableau de conformité

**Réglementaire → Conformité Cognac** (`/control/cognac`, fermes viticoles)
rassemble les seize règles sur une campagne viticole (1ᵉʳ novembre au
31 octobre). Chaque règle a un état :

- **Respectée** : saisies contrôlées sans avertissement, ou interdiction sans
  saisie concernée (aucun désherbage chimique, aucun ajout en cuve) ;
- **Avertissement** : le détail cite chaque constat, avec un lien vers la
  parcelle ou l'intervention en cause ;
- **Non évaluable** : rien ne permet d'en juger (aucune chauffe, aucun
  comptage des pieds, taille sans le nombre d'yeux par pied…).

Les règles constatées à la saisie (CG-4, CG-5, CG-7, CG-9 à CG-16) reprennent
les constats enregistrés avec les interventions **réalisées** de la campagne ;
CG-1 et CG-2 se jugent sur les plantations en place à la fin de la campagne ;
CG-3, CG-6 et CG-8 sont calculées sur la campagne.

Les chauffes et l'entonnage d'une récolte ont lieu de novembre à mars : ils
tombent dans la campagne viticole **suivante**. Le tableau de la campagne
2026 juge donc les chauffes de la récolte 2025, celui de 2027 celles de la
récolte 2026 (constaté à la recette VI14 ; voir les points ouverts).

Le pavé **Échéances** rappelle les dates déclaratives de la campagne :
libération de la réserve climatique individuelle (23 avril), revendication de
la récolte précédente (1ᵉʳ mai), affectation des parcelles (1ᵉʳ juillet).
Fourmy ne produit pas ces déclarations.

## Chai : contenants

La page **Chai** (Stocks → Chai, anciennement « Cuverie », adresse
`/cellar` inchangée) montre les contenants de chaque bâtiment à la date de
la frise. Au-delà de 50 contenants dans un bâtiment, ils s'affichent en
tableau compact plutôt qu'en jauges.

- **Contenants** : cuve, foudre, fût ou silo, avec une capacité, un
  matériau (inox, béton, fibre, acier émaillé, chêne) et un numéro peint
  facultatif, unique dans la ferme. Un fût ou un foudre porte en plus
  l'origine du bois, la chauffe, l'année et son état (neuf, roux, vieux).
- **Fûts en série** : un préfixe et une plage de numéros (500 au plus)
  créent d'un coup des fûts identiques, nommés `F001`, `F002`…
- **Modifier** : nom, numéro, bâtiment, matériau et bois. Une erreur de
  capacité ou de nature se corrige à part, avec son motif.
- **Réformer** : le contenant disparaît à partir de la date de réforme,
  son historique reste lisible sur la frise. La réforme est refusée tant
  que le contenant n'est pas vide.
- **Contenu** : seul le **volume** compte (l, hl et m³ convertis) ; un
  mouvement en kg ou dans une unité inconnue est signalé, jamais additionné.
  L'**alcool pur** se suit à part : le TAV vaut alcool pur / volume, donc
  un assemblage, une réduction ou une évaporation donnent le bon titre.
  Les pertes (évaporation, lies, casse) ont leur propre cause, distincte
  des ajustements d'inventaire.
- **Alambic, pressoir et pompe** : ce sont des matériels. Sur la fiche d'un
  matériel, le bloc « Chai » indique s'il s'agit d'un alambic (chaudière et
  charge en hl, première chauffe seulement), d'un pressoir ou d'une pompe,
  avec son type. Le type du pressoir et de la pompe sert à la règle CG-9.
  Ce bloc vit dans l'onglet **Chai** de la fiche (voir [chai.md](chai.md)).

## Réception de vendange

Une vendange (manuelle ou mécanique) peut porter un **ticket de réception** :
bloc « Réception au chai » du formulaire d'intervention, ouvert d'office depuis
**Vigne → Vendanges** (boutons « Ticket (manuelle) » et « Ticket (machine) »).
Le ticket s'affiche sur la fiche de l'intervention.

- **Chai ou stock, pas les deux** : avec le ticket, la section « Récolte »
  disparaît et l'intervention n'envoie aucune sortie en stock ; la vendange
  va dans les cuves. Sans ticket, la récolte se saisit comme une sortie.
- **Capacité** : sous chaque cuve, un avertissement si le volume saisi (toutes
  les lignes de cette cuve, plus son contenu) dépasse sa capacité. Il
  n'empêche pas l'enregistrement.

- **Ticket** : numéro (par défaut `R2026-0001`, `R2026-0002`… dans la
  campagne), date et heure, poids et/ou volume, mode, transport, dernier
  chargement, notes.
- **Poids et volume** : sans volume saisi, la somme des cuves en tient lieu.
  Une grandeur manquante est **estimée** par le taux kg/hl (celui du ticket,
  sinon le réglage de la ferme) et marquée comme telle ; les deux mesurées,
  le taux retenu est le taux réel du ticket.
- **Origines** : les parcelles de l'intervention, avec leur part. Sans part
  saisie, elles sont proposées au prorata des surfaces ; la somme doit faire
  100 %. Chaque part se répartit ensuite entre les plantations de la parcelle
  au prorata de leur surface.
- **Cuves** : à la réalisation, chaque cuve reçoit un **lot de vendange**
  (millésime, origines, numéro de ticket) et un mouvement en volume, avec la
  masse au prorata et la nature de la mesure (mesurée ou estimée).
- **Analyse** : le TAV probable est obligatoire ; pH, acidité, azote
  assimilable, état sanitaire… sont facultatifs. Une valeur hors de sa plage
  plausible avertit sans bloquer. L'analyse est copiée dans les analyses de
  chai.
- **Registre** : les tickets de la campagne, en JSON ou en CSV.
- **Récapitulatif** : par parcelle, cépage, produit et cru, poids et volume
  (dont la part estimée), volume ramené à 10 % vol et hl d'alcool pur,
  rendement sur la surface en production (jeunes vignes exclues). Par cru,
  le rendement est comparé au maximum de la campagne (réglages vigne) et au
  butoir de 160 hl/ha (CG-8) : un dépassement avertit.

### Page Vendanges

**Vigne → Vendanges** présente une campagne viticole (1er novembre au
31 octobre) :

- les totaux (tickets, poids, volume, hl à 10 % vol, hl d'alcool pur) ;
- le **rendement par cru**, comparé au maximum de la campagne ; un dépassement
  s'affiche en avertissement ;
- le récapitulatif par parcelle et cépage, les grandeurs estimées marquées ;
- le **registre de réception**, exportable en CSV ou imprimable (PDF) ;
- les **contrôles de maturité** au vignoble : parcelle, date, TAV probable,
  acidité totale, pH, poids de 100 baies, pieds morts ou manquants (%, pour
  CG-6), état sanitaire.

### Distillation et eaux-de-vie

Le menu Vigne donne aussi **Distillation** (campagne d'un millésime : bilan,
chauffes par alambic, chauffes hors délai) et **Eaux-de-vie** (stock en hl
d'alcool pur par compte d'âge, contenant ou emplacement). La saisie d'une
chauffe, d'une réduction et le compte d'âge sont décrits dans
[chai.md](chai.md).

## Réglages vigne (Ma ferme → Vigne)

- taux de conversion kg de raisin par hl ;
- règle d'entrée en production des produits sans appellation connue :
  nombre d'années, date limite de plantation (MM-JJ) ;
- rendement maximal autorisé par campagne (hl/ha).

Le début de la campagne viticole (1ᵉʳ novembre) est celui des activités
viticoles ; il ne se change pas ici.

## API

| Méthode | Chemin | Rôle |
| --- | --- | --- |
| GET | `/vine/plantings?at=&landParcelId=` | plantations en place à une date |
| GET | `/vine/plantings/:id/history` | versions, de la plus récente à la plus ancienne |
| PATCH | `/vine/plantings/:id` | correction datée (`at`), responsable |
| POST | `/vine/plantings/:id/move` | changement de parcelle (`landParcelId`, `null` possible), responsable |
| GET | `/vine/parcels?at=` | couches de la carte : par parcelle, cépage et produit dominants, âge moyen |
| GET | `/vine/parcels/:id/summary?at=` | résumé et surfaces d'une parcelle |
| GET, PUT | `/farm/settings/vine` | réglages vigne (PUT : responsable) |
| POST | `/control/check` | brouillon d'intervention : constats de certification (`check`) et d'appellation (`appellation`) |
| POST | `/containers` | créer un contenant (responsable) |
| POST | `/containers/batch` | fûts en série : `{prefix, from, to, digits, kind, capacityL, material, attrs}` |
| PATCH | `/containers/:id` | nom, numéro, bâtiment, matériau, bois |
| POST | `/containers/:id/retire` | réformer un contenant vide : `{retiredOn, reason}` |
| GET | `/containers/:id/contents?at=` | contenu : volume, alcool pur, TAV, lots ; mouvements hors volume comptés |
| PUT | `/equipments/:id/cellar` | alambic `{still: {boilerHl, chargeHl, firstHeatingOnly}}`, pressoir `{press: {kind}}` ou pompe `{pump: {kind}}` |
| GET | `/harvest-receptions?campaign=&format=csv\|pdf` | registre de réception d'une campagne viticole |
| GET | `/vine/harvest-summary?campaign=` | récapitulatif de vendange et rendement par cru (CG-8) |
| GET | `/vine/compliance?campaign=` | tableau de conformité de l'appellation : état de chaque règle, constats et liens (`labels`), échéances |
| GET, POST | `/cellar/analyses` | analyses et relevés (maturité au vignoble, vendange, moût, fermentation, vin, eau-de-vie) |
| GET | `/cellar/stock?at=&groupBy=` | stock d'eau-de-vie en alcool pur |
| GET | `/cellar/distillation?campaign=` | campagne de distillation d'un millésime |
| GET | `/containers/:id/composition?at=` | composition d'un contenu par cépage, cru, millésime et parcelle |

Accès externes (lot VI13) : les lectures sont ouvertes aux clés d'API et aux
applications, et décrites dans l'OpenAPI. Les plantations, les parcelles
viticoles et le récapitulatif de vendange relèvent du module Parcellaire ; la
réception, les analyses, le stock d'eau-de-vie, la distillation et la
composition des contenus, du module Stocks ; la conformité de l'appellation,
du module Certifications. Les écritures et `/farm/settings/vine` restent
fermés. Un accès limité à certaines activités ne voit que les plantations de
ses parcelles, et aucun contenant.

Les interventions acceptent `options` (valeurs du catalogue), `vine.budsPerPlant`
(taille) et, par cible de parcelle, `plantingIds` et `share` (part d'une
vendange) ; une vendange accepte `reception` (ticket). Elles renvoient
`appellationCheck` et `reception`.

## Mobile et assistant IA

**Synchro mobile** (`/sync/pull`, `/sync/push`, protocole WatermelonDB) :

- `?collections=vine_plantings` ajoute au pull les plantations en place
  rattachées à une parcelle (cépage, surface, date de plantation, densité,
  première récolte, produit, cru). Une version mobile qui ne la demande pas ne
  la reçoit pas. Une plantation arrachée ou détachée de sa parcelle arrive
  dans `deleted`. Le changement de la règle d'entrée en production (réglages)
  ne renvoie pas les plantations : la première récolte se relit au pull suivant
  d'une plantation modifiée ;
- les contenants portent leur nature (`kind` : cuve, fût…) ;
- une intervention poussée accepte `options`, `vine.budsPerPlant` et
  `reception` (ticket saisi hors ligne) ; ses cibles acceptent déjà
  `plantingIds` et `share`. Les lots de vendange naissent à la synchro, une
  seule fois : un re-push est sans effet. Le pull renvoie ces blocs dans
  `body_json`.

**Assistant IA (MCP)** : outils `plantations`, `receptions` et `chai` en
lecture ; `proposer_intervention` accepte les options, les yeux par pied, le
ticket de vendange (`vendange`) et l'opération de chai ou la chauffe (`chai`),
contenants désignés par leur nom. Voir [acces-externes.md](acces-externes.md).

## Ce que Fourmy ne fait pas encore

- **Déclarations aux Douanes** : déclaration de récolte, DRM, registre de
  cave au format réglementaire. Les données sont prêtes (registre de
  réception, récapitulatif par cru, stock en alcool pur), les documents ne
  sont pas produits.
- **Ventes et facturation** : dans Lyvre. Une livraison en vrac est une
  sortie de cuve sans prix.
- **Pineau des Charentes** (mutage), vin rouge, mise en bouteille.
- **Ancien format de CVI** d'Ekylibre : seul le CSV « fiche de compte » du
  portail des Douanes est lu.
- **Vendange saisie par plantation** (#256) : la répartition entre les
  plantations d'une parcelle se fait au prorata des surfaces, pas encore à
  la saisie.
- **Application mobile** : le serveur synchronise plantations, options,
  yeux par pied et tickets de vendange ; l'écran du mobile reste à faire.
