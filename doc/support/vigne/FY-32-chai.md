---
id: FY-32
titre: "Chai"
produit: fourmy
mots_cles: [chai, cuve, cuves, fût, fûts, contenant, soutirage, assemblage, pressurage, débourbage, fermentation, ajout œnologique, inventaire de cuve, livraison en vrac, relevé d'analyse, réformer]
statut: brouillon
verifie_le: 2026-12-11
ecrans: [/f/:ferme/cellar, /f/:ferme/interventions/new]
filieres: [vigne]
---

## Résumé

**Stocks › Chai** montre les contenants (cuves, fûts) de chaque bâtiment, leur contenu et leur composition à la date de la frise. Les mouvements de vin se saisissent comme des interventions de chai : **Pressurage**, **Débourbage**, **Fermentation (levurage, suivi)**, **Soutirage partiel**, **Soutirage complet**, **Assemblage**, **Ajout œnologique**, **Inventaire de cuve**, **Livraison en vrac**. Fourmy suit l'origine du contenu, de la parcelle à la cuve.

## Créer les contenants

1. **Stocks › Chai** (les bâtiments viennent de la reprise Ekylibre : voir FY-06).
2. **Nouveau contenant** : **Nom**, **Numéro peint (facultatif)**, **Bâtiment**, **Capacité (l)**, **Matériau**, **Mise en service**. Pour un fût : origine du bois, chauffe, année.
3. **Fûts en série** crée plusieurs fûts d'un coup (**Préfixe**, **Du n°**, **Au n°**).

**Réformer** retire un contenant à une date ; son historique reste consultable sur la frise.

## Saisir une opération

1. **Interventions** › **Nouvelle intervention**, choisissez l'opération de chai (voir FY-20).
2. **Contenants sources** et **Volume prélevé**, puis **Contenants de destination**. Au besoin **Pertes (facultatif)** (lies, bourbes ; par défaut, le prélevé moins les destinations) et **Marc (facultatif)** pour un pressurage.
3. Pour un inventaire : **Volumes mesurés** par contenant, avec le TAV.
4. Enregistrez : contenus et compositions se mettent à jour.

## Consulter une cuve

Cliquez un contenant : **Composition**, **Origine du contenu**, **Derniers mouvements**, **Courbe de fermentation** et **Relevés d'analyse**. Dans le plan 3D, les cuves se placent dans leur bâtiment (voir FY-12).

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| « Ajoutez d'abord un bâtiment pour y ranger des contenants. » | Les bâtiments ne se créent pas encore dans Fourmy : ils viennent de la reprise Ekylibre (voir FY-06). Sinon, écrivez au support (voir FY-05). |
| « Choisissez au moins un contenant source. » / « … de destination. » | Complétez les contenants de l'opération. |
| « Soutirage complet : la cuve source est vidée, sans volume à saisir. » | Ne saisissez pas de volume prélevé, ou choisissez **Soutirage partiel**. |
| « Indiquez le volume mesuré d'au moins un contenant. » | Inventaire : saisissez au moins un volume. |
| **Mélange interdit** | Le contrôle d'appellation refuse ce mélange : vérifiez les contenants (voir FY-55). |
| « Aucun contenant à cette date. » | Changez la date de la frise, ou créez les contenants. |
