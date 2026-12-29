# Chai : vinification et eaux-de-vie

Le chai suit le volume, l'alcool pur et l'origine de chaque lot, de la
vendange au vin, puis du vin à l'eau-de-vie en fût. Les contenants (cuves, foudres, fûts) se gèrent depuis
**Chai** (voir [vigne.md](vigne.md), section « Chai : contenants ») ; la
vendange y entre par le ticket de réception.

## Opérations

Une opération de chai est une intervention de la catégorie **Chai**. Ses
contenants en sont les cibles : ceux de l'opération y sont ajoutés d'office.

### Saisie

Dans **Interventions → Nouvelle**, une procédure de la catégorie Chai remplace
le choix des parcelles par **« 3 · Contenants et volumes »** :

- **sources** (pressurage, débourbage, soutirage, assemblage, livraison) :
  le contenant et le volume prélevé ; sans volume, tout son contenu. Au
  soutirage complet, la cuve est vidée, sans volume à saisir ;
- **destinations** (pressurage, débourbage, soutirage, assemblage) : le
  contenant et le volume reçu ;
- **pertes** et, au pressurage, **marc** : facultatifs ;
- **volumes mesurés**, et TAV au besoin (inventaire) ;
- **contenants traités** (fermentation, ajout œnologique) ;
- **relevé** facultatif : densité, température, TAV, SO₂ selon l'opération ;
  il est enregistré comme analyse du contenant.

Les matériels (pressoir, pompe) et les intrants (levures, produits
œnologiques) se saisissent comme pour toute intervention. Pour un ajout
œnologique, cochez sa **nature** : enrichissement, sulfitage, levurage,
acidification, collage ou autre.

### Depuis la fiche d'un contenant

Dans **Chai**, un clic sur un contenant ouvre sa fiche :

- son contenu (lots, alcool pur, derniers mouvements) ;
- l'**origine du contenu** par cépage, cru, millésime ou parcelle ;
- ses **relevés** d'analyse, et la **courbe de fermentation** (densité) dès
  deux relevés de fermentation ;
- les **opérations** : chaque bouton ouvre la saisie avec ce contenant déjà
  choisi (source, contenant traité ou contenant mesuré selon l'opération).

| Procédure | Ce qu'elle fait |
|---|---|
| Pressurage | La vendange sort des contenants sources ; chaque cuve de destination reçoit un **lot de moût** nouveau, rattaché aux lots de vendange pressés (filiation). |
| Débourbage | Le moût passe dans une autre cuve ; les bourbes sont des pertes. |
| Fermentation (levurage, suivi) | Pas de mouvement de volume : les lots de moût des cuves passent au stade **vin**. Levures et intrants en intrants ; relevés (densité, température) en analyse. |
| Soutirage partiel | Un volume quitte la cuve source vers une ou plusieurs destinations. |
| Soutirage complet | La cuve source est vidée, sans volume à saisir. |
| Assemblage | Plusieurs cuves sources (tout ou partie) vers une destination. |
| Ajout œnologique | Intrants consommés sur une cuve, sans mouvement de volume. Le sulfitage et la chaptalisation d'Ekylibre y sont ramenés à la reprise. |
| Inventaire de cuve | Le volume mesuré remplace le contenu : l'écart sort en perte (évaporation) ou entre en ajustement. Avec un TAV mesuré, l'alcool pur est recalé. |
| Livraison en vrac | Le volume sort du chai vers un tiers. |

### Règles

- **Prélèvement au prorata** : une cuve qui contient plusieurs lots en cède à
  chacun au prorata de son volume, avec son alcool pur.
- **Conservation du volume** : prélevé = destinations + pertes. Sans pertes
  saisies, elles valent la différence ; saisies, elles doivent s'y accorder à
  0,5 % près. Des destinations au-delà du prélevé sont refusées.
- Un contenant ne peut pas être à la fois source et destination.
- **Capacité** : un contenant rempli au-delà de sa capacité est signalé, sans
  blocage.
- Les pertes sont enregistrées à part (cause « perte »), pour le bilan de chai.
- **Correction** : les mouvements de l'opération sont contre-passés (volume,
  alcool pur et masse), puis l'opération est rejouée ; les lots de moût déjà
  créés sont réutilisés.

