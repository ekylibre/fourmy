# Besoins — retours de la recette Cognac (27/12/2026)

Source : `docs/retour_test_cognac.md`, recette OC4 du ticket #232 sur la ferme pilote viticole (base locale).
But : lever ce qui empêche de dérouler la recette, puis traiter les demandes d'ergonomie.

## R1 — Création d'un bâtiment IGN refusée (bloquant) — corrigé

**Constat.** Écran Chai → Nouveau bâtiment → clic sur un bâtiment de la carte → Enregistrer :
« Corps invalide — too_big … footprint.coordinates[0][n] … expected array to have <=2 items ».

**Cause.** La BD TOPO de l'IGN livre ses contours en 3D : chaque sommet porte l'altitude en 3ᵉ
coordonnée. L'API les renvoyait tels quels (`/places/identify`), et le formulaire les renvoyait à la
création, où le contrat n'accepte que des points [longitude, latitude].
Le test d'intégration ne le voyait pas, car son faux IGN livrait des contours en 2D.

**Correctif (branche feat/onglet-chai-232).**
- `apps/api/src/repos/places.ts` : `ST_Force2D` sur les contours IGN, dès leur lecture.
- `apps/api/test/places.integration.test.ts` : le faux IGN livre maintenant du 3D, et B1 vérifie un contour en 2D.
  Le test échoue sans le correctif, et les 11 tests passent avec.

**Critère d'acceptation.** Dans la base de recette, un clic sur le chai puis Enregistrer crée le bâtiment, avec la source « IGN ».

## R2 — On ne sait pas quel bâtiment est sélectionné sur la carte — corrigé

**Constat.** Le bâtiment retenu est tracé en blanc et les autres propositions en jaune. Aucune légende ne le dit,
et le blanc se confond avec les toits clairs de la photo aérienne.

**Besoins.**
- F2.1 : le bâtiment retenu se distingue sans ambiguïté, sur toute photo aérienne (couleur franche, trait épais).
- F2.2 : une légende sous la carte nomme les couleurs : retenu, autres propositions, déjà dans Fourmy.
- F2.3 : la liste « Bâtiment IGN » et la carte se répondent : la même couleur repère le bâtiment retenu dans les deux.
- F2.4 : un clic sur une autre proposition de la carte la retient (et reprend sa hauteur), sans relancer la recherche. Un clic hors des propositions relance la recherche, comme aujourd'hui.

**Correctif (branche feat/onglet-chai-232).** Retenu en framboise (trait de 4 px cerné de blanc), autres
propositions en jaune pointillé, lieux en bleu (`placeMapColors.ts`) ; légende sous la carte ; pastille de la
même couleur devant chaque choix de la liste ; clic sur une proposition = `onProposalClick`, sans nouvelle
recherche. Test web B1b (`test/places.test.tsx`) ; fiche FY-73 mise à jour.

**Critère d'acceptation.** Sur la capture co1, on sait du premier coup d'œil quel contour sera enregistré.

## R3 — Plantations : filtres

**Écran.** Vigne → Plantations.

- F3.1 : filtre par cépage (choix multiple, parmi les cépages présents).
- F3.2 : filtre par année de plantation : une plage « de … à … », avec un curseur à deux poignées borné par la première et la dernière année présentes.
- F3.3 : filtre par densité (pieds/ha), curseur à deux poignées, min et max.
- F3.4 : le total de surface affiché suit les filtres.

## R4 — Plantations : colonnes affichées et tri

- F4.1 : sélecteur « Colonnes affichées », comme les autres listes (`ColumnPicker` + `useColumns`, choix gardé dans le navigateur).
- F4.2 : un clic sur l'en-tête trie la colonne, un second clic inverse le tri.
  Fourmy n'a pas encore de tri par colonne ailleurs : ce serait un composant commun, à réutiliser ensuite.

## Non fonctionnel

- NF1 : aucune donnée réelle de la ferme pilote dans le dépôt (tests sur données inventées).
- NF2 : accessibilité : tri annoncé (`aria-sort`), curseur utilisable au clavier, légende lisible sans la couleur seule.

## Périmètre

- R1 relève du parcours de recette #232 : corrigé dans la PR #254.
- R2 : dans la PR #254 (décision du 27/12).
- R3 et R4 : ticket #255 (amélioration de la liste des plantations), hors PR #254 (décision du 27/12).

## Questions ouvertes

1. ~~R2 : dans la PR #254, ou un ticket à part ?~~ Tranché : PR #254.
2. ~~R2, F2.4 : un clic sur une autre proposition la retient-il ?~~ Oui.
3. ~~R3 et R4 : ticket à part ou même branche ?~~ Ticket à part.
4. ~~R3, année : plage ou millésimes précis ?~~ Plage « de … à … » avec un sélecteur (curseur).

Toutes les questions sont tranchées.
