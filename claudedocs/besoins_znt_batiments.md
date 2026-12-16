# ZNT bâtiments et zone travaillée réduite : besoins (issue #222)

*Issue [#222](https://github.com/ekylibre/fourmy/issues/222), point 166 de `claudedocs/points_ouverts.md`, relevé le 08/12/2026 avec l'exploitant viticole pilote. Expression des besoins du 16/12/2026, avant conception. Suit #230 (bâtiments dans Fourmy, PR #235). La recette complète de #221, #230 et #222 se fera ensemble, après #222.*

## 1. Contexte et constat

- Aujourd'hui, le contrôle phyto d'une pulvérisation ne connaît que la **ZNT eau** : distance réelle (PostGIS) entre la zone traitée (zone de travail, sinon la parcelle) et les cours d'eau chargés de l'IGN, fossés exclus. La fiche de l'intervention dessine la bande de ZNT. C'est une alerte ; la surface travaillée n'est pas recalculée.
- Les **riverains** ne sont pas contrôlés. La réglementation (arrêté du 27/12/2019, modifié en 2022 et 2023, à revérifier sur Légifrance) impose une distance de sécurité près des habitations :
  - sans distance dans l'autorisation du produit : 10 m en viticulture et arboriculture (cultures hautes), 5 m pour les autres cultures ;
  - 20 m incompressibles pour un produit qui contient une substance CMR1 ou perturbatrice endocrinienne ;
  - réduction possible avec une charte départementale approuvée et du matériel anti-dérive (par exemple 10 m → 5 m à 66 % de réduction de dérive, 3 m à 90 %), jamais près des lieux accueillant des personnes vulnérables ;
  - une distance fixée par l'autorisation du produit ne se réduit pas.
- Fourmy a les données utiles en partie :
  - les **bâtiments IGN** (BD TOPO) sont déjà lus, mais seuls l'emprise et la hauteur sont gardées ; l'**usage** (résidentiel, agricole…) existe dans la BD TOPO ;
  - les **bâtiments de la ferme** existent depuis #230 (lieux), sans usage ;
  - le catalogue phyto (Lexicon) donne les **phrases de danger** : 60 produits portent H340, H350 ou H360 (CMR1) ; il ne signale pas les perturbateurs endocriniens et ne contient aucune distance riverains ;
  - la **zone travaillée** d'une intervention existe (`working_zone`) : sa surface sert déjà à la surface travaillée et à l'IFT.

## 2. Objectifs

1. Contrôler, pour chaque pulvérisation, la distance aux bâtiments qui portent une ZNT, en plus de l'eau.
2. Fixer la distance avec les règles nationales, ajustées par la ferme et le pulvérisateur.
3. Proposer de réduire la zone travaillée de la bande de ZNT (bâtiments et eau), avec la surface, la dose totale et le registre qui suivent.
4. Le même contrôle partout où une pulvérisation se saisit : web, interventions prévues, propositions de l'assistant, mobile.

## 3. Décisions de l'utilisateur (16/12/2026)

| Sujet | Décision |
|---|---|
| Bâtiments concernés | Habitations voisines (IGN), lieux accueillant des personnes vulnérables, bâtiments de la ferme, bâtiments d'élevage. |
| Distance | Règles nationales par défaut (5 m, 10 m pour la vigne et l'arboriculture, 20 m CMR1/PE, distance de l'autorisation si elle existe), ajustées par le réglage de la ferme. |
| Surface travaillée | **Proposition à accepter** : Fourmy montre la bande et propose « Réduire la zone travaillée » ; l'exploitant accepte ou garde la parcelle entière avec l'alerte. |
| Gravité | **Alerte**, l'intervention s'enregistre (même niveau que la ZNT eau). |
| Bâtiments de la ferme | Selon un **usage** à choisir sur le bâtiment (habitation, élevage, stockage, chai…) ; la distance dépend de l'usage, aucune par défaut pour le stockage. |
| Lieux vulnérables | Repérés dans la BD TOPO, **complétés ou corrigés à la main**. |
| Réduction de distance | La **ferme** déclare si une charte s'applique ; chaque **pulvérisateur** porte son taux de réduction de dérive ; la réduction vaut si le pulvérisateur de l'intervention la permet. |
| Périmètre | Fiche web, **interventions prévues**, **propositions de l'assistant (MCP)**, **mobile**. |

## 4. Exigences fonctionnelles

### Bâtiments et lieux sensibles

- **F1** : Fourmy connaît, autour des parcelles de la ferme, les bâtiments de la BD TOPO avec leur **usage** (résidentiel, agricole, annexe…), en plus de l'emprise et de la hauteur.
- **F2** : un bâtiment résidentiel voisin porte la ZNT riverains. Un bâtiment de la BD TOPO peut être reclassé à la main (« inhabité », « habité », « élevage »), par exemple une ruine ou une grange aménagée.
- **F3** : les **lieux accueillant des personnes vulnérables** (écoles, crèches, établissements de santé, EHPAD…) sont repérés dans la BD TOPO et l'exploitant peut en ajouter (point ou contour sur la carte), en corriger ou en retirer.
- **F4** : un **bâtiment de la ferme** (#230) reçoit un **usage** : habitation, élevage, stockage, chai, atelier, autre. L'usage dit si le bâtiment porte une ZNT, et laquelle.
- **F5** : les **bâtiments d'élevage** (de la ferme ou voisins, d'après la BD TOPO ou à la main) portent une distance propre, réglée par la ferme.

### Distance retenue

- **F6** : pour chaque produit d'une pulvérisation et chaque nature de bâtiment, Fourmy calcule une distance :
  - distance de l'autorisation du produit, si elle est connue (non réductible) ;
  - sinon 20 m si le produit est CMR1 (phrases H340, H350, H360) ou perturbateur endocrinien ;
  - sinon 10 m pour une culture haute (vigne, arboriculture, petits fruits, cultures ornementales hautes, houblon), 5 m pour les autres.
- **F7** : le **réglage de la ferme** :
  - charte départementale applicable (oui/non, avec son département et sa date) ;
  - distances par nature de bâtiment (habitation de la ferme, élevage, lieux vulnérables, autres usages), jamais sous le minimum réglementaire pour les riverains ;
  - ajustement par produit (une distance plus grande pour un produit donné).
- **F8** : chaque **pulvérisateur** (module Matériels) porte son taux de réduction de dérive (aucun, 66 %, 75 %, 90 %). Si la ferme a une charte et que le pulvérisateur de l'intervention le permet, la distance riverains se réduit (10 → 5 m ou 3 m, 5 → 3 m), sauf distance de l'autorisation, produit CMR1/PE ou lieu vulnérable.
- **F9** : le contrôle dit d'où vient la distance retenue : « 10 m (vigne, sans mention dans l'autorisation), réduite à 5 m (charte de la Charente, pulvérisateur à 66 %) ».

