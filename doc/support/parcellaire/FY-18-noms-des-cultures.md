---
id: FY-18
titre: "Noms des cultures et des plantations"
produit: fourmy
mots_cles: [nom de culture, nommer une culture, renommer une culture, nom de plantation, renommer une plantation, convention de nommage, modèle de nom, nom par défaut, nom saisi à la main, date de semis, doublon, cascade]
statut: publie
verifie_le: 2026-12-16
ecrans: [/f/:ferme/land-parcels/:parcelle, /f/:ferme/crop-plan/:annee, /f/:ferme/farm]
roles: [owner]
---

## Résumé

Chaque culture et chaque plantation de vigne porte un nom, donné par Fourmy d'après la parcelle : « Grande pièce - Maïs - 2026 », « Grande pièce - Vigne », « Grande pièce - Vigne - Merlot 2024 ». Ce nom se lit sur la fiche de la parcelle, dans l'assolement, au choix des parcelles d'une intervention, dans le registre phyto et le cahier de fertilisation. Le responsable de la ferme peut le changer, et régler la façon dont Fourmy nomme les cultures.

## Les noms par défaut

- **Grandes cultures** : parcelle - activité - campagne.
- **Vigne** : parcelle - activité ; chaque plantation : nom de la culture - cépage et année de plantation.
- Deux cultures du même nom sur la même parcelle et la même campagne : la seconde prend sa **date de semis** à la fin du nom (« Bernessard - Maïs - 2025 - 15/06/2025 »). Sans date de semis, les deux noms restent identiques, avec un pictogramme d'alerte.
- Un nom n'est jamais recalculé tout seul. Renommer la parcelle propose de renommer ses cultures (voir FY-10).

## Renommer une culture ou une plantation

1. Fiche de la parcelle, **Cultures par campagne** : le crayon à côté de la culture (aussi dans la liste de l'assolement).
2. Saisissez le nom. Pour une culture de vigne, cochez les plantations à renommer avec elle.
3. **Renommer**.

Une plantation se renomme depuis l'onglet **Plantations** de la parcelle : menu **…** › **Renommer**.

Un nom saisi ainsi est marqué **saisi à la main** : il n'est plus proposé au renommage en cascade ni à une nouvelle convention. **Revenir au nom par défaut** le rend à Fourmy.

## Régler la convention de la ferme

1. **Ma ferme** › **Préférences** › **Noms des cultures**.
2. Choisissez la filière : **Grandes cultures** ou **Vigne**.
3. Composez le modèle avec les boutons (parcelle, activité, campagne, date de semis ; pour les plantations : culture, cépage, année de plantation, porte-greffe, produit) et du texte libre. Des exemples s'affichent au fil de la saisie.
4. **Enregistrer**. Les nouvelles cultures prennent ce modèle. Fourmy propose ensuite de renommer les noms par défaut existants, parcelle par parcelle : la campagne en cours et les suivantes sont cochées, pas les campagnes passées. **Ne rien renommer** garde les noms actuels.

Changer le modèle des grandes cultures ne touche pas la vigne, et inversement.

## À savoir

- Seul le responsable de la ferme renomme et règle la convention ; tous les membres voient les noms.
- Chaque renommage est journalisé (qui, quand, ancien et nouveau nom).
- Le registre phyto affiche les noms du jour, y compris pour les lignes des campagnes passées.

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| « Le modèle doit contenir au moins une variable » | Ajoutez au moins un bouton (parcelle, activité…) au modèle. |
| « Variable inconnue » | Cette variable n'existe pas pour ce type de nom (le cépage n'existe que pour les plantations) : retirez-la. |
| Pictogramme d'alerte à côté d'un nom | Deux cultures portent le même nom la même campagne : renseignez la date de semis ou renommez l'une d'elles. |
| Une culture n'est pas cochée au renommage de la parcelle | Son nom a été saisi à la main, ou elle est d'une campagne passée : cochez-la si besoin. |
