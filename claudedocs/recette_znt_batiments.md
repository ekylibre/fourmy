# Recette de la ZNT riverains et bâtiments (issue #222)

*Préparée le 2026-12-16, avant l'ouverture de la PR (branche `feat/znt-222`, lots ZB1 à ZB6). Lieu : dev.fourmy.org, après déploiement. Ferme : la ferme viticole de test, dans la même séance que les recettes du renommage (#221, `recette_renommage_parcelles.md`) et des bâtiments (#230, `recette_batiments.md`). Rôles : propriétaire, plus un compte salarié pour Z12.*

Chaque scénario donne le chemin, le geste et ce qu'on doit voir. Les numéros Z renvoient aux récits de `besoins_znt_batiments.md` § 6. Une donnée saisie pour la recette est retirée à la fin (§ Fin).

## 0. Avant la séance

1. **Déploiement** : les migrations `0105_znt_receptors`, `0106_znt_settings` et `0107_phyto_register_worked_area` sont passées sur dev (journaux du conteneur API dans Dokploy).
2. **Registre avant** : **Réglementaire › Registre phyto**, campagne en cours : noter la surface de deux lignes, l'une d'un traitement partiel (surface travaillée saisie), l'autre d'un traitement sur parcelle entière. Après déploiement, la première doit donner la surface travaillée, la seconde rester la surface de la parcelle.
3. **Bâtiments chargés** : **Ma ferme › Préférences › Pulvérisation**, bloc **Bâtiments sensibles autour des parcelles** : « Dernier chargement IGN : … ». S'il dit « pas encore chargés », **Recharger depuis l'IGN** et noter le temps : `______ s` et le nombre d'objets : `______`.
4. Choisir une vigne avec une maison voisine à moins de 10 m de son bord (photo aérienne) : `__________` ; une parcelle bordée d'un cours d'eau et d'une habitation, pour Z8 : `__________`.

## Z1. Riverain en vigne

1. **Interventions › Nouvelle intervention**, **Pulvérisation**, la vigne choisie, un fongicide sans mention de danger H340, H350, H360, une dose.
2. **Contrôle réglementaire** : alerte orange « ZNT bâtiments non respectée : Habitation … à … m de …, ZNT de 10 m (10 m (culture haute)) ».
3. Mode **Carte** des parcelles : la bande orange couvre la partie de la vigne près de la maison ; la maison est en brun.
4. **Enregistrer** : pas de demande de motif (alerte, pas feu rouge).

## Z2. Charte et pulvérisateur

1. **Ma ferme › Préférences › Pulvérisation**, bloc **ZNT riverains et bâtiments** : cocher **Charte d'engagements départementale approuvée**, **Département** = celui de la ferme, **Enregistrer**.
2. **Matériels**, fiche du pulvérisateur : **Réduction de dérive** = **66 %**.
3. Reprendre la saisie de Z1 avec ce pulvérisateur en matériel : « ZNT riverains de 5 m respectée (… réduite à 5 m (charte …, pulvérisateur à 66 %)) » si la maison est au-delà de 5 m. Sans le pulvérisateur : de nouveau 10 m.

## Z3. Produit le plus dangereux

Avec un produit portant H350 (ou un produit coché **Perturbateur endocrinien** dans **Distances par produit**) : « ZNT de 20 m (20 m (produit CMR 1, sans réduction possible)) », même avec la charte et le pulvérisateur de Z2.

## Z4. Lieu vulnérable

1. Bloc **Bâtiments sensibles** : repérer une école ou une maison de retraite IGN (légende **Lieu accueillant des personnes vulnérables**), s'il y en a une près d'une parcelle.
2. **Ajouter un lieu**, catégorie **Lieu accueillant des personnes vulnérables**, libellé « Crèche recette », **Pointer** à moins de 10 m d'une parcelle, **Enregistrer le lieu**.
3. Pulvérisation sur cette parcelle : alerte avec la distance des lieux vulnérables, la charte et le pulvérisateur ne la réduisent pas.