### Contrôle

- **F10** : le contrôle phyto mesure la distance réelle entre la zone traitée et chaque bâtiment ou lieu concerné, comme pour l'eau, et nomme le plus proche (« habitation à 7 m, ZNT de 10 m »).
- **F11** : quand un bâtiment est plus près que sa ZNT, l'intervention porte une **alerte** ; elle s'enregistre.
- **F12** : la ZNT eau et la ZNT bâtiments s'affichent ensemble sur la carte de la fiche : bande eau et bande bâtiments distinctes, bâtiments concernés mis en évidence.
- **F13** : quand les bâtiments de la BD TOPO ne sont pas chargés autour d'une parcelle, le contrôle le dit (« bâtiments IGN non chargés, distance non vérifiée »), comme pour l'eau.

### Zone travaillée réduite

- **F14** : quand la zone traitée entre dans une ZNT (bâtiments ou eau), Fourmy propose **Réduire la zone travaillée** : la parcelle (ou la zone dessinée) moins les bandes de ZNT. L'aperçu montre la nouvelle surface et l'écart.
- **F15** : si l'exploitant accepte, la zone travaillée devient cette forme ; la surface travaillée, la dose totale, l'IFT, le registre phyto et le coût suivent.
- **F16** : s'il refuse, la parcelle reste entière et l'alerte reste visible dans la fiche et le registre.
- **F17** : la zone réduite reste modifiable à la main (outils carto) ; un nouveau changement de produit ou de pulvérisateur recalcule la proposition sans écraser une zone dessinée à la main sans le dire.

