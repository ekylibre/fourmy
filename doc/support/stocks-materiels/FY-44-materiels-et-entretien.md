---
id: FY-44
titre: "Matériels et entretien"
produit: fourmy
mots_cles: [matériel, matériels, tracteur, outil, nouveau matériel, fiche matériel, compteur, heures moteur, relevé, entretien, plan d'entretien, vidange, révision, échéance, pièces, pièces à commander, attelage type, avatar 3D, alambic, onglet Chai, pressoir, pompe, pulvérisateur, cuve, débit de chantier, volume de bouillie]
statut: publie
verifie_le: 2026-12-26
ecrans: [/f/:ferme/equipments, /f/:ferme/equipments/:materiel, /f/:ferme/maintenance]
---

## Résumé

Le menu **Matériels** liste tracteurs, outils et matériels de chai. La fiche d'un matériel rassemble identité, compteur d'heures, plan d'entretien, pièces, fiche technique, historique des interventions, parcours GPS et avatar 3D. **Entretien** donne les échéances de tous les matériels et les **Pièces à commander**.

![Liste des matériels avec les boutons Attelages types, Entretien et Nouveau matériel.](../images/FY-44-materiels-1.png)

## Créer un matériel

1. **Matériels** › **Nouveau matériel** (responsable de la ferme).
2. **Type** (il porte l'avatar 3D de base), **Marque**, **Modèle**, **N° de série**, **Année**, **Compteur d'heures**, **Mise en service**.
3. Au besoin : **Identifiant Traccar** et **Outil annoncé par Traccar** (voir FY-28).

## La fiche du matériel

Onglets : **Général**, **Chai**, **Entretien**, **Pièces**, **Technique**, **Relevés**, **Historique**, **Parcours**, **3D**. L'onglet **Chai** apparaît sur une ferme qui a de la vigne, ou pour un matériel déjà déclaré alambic, pressoir ou pompe : **Modifier**, puis **Alambic** (**Chaudière (hl)**, **Charge (hl)**, **Première chauffe seulement**), **Pressoir** ou **Pompe** (leur type). Pour un alambic, l'onglet donne aussi ses chauffes de la campagne (premières et bonnes, charge, alcool pur sorti, dernière chauffe, date limite) et le lien **Voir la campagne** (voir FY-33). Pour un pulvérisateur : bloc **Réduction de dérive** (**Aucune**, **66 %**, **75 %**, **90 %**), qui réduit la ZNT riverains avec la charte de la ferme (voir FY-56), puis bloc **Caractéristiques** : **Capacité de la cuve (l)**, **Volume de bouillie habituel (l/ha)**, **Vitesse d'avancement (km/h)**, **Rendement de chantier (%)**, **Débit de chantier (ha/h)**, **Rangs traités par passage (vigne)** et **Largeur de travail (m)**. Le **Débit de chantier** s'affiche **saisi**, ou **calculé** avec la largeur, la vitesse et le rendement (70 % si vide). Ces valeurs préparent la bouillie à la saisie d'un traitement (voir FY-22). Seul le responsable de la ferme les modifie.

**Relevé** saisit les heures du compteur (**Date et heure**, **Heures moteur**). Une erreur se corrige avec « C'est une correction » ; un compteur changé avec **Compteur remplacé**.

## Entretien

- Onglet **Entretien** : le **Plan d'entretien** (opérations, périodicité en heures ou en mois, dernière réalisation, prochaine échéance). **Amorcer le plan** donne une date de départ à toutes les opérations (par exemple une révision complète à l'achat) ; **Dernière fois** la règle opération par opération.
- **Réaliser** ou **Planifier** une opération crée l'intervention d'entretien. Une réparation (entretien curatif) demande le **Problème constaté**.
- **Matériels** › **Entretien** : **Échéances d'entretien** de toute la ferme, et **Pièces à commander** sur un horizon (**Exporter (CSV)**).
- Seuils « bientôt » et alerte par e-mail : **Ma ferme › Préférences › Entretien**.

## Attelages types

**Matériels** › **Attelages types** : vos compositions habituelles (tracteur, puis outils, et intervenants). À la saisie d'une intervention en attelages, un clic remplit les matériels et les intervenants (voir FY-20).

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| « Pas de plan d'entretien. Importez la base matériel (Imports), ou ajoutez des opérations. » | **Nouvelle opération**, ou importez la base matériel (voir FY-06). |
| **Échéances à renseigner** | Indiquez « Dernière fois » dans l'onglet **Entretien** du matériel. |
| « Valeur inférieure au relevé du … » (**Relevé refusé**) | Erreur de saisie ou compteur changé : cochez « C'est une correction », choisissez le motif, puis enregistrez. |
| « Une correction de compteur doit être motivée. » | Choisissez **Saisie précédente fausse** ou **Compteur remplacé**. |
| « Ce matériel n'a pas de compteur. » | Renseignez le **Compteur d'heures** sur la fiche. |
| « Un attelage type porte déjà ce nom. » | Choisissez un autre nom. |
