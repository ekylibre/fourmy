---
id: FY-50
titre: "Registre phyto"
produit: fourmy
mots_cles: [registre phyto, registre phytosanitaire, cahier phyto, registre d'utilisation, export du registre, CSV réglementaire, SIRET, détenteur, IFT, bilan IFT, contrôle, PDF]
statut: publie
verifie_le: 2026-12-16
ecrans: [/f/:ferme/register]
---

## Résumé

**Réglementaire › Registre phyto** tient le registre d'utilisation des produits phytopharmaceutiques de la campagne, au format réglementaire (arrêté du 24/12/2025 et notice du ministère de l'Agriculture) : une ligne par produit et par parcelle traitée. Il se remplit tout seul à partir des traitements saisis (voir FY-22). La même page donne le **Bilan IFT** de la ferme et par parcelle.

![Registre phytosanitaire de la campagne 2025 : IFT de la ferme, bouton Exporter en CSV et lignes par produit et par parcelle traitée.](../images/FY-50-registre-phyto-1.png)

## Consulter et exporter

1. **Réglementaire › Registre phyto**, choisissez la **Campagne**.
2. Onglet **Format réglementaire** : date, heures, localisation, culture (OEPP), stade BBCH, produit, **N° AMM**, dose, cible.
3. Exportez : **CSV réglementaire**, **JSON complet**, ou **Imprimer ou PDF**.

La surface d'une ligne est la surface travaillée : une parcelle réduite de la ZNT (voir FY-56) n'y compte que pour sa zone traitée.

Une ligne marquée « à compléter » signale une information manquante dans l'intervention (cible, culture, stade…) : corrigez l'intervention (voir FY-25), le registre suit.

## Détenteur du registre

**Modifier le détenteur** : **SIRET** (14 chiffres, obligatoire sur chaque ligne) et **PACAGE** (9 chiffres, facultatif), puis **Valider**.

## Bilan IFT

L'indicateur de fréquence de traitements est calculé par l'API IFT du ministère de l'Agriculture : **IFT de la ferme** (moyenne) et **IFT par parcelle**. Le détail par intervention est sur sa fiche (voir FY-22).

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| « SIRET du détenteur non renseigné : il est obligatoire sur chaque ligne … » | **Modifier le détenteur** et saisissez le SIRET. |
| « Aucun traitement phytosanitaire sur cette campagne » | Vérifiez la campagne choisie ; seuls les traitements réalisés y figurent. |
| **Export impossible** | Réessayez ; si le problème persiste, écrivez au support (voir FY-05). |
| Une culture « non renseigné » | Complétez la **Culture (registre phyto)** de l'activité (voir FY-13). |
