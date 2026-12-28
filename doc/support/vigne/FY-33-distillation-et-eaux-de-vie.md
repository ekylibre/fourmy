---
id: FY-33
titre: "Distillation et eaux-de-vie"
produit: fourmy
mots_cles: [distillation, alambic, chauffe, première chauffe, bonne chauffe, brouillis, cœur, têtes, secondes, queues, eau-de-vie, entonnage, réduction, compte d'âge, alcool pur, AP, inventaire des fûts, Cognac]
statut: publie
verifie_le: 2026-12-28
ecrans: [/f/:ferme/cellar/distillation, /f/:ferme/cellar/spirits, /f/:ferme/interventions/new]
filieres: [vigne]
---

## Résumé

La distillation se saisit chauffe par chauffe : **Première chauffe** (le vin donne le brouillis) puis **Bonne chauffe** (le brouillis donne le cœur, l'eau-de-vie). Chaque chauffe indique l'alambic, la charge et les fractions sorties ; Fourmy fait le bilan en alcool pur (AP). **Vigne › Distillation** récapitule la campagne par millésime et par alambic ; **Vigne › Eaux-de-vie** donne le stock, l'**Entonnage**, la **Réduction**, l'**Inventaire des fûts** et les comptes d'âge.

## Saisir une chauffe

1. **Interventions** › **Nouvelle intervention**, **Première chauffe** ou **Bonne chauffe** (voir FY-20).
2. **Matériels** : choisissez l'**Alambic** (sa capacité sert aux contrôles).
3. **Charge** : contenants chargés, volume et TAV (**Tout** reprend le contenu entier).
4. **Fractions** : pour chacune, volume, TAV et contenant. Première chauffe : brouillis, têtes ou queues ; bonne chauffe : têtes, cœur, secondes ou queues. Une fraction sans contenant est écartée ; gardée en contenant, elle y devient un lot.
5. Lisez le **Bilan de la chauffe** (**Alcool pur chargé**, **Alcool pur sorti**, **Rendement**), puis enregistrez.

À droite de la saisie, le **Schéma de la chauffe** suit chaque frappe : les cuves de charge, l'alambic, puis chaque fraction et sa cuve de sortie (ou « écartée »). Pour chaque cuve : volume avant → après, remplissage en % de sa capacité et TAV, après mélange pour une cuve de sortie. Pour chaque fraction : volume, TAV, part du volume chargé et part de l'alcool pur chargé. Les contenus sont ceux d'une seconde avant le début de la chauffe. Un refus ou une alerte s'affiche sur la carte qu'il concerne : fraction remise dans une cuve de charge, cuve de sortie qui déborde, charge au-delà de l'alambic. La fiche d'une chauffe enregistrée montre le même schéma.

## Réduire une eau-de-vie

Intervention **Réduction** : **Contenant réduit**, puis l'**Eau ajoutée** ou le **TAV visé** (l'autre se calcule). Vérifiez l'**Aperçu de la réduction**.

## Eaux-de-vie et comptes d'âge

**Vigne › Eaux-de-vie** : **Stock d'eau-de-vie** par contenant (volume, TAV, alcool pur), regroupé au choix. Le **Compte d'âge** se calcule par millésime ; un compte imposé vaut à la date indiquée, puis avance chaque 1er avril (**Calculer par millésime** revient au calcul).

## À savoir

- **Vigne › Distillation** signale les **Chauffes après la date limite** de l'appellation (voir FY-55).
- L'onglet **Chai** de la fiche d'un alambic résume ses chauffes de la campagne ; **Voir la campagne** ouvre **Distillation** sur le même millésime.

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| « Aucun des matériels choisis n'est déclaré comme alambic. Déclarez-le dans l'onglet Chai de sa fiche : … » | Cliquez sur le nom du matériel : sa fiche s'ouvre sur l'onglet **Chai** dans un nouvel onglet. **Modifier**, **Alambic**, chaudière et charge, **Enregistrer**, puis revenez à la saisie : le message laisse la place à la capacité de l'alambic (voir FY-44). |
| « Charge de … hl : … est déclaré pour … hl. » | La charge dépasse la capacité de l'alambic : vérifiez les volumes. |
| « Les fractions totalisent …, plus que la charge (…). » | Corrigez les volumes des fractions. |
| « Les fractions sortent … d'alcool pur, plus que la charge (…) : vérifiez volumes et TAV. » | Un TAV ou un volume est trop haut. |
| « Deux fractions vont dans le même contenant : un contenant par fraction. » | Choisissez un contenant par fraction. |
| « Le contenu titre déjà … % vol : une réduction ne fait que baisser le TAV. » | Le TAV visé doit être inférieur au TAV actuel. |
| « TAV du contenu inconnu : indiquez le volume d'eau ajouté. » | Saisissez l'eau ajoutée plutôt qu'un TAV visé. |
