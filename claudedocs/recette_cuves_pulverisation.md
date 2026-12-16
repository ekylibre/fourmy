# Recette des caractéristiques de pulvérisation et de la préparation de la bouillie (issue #223)

*Préparée le 2026-12-16, avant l'ouverture de la PR (branche `feat/cuves-223`, lots CP1 à CP5). Lieu : dev.fourmy.org, après déploiement. Ferme : la ferme viticole de test. Rôles : propriétaire, plus un compte salarié pour C8.*

Chaque scénario donne le chemin, le geste et ce qu'on doit voir. Les numéros C renvoient aux récits de `besoins_cuves_pulverisation.md` § 6. Une donnée saisie pour la recette est retirée à la fin (§ Fin).

## 0. Avant la séance

1. **Déploiement** : la migration `0108_intervention_spraying` est passée sur dev (journaux du conteneur API dans Dokploy).
2. Choisir un pulvérisateur de la ferme : `__________`. Noter ses caractéristiques réelles avec l'exploitant : cuve `______ l`, volume habituel `______ l/ha`, vitesse `______ km/h`, largeur ou rangs par passage `______`.
3. Choisir une vigne dont la plantation a un écartement de rangs renseigné (**Vigne › Plantations**) : `__________`, écartement `______ m`, surface `______ ha`.

## C1. Caractéristiques du pulvérisateur

1. **Matériels**, fiche du pulvérisateur, onglet **Général**, bloc **Pulvérisation** : section **Caractéristiques** sous **Réduction de dérive**.
2. Saisir **Capacité de la cuve (l)** 1 000, **Volume de bouillie habituel (l/ha)** 150, **Vitesse d'avancement (km/h)** 6, **Rendement de chantier (%)** 70, **Largeur de travail (m)** 18.
3. « Débit de chantier : 7,56 ha/h · calculé ». Vider le rendement : la mention « rendement 70 % par défaut » apparaît.
4. Saisir **Débit de chantier (ha/h)** 6 : « 6 ha/h · saisi ». Le vider de nouveau, **Enregistrer** : « Caractéristiques de pulvérisation enregistrées. ».
5. Onglet **3D** : la largeur de travail de l'avatar vaut 18 m, « Saisi ».

## C2. Vigne par rangs

1. Sur le même pulvérisateur, **Rangs traités par passage (vigne)** 4, **Enregistrer**.
2. Saisir une pulvérisation sur la vigne choisie (§ 0.3) avec ce pulvérisateur : sous le tableau, « largeur : 4 rangs × … m (écartement moyen) », et une durée calculée sur cette largeur.

## C3. Préparation en cuves pleines

1. **Interventions › Nouvelle intervention**, **Pulvérisation**, une vigne d'environ 7 ha, le pulvérisateur en **Matériels**, un fongicide à 2 l/ha et un mouillant à 0,1 l/ha.
2. Encart **Préparation de la bouillie** : **Volume de bouillie (l/ha)** prérempli à 150, « Habituel : 150 l/ha ».
3. **Cuves pleines** : la cuve 1 fait 1 000 l avec 13,33 l de fongicide et 0,67 l de mouillant ; la dernière prend le reste ; la ligne **Total** égale le total affiché.
4. « Durée estimée : … à … ha/h calculé ».

## C4. Cuves égales

Même saisie, **Cuves égales** : toutes les cuves ont le même volume, à 1 l près, et les mêmes quantités.

## C5. Volume corrigé et gardé

1. Passer le volume à 200 l/ha : le tableau suit. Changer de parcelle ou de pulvérisateur : 200 reste (pas de retour à 150).
2. **Enregistrer**. La fiche de l'intervention montre l'encart en lecture : « Volume de bouillie : 200 l/ha, … l · cuves pleines · … ».
3. **Modifier** : 200 l/ha et la répartition reviennent. En intervention prévue, **Réaliser** : le volume est repris, modifiable.

## C6. Surface réduite

Sur la vigne de la recette ZNT (maison à moins de 10 m), **Réduire la zone travaillée** puis **Appliquer** : le total de bouillie et les cuves baissent avec la surface.

## C7. Pas de pulvérisateur renseigné

1. Même saisie avec un autre matériel, sans caractéristiques : le volume est vide, il se saisit.
2. « Capacité de la cuve inconnue » remplace le tableau ; « Durée non estimée : débit de chantier inconnu. ».

## C8. Droits

Avec le compte salarié : la fiche du pulvérisateur montre les caractéristiques grisées, sans **Enregistrer** ; la saisie d'une pulvérisation accepte un volume de bouillie.

## Assistant (sur dev.fourmy.org, connecteur Claude)

1. Demander : « Propose une pulvérisation demain sur … avec … à 2 l/ha, 180 l/ha de bouillie. » La proposition déposée, **Vérifier et enregistrer** : le volume vaut 180.
2. Demander le détail de l'intervention de C5 : « Volume de bouillie : 200 l/ha, … l au total, … cuves (pleines) de … ».

## Fin

- Annuler les interventions saisies pour la recette.
- Remettre les caractéristiques du pulvérisateur aux valeurs réelles notées en § 0.2.
- Noter les écarts dans l'issue #223.
