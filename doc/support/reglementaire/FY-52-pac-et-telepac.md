---
id: FY-52
titre: "PAC et dossier telepac"
produit: fourmy
mots_cles: [PAC, telepac, déclaration PAC, dossier PAC, îlot, îlots, parcelle PAC, code culture, alerte telepac, XML telepac, surface admissible, SNA, haie, jachère, IAE]
statut: brouillon
verifie_le: 2026-12-11
ecrans: [/f/:ferme/pac]
roles: [owner]
---

## Résumé

**Réglementaire › PAC** prépare la déclaration PAC de la campagne à partir des cultures de la campagne : îlots, parcelles, cultures et surfaces non agricoles. Fourmy la vérifie avec les codes d'alerte de telepac, puis produit le **Dossier telepac (XML)** à importer dans telepac. Seule la déclaration déposée dans telepac fait foi.

## Préparer la déclaration

1. Saisissez les cultures de la campagne : Fourmy retient la culture en place au 1er juin de chaque parcelle (voir FY-13 et FY-14). Importez la déclaration de l'an passé si besoin (voir FY-06).
2. **Réglementaire › PAC** › **Préparer la déclaration** de l'année.
3. Onglet **Ma déclaration** : **Récapitulatif**, **Parcelles par îlot**, **Récapitulatif par culture**.
4. Onglet **Carte** : cliquez un objet pour ouvrir sa fiche (culture, culture secondaire, jachère comptée en IAE, engagement de non-utilisation de produits phytosanitaires…). **Modifier le contour** demande un **Motif du changement de contour** (exigé par telepac).

Si l'assolement change ensuite, **Recalculer depuis l'assolement**.

## Vérifier et exporter

**Vérifications** liste les **Alertes bloquantes** et **Alertes informatives**, avec **Corriger** quand Fourmy sait le faire (par exemple **Rogner la parcelle à son îlot**). Les **Vérifications avant dépôt** doivent être cochées, puis exportez : **Dossier telepac (XML)**, **Récapitulatif (CSV)** ou **Imprimer (PDF)**.

## À savoir

- Demandeur, effectifs et demandes d'aides sont repris de la déclaration de départ : à revoir dans telepac.
- Une fois la déclaration déposée importée, Fourmy montre l'**Écart avec le brouillon** ; la déclaration déposée est en lecture seule.

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| « Corrigez d'abord les alertes bloquantes » | Traitez les **Alertes bloquantes**, puis exportez. |
| « Seul un contour d'un seul tenant se modifie sur la carte. » | Modifiez chaque morceau séparément, ou découpez la parcelle dans l'assolement (voir FY-10). |
| **Assolement modifié depuis la préparation** | **Recalculer depuis l'assolement**. |
| « Un brouillon de déclaration … existe déjà … » | Le brouillon est déjà préparé : **Recalculer depuis l'assolement**. |