### Ailleurs que la fiche web

- **F18** : une **intervention prévue** (calendrier, assolement prévisionnel) porte la même alerte et la même proposition.
- **F19** : une **proposition de l'assistant (MCP)** porte l'alerte ; l'assistant peut proposer directement la zone réduite, que l'exploitant valide.
- **F20** : le **mobile** affiche l'alerte et la bande à la saisie terrain, et permet d'accepter la zone réduite.

## 5. Exigences non fonctionnelles

- **N1** : contrôle rendu en moins d'une seconde pour une intervention de 20 parcelles avec les bâtiments en cache.
- **N2** : les règles de distance vivent dans `packages/domain`, testées, avec la date du texte appliqué ; une évolution réglementaire se fait en un seul endroit.
- **N3** : le calcul géométrique (bandes, différence, surface) se fait dans PostGIS, en géographie, comme la ZNT eau.
- **N4** : chargement des bâtiments et lieux vulnérables IGN à la demande et en cache, comme l'eau ; un IGN indisponible ne bloque pas la saisie.
- **N5** : les données de riverains ne sont pas personnelles (emprise et usage seulement) ; aucun nom ni adresse n'est stocké.
- **N6** : écriture réservée au propriétaire pour les réglages, les usages et les lieux vulnérables ; lecture pour tous.
- **N7** : le texte réglementaire n'est pas présenté comme un conseil juridique : la fiche support renvoie à la charte départementale et à l'arrêté.

## 6. Récits utilisateur et critères d'acceptation

**Z1. Riverain en vigne**
Étant donné une vigne à 7 m d'une maison voisine (résidentielle dans la BD TOPO), quand je saisis une pulvérisation d'un produit sans mention riverains, alors le contrôle affiche « habitation à 7 m, ZNT de 10 m (vigne) » en alerte, et la carte montre la bande de 10 m.

**Z2. Réduction par la charte et le matériel**
Étant donné une charte déclarée pour la ferme et un pulvérisateur à 66 % de réduction de dérive, quand je choisis ce pulvérisateur, alors la ZNT riverains passe à 5 m et le contrôle explique pourquoi ; l'alerte de Z1 disparaît.

**Z3. Produit CMR1**
Avec un produit portant H350, la ZNT riverains est de 20 m même avec la charte et le pulvérisateur de Z2.

**Z4. Lieu vulnérable**
Une école repérée par l'IGN à 15 m de la parcelle : alerte avec la distance des lieux vulnérables, sans réduction par le matériel. J'ajoute à la main une crèche absente de l'IGN : elle est contrôlée à la pulvérisation suivante.

**Z5. Bâtiment de la ferme**
Je donne l'usage « habitation » à la maison de la ferme et « stockage » au hangar : la maison porte une ZNT, le hangar non.

**Z6. Élevage**
Un bâtiment d'élevage voisin, reclassé à la main, porte la distance d'élevage du réglage de la ferme.

**Z7. Zone travaillée réduite**
Sur la parcelle de Z1 (1,20 ha), je clique **Réduire la zone travaillée** : l'aperçu montre 1,12 ha ; j'accepte ; la surface travaillée, la dose totale et la ligne du registre passent à 1,12 ha. Si je refuse, la parcelle reste à 1,20 ha avec l'alerte.

