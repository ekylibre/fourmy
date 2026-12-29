---
id: FY-30
titre: "Plantations et CVI"
produit: fourmy
mots_cles: [plantation, plantations, CVI, casier viticole, cépage, porte-greffe, surgreffage, arrachage, arracher, jeune vigne, première vendange, densité, écartement, surface plantée, en production]
statut: publie
verifie_le: 2026-12-29
ecrans: [/f/:ferme/vine/plantings, /f/:ferme/farm]
filieres: [vigne]
---

## Résumé

**Vigne › Plantations** liste les plantations de la ferme, reprises du CVI (casier viticole informatisé) : cépage, porte-greffe, année, écartements, densité, surface et parcelle. Fourmy calcule ce qui est **en production** et les **jeunes vignes** pour la campagne. Chaque changement (correction, surgreffage, changement de parcelle, arrachage) prend effet à une date, et l'état d'avant reste dans l'historique.

## Reprendre le CVI

Le CVI s'importe depuis **Imports** (voir FY-06). À l'import, Fourmy rapproche chaque plantation d'une parcelle de la ferme et signale les **Plantations absentes du CVI** et les parcelles en vigne sans plantation. Cochez « Ce CVI est bien celui de ma ferme » pour confirmer.

## Consulter

- En haut : **Surface plantée**, **En production**, **Jeunes vignes**, **Sans parcelle**.
- **Rechercher une plantation** par cépage, produit, cadastre ou parcelle.
- La fiche d'une parcelle (voir FY-10) montre ses **Plantations**, le **Cépage dominant** et l'**Âge moyen**.

## Trouver une plantation

- **Filtres** :
  - **Cépages** : choisissez un ou plusieurs cépages ; chacun affiche son nombre de plantations.
  - **Année de plantation** et **Densité (pieds/ha)** : faites glisser les deux poignées, ou utilisez les flèches du clavier.
  - Dès qu'une plage est resserrée, les plantations sans date (ou sans densité) sortent de la liste, et leur nombre s'affiche sous le curseur.
- Les tuiles du haut suivent les filtres, avec « Filtres actifs : N plantations sur M ». **Tout afficher** remet la liste entière.
- **Colonnes affichées** (bouton à droite) : le cadastre et le cépage restent toujours affichés. Le choix est gardé sur ce poste, à part pour la fiche d'une parcelle.
- **Tri** :
  - un clic sur l'en-tête d'une colonne trie dans l'ordre croissant, un deuxième dans l'ordre décroissant, un troisième revient à l'ordre d'origine ;
  - les valeurs inconnues restent en fin de liste.
- Les filtres et le tri sont dans l'adresse de la page : copiez-la pour partager la même vue.

## Modifier une plantation

Dans le menu d'actions de la plantation :

- **Corriger ou surgreffer** : surface, date de plantation, **Inter-rang (cm)**, **Entre pieds (cm)**, cépage. Un surgreffage change le cépage à la date d'effet.
- **Changer de parcelle** : choisissez la **Parcelle de la ferme**, puis **Déplacer**.
- **Arracher** : toute la plantation, ou un **Arrachage partiel** avec la **Surface restante (ha)**.
- **Historique** : les **Versions de la plantation**.

Chaque action demande une **Date d'effet** et, au besoin, un **Motif**.

## Réglages

**Ma ferme › Vigne** : **Années avant la première vendange**, date limite de plantation (« Plantée au plus tard le (MM-JJ) »), taux de conversion kg/hl et **Rendements maximaux** par campagne. **Première vendange (saisie)** sur une plantation remplace la règle.

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| « Date de plantation inconnue au CVI : comptée en production. » | Corrigez la date de plantation si c'est une jeune vigne. |
| Plantation **sans parcelle** | **Changer de parcelle** pour la rattacher. |
| Une plantation arrachée apparaît encore | Vérifiez la date de la frise : elle existe avant la date d'effet. |
