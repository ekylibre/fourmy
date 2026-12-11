---
id: FY-21
titre: "Récolte : choisir ou créer le produit récolté"
produit: fourmy
mots_cles: [récolte, moisson, produit récolté, créer un produit, nouveau produit, sortie, rendement, quantité récoltée, grain, fourrage, liste vide, je ne trouve pas le produit, une récolte demande au moins un produit récolté, rangée où, lieu de stockage, silo, coproduit, paille]
statut: brouillon
verifie_le: 2026-12-11
ecrans: [/f/:ferme/interventions/new, /f/:ferme/interventions/:intervention/complete, /f/:ferme/interventions/:intervention/edit]
roles: [owner, worker]
---

## Résumé

Une récolte (**Récolte**, **Moisson**, **Arrachage / Récolte / Moisson (PV)**…) enregistre ce qui sort du champ : le **produit récolté**, sa quantité et l'endroit où il est rangé. Le produit se choisit dans la section **Récolte** du formulaire. S'il n'existe pas encore dans la ferme, Fourmy le propose d'après la culture des parcelles choisies (bouton **Créer « … »**), ou vous le créez sur place avec **Nouveau produit récolté**. Il n'est pas nécessaire de passer par les stocks.

![Section Récolte du formulaire : ligne Produit, Quantité et Rangée où ?, puis la suggestion D'après l'activité et le bouton Nouveau produit récolté.](../images/FY-21-recolte-produit-recolte-1.png)

## Étapes

1. Ouvrez **Interventions**, puis **Nouvelle intervention**. Pour réaliser une récolte déjà planifiée, ouvrez-la puis réalisez-la.
2. Dans **Intervention**, choisissez la récolte (par exemple **Moisson**).
3. Choisissez les **Parcelles** récoltées.
4. Dans la section **Récolte**, sous la ligne **Produit** :
   - **D'après l'activité :** Fourmy affiche un bouton par culture des parcelles choisies. Un nom seul (par exemple **Blé tendre d'hiver**) choisit le produit qui existe déjà ; **Créer « Blé tendre d'hiver »** le crée, en tonnes (en kilos pour la vigne), et le choisit.
   - Pour un autre produit : **Nouveau produit récolté**, puis le **Nom du produit** et l'**Unité** (t, q, kg, hL, L, u), et **Créer et choisir**.
5. Indiquez la **Quantité**, par hectare ou au total.
6. Pour une récolte réalisée, choisissez où elle est rangée : **Rangée où ? (cuve ou lieu)**.
7. **Enregistrer** (ou **Enregistrer la réalisation**).

Pour récolter plusieurs produits, **Ajouter une sortie** ajoute une ligne ; un produit créé sur place va aussi sur une nouvelle ligne si la première est déjà remplie.

## À savoir

- Le produit créé rejoint le catalogue de la ferme : il est proposé aux récoltes suivantes et apparaît dans **Stocks › État des stocks** une fois la récolte rangée (voir FY-40).
- Fourmy ne crée pas de doublon : si un produit récolté du même nom existe déjà (majuscules et accents ignorés), il est repris tel quel, avec son unité.
- Le nom proposé vient de la production de référence de l'activité (voir FY-13). Vous pouvez le changer avant de créer le produit.
- Le responsable de la ferme et les salariés peuvent créer un produit récolté ; un compte en lecture seule ne le peut pas (voir FY-04).
- Une récolte **à planifier** peut être enregistrée sans produit ; le produit est demandé au moment de la réaliser.
- Paille et autres coproduits : une récolte n'accepte pour l'instant que des produits récoltés. Créez la paille comme un produit récolté (« Paille de blé »).
- Vendange avec ticket de réception : les cuves de destination tiennent lieu de produit récolté (voir FY-31).

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| La liste **Produit** est vide, « Aucun produit récolté dans la ferme pour l'instant : créez-le ci-dessous. » | Utilisez **Créer « … »** sous **D'après l'activité :**, ou **Nouveau produit récolté**. |
| Aucun bouton **D'après l'activité :** | Les parcelles choisies n'ont pas d'activité sur la campagne (voir FY-13). Créez le produit avec **Nouveau produit récolté**. |
| « Une récolte demande au moins un produit récolté. » | Ajoutez une ligne dans la section **Récolte** avec son produit et sa quantité. |
| « Sortie n° 1 : précisez où elle est rangée (lieu ou cuve). » | Choisissez un lieu ou une cuve dans **Rangée où ? (cuve ou lieu)**. |
| « Compte en lecture seule : consultation et exports seulement. » | Demandez au responsable de la ferme de saisir la récolte ou de changer votre rôle. |
