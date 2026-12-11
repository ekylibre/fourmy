---
id: FY-10
titre: "Parcelles : créer, découper, fusionner, renommer"
produit: fourmy
mots_cles: [parcelle, créer une parcelle, nouvelle parcelle, dessiner une parcelle, parcelle PAC, cadastre, découper, diviser une parcelle, fusionner, regrouper, renommer une parcelle, fiche de la parcelle, surface, eau à proximité, ZNT]
statut: brouillon
verifie_le: 2026-12-11
ecrans: [/f/:ferme/land-parcels/new, /f/:ferme/land-parcels/:parcelle, /f/:ferme/crop-plan/:annee]
roles: [owner]
---

## Résumé

Une parcelle se crée en cliquant dans le champ : Fourmy propose la parcelle PAC et les parcelles cadastrales de ce point. Elle se **découpe** ou se **fusionne** dans l'assolement, à une **Date d'effet** (voir FY-14). Sa fiche rassemble cultures déclarées, cadastre, eau à proximité, végétation, sol, météo et interventions. Ces actions sont réservées au responsable de la ferme.

![Fiche d'une parcelle, onglet Général : carte de la parcelle, activités par campagne, certifications, identité et rangs pour le plan 3D.](../images/FY-10-fiche-parcelle-1.png)

## Créer une parcelle

1. **Activités**, puis les **Parcelles** d'une activité, et **Nouvelle parcelle sur la carte**.
2. Cliquez dans le champ. Fourmy cherche les parcelles PAC et cadastrales de ce point ; les parcelles existantes sont en jaune.
3. Choisissez la **Forme de la parcelle** proposée, puis le **Nom**, la **Campagne** et l'**Activité** (proposée d'après la culture déclarée à la PAC).
4. **Créer la parcelle**.

## Découper ou fusionner

Dans l'assolement de la campagne (**Activités** › **Modifier l'assolement**…) :

- **Découper** : tracez une ligne qui commence et finit hors de la parcelle, double-cliquez pour finir, puis nommez les morceaux ;
- **Fusionner** : choisissez plusieurs parcelles (Maj + glisser), puis **Fusionner**.

Les découpes et fusions sont appliquées à la validation de l'assolement. Les nouvelles parcelles existent à partir de la **Date d'effet** ; la parcelle d'origine reste telle quelle avant. **Annuler la découpe** ou **Retirer la dernière** défont une opération en cours.

## La fiche de la parcelle

Onglets : **Général**, **Cultures** (déclarées à la PAC depuis 2015 et productions dans Fourmy), **Cadastre**, **Eau à proximité** (cours d'eau et plans d'eau à moins de 250 m, pour les ZNT), **Végétation** (voir FY-15), **Sol**, **Météo** (voir FY-17), **Interventions**, **Itinéraire technique**, et **Plantations** pour la vigne. **Actualiser PAC et cadastre** recharge les références de l'IGN.

## À savoir

- Renommer une parcelle n'est pas encore possible à l'écran, sauf pour les morceaux d'une découpe : écrivez au support si besoin (voir FY-05).
- Une parcelle peut porter plusieurs activités dans la campagne (cultures successives) : voir FY-13.

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| « Aucune parcelle PAC ni cadastrale à ce point. » | Cliquez ailleurs dans le champ, ou vérifiez le fond de carte. |
| « API Carto de l'IGN injoignable en partie : propositions incomplètes. » | Réessayez un peu plus tard. |
| « Parcelle en plusieurs morceaux : non découpable ici » | La parcelle est déjà en plusieurs morceaux : elle ne se découpe pas dans l'assolement. |
| « Choisissez au moins deux surfaces à fusionner. » | Sélectionnez au moins deux parcelles (Maj + glisser). |
| « Ces surfaces ne se touchent pas : impossible de les fusionner. » | Seules des parcelles voisines se fusionnent. |
| Validation bloquée après une découpe | Une intervention réalisée ou prévue sur la parcelle d'origine après la date d'effet bloque la validation : reportez-la (voir FY-14). |
