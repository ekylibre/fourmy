---
id: FY-12
titre: "Plan 3D"
produit: fourmy
mots_cles: [3D, plan 3D, relief, paysage, rejeu, rejouer une intervention, vue en relief, végétation 3D, rangs, cuves, matériels suivis]
statut: publie
verifie_le: 2026-12-16
ecrans: [/f/:ferme/3d-plan]
---

## Résumé

**Cartes › Plan 3D** montre la ferme en relief : parcelles, végétation, bâtiments, haies et lignes électriques, avec la météo du jour. Il permet aussi de **rejouer** le parcours d'un matériel suivi par GPS sur une journée. Les couches s'affichent ou se masquent dans **Couches du plan 3D**.

## Les couches

- **Rangs de végétation (état observé ou simulé)** : hauteur et couleur des rangs d'après le NDVI Sentinel-2 et les interventions saisies ;
- **Phases des parcelles**, **Image satellite**, **Météo du jour** ;
- **Arbres et haies (IGN, BD TOPO)**, **Pylônes et lignes électriques (IGN, BD TOPO)** ;
- **Tous les matériels suivis (dernière position connue)** ;
- **Bande travaillée au rejeu (largeur de l'outil, couleur du travail)**.

## Rejouer une journée

1. Choisissez la date sur la frise (voir FY-08).
2. **Matériel à rejouer**, puis **Charger**.
3. Réglez la **Vitesse** et la **Caméra** ; déplacez l'**Instant du rejeu**.

L'outil attelé ce jour-là s'affiche s'il est connu (intervention réalisée, ou outil relié au GPS).

## À savoir

- L'orientation des rangs suit le grand axe de la parcelle ; corrigez-la dans la fiche de la parcelle, bloc **Rangs (plan 3D)** (voir FY-10).
- Chai : **Placer les cuves (choisir une cuve, puis cliquer dans son bâtiment)** et **Voir les cuves** (voir FY-32).
- Bâtiments : leur hauteur vient de l'IGN ou de **Ma ferme › Bâtiments** (6 m si elle manque, voir FY-73). Une cuve déplacée dans un autre bâtiment perd sa place : elle est en placement automatique, sans le badge **placée**, jusqu'à ce que vous la replaciez.
- Pour une vue simple et rapide des parcelles, préférez le Plan 2D (voir FY-11).

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| « Le relief IGN est momentanément indisponible : certaines zones s'affichent à plat. » | Réessayez plus tard ; le reste du plan fonctionne. |
| « Paysage indisponible (IGN). » ou **Paysage 3D non construit** | Les données IGN ne sont pas encore prêtes : revenez plus tard. |
| « Aucune position dans les 30 jours précédents. » | Le matériel n'a pas envoyé de position récemment (voir FY-28). |
| « Aucun outil attelé connu ce jour-là (intervention réalisée ou outil Traccar relié). » | Saisissez l'intervention réalisée avec son outil (voir FY-20). |
| **Erreur de rendu** | Rechargez la page ; sinon utilisez le Plan 2D. |
