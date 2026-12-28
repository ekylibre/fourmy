---
id: FY-31
titre: "Vendanges et réception"
produit: fourmy
mots_cles: [vendange, vendanges, réception, ticket de réception, pesée, apport, registre de réception, rendement, hl/ha, cru, contrôle de maturité, maturité, TAV probable, degré]
statut: publie
verifie_le: 2026-12-28
ecrans: [/f/:ferme/vine/harvest, /f/:ferme/interventions/new]
filieres: [vigne]
---

## Résumé

Une vendange se saisit comme une intervention **Vendange manuelle** ou **Vendange mécanique** : le bloc **Réception au chai** y ajoute le ticket de réception (poids ou volume, cuves, part de chaque parcelle, analyse). **Vigne › Vendanges** rassemble les tickets de la campagne, le rendement par cru face au maximum autorisé, le registre de réception et les contrôles de maturité.

## Saisir une réception

1. **Interventions** › **Nouvelle intervention**, **Vendange manuelle** ou **Vendange mécanique** (voir FY-20), avec les parcelles vendangées.
2. Bloc **Réception au chai** : **N° de ticket** (automatique par défaut), **Reçu le**, **Poids (kg)** ou **Volume (hl)**.
3. **Cuves** : choisissez chaque cuve et son volume en hectolitres (**Ajouter une cuve**). Si le volume dépasse ce que la cuve peut encore recevoir, un avertissement le signale sous la ligne ; l'enregistrement reste possible.
4. **Part de chaque parcelle (%)** : vides, les parts sont proposées au prorata des surfaces.
5. **Analyse** au besoin : **TAV probable (% vol)**, **Acidité totale (g H₂SO₄/l)**, **État sanitaire**.
6. Enregistrez. Le vin nouveau entre en cuve (voir FY-32). Avec le ticket de réception, la section **Récolte** disparaît : la vendange va au chai, pas en stock ; sans ticket, elle revient.

## Suivre la campagne

**Vigne › Vendanges**, choisissez la **Campagne viticole** :

- **Rendement par cru** : surface en production, hl à 10 % vol, rendement, **Maximum de la campagne**, **Conforme** ou **Dépassement** ;
- **Récapitulatif par parcelle et cépage** ;
- **Tickets de réception** ;
- **Registre de réception** : export **CSV** ou **PDF** (**Imprimer ou enregistrer en PDF**).

## Contrôles de maturité

**Nouveau contrôle** : **Date du prélèvement**, parcelle prélevée et au moins une valeur (sucres, acidité, état sanitaire…), puis **Enregistrer**.

## À savoir

- Le produit récolté d'une vendange se gère comme toute récolte (voir FY-21).
- Le taux de conversion kg/hl et les rendements maximaux se règlent dans **Ma ferme › Vigne** (voir FY-30).

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| « Renseignez la part de chaque parcelle, ou aucune. » | Complétez toutes les parts, ou videz-les toutes. |
| « Total : … % (100 % attendu). » | Corrigez les parts pour totaliser 100 %. |
| « Aucune cuve au chai » | Créez d'abord les cuves (voir FY-32). |
| « Choisissez la parcelle prélevée. » / « Saisissez au moins une valeur. » | Complétez le contrôle de maturité. |
| **Dépassement** au rendement par cru | Le volume dépasse le maximum de la campagne : vérifiez les tickets et le maximum saisi. |
