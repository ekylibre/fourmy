# Vigne

Module viticole de Fourmy : du casier viticole informatisé (CVI) et des
déclarations PAC jusqu'aux plantations, puis (lots suivants) les
interventions au vignoble, la vendange et le chai. Plan et journal des lots :
`claudedocs/workflow_vigne.md`.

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
recherche (cépage, produit, cadastre, parcelle) et filtres. Le menu
**Vigne** n'apparaît que si la ferme a une activité viticole.

### Carte

La carte 2D propose, pour une ferme qui a des plantations, des couches
**Cépage** (dominant), **Âge** (moyen, par tranche) et **Produit**
(dominant), avec leur légende et leurs surfaces. Les parcelles sans vigne
restent grises. Le cépage affiché d'une parcelle vient des plantations,
sinon des données reprises d'Ekylibre.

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

Ces routes sont fermées aux accès externes.
