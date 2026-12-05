# Chai : vinification

Le chai suit le volume, l'alcool pur et l'origine de chaque lot, de la
vendange au vin. Les contenants (cuves, foudres, fûts) se gèrent depuis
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
  signalé. Le type se règle sur la fiche du matériel (bloc « Chai »).
- **CG-10** : un ajout œnologique de nature « enrichissement », ou dont un
  intrant porte un nom de sucre, de saccharose ou de moût concentré, est
  signalé. Un sulfitage (nature « sulfitage », ou intrant au nom de SO₂,
  sulfite, bisulfite) est signalé **pendant les fermentations**, c'est-à-dire
  tant que le contenant porte un lot encore au stade moût.

Les constats sont gardés avec l'intervention et affichés sur sa fiche, dans le
bloc « Appellation (Cognac) ».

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
| GET | `/cellar/analyses?interventionId=` ou `?containerId=` | analyses d'une opération (moût, fermentation, vin) ou d'un contenant |
