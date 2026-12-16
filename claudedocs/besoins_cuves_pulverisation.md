# Caractéristiques de pulvérisation et préparation de la bouillie : besoins (issue #223)

*Issue [#223](https://github.com/ekylibre/fourmy/issues/223), point 167 de `claudedocs/points_ouverts.md`, relevé le 08/12/2026 avec l'exploitant viticole pilote. Rejoint le volume de bouillie du point 16. Expression des besoins du 16/12/2026, avant conception.*

## 1. Contexte et constat

- Un pulvérisateur n'a dans Fourmy que sa **largeur de travail** (réglage de l'avatar, `avatar.workingWidthM`, reprise d'agrirouter possible) et, depuis #222, sa **réduction de dérive** (`equipments.spraying`).
- La saisie d'une pulvérisation donne la dose de chaque produit (par hectare ou au total) et la surface traitée, mais rien sur l'eau : ni volume de bouillie, ni nombre de cuves, ni durée du chantier.
- Sur le terrain, le chauffeur prépare la bouillie cuve par cuve : il lui faut, pour chaque cuve, l'eau et la quantité de chaque produit. Aujourd'hui, il fait le calcul à la main.
- Le volume de bouillie par hectare figure parmi les mentions utiles d'un traitement (point 16) mais n'est pas enregistré.
- La vigne se traite par rangs : la largeur traitée d'un passage dépend du nombre de rangs couverts et de l'écartement des rangs de la plantation (`vine_planting_versions.row_spacing_cm`).

## 2. Objectifs

1. Décrire un pulvérisateur par ses caractéristiques de pulvérisation : cuve, volume par hectare habituel, débit de chantier, largeur ou rangs traités.
2. À la saisie et à la planification d'une pulvérisation, calculer la préparation : volume total de bouillie, nombre de cuves, eau et produits par cuve, durée du chantier.
3. Garder sur l'intervention le volume de bouillie par hectare réellement retenu, et le montrer sur sa fiche.

## 3. Décisions de l'utilisateur (16/12/2026)

| Sujet | Décision |
|---|---|
| Volume par hectare | Valeur habituelle du pulvérisateur, corrigeable à la saisie, **enregistrée sur l'intervention** (fiche, export) |
| Débit de chantier | **Saisi en ha/h** ; à défaut, **calculé** avec la largeur traitée, une vitesse d'avancement (km/h) et un rendement de chantier |
| Répartition | **Au choix à la saisie** : cuves pleines et un reste, ou cuves égales |
| Affichage | **Formulaire de saisie** (réalisée et planifiée) et **fiche de l'intervention** |

## 4. Exigences fonctionnelles

### Fiche du pulvérisateur

- **F1** Bloc **Pulvérisation** de la fiche matériel (celui de la réduction de dérive, #222), pour les pulvérisateurs portés, traînés et automoteurs : **capacité de la cuve** (l), **volume par hectare habituel** (l/ha), **débit de chantier** (ha/h), **vitesse d'avancement** (km/h), **rendement de chantier** (%).
- **F2** **Largeur traitée** : la largeur de travail du matériel (celle de l'avatar, un seul réglage), ou pour la vigne le **nombre de rangs traités par passage** ; en vigne, la largeur vaut alors rangs × écartement de la plantation de la parcelle.
- **F3** Débit de chantier affiché : la valeur saisie, sinon la valeur calculée (largeur × vitesse × rendement ÷ 10), avec sa provenance (« saisi » ou « calculé »). Sans largeur ni vitesse : non calculé, la durée n'est pas donnée.
- **F4** Seul le responsable de la ferme modifie ces caractéristiques ; les autres membres les voient.

### Saisie d'une pulvérisation

- **F5** Champ **Volume de bouillie** (l/ha) dans la saisie et la planification d'une pulvérisation. Pré-rempli avec le volume habituel du pulvérisateur choisi (en mode libre ou dans un attelage) ; modifiable ; vide si aucun pulvérisateur n'en a.
- **F6** Encart **Préparation de la bouillie**, dès qu'il y a un volume par hectare, une surface et une cuve :
  - volume total de bouillie = volume par hectare × surface travaillée (la surface réduite de #222 si elle s'applique) ;
  - **nombre de cuves** et, pour chaque cuve, le **volume d'eau** et la **quantité de chaque produit** (même unité que la saisie de l'intrant) ;
  - **durée du chantier** estimée = surface ÷ débit de chantier, si le débit est connu.
- **F7** Sélecteur de répartition : **Cuves pleines** (n cuves pleines puis un reste) ou **Cuves égales** (n cuves de même volume). Le choix se garde avec l'intervention.
- **F8** Plusieurs pulvérisateurs dans la saisie (attelages) : la préparation se calcule pour celui que l'utilisateur désigne (le premier par défaut).
- **F9** Le volume par hectare et la répartition s'enregistrent avec l'intervention (réalisée ou prévue) et reviennent à la modification. La préparation se recalcule à l'affichage.
- **F10** Une intervention prévue passée en réalisée garde son volume par hectare, modifiable.

### Fiche de l'intervention

- **F11** La fiche d'une pulvérisation montre le volume de bouillie (l/ha et total) et l'encart de préparation (cuves, produits par cuve, durée), en lecture.
- **F12** Le volume de bouillie apparaît dans l'export des interventions. Le registre phyto n'est pas modifié (mention non obligatoire).

### Assistant et mobile

- **F13** Une proposition de l'assistant (MCP) peut porter un volume de bouillie par hectare ; sinon, celui du pulvérisateur s'applique à l'acceptation.
- **F14** Le mobile n'affiche pas la préparation dans ce chantier (renvoyée au ticket `zero-mobile`) ; une intervention synchronisée sans volume reste valide.

## 5. Exigences non fonctionnelles

- **N1** Calculs côté domaine (`@fourmy/domain`), purs et testés, partagés par le web et l'API ; aucun appel réseau de plus à la saisie.
- **N2** Arrondis : volumes au litre, quantités de produit à 0,01 dans leur unité, nombre de cuves entier, durée à 5 minutes.
- **N3** Bornes de saisie : cuve de 10 à 10 000 l ; volume de 10 à 2 000 l/ha ; vitesse de 1 à 30 km/h ; rendement de 30 à 100 % ; débit de 0,1 à 50 ha/h ; de 1 à 20 rangs.
- **N4** Données existantes inchangées : une intervention sans volume reste valide, rien n'est déduit pour le passé.
- **N5** Accessibilité : l'encart est un tableau lisible (une ligne par cuve, une colonne par produit plus l'eau).

## 6. Récits utilisateur et critères d'acceptation

**C1. Caractéristiques du pulvérisateur**
Sur la fiche du pulvérisateur traîné, je saisis une cuve de 1 000 l, 150 l/ha, une vitesse de 6 km/h, un rendement de 70 % et une largeur de 18 m : le débit affiché est 7,56 ha/h, « calculé ». Si je saisis 6 ha/h, il devient « saisi ».

**C2. Vigne par rangs**
Sur un pulvérisateur de vigne, je choisis 4 rangs par passage ; sur une vigne plantée à 2,50 m, la largeur traitée vaut 10 m.

**C3. Préparation en cuves pleines**
Pulvérisation de 7,24 ha avec ce pulvérisateur, un fongicide à 2 l/ha et un mouillant à 0,1 l/ha : volume prérempli 150 l/ha, total 1 086 l. **Cuves pleines** : cuve 1 de 1 000 l (13,33 l de fongicide, 0,67 l de mouillant), cuve 2 de 86 l. Durée environ 55 min avec le débit calculé de 7,56 ha/h.

**C4. Cuves égales**
Même saisie, **Cuves égales** : 2 cuves de 543 l, 7,24 l de fongicide et 0,36 l de mouillant chacune.

**C5. Volume corrigé et gardé**
Je passe le volume à 200 l/ha : la préparation suit. J'enregistre ; la fiche de l'intervention montre 200 l/ha, 1 448 l, 2 cuves. En modification, 200 l/ha et la répartition reviennent.

**C6. Surface réduite**
Avec la zone travaillée réduite de #222, le volume total et les cuves suivent la surface réduite.

**C7. Pas de pulvérisateur renseigné**
Sans cuve connue : le volume se saisit, le total s'affiche, « capacité de la cuve inconnue » remplace les cuves. Sans débit : pas de durée.

**C8. Droits**
Un salarié voit les caractéristiques du pulvérisateur sans les modifier ; il saisit le volume de bouillie dans une intervention.

## 7. Hors périmètre

- Mobile (ticket `zero-mobile`), fiche imprimable de préparation.
- Ordre d'incorporation des produits, compatibilité des mélanges au-delà du contrôle existant (arrêté de 2015).
- Fond de cuve, rinçage et effluents phytosanitaires.
- Débit déduit des interventions réalisées (piste pour plus tard, quand assez de chantiers ont une durée et une surface).
- Réglage des buses, pression, débit par buse.

## 8. Questions ouvertes (défauts proposés)

| # | Question | Défaut proposé |
|---|---|---|
| Q1 | Où ranger la largeur traitée : avatar (`workingWidthM`) ou bloc Pulvérisation ? | Un seul réglage : la largeur de l'avatar, affichée et modifiable dans le bloc Pulvérisation |
| Q2 | Produit dosé au total (et non par hectare) : par cuve ? | Total × volume de la cuve ÷ volume total |
| Q3 | Plusieurs parcelles d'écartements différents (vigne par rangs) | Débit calculé avec l'écartement moyen pondéré par la surface ; mention dans l'encart |
| Q4 | Produit solide (kg) dans la bouillie | Même calcul, unité du produit ; l'eau reste en litres sans déduire le volume des produits |
| Q5 | Rendement par défaut si vitesse saisie sans rendement | 70 % (valeur courante en pulvérisation), affiché comme valeur par défaut |
| Q6 | Interventions importées (Ekylibre, DAPLOS) avec un volume de bouillie | Reprendre la valeur si la source la donne ; sinon vide |

## 9. Suite

`/sc:design` : modèle des caractéristiques (bloc `spraying` étendu ou colonnes), stockage du volume et de la répartition sur l'intervention, calculs du domaine, encart web, export et proposition MCP. Puis `/sc:workflow` et l'implémentation sur une branche, PR à la fin après accord.
