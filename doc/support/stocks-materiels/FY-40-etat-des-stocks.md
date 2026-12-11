---
id: FY-40
titre: "État des stocks"
produit: fourmy
mots_cles: [stock, stocks, état des stocks, inventaire, quantité en stock, stock négatif, lot, achat, entrée en stock, mouvement de stock]
statut: brouillon
verifie_le: 2026-12-11
ecrans: [/f/:ferme/stocks]
---

## Résumé

**Stocks › État des stocks** donne, à la date de la frise, la quantité de chaque article par lot et par lieu : produits phyto, fertilisants, semences, récoltes, vin, eaux-de-vie, pièces et fluides. Le stock bouge avec les interventions : un intrant sort, une récolte entre. Changer la date de la frise (voir FY-08) montre le stock à une autre date.

## Lire l'état des stocks

Colonnes : **Article**, **Nature**, **Lot**, **Lieu**, **Quantité**. Le choix des colonnes se règle avec le sélecteur de colonnes. Une quantité en rouge est négative.

## D'où viennent les entrées

- Les achats et les stocks de départ viennent de la reprise de l'historique (voir FY-06) : Fourmy n'a pas encore d'écran de saisie d'achat ni d'inventaire de magasin.
- Les récoltes entrent par l'intervention de récolte (voir FY-21) ; le vin par la réception de vendange (voir FY-31).
- Les sorties sont les intrants des interventions (traitements, engrais, semis…).

## À savoir

- Corriger ou annuler une intervention recalcule le stock (voir FY-25).
- Les besoins de la campagne, face au stock, sont dans l'itinéraire technique (voir FY-27).
- Pages détaillées : semences (FY-41), produits phyto (FY-42), fertilisants (FY-43), chai (FY-32).

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| « Aucun stock à cette date » | Changez la date de la frise, ou importez votre historique (voir FY-06). |
| Quantité négative | Des sorties ont été saisies sans entrée (souvent une reprise d'historique incomplète). Complétez l'import, ou écrivez au support (voir FY-05). |
| Un produit récolté n'apparaît pas | Vérifiez la sortie de l'intervention de récolte et son lieu de rangement (voir FY-21). |
