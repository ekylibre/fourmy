---
id: FY-28
titre: "Traces GPS et parcours"
produit: fourmy
mots_cles: [GPS, trace, traces GPS, parcours, boîtier, Traccar, suivi des tracteurs, position, créer une intervention depuis la trace, temps de travail, outil annoncé]
statut: brouillon
verifie_le: 2026-12-11
ecrans: [/f/:ferme/equipments/:materiel, /f/:ferme/farm]
---

## Résumé

Quand les tracteurs ont un boîtier GPS relié à Fourmy (intégration Traccar, voir FY-60), leurs positions sont découpées en **parcours**. L'onglet **Parcours** de la fiche du matériel les liste : on y **crée l'intervention** préremplie (parcelles, horaires, matériels) ou on les ajoute à une intervention existante. Les positions servent aussi au Plan 2D, au rejeu du plan 3D et aux temps de travail.

## Créer une intervention depuis les parcours

1. Fiche du matériel (voir FY-44), onglet **Parcours**.
2. Choisissez la date, puis cochez un ou plusieurs parcours (**Sélectionner le parcours**).
3. **Créer l'intervention** : le formulaire arrive avec l'attelage, les périodes et les parcelles tirés des traces ; complétez le type et les intrants, puis enregistrez (voir FY-20).
4. Ou **Ajouter à une intervention** existante du jour.

## Réglages

**Ma ferme › Préférences › Parcours** : **Durée minimale d'un parcours**, **Distance minimale d'un parcours**, « Un arrêt de plus de… coupe le parcours », **Parcelle comptée si couverte à au moins**, seuil de mouvement pour les boîtiers sans signal « au travail ». Après enregistrement, les parcours libres sont recalculés.

## À savoir

- Un outil annoncé par le boîtier mais non relié à un matériel se rattache dans la fiche de l'outil (« Outil annoncé par Traccar »).
- Sur la fiche d'une intervention, **Parcours GPS rattachés** et **Revoir en 3D** montrent le travail réel (voir FY-12).

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| « Aucune intervention ce jour-là : créez-en une depuis les parcours. » | Utilisez **Créer l'intervention**. |
| « Parcours de plusieurs tracteurs : une intervention par tracteur. » | Sélectionnez les parcours d'un seul tracteur à la fois. |
| « Parcours déjà rattaché » | Ce parcours appartient déjà à une intervention. |
| Aucun parcours | Vérifiez l'intégration Traccar et le boîtier (voir FY-60). |
