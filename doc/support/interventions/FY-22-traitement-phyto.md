---
id: FY-22
titre: "Traitement phyto : conformité, ZNT et délais"
produit: fourmy
mots_cles: [traitement, phyto, pulvérisation, produit phytosanitaire, AMM, E-Phy, usage, dose, dose maximale, cible, ZNT, DAR, délai avant récolte, DRE, délai de réentrée, mélange, IFT, conditions de pulvérisation, volume de bouillie, bouillie, cuve, préparation, feu rouge, agriculture biologique]
statut: publie
verifie_le: 2026-12-16
ecrans: [/f/:ferme/interventions/new, /f/:ferme/farm]
---

## Résumé

Pour un traitement, Fourmy contrôle chaque produit face au référentiel E-Phy de l'ANSES : usage autorisé sur la culture, dose, nombre d'applications, mélange, ZNT près de l'eau, délai avant récolte (DAR) et délai de réentrée (DRE), et compatibilité AB. Le bloc **Contrôle réglementaire** du formulaire affiche le résultat au fil de la saisie ; un **Feu rouge réglementaire** demande un motif pour enregistrer quand même. L'IFT est calculé ensuite.

![Fiche d'une pulvérisation : conditions de pulvérisation, parcelles traitées, carte avec la ZNT et bloc Contrôle réglementaire avec usage, dose, applications, ZNT et délai avant récolte.](../images/FY-22-controle-reglementaire-1.png)

## Étapes

1. Saisissez l'intervention de traitement (voir FY-20) et ajoutez les produits phyto en intrants.
2. **Cible du traitement (précise la dose, la ZNT et les délais)** : choisissez la cible par produit. Sans cible, la dose ne se contrôle que face à l'usage le plus permissif.
3. Au besoin : **Stade BBCH (facultatif)** et **Motifs (facultatif)** (herbicide, fongicide…). En AB, **Justification (Agriculture biologique)**.
4. Lisez **Contrôle réglementaire** : **Dose conforme**, ou les points à corriger. Les **Conditions de pulvérisation** indiquent les heures favorables (voir FY-17).
5. **Préparation de la bouillie** : le **Volume de bouillie (l/ha)** reprend celui du pulvérisateur ; corrigez-le au besoin. Choisissez **Cuves pleines** (des cuves pleines puis un reste) ou **Cuves égales**. Le tableau donne, cuve par cuve, l'eau et la quantité de chaque produit, puis la durée estimée du chantier.

## À savoir

- Le délai avant récolte et la réentrée sont donnés en clair : « Délai avant récolte : … j, récolte possible à partir du … », « Ré-entrée dans la parcelle possible le … ».
- La ZNT se vérifie avec l'eau autour de la ferme (BD TOPO de l'IGN), chargée depuis la page des produits phyto (voir FY-42), et avec les habitations et lieux vulnérables proches (voir FY-56). **Réduire la zone travaillée** retire la bande à ne pas traiter.
- Les seuils de vent, d'hygrométrie, de température et de pluie se règlent dans **Ma ferme › Préférences réglementaires**. Au-delà de 19 km/h (3 Beaufort), traiter est interdit : ce seuil ne se relâche pas.
- L'**IFT de l'intervention** se calcule en arrière-plan ; **Calculer maintenant** le force.
- Le volume de bouillie et la répartition s'enregistrent avec l'intervention ; sa fiche montre la préparation. Les cuves et la durée viennent des caractéristiques du pulvérisateur (voir FY-44) : sans capacité de cuve, seul le total s'affiche ; sans débit, pas de durée. En vigne, la largeur traitée vaut le nombre de rangs par passage × l'écartement de la plantation.
- Le registre phyto reprend chaque traitement (voir FY-50).

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| « … : pas de n° AMM, contrôle impossible. Rattachez le produit au référentiel. » | Rattachez le produit dans les produits phyto (voir FY-42). |
| « Aucun usage autorisé de … sur … » | Le produit n'est pas autorisé sur cette culture : changez de produit, ou vérifiez la culture de l'activité (voir FY-13). |
| « Culture inconnue sur … » | L'activité n'a pas de culture du registre : complétez-la (voir FY-13). |
| « Plus de … application(s) dans la campagne sur … » | Le nombre maximal d'applications est atteint. |
| « Mélange interdit : … » ou « … ne se mélange avec aucun autre produit (catégorie 5). » | Séparez les produits en deux interventions. |
| « Délai avant récolte de … j non respecté : … » | La récolte saisie est trop proche du traitement. |
| « ZNT de … m : cours d'eau non chargés autour de la ferme, distance non vérifiée. » | Chargez l'eau autour de la ferme (voir FY-42). |
| « ZNT bâtiments non respectée : … » | Alerte : **Réduire la zone travaillée**, ou enregistrez tel quel (voir FY-56). |
| « Dose non comparable au maximum autorisé (unité différente ou inconnue). » | Saisissez la dose dans l'unité de l'usage (l/ha, kg/ha). |
| « Contrôle indisponible pour le moment. » | Réessayez ; le référentiel E-Phy est momentanément injoignable. |
