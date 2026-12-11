---
id: FY-03
titre: "Assistant de démarrage"
produit: fourmy
mots_cles: [assistant, démarrage, mise en route, première connexion, bienvenue, créer ma ferme, importer mes données, mes fichiers, rapprochements, paramétrage, votre ferme est prête, Sirene, SIRET]
statut: brouillon
verifie_le: 2026-12-11
ecrans: [/onboarding, /f/:ferme/onboarding]
roles: [owner]
---

## Résumé

L'assistant de démarrage crée votre ferme et y reprend vos données en quelques étapes : **Ma ferme**, **Mes fichiers**, **Aperçu**, **Rapprochements**, **Vigne** (si vous déposez un CVI), **Paramétrage**, **Import**, **Fin**. Rien n'est écrit dans Fourmy avant l'étape **Import**, et votre progression est enregistrée : vous pouvez revenir plus tard.

## Étapes

1. **Ma ferme** : le **Nom de la ferme**, puis la **Raison sociale** ou le **SIRET** (proposés par l'annuaire **Sirene (INSEE)**), l'adresse et le **N° PACAGE**.
2. **Mes fichiers** : déposez les exports de vos logiciels. Chacun est lu tout de suite et l'écran dit ce qu'il apportera (voir FY-06 pour obtenir chaque fichier) :
   - **Sauvegarde Ekylibre (.zip)** : toute la ferme Ekylibre ;
   - Geofolia « Parcelles et Interventions complet » (.zip) ;
   - EDI DAPLOS (.dap) ;
   - TelePAC, dossier PAC de la campagne (.xml) ;
   - CVI, « Données foncier – fiche de compte » (CSV).
3. **Aperçu** : ce que chaque fichier apportera. Les fichiers se complètent : ce qu'un fichier précédent a déjà apporté n'est pas doublé.
4. **Rapprochements** : **Cultures → activités** (nommez vos activités comme d'habitude, avec leur **Production de référence**) et les **Personnes** à reprendre.
5. **Vigne** : vos plantations du CVI et les parcelles qui les portent ; vérifiez sur la carte celles que Fourmy n'a pas rattachées seul.
6. **Paramétrage** : les réglages courants (siège, cartes, chai…), modifiables ensuite dans **Ma ferme**.
7. **Import** : les fichiers sont écrits un par un. **Votre ferme est prête** propose ensuite des liens vers le **Tableau de bord**, la **Carte des parcelles**, les **Interventions**, le **Registre phytosanitaire**…

## À savoir

- Sans fichier, l'assistant crée une ferme vide : vous saisissez ensuite parcelles et activités (voir FY-10 et FY-13).
- Chaque fichier est écrit d'un bloc : en cas d'erreur, rien n'est écrit pour ce fichier et vous pouvez le relancer.
- Un import se consulte et s'annule ensuite dans **Interopérabilité › Imports** (voir FY-06).

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| « Cette étape a rencontré une erreur » | Votre progression est enregistrée : réessayez, rechargez la page ou revenez plus tard. |
| « Fourmy a été mis à jour » | Rechargez la page pour continuer. |
| « Adresse du siège non reconnue » | Corrigez l'adresse ; le point du siège se règle aussi à l'étape **Paramétrage**. |
| « Aucun fichier à importer. » | Déposez au moins un fichier, ou continuez pour créer une ferme vide. |