### Cahier des charges Cognac (CG-9, CG-10)

Ces règles **avertissent sans bloquer**. Elles s'appliquent quand le contenu
traité descend, par la filiation, de vendanges de plantations destinées au
Cognac.

- **CG-9** : une pompe de type « centrifuge à palettes » utilisée à la
  vendange ou au pressurage, ou un pressoir « continu » au pressurage, est
  signalé. Le type se règle sur la fiche du matériel, onglet **Chai**.
- **CG-10** : un ajout œnologique de nature « enrichissement », ou dont un
  intrant porte un nom de sucre, de saccharose ou de moût concentré, est
  signalé. Un sulfitage (nature « sulfitage », ou intrant au nom de SO₂,
  sulfite, bisulfite) est signalé **pendant les fermentations**, c'est-à-dire
  tant que le contenant porte un lot encore au stade moût.

Les constats sont gardés avec l'intervention et affichés sur sa fiche, dans le
bloc « Appellation (Cognac) ».

## Distillation et eaux-de-vie

Une chauffe est une intervention de la forme **Distillation** :
**première chauffe** (vin → brouillis) ou **bonne chauffe** (brouillis →
cœur). L'alambic est un matériel outil, déclaré dans l'onglet **Chai** de
sa fiche (chaudière et charge en hl, « première chauffe seulement »).

- **Onglet Chai** de la fiche d'un matériel : présent pour un matériel de
  chai ou sur une ferme viticole (sinon `?tab=cellar` ramène sur
  « Général »). Pour un alambic, il donne aussi ses chauffes de la campagne
  (premières, bonnes, charge, alcool pur, dernière chauffe, date limite),
  égales à sa ligne « Par alambic » de **Vigne → Distillation**, et un lien
  **Voir la campagne** (`/vine/distillation?campaign=AAAA`).
- **Matériel non déclaré** : à la saisie d'une chauffe, si aucun matériel
  choisi n'est un alambic, le message donne un lien par matériel vers son
  onglet Chai (nouvel onglet) ; au retour sur la saisie, les fiches sont
  relues et le message se met à jour.

- **La charge** : les contenants vidés dans la chaudière, avec un volume
  (sinon tout le contenu) et le **TAV** de la charge. Le TAV est
  indispensable quand l'alcool pur du contenu n'est pas connu (vin sorti de
  fermentation) ; saisi, il fait foi.
- **Les fractions** : nature (brouillis, têtes et queues à la première
  chauffe ; têtes, cœur, secondes et queues à la bonne chauffe), volume, TAV
  et contenant. Une fraction sans contenant est écartée. Une fraction gardée
  devient un lot : brouillis, eau-de-vie (cœur) ou « têtes, secondes et
  queues », qu'une chauffe suivante peut recharger (recyclage).
- **La filiation suit l'alcool pur** apporté par chaque lot de la charge, pas
  son volume. Le millésime d'une fraction est le plus jeune de la charge.
- **Contrôle** : l'alcool pur sorti ne dépasse pas celui de la charge (à 1 %
  près) ; au-delà, un avertissement demande de vérifier volumes et TAV. Le
  volume, lui, ne se conserve pas : la vinasse reste dans la chaudière.

Les autres opérations des eaux-de-vie sont de la forme Chai :

- **Entonnage** : un soutirage de la cuve d'eau-de-vie vers les fûts ;
- **Réduction** : de l'eau ajoutée à un contenant, en litres ou jusqu'à un
  TAV visé ; le volume monte, l'alcool pur ne change pas ;
- **Inventaire de cuve** : l'écart mesuré sur un fût sort en perte (part des
  anges), avec le TAV mesuré.

