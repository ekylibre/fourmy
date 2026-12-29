# Besoins : plantations, filtres, colonnes et tri (#255)

Retour de la recette du parcours Cognac (#232). Une ferme viticole compte souvent des dizaines de plantations, parfois vingt du même cépage sur une parcelle. Sur **Vigne › Plantations**, on doit pouvoir réduire la liste par cépage, année de plantation et densité, choisir les colonnes et trier.

## Existant

- `PlantingsPage` (Vigne › Plantations) :
  - 4 tuiles : Surface plantée, En production, Jeunes vignes, Sans parcelle ;
  - une recherche texte (cépage, produit, cadastre, parcelle) ;
  - un choix Toutes / Jeunes vignes / Sans parcelle.
- `PlantingsTable` sert aussi dans l'onglet Plantations de la fiche d'une parcelle (`PlantingsTab`). Ses colonnes sont fixes, il n'a pas de tri et l'ordre vient de l'API.
- `useColumns` et `ColumnPicker` existent déjà ailleurs (Matériels, Semences, Registre…) : le choix est gardé sur le poste.
- Aucune liste de Fourmy ne trie encore par clic sur l'en-tête, et aucune n'a de curseur à deux poignées.

## Décisions (28/12)

| # | Question | Décision |
|---|---|---|
| Q1 | Tuiles quand un filtre est actif | Elles **suivent les filtres**, avec la mention « sur N plantations filtrées » et un lien **Tout afficher** |
| Q2 | Plantations sans date ou sans densité | Comptées tant que le curseur couvre toute la plage, **exclues dès qu'on le resserre** ; le nombre d'exclues s'affiche sous le curseur |
| Q3 | Périmètre | Colonnes et tri sur la page **et** sur l'onglet de la fiche parcelle (choix de colonnes gardé séparément) ; filtres cépage, année et densité sur la page seulement |
| Q4 | Mémoire | Filtres et tri **dans l'adresse** (gardés au rechargement et au retour arrière, partageables) ; colonnes gardées sur le poste |

## Exigences fonctionnelles

### Filtres (page Vigne › Plantations)

- **F1. Cépage :** choix multiple parmi les cépages des plantations affichées à la date de la frise, triés par ordre alphabétique, avec leur nombre de plantations (« UGNI BLANC B (42) »). Sans choix, tous les cépages sont pris.
- **F2. Année de plantation :** curseur à deux poignées « de … à … », borné par la première et la dernière année présentes, avec les deux valeurs affichées. Une plantation sans date est exclue dès que le curseur ne couvre plus toute la plage (Q2).
- **F3. Densité (pieds/ha) :** curseur à deux poignées, borné par la densité mini et maxi présentes, par pas de 100 pieds/ha. Une plantation sans densité suit la même règle que F2.
- **F4.** Les filtres s'ajoutent à la recherche texte et au choix Toutes / Jeunes vignes / Sans parcelle (combinaison en ET).
- **F5. Tuiles (Q1) :**
  - Surface plantée, En production et Sans parcelle sont calculées sur les plantations retenues par la recherche, le cépage, l'année et la densité ;
  - le choix Toutes / Jeunes vignes / Sans parcelle n'entre pas dans ce calcul, car il désigne lui-même une tuile ;
  - quand un filtre est actif : « sur N plantations filtrées » et le lien **Tout afficher**, qui remet recherche, filtres et choix à zéro.
- **F6.** Un bouton **Effacer les filtres** apparaît dès qu'un filtre est actif.
- **F7. Adresse (Q4) :** filtres et tri vont dans l'URL, sans toucher au paramètre `at` de la frise. Un filtre resté dans l'adresse, mais devenu sans objet à une autre date (cépage absent, année hors bornes), est ramené aux bornes sans erreur.

### Colonnes (page et fiche parcelle)

- **C1.** Le sélecteur **Colonnes affichées** (`ColumnPicker`) se place à droite de la barre de filtres, et en haut de l'onglet de la fiche parcelle.
- **C2.** Le cadastre et le cépage sont obligatoires ; les autres colonnes sont affichées par défaut. Le menu d'actions reste toujours visible.
- **C3.** Le choix est gardé sur le poste, séparément pour la page et pour la fiche parcelle.

### Tri (page et fiche parcelle)

- **T1.** Un clic sur l'en-tête d'une colonne triable trie dans l'ordre croissant, un deuxième clic dans l'ordre décroissant, un troisième revient à l'ordre par défaut (celui de l'API).
- **T2.** Colonnes triables :
  - en texte, dans l'ordre français (accents, casse) : cadastre (section puis numéro, dans l'ordre naturel), parcelle, cépage, porte-greffe, produit ;
  - en nombre : année, âge, densité, surface ;
  - la colonne Production, par campagne de première vendange.
- **T3.** Les valeurs inconnues vont toujours en fin de liste, quel que soit le sens du tri.
- **T4.** Le tri est un composant commun (en-tête triable et fonction de comparaison), réutilisable sur d'autres listes ; dans ce ticket, il ne sert qu'aux plantations.

## Exigences non fonctionnelles

- **NF1. Accessibilité :**
  - `aria-sort` sur l'en-tête trié ;
  - en-têtes triables sous forme de boutons ;
  - poignées des curseurs utilisables au clavier (flèches), chacune avec son nom (« Année de plantation, de », « … à ») et sa valeur.
- **NF2.** Tout se passe dans le navigateur, sans changement d'API ni de contrat : la liste est déjà chargée en entier.
- **NF3.** Libellés en français, nombres au format français (« 5 000 p/ha »).
- **NF4.** Thème : composants Mantine et couleurs Lyvre existants.

## Critères d'acceptation

1. Sur une ferme avec plusieurs cépages et plusieurs années, chaque filtre réduit la liste et les tuiles ; « Tout afficher » rend la liste entière.
2. En resserrant le curseur Année, les plantations sans date disparaissent et leur nombre s'affiche sous le curseur ; en le remettant sur toute la plage, elles reviennent.
3. Après un rechargement, les filtres et le tri sont les mêmes, et les colonnes masquées le restent.
4. Le tri fonctionne sur le texte (cépage, porte-greffe) comme sur les nombres (année, densité, surface), avec les inconnues en fin de liste dans les deux sens.
5. Dans la fiche d'une parcelle, colonnes et tri fonctionnent, et masquer une colonne y est sans effet sur la page Vigne › Plantations.
6. Au clavier seul, on peut trier et régler les deux curseurs.

## Hors périmètre

- La saisie de vendange par plantation (#256).
- Le tri sur les autres listes de Fourmy : le composant est prêt, mais son branchement ailleurs fera l'objet d'un autre ticket.
- L'export CSV.

## Questions ouvertes

- Aucune bloquante. Le pas de 100 pieds/ha (F3) et le tri par campagne de la colonne Production (T2) sont des choix par défaut, faciles à changer.
