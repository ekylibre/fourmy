---
id: FY-15
titre: "Télédétection (NDVI)"
produit: fourmy
mots_cles: [télédétection, satellite, Sentinel-2, NDVI, indice de végétation, image satellite, végétation, Copernicus, récolte probable, récoltes probables non saisies, nuage, couvert]
statut: brouillon
verifie_le: 2026-12-11
ecrans: [/f/:ferme/land-parcels/:parcelle]
---

## Résumé

Fourmy suit la végétation de chaque parcelle avec les images Sentinel-2 (indice NDVI, maille de 10 m), dans l'onglet **Végétation** de la fiche de la parcelle. Il repère aussi les chutes brutales de végétation qui ressemblent à une récolte non saisie : **Récoltes probables non saisies**. La télédétection demande l'intégration Copernicus, réglée dans **Intégrations** (voir FY-60).

## Lire la végétation d'une parcelle

Fiche de la parcelle (voir FY-10), onglet **Végétation** : courbe de l'indice sur les 12 derniers mois, **Années précédentes** pour comparer, et l'image du jour choisi. Les dates nuageuses sont marquées **Nuageux (écarté)**.

## Récoltes probables non saisies

Quand l'indice chute nettement entre deux images, Fourmy signale **Récolte probable non saisie** (au tableau de bord : **À vérifier : récoltes probables non saisies**).

- **Saisir la récolte** ouvre une intervention de récolte préremplie sur la parcelle (voir FY-21).
- **Ce n'est pas une récolte** retire le signalement (broyage, destruction de couvert…).

## À savoir

- La même imagerie sert aux cartes de modulation (voir FY-16) et à la hauteur des rangs du plan 3D (voir FY-12).
- Une image n'est utilisée que si la parcelle est assez dégagée de nuages.

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| **Télédétection non configurée** | Le responsable règle Copernicus : **Configurer Copernicus** (voir FY-60). |
| « Parcelle trop petite pour Sentinel-2 » | Sous quelques pixels de 10 m, la parcelle n'est pas suivie. |
| « Pas encore de mesure sur les 12 derniers mois. » | Les premières images arrivent après la configuration ; revenez dans quelques jours. |
| « Aucune image exploitable à cette date. » | Nuages ce jour-là : choisissez une autre date. |
