---
id: FY-10
titre: "Parcelles : créer, découper, fusionner, renommer"
produit: fourmy
mots_cles: [parcelle, créer une parcelle, nouvelle parcelle, dessiner une parcelle, parcelle PAC, cadastre, découper, diviser une parcelle, fusionner, regrouper, renommer une parcelle, fiche de la parcelle, surface, eau à proximité, ZNT]
statut: publie
verifie_le: 2026-12-16
ecrans: [/f/:ferme/land-parcels/new, /f/:ferme/land-parcels/:parcelle, /f/:ferme/crop-plan/:annee, /f/:ferme/map]
roles: [owner]
---

## Résumé

Une parcelle se crée en cliquant dans le champ : Fourmy propose la parcelle PAC et les parcelles cadastrales de ce point. Elle se **découpe** ou se **fusionne** dans l'assolement, à une **Date d'effet** (voir FY-14). Sa fiche rassemble cultures déclarées, cadastre, eau à proximité, végétation, sol, météo et interventions. Ces actions sont réservées au responsable de la ferme.

![Fiche d'une parcelle, onglet Général : carte de la parcelle, cultures par campagne, certifications, identité et rangs pour le plan 3D.](../images/FY-10-fiche-parcelle-1.png)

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

## Renommer une parcelle

1. Sur la fiche de la parcelle, **Renommer** (aussi depuis le panneau de la carte et le crayon de la liste de l'assolement).
2. Saisissez le **Nouveau nom**. Fourmy montre les cultures et les plantations de la parcelle avec leur nom proposé, par campagne.
3. Cochez celles à renommer : la campagne en cours et les suivantes sont cochées ; les campagnes passées et les noms **saisis à la main** ne le sont pas.
4. **Renommer**, ou **Renommer seulement la parcelle** pour ne rien changer d'autre.

Le renommage ne change ni la forme ni la surface de la parcelle. Les registres affichent les noms actuels. Noms des cultures et convention de la ferme : voir FY-18.

## La fiche de la parcelle

Onglets : **Général**, **Cultures** (déclarées à la PAC depuis 2015 et productions dans Fourmy), **Cadastre**, **Eau à proximité** (cours d'eau et plans d'eau à moins de 250 m, pour les ZNT), **Végétation** (voir FY-15), **Sol**, **Météo** (voir FY-17), **Interventions**, **Itinéraire technique**, et **Plantations** pour la vigne. **Actualiser PAC et cadastre** recharge les références de l'IGN.

## À savoir

- Seul le responsable de la ferme renomme une parcelle.
- La recherche de parcelle (carte, assolement, choix des parcelles d'une intervention) trouve aussi une parcelle par le nom de ses cultures et de ses plantations : « merlot » trouve la parcelle plantée en merlot.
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