## Z5. Bâtiment de la ferme

1. **Ma ferme › Bâtiments**, **Modifier** la maison d'habitation de la ferme : **Usage** = **Habitation** ; le hangar : **Usage** = **Stockage**. La colonne **Usage** les montre.
2. Pulvérisation sur la parcelle voisine de la maison : alerte « Habitation de la ferme « … » à … m ». Près du hangar : pas d'alerte.

## Z6. Élevage

Dans le bloc **Bâtiments sensibles**, cliquer un bâtiment voisin, **Reclasser** en **Bâtiment d'élevage** ; **Bâtiments d'élevage** = 10 m dans le réglage, **Enregistrer**. Une pulvérisation à moins de 10 m : alerte. Puis **Revenir au classement IGN**.

## Z7. Zone travaillée réduite

1. Saisie de Z1 (sans le pulvérisateur de Z2) : **Réduire la zone travaillée**.
2. Aperçu : la vigne, **Avant**, **Après**, **Retiré** (quelques dizaines de m²). Noter : `______ ha → ______ ha`.
3. **Garder la parcelle entière** : rien ne change, l'alerte reste.
4. **Réduire la zone travaillée**, **Appliquer** : le contrôle repasse au vert ; en mode **Carte**, la parcelle porte **réduite (ZNT)**, la surface « zone … sur … ».
5. **Enregistrer**. Fiche de l'intervention : la cible a le badge **réduite (ZNT)**, la colonne **Travaillé** donne la surface réduite, la dose totale suit.
6. **Réglementaire › Registre phyto** : la ligne donne la surface réduite.
7. Rouvrir en modification, redessiner la zone à la main sur la carte : le badge disparaît.

## Z8. Eau et bâtiments ensemble

Sur la parcelle choisie pour Z8, avec un produit qui a une ZNT eau : **Réduire la zone travaillée** retire la bande du cours d'eau et celle de la maison ; un fossé ne retire rien.

## Z9. Intervention prévue et assistant

1. **Planifier** une pulvérisation sur la vigne de Z1 à une date à venir : même alerte, même bouton de réduction.
2. Depuis Claude (connecteur Fourmy), proposer la même pulvérisation avec « réduis la zone pour la ZNT » : la proposition arrive avec la zone réduite. En l'ouvrant dans Fourmy, la parcelle porte **réduite (ZNT)**.

## Z10. Mobile

Écart connu : l'écran mobile (alerte, bande, réduction) est renvoyé à un ticket `zero-mobile`. Vérifier seulement qu'une pulvérisation saisie hors ligne sur la vigne de Z1 et synchronisée montre l'alerte orange sur sa fiche web.

## Z11. IGN indisponible

Sur une ferme dont les bâtiments ne sont pas chargés (ferme vide de la recette #230) : « ZNT bâtiments : bâtiments IGN non chargés autour de la ferme, distance non vérifiée. » en information ; l'intervention s'enregistre.

## Z12. Droits

Avec le compte salarié : les blocs **ZNT riverains et bâtiments** et **Bâtiments sensibles** sont visibles sans **Enregistrer**, **Recharger depuis l'IGN** ni **Ajouter un lieu** ; la **Réduction de dérive** du pulvérisateur est grisée ; **Réduire la zone travaillée** reste disponible dans une saisie.

## Fin

- Supprimer « Crèche recette » (Z4), revenir au classement IGN du bâtiment de Z6, remettre la **Réduction de dérive** et la charte comme avant si elles n'étaient pas réelles.
- Supprimer ou garder les interventions de recette (Z1, Z7, Z9), au choix de l'utilisateur.
- Reporter dans l'issue #222 : ce qui passe, les écarts, le temps et le nombre d'objets du chargement IGN, la surface avant et après de Z7.
