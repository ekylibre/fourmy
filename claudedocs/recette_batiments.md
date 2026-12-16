# Recette des bâtiments et lieux de stockage (issue #230)

*Préparée le 2026-12-16, avant l'ouverture de la PR (branche `feat/places-230`, lots BA1 à BA7). Lieu : dev.fourmy.org, après déploiement. Fermes : la ferme viticole de test (bâtiments repris d'Ekylibre), plus une ferme viticole créée vide pour B1. Rôles : propriétaire, plus un compte salarié pour B10.*

Chaque scénario donne le chemin, le geste et ce qu'on doit voir. Les numéros B renvoient aux jalons de `besoins_batiments.md` § 7. Une donnée saisie pour la recette est retirée à la fin (§ Z).

## 0. Avant la séance

1. **Déploiement** : la migration `0104_places_editing` est passée sur dev (journaux du conteneur API dans Dokploy).
2. **Reprise intacte** : sur la ferme viticole de test, **Stocks › Chai** montre les mêmes bâtiments et les mêmes cuves qu'avant le déploiement ; **Cartes › Plan 3D** place toujours les cuves dans leurs bâtiments.
3. **Repli** : **Ma ferme › Bâtiments** montre « Stock non localisé » avec le badge « créé par Fourmy » s'il existe ; son menu n'a pas **Retirer…**.
4. Noter ici le bâtiment occupé choisi pour B7 (deux cuves pleines au moins) : `__________`, et la cuve choisie pour B8 : `__________`.

## B1. Démarrer le chai sans reprise

1. Ferme vide (créée pour la recette, avec son siège dans **Ma ferme › Sites et cartes**). **Stocks › Chai** : encart « Pas encore de bâtiment ».
2. **Nouveau bâtiment** : la carte s'ouvre sur le siège.
3. Cliquer sur le chai réel dans la photo aérienne : contour en blanc, surface et hauteur IGN proposées, hauteur pré-remplie.
4. Nom « Chai », **Créer** : notification « Bâtiment « Chai » créé. ».
5. **Nouveau contenant** : **Bâtiment** = « Chai » ; créer « Cuve 1 », 5 000 l. La cuve apparaît sous « Chai ».
6. Temps de réponse du clic IGN : noter s'il dépasse 2 s (tuile hors cache au premier clic).

## B2. Bâtiment absent de l'IGN

1. **Ma ferme › Bâtiments › Nouveau lieu**, cliquer à côté de tout bâtiment : « Aucun bâtiment IGN à cet endroit ».
2. **Dessiner le contour**, cliquer quatre angles, revenir au premier point : « Contour dessiné : … m² ».
3. Laisser la hauteur vide, **Créer**. Dans le tableau : « 6 m (estimée) ». Au plan 3D, le bâtiment apparaît avec la hauteur estimée.

## B3. Local dans un bâtiment

1. **Nouveau lieu**, nature **Local**, nom « Chai à barriques », **Dans le bâtiment** = « Chai », sans contour. **Créer** reste grisé tant que le bâtiment n'est pas choisi.
2. Dans le tableau, la ligne est en retrait sous « Chai ».
3. **Stocks › Chai › Nouveau contenant** : « Chai à barriques » est proposé dans **Bâtiment**.

## B4. Lieu de stockage

1. **Stocks › Nouveau lieu de stockage** : nature **Lieu de stockage** déjà choisie. « Magasin phyto », dans « Hangar », **Créer**.
2. Il apparaît sous « Hangar » dans Ma ferme. Écart connu (F11) : aucun écran d'entrée en stock ne permet encore d'y ranger un produit ; on vérifie seulement qu'il est choisi comme destination lors d'un retrait (B7).

## B5. Renommer

1. Menu **…** d'un bâtiment repris d'Ekylibre › **Renommer** → « Cuverie inox ».
2. Le nouveau nom s'affiche : au chai, sur la carte (panneau du bâtiment et recherche « cuverie »), au plan 3D, dans la colonne « Lieu » des stocks, et sur une intervention passée qui le cite.

## B6. Corriger un contour à une date

1. Menu **…** du hangar › **Modifier**, **À partir du** = 01/01/2027, **Redessiner le contour** plus grand, **Enregistrer** : « Lieu modifié à partir du 01/01/2027. ».
2. Frise au 31/12/2026 : ancien contour (carte et plan 3D). Frise au 02/01/2027 : nouveau contour, badge IGN disparu (source « manuel »).
3. Variante : **Modifier** avec le premier jour de la version en cours corrige sans nouvelle version (« Lieu corrigé. »).

## B7. Retirer un bâtiment occupé

1. Menu **…** du bâtiment noté au § 0 › **Retirer…**, **Retiré le** = 31/12/2026.
2. L'aperçu liste les cuves avec leur volume, le stock rangé là, les locaux ; destinations proposées : le bâtiment le plus proche.
3. Choisir les destinations (une cuve vide peut être **Réformée**), **Retirer le 31/12/2026**.
4. Frise au 30/12/2026 : le bâtiment et ses cuves à leur place. Frise au 01/01/2027 : le bâtiment n'existe plus ; les cuves et leur vin sont dans la destination (volumes inchangés), le stock y est transféré (deux mouvements « transfert » dans l'historique du lot).
5. Variante bloquante : choisir une date antérieure à un mouvement de stock au bâtiment : message « … mouvement(s) de stock au lieu après le … », bouton grisé.

## B8. Déménager une cuve

1. **Stocks › Chai**, cliquer la cuve du § 0 › **Déplacer**, **Vers** = un autre bâtiment, **À partir du** = 15/03/2027.
2. Frise au 01/03/2027 : la cuve dans l'ancien bâtiment. Frise au 20/03/2027 : dans le nouveau, contenu identique.
3. Plan 3D au 20/03/2027 : la cuve est dans le nouveau bâtiment, sans le badge « placée » ; la replacer à la main.
4. **Modifier** la cuve : le bâtiment est en lecture seule, avec **Déplacer…**.

## B9. Supprimer une erreur

1. Créer « Chai » en double par erreur, **Supprimer** : il disparaît.
2. **Supprimer** sur un bâtiment qui a des cuves : refus « Ce lieu est cité par des contenants … : retirez-le plutôt à une date. ».

## B10. Droits

Avec le compte salarié : **Ma ferme › Bâtiments** visible, sans **Nouveau lieu** ni menu **…** ; pas de **Nouveau bâtiment** sur la carte, au chai ou dans les stocks ; le panneau d'un bâtiment sur la carte montre son contenu, sans **Renommer**, **Modifier** ni **Retirer…** ; la fiche d'une cuve n'a pas **Déplacer**.

## Z. Après la séance

- Supprimer la ferme vide de B1 (ou la garder pour une démo, au choix de l'utilisateur).
- Sur la ferme de test : annuler B6 (corriger la version), redéplacer la cuve de B8 si besoin. B7 ne s'annule pas : choisir un bâtiment qui peut rester retiré, ou le faire sur une copie de la ferme.
- Reporter dans l'issue #230 : ce qui passe, les écarts, le temps du clic IGN (B1).
