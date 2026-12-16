---
id: FY-06
titre: "Reprendre son historique (Ekylibre, DAPLOS, Geofolia, TelePAC, CVI)"
produit: fourmy
mots_cles: [importer, import, reprendre mes données, historique, sauvegarde Ekylibre, Geofolia, DAPLOS, EDI, TelePAC, dossier PAC, CVI, casier viticole, annuler un import, fichier refusé, migration]
statut: publie
verifie_le: 2026-12-16
ecrans: [/f/:ferme/imports, /f/:ferme/onboarding]
roles: [owner]
---

## Résumé

Fourmy reprend vos données depuis les exports de vos logiciels : sauvegarde Ekylibre, Geofolia, EDI DAPLOS, dossier TelePAC et CVI. À la création de la ferme, l'assistant de démarrage s'en charge (voir FY-03). Ensuite, **Interopérabilité › Imports** permet d'ajouter un fichier, de lire le rapport d'un import ou de l'annuler. Cet écran est réservé au responsable de la ferme.

## Obtenir chaque fichier

| Fichier | Où l'obtenir | Ce qu'il apporte |
|---|---|---|
| Sauvegarde Ekylibre (.zip) | Ekylibre › Administration › Sauvegardes › « Créer une sauvegarde », puis la télécharger | Toute la ferme : parcelles, activités, interventions, matériels, stocks |
| Geofolia (.zip) | Geofolia › Export › « Parcelles et Interventions complet » | Parcelles, cultures, interventions, produits, historique des cultures |
| EDI DAPLOS (.dap) | Votre logiciel de traçabilité ou votre coopérative | Complète Geofolia, ou le remplace |
| TelePAC (.xml) | TelePAC › « Téléprocédures » › dossier PAC de la campagne › « Exporter le dossier » | Îlots, parcelles PAC, haies et arbres déclarés |
| CVI (CSV) | Portail des Douanes › casier viticole › « Données foncier – fiche de compte » | Plantations de vigne : cépage, porte-greffe, année, écartements |

## Importer un fichier

1. **Interopérabilité › Imports**.
2. **Choisir un fichier**, puis vérifiez l'aperçu et cochez **Ce fichier concerne bien ma ferme** (ou **Ce CVI est bien celui de ma ferme**).
3. **Importer** (ou **Lancer l'import** pour une sauvegarde Ekylibre).

Le **Rapport** de l'import liste ce qui a été repris et les **Lignes non reprises**.

## Annuler un import

Dans la liste des imports : **Annuler l'import**, puis confirmez **Annuler cet import ?**. Ce que l'import a créé (parcelles, cultures, interventions, articles…) est supprimé, sauf ce qui a été modifié ou utilisé depuis.

## À savoir

- Les fichiers se complètent : ce qu'un fichier précédent a déjà apporté n'est pas doublé.
- Un dossier TelePAC importé sert aussi à la déclaration PAC (voir FY-52), un CVI aux plantations (voir FY-30).
- Les bâtiments arrivent avec la sauvegarde Ekylibre. Sans sauvegarde, ou pour un bâtiment qui manque, créez-le dans Fourmy (voir FY-73).

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| « Fichier refusé » | Le format n'est pas reconnu : vérifiez que c'est bien l'export décrit ci-dessus (.zip, .xml, .dap, .csv). |
| « Réservé au responsable de la ferme. » | Demandez au responsable de faire l'import. |
| Des lignes dans **Lignes non reprises** | Elles n'ont pas d'équivalent dans Fourmy : saisissez-les à la main si besoin. |