**Z8. Eau et bâtiments ensemble**
Une parcelle bordée d'un cours d'eau et d'une habitation : la zone réduite retire les deux bandes.

**Z9. Intervention prévue et assistant**
Une pulvérisation prévue et une proposition de l'assistant sur la parcelle de Z1 portent la même alerte ; la proposition peut arriver déjà réduite.

**Z10. Mobile**
À la saisie terrain sur la parcelle de Z1, le mobile affiche l'alerte et la bande, et propose la zone réduite.

**Z11. IGN indisponible**
Sans bâtiments IGN chargés : « bâtiments IGN non chargés, distance non vérifiée » ; l'intervention s'enregistre.

## 7. Hors périmètre

- Les autres conditions des chartes (horaires, information préalable des riverains, haies) : non suivies dans cette version.
- Les distances des autres réglementations (ZNT arthropodes et plantes non cibles des usages, points d'eau potable) : à traiter à part.
- La météo du traitement (vent) : déjà suivie ailleurs, sans lien avec cette ZNT.
- La vérification automatique des chartes départementales : la ferme déclare la sienne.

## 8. Questions ouvertes (défauts proposés)

1. **Distance de l'autorisation** : le catalogue Lexicon ne contient aucune distance riverains. Défaut : appliquer les règles par défaut et permettre de saisir la distance de l'autorisation par produit dans le réglage (F7) ; demander à Lexicon si la donnée existe dans E-Phy.
2. **Perturbateurs endocriniens** : non signalés dans le catalogue. Défaut : case « perturbateur endocrinien » par produit dans le réglage de la ferme, en plus de la détection CMR1 par les phrases H.
3. **Distances par défaut des bâtiments de la ferme et de l'élevage** : la réglementation riverains vise les habitations et les lieux vulnérables. Défaut : habitation de la ferme = règle riverains ; élevage = 0 m tant que la ferme ne règle rien (le ticket cite 20 ou 50 m comme exemples) ; stockage, chai, atelier = aucune ZNT.
4. **Distance des lieux vulnérables** : fixée par arrêté préfectoral et par la charte. Défaut : la ferme saisit la distance (10 m proposé), non réductible par le matériel.
5. **Taux de réduction de dérive** : valeurs proposées 66 %, 75 %, 90 % d'après la liste ministérielle des matériels. Défaut : choix dans une liste, sans contrôle du modèle de pulvérisateur.
6. **Culture haute** : dérivée de l'activité (vigne, verger, petits fruits, houblon, ornemental). Défaut : déduite de la culture de l'activité ; réglable par activité si l'exploitant n'est pas d'accord.
7. **Interventions déjà enregistrées** : le nouveau contrôle s'applique-t-il aux pulvérisations passées ? Défaut : contrôle recalculé à l'ouverture, alerte visible, aucune zone réduite sans action.
8. **Version du texte** : vérifier l'arrêté consolidé sur Légifrance avant la conception, et noter sa date dans le domaine (N2).

## 9. Suite

Conception : `claudedocs/conception_znt_batiments.md` (16/12/2026). Puis `/sc:workflow` et `/sc:implement`, sur le modèle de #221 et #230. Ensuite, recette complète de #221 (renommage), #230 (bâtiments) et #222 (ZNT) sur dev, avec l'exploitant viticole pilote.

Sources consultées pour la réglementation : [Réussir Vigne : ZNT, DSR et DSPPR](https://www.reussir.fr/vigne/znt-quelles-regles-respecter-pour-les-traitements-de-vos-vignes), [Réussir : s'adapter aux règles des ZNT](https://www.reussir.fr/vigne/sadapter-aux-regles-des-znt), [Générations futures : chartes 2022](https://www.generations-futures.fr/wp-content/uploads/2022/09/chartes-2022-v3.pdf).
