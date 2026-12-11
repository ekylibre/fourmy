---
id: FY-25
titre: "Corriger ou annuler une intervention"
produit: fourmy
mots_cles: [corriger, modifier une intervention, erreur de saisie, annuler une intervention, supprimer une intervention, correction, historique, motif, réaliser une intervention prévue]
statut: brouillon
verifie_le: 2026-12-11
ecrans: [/f/:ferme/interventions/:intervention]
---

## Résumé

Une intervention ne se supprime pas : elle se **corrige** ou s'**annule**, et chaque changement reste tracé dans son **Historique**. Sur la fiche de l'intervention, **Modifier** ouvre la saisie ; pour une intervention réalisée, l'enregistrement est une correction tracée. **Annuler…** la retire des stocks et des registres en gardant une trace et un motif.

## Corriger

1. Ouvrez l'intervention (liste **Interventions**, ou **Ouvrir la fiche**).
2. **Modifier**, changez ce qui est faux.
3. **Motif de la correction (facultatif)**, puis **Enregistrer la correction**.

Le stock et les registres se recalculent. L'**Historique** de la fiche montre qui a changé quoi, et quand.

## Réaliser une intervention prévue

Sur une intervention à planifier : **Réaliser** (ou **Réaliser…** depuis le Kanban). Le formulaire reprend ce qui était prévu ; complétez puis **Enregistrer la réalisation**.

## Annuler

1. **Annuler…** sur la fiche ou dans le Kanban.
2. Indiquez le **Motif**, puis confirmez **Annuler l'intervention** (**Garder** pour renoncer).

Le stock est rétabli et les parcours GPS rattachés redeviennent libres (voir FY-28). Une intervention annulée ne change plus de statut et ne se modifie plus. **Afficher les annulées** les montre dans la liste.

## À savoir

- Une intervention importée (Ekylibre, Geofolia, DAPLOS) se corrige de la même façon ; sa fiche indique son origine.
- Après une découpe de parcelle, une intervention sur la parcelle d'origine peut bloquer la validation de l'assolement (voir FY-14).

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| « Intervention annulée : elle ne se modifie plus. » | Saisissez une nouvelle intervention si besoin. |
| « Intervention déjà réalisée : utilisez « Modifier » pour la corriger. » | Ouvrez la fiche et utilisez **Modifier**. |
| « « En cours » se déduit de la date : modifiez la date depuis la fiche. » | Dans le Kanban, on ne déplace pas vers « En cours » : changez la date. |
| « Ce déplacement n'est pas possible. » | Ce changement de colonne n'est pas permis dans le Kanban ; passez par la fiche. |
| Le bouton **Modifier** n'apparaît pas | Votre rôle est en lecture seule (voir FY-04). |
