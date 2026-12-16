---
id: FY-56
titre: "ZNT riverains et bâtiments"
produit: fourmy
mots_cles: [ZNT, zone non traitée, riverains, habitation, maison, école, lieu vulnérable, distance de sécurité, 5 m, 10 m, 20 m, charte départementale, réduction de dérive, buses anti-dérive, pulvérisateur, réduire la zone travaillée, bâtiment d'élevage, culture haute]
statut: publie
verifie_le: 2026-12-16
ecrans: [/f/:ferme/farm, /f/:ferme/interventions, /f/:ferme/equipments]
roles: [owner, worker, reader]
---

## Résumé

Pour une pulvérisation, Fourmy vérifie la distance entre la zone traitée et les **habitations**, les **lieux accueillant des personnes vulnérables** (écoles, crèches, hôpitaux, maisons de retraite) et, selon le réglage de la ferme, ses propres bâtiments. Une distance non tenue donne une alerte orange **ZNT bâtiments non respectée** : l'intervention s'enregistre quand même. **Réduire la zone travaillée** retire de la parcelle la bande à ne pas traiter.

## Distances appliquées

- **10 m** pour la vigne, l'arboriculture et les petits fruits ; **5 m** pour les autres cultures.
- **20 m**, jamais réduits, pour les produits les plus dangereux (mentions H340, H350, H360, ou perturbateur endocrinien).
- La distance fixée par l'autorisation du produit (AMM) passe avant.
- Les produits de biocontrôle n'ont pas de distance riverains.
- Avec une **charte d'engagements départementale** et un pulvérisateur réduisant la dérive : 10 m deviennent 5 m (3 m à 90 %), 5 m deviennent 3 m. Jamais pour un lieu vulnérable.

Fourmy applique ces règles d'après l'arrêté du 4 mai 2017 modifié ; le texte retenu s'affiche dans le réglage. Ce contrôle aide, il ne vaut pas avis juridique : la charte de votre département et l'arrêté préfectoral font foi.

## Régler la ferme

**Ma ferme › Préférences réglementaires**, bloc **ZNT riverains et bâtiments** (responsable de la ferme) :

1. **Charte d'engagements départementale approuvée** : cochez, puis **Département** et **Approuvée le**.
2. **Habitations de la ferme** : **Règle riverains** ou **Distance fixe**.
3. **Lieux vulnérables** (distance de l'arrêté préfectoral), **Bâtiments d'élevage**, **Autres bâtiments** (0 : pas de distance).
4. **Distances par produit** : distance AMM, perturbateur endocrinien, ou distance plus grande choisie par la ferme.
5. **Cultures hautes** : corrigez une activité mal reconnue. **Enregistrer**.

La réduction de dérive se règle sur la fiche du pulvérisateur (voir FY-44). L'usage d'un bâtiment de la ferme (**Habitation**, **Élevage**…) se règle sur le bâtiment (voir FY-73).

## Bâtiments sensibles

Le bloc **Bâtiments sensibles autour des parcelles** montre sur la photo aérienne les bâtiments chargés de la BD TOPO de l'IGN, rechargés tous les 30 jours (**Recharger depuis l'IGN** pour le faire tout de suite). Cliquez un bâtiment pour le **Reclasser**, l'**Ignorer** (ruine, abri) ou **Revenir au classement IGN**. **Ajouter un lieu** pointe ou dessine un lieu que l'IGN ne connaît pas : un libellé d'établissement, jamais le nom d'une personne.

## Réduire la zone travaillée

1. Dans la saisie ou la planification d'un traitement, l'alerte apparaît dans **Contrôle réglementaire**.
2. **Réduire la zone travaillée** : l'aperçu donne, par parcelle, la surface **Avant**, **Après** et ce qui est **Retiré** (bandes des bâtiments et des cours d'eau).
3. **Appliquer** : la parcelle porte la mention **réduite (ZNT)** ; la surface travaillée, la dose totale et le registre phyto suivent (voir FY-50). **Garder la parcelle entière** laisse l'alerte.

Redessiner la zone à la main retire la mention. Sur la carte, la bande orange montre la partie de la zone traitée dans une ZNT bâtiments. Dès les parcelles choisies, la carte de saisie montre aussi en orange clair les habitations et lieux vulnérables à moins de 50 m, avec leur nature et leur distance.

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| « ZNT bâtiments : bâtiments IGN non chargés autour de la ferme, distance non vérifiée. » | **Recharger depuis l'IGN** dans le bloc **Bâtiments sensibles**. |
| Un abri ou une ruine compte comme habitation | Cliquez-le, puis **Ignorer** ou **Reclasser**. |
| La charte ne réduit pas la distance | Vérifiez la **Réduction de dérive** du pulvérisateur choisi dans l'intervention, et le produit (20 m ne se réduisent pas). |
| Le dernier chargement a échoué | Les bâtiments déjà chargés restent utilisés ; réessayez plus tard. |
