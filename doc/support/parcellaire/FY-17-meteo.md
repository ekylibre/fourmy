---
id: FY-17
titre: "Météo"
produit: fourmy
mots_cles: [météo, temps, pluie, vent, température, conditions de pulvérisation, créneau favorable, station météo, météo d'une intervention, prévisions]
statut: brouillon
verifie_le: 2026-12-11
ecrans: [/f/:ferme/land-parcels/:parcelle, /f/:ferme/interventions/new]
---

## Résumé

Fourmy affiche la météo de la ferme et de chaque parcelle (onglet **Météo** de la fiche), et l'enregistre avec les interventions. Pour un traitement, il calcule les **Conditions de pulvérisation** : heures favorables du jour et prochain créneau favorable. Les données viennent du fournisseur météo ou de la station réglés dans **Intégrations** (voir FY-60).

## Dans une intervention

La section **Météo** du formulaire reprend la météo du moment de l'intervention. Vous pouvez la corriger à la main ; **Reprendre la météo du fournisseur** remet les valeurs reçues.

Pour une pulvérisation, **Conditions de pulvérisation** indique par exemple « Ce jour-là : … h favorable(s) à la pulvérisation. » et le prochain créneau favorable. Les heures de l'intervention sont soulignées (voir FY-22).

## Sur une parcelle

Fiche de la parcelle (voir FY-10), onglet **Météo** : la météo au point de la parcelle. Le plan 3D affiche aussi la **Météo du jour** (voir FY-12).

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| « Météo indisponible pour le moment : saisie possible à la main. » | Saisissez la météo à la main, ou réessayez plus tard. |
| « Conditions de pulvérisation indisponibles pour le moment. » | Réessayez plus tard ; l'intervention s'enregistre quand même. |
| « Ce jour-là : aucune heure favorable à la pulvérisation. » | Vent, pluie ou température hors des seuils : choisissez un autre créneau. |
| « Aucun créneau favorable dans les … prochains jours. » | Pas de créneau prévu : surveillez les prévisions. |