### Saisie d'une chauffe

Depuis **Vigne → Distillation** (boutons « Première chauffe » et « Bonne
chauffe ») ou depuis la fiche d'un contenant, le formulaire d'intervention
présente :

- l'**alambic** choisi dans « Matériels », avec sa chaudière et sa charge ;
- la **charge** : contenant, volume (vide : tout le contenu) et TAV ; le
  contenu du contenant s'affiche, et son TAV connu sert d'indication ;
- les **fractions**, une ligne par nature admise pour la chauffe : volume,
  TAV et contenant (vide : fraction écartée) ;
- le **bilan** pendant la saisie : charge, alcool pur chargé et sorti,
  rendement ;
- à droite, le **schéma de la chauffe**, mis à jour à chaque frappe :
  cuves de charge (volume avant → après, remplissage, TAV), alambic (charge
  en % de la charge déclarée), fractions dans l'ordre d'écoulement (volume,
  TAV, part du volume chargé et de l'alcool pur chargé) et leur cuve de
  sortie (avant → après, remplissage, TAV après mélange) ou « écartée ».
  Chaque refus ou alerte s'affiche sur la carte qu'il concerne. La fiche
  d'une chauffe enregistrée montre le même schéma.

Bilan et schéma viennent d'un seul calcul (`heatingFlow`, web). Les contenus
sont lus **une seconde avant le début de la chauffe** : une chauffe rouverte
en modification ne compte pas son propre soutirage.

Les refus de l'enregistrement s'annoncent avant l'envoi : fraction remise
dans un contenant de la charge, deux fractions dans un même contenant,
fractions plus volumineuses que la charge. Une charge au-delà de celle
déclarée pour l'alambic, un alambic de première chauffe à la bonne chauffe,
ou une cuve de sortie qui dépasserait sa capacité après la chauffe, sont
signalés sans bloquer.

La **réduction** se saisit par l'eau ajoutée ou par le TAV visé ; l'aperçu
donne l'eau nécessaire, le volume et le TAV obtenus. L'**inventaire** d'un
fût affiche le contenu attendu et l'écart mesuré, en volume et en alcool pur
(part des anges).

### Compte d'âge

Le compte d'âge d'une eau-de-vie se calcule à partir de son millésime, en
heure de Paris : **compte 00** jusqu'au 31 mars qui suit la vendange,
**compte 0** à partir du 1ᵉʳ avril, puis un compte de plus chaque 1ᵉʳ avril.
Un contenu prend le compte **le plus jeune** de ses lots (assemblage). Un
compte peut être imposé à un lot (reprise d'un stock) : il vaut à sa date,
puis vieillit de même. Le responsable l'impose depuis la fiche du contenant
(bloc « Eau-de-vie », bouton « Compte d'âge »), ou rend le calcul par
millésime. La règle est une donnée du cahier des charges, à
valider avec la ferme pilote.

### Campagne de distillation

La campagne d'un millésime N va du 1ᵉʳ août N au 31 juillet N+1. Son bilan
donne les charges et l'alcool pur des premières et des bonnes chauffes, le
brouillis et le cœur produits, l'alcool pur des têtes, secondes et queues,
et le rendement (alcool pur du cœur / alcool pur des premières chauffes).
Les chauffes après la date limite (31 mars N+1 en Cognac) sont marquées.

**Vigne → Distillation** affiche la campagne d'un millésime : bilan,
chauffes par alambic, liste des chauffes (« hors délai » après la date
limite) et rappel de la date limite pendant la campagne. **Vigne →
Eaux-de-vie** donne le stock à la date de la frise, en litres, alcool pur et
hl AP, par compte d'âge, contenant ou emplacement, avec l'entonnage, la
réduction et l'inventaire des fûts à portée de bouton.

### Cahier des charges Cognac (CG-11 à CG-16)

Avertissements, jamais de blocage :

- **CG-11** : à la première chauffe, vin de 7 à 12 % vol et acidité volatile
  d'au plus 12,25 meq/l (TAV saisi à la charge, sinon dernière analyse du
  contenant) ;
- **CG-12** : chauffe après le 31 mars qui suit la vendange ;
- **CG-13** : alambic charentais, chaudière d'au plus 30 hl et charge d'au
  plus 25 hl (5 % de tolérance) ; 140 et 120 hl pour une chaudière de
  première chauffe seulement, qui ne fait pas de bonne chauffe ;
- **CG-14** : cœur au-delà de 73,7 % vol ;
- **CG-15** : têtes et secondes d'un autre cru que la charge au-delà de 8 %
  de son volume ;
- **CG-16** : entonnage dans un contenant qui n'est pas en chêne (matériau du
  contenant), ou plus d'un mois après la fin de la campagne (30 avril N+1).

## Composition

La composition d'un contenu remonte la filiation jusqu'aux lots de vendange,
puis à leurs origines (plantations et parts du ticket) : **par cépage, par cru,
par millésime et par parcelle**. Un lot sans origine connue (achat, reprise)
est compté à part.

## API (sous `/api/v1/farms/:farmId`)

| Méthode | Chemin | Rôle |
|---|---|---|
| POST, PUT | `/interventions`, `/interventions/:id/complete`, `/interventions/:id` | bloc `cellar` : `sources[] {containerId, volumeL?}`, `destinations[] {containerId, volumeL}`, `lossL`, `pomaceKg`, `measured[] {containerId, volumeL, abv?}`, `containers[]`, `analysis`, `at` |
| GET | `/containers/:id/composition?at=` | composition par cépage, cru, millésime et parcelle |
| GET | `/cellar/analyses?interventionId=` ou `?containerId=` | analyses d'une opération (moût, fermentation, vin, eau-de-vie) ou d'un contenant |
| POST, PUT | `/interventions…` (chauffe) | bloc `cellar` : `sources[] {containerId, volumeL?, abv?}`, `fractions[] {kind, volumeL, abv, containerId?}` ; enregistré avec `fractions[].lotId` et `balance {chargeL, chargePureAlcoholL, outputPureAlcoholL}` |
| POST, PUT | `/interventions…` (réduction) | bloc `cellar` : `containers [id]`, `waterL` ou `targetAbv` |
| GET | `/cellar/stock?at=&groupBy=age_account\|container\|place` | stock d'eau-de-vie : litres, alcool pur, hl AP, TAV et compte d'âge par groupe |
| GET | `/cellar/distillation?campaign=` | chauffes de la campagne, bilan, par alambic, date limite |
| PATCH | `/lots/:id/age-account` | `{override: {account, asOf} \| null}` : compte d'âge imposé (responsable) |

Les lectures (composition, analyses, stock d'eau-de-vie, distillation,
registre de réception) sont ouvertes aux accès externes du module Stocks et
décrites dans l'OpenAPI. Une opération de chai se propose par l'API ou
l'assistant IA (`POST /proposals`, outil `proposer_intervention`) et le
responsable la valide ; elle ne passe pas par la synchro mobile (volumes
saisis hors ligne contradictoires).

## Recette sur les données pilotes (VI14)

Campagne simulée en local sur les plantations réelles de la ferme pilote :
vendange mécanique de 2,48 ha (273 hl, 12 origines de
plantation), pressurage, fermentation, onze premières chauffes de 23 hl,
quatre bonnes chauffes, entonnage en six fûts de chêne. Bilan : 25 300 l de
vin à 9,6 % vol (24,3 hl AP), 8 811 l de brouillis, 2 379 l d'eau-de-vie à
70 % vol (16,65 hl AP, compte 00), rendement de 68,6 % en alcool pur ;
composition des fûts remontée aux deux crus et aux deux parcelles
vendangées, sans origine inconnue. Chaque opération répond en moins d'une
demi-seconde.
