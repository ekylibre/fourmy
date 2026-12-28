# Workflow — schéma dynamique de la chauffe (28/12/2026)

Entrées :
- `besoins_schema_distillation.md` (F1 à F8, NF1 à NF4) ;
- `conception_schema_distillation.md` (D1 à D8, lots SD1 à SD4).

Branche feat/onglet-chai-232, PR #254. Les commits restent **locaux** jusqu'à la fin de la recette, sur décision de l'utilisateur.
Tests web : `NODE_OPTIONS=--no-experimental-webstorage`.

## Ordre et dépendances

```
SD1 modèle + instant « avant »  ──►  SD2 schéma dans la saisie  ──►  SD3 schéma sur la fiche
                                                    └──────────────►  SD4 doc et recette
```

SD1 ne change rien à l'écran. Il doit rester vert seul, car `heatingPreview` garde son contrat.

## SD1 — modèle `heatingFlow` et instant « avant la chauffe »

1. Créer `apps/web/src/features/cellar/heatingFlow.ts`.
   - Il contient les types de la conception §3 et la fonction pure `heatingFlow(input)`.
   - Il réutilise `parsed`, `filledFractions` et `FRACTIONS_BY_HEATING`, et l'ordre des fractions suit la chauffe.
   - Il rattache chaque refus et alerte à un nœud (D6), et ajoute le débordement d'une cuve de sortie.
2. Réécrire `heatingPreview` (`DistillationFields.tsx`) comme une projection de `heatingFlow`, avec la même signature. Ses messages sont l'union sans doublon des `issues`.
3. Ajouter `beforeHeating(periods, start)` (helper), qui renvoie un ISO 1 s avant le début de la chauffe.
   - Faire lire à `CellarFields` les contenus à cet instant quand l'opération est `distill`, par une nouvelle prop `beforeAt` passée par `InterventionForm`.
   - Ne rien changer pour les autres opérations.
4. Écrire `apps/web/test/heating-flow.test.ts`, qui couvre :
   - parts du volume et de l'alcool pur ;
   - TAV après mélange ;
   - charge « tout le contenu » ;
   - TAV inconnu ;
   - chaque rattachement de D6 ;
   - débordement ;
   - ordre des fractions.

**Point de contrôle.** Typecheck et lint web, puis `vine-distillation.test.tsx` et tous les tests web : tout vert, et aucun texte du bilan ne change.

## SD2 — schéma dans la saisie

1. Créer `apps/web/src/features/cellar/HeatingDiagram.tsx`, avec :
   - `TankCard`, `StillCard`, `FractionCard` et le bilan ;
   - une grille à trois colonnes qui s'empile sous 36 rem (D4) ;
   - le calque SVG des flèches (`aria-hidden`, `ResizeObserver`) ;
   - `role="figure"` et `aria-label="Schéma de la chauffe"` ;
   - les bordures brique ou paille selon les `issues` ;
   - les couleurs de fraction de D7.
2. Écrire `useHeatingFlow(farmId, draft, containers, toolIds, beforeAt)` : il appelle `useContentsMany` sur les cuves de charge et de sortie, puis `useStillTools`, et renvoie `heatingFlow` ou `null`.
3. Dans `InterventionForm.tsx`, `aside` : quand `cellarOperationOf(code) === "distill"`, afficher le schéma, avec le titre « Contenus au JJ/MM à HH:MM ».
4. Tests dans `vine-distillation.test.tsx` (scénario de la conception §5) :
   - chiffres et parts ;
   - « avant → après » de la cuve de sortie, avec son TAV ;
   - mise à jour à la frappe ;
   - carte en refus quand une fraction va dans la cuve de charge.

**Point de contrôle.**
- Tests web verts.
- Rendu vérifié dans le navigateur, sur la base de recette, à 1 280 px et à 1 920 px.
- Les flèches suivent les cartes quand on ajoute une fraction.

## SD3 — schéma sur la fiche

1. Dans `InterventionPage.tsx`, pour une chauffe dont `i.cellar` existe, afficher le schéma au-dessus de `CellarSummary`. Ses données :
   - les sources avec leurs volumes et les fractions, tirées de `i.cellar` ;
   - les alambics, tirés de `i.tools` ;
   - les contenus lus 1 s avant `i.cellar.at`, ou à défaut avant `i.startedAt`.
2. Test : une chauffe enregistrée (mock) montre le schéma, avec ses volumes et ses parts.

**Point de contrôle.** Tests web verts ; la fiche de la chauffe déjà saisie dans la base de recette affiche son schéma.

## SD4 — documentation et recette

1. `doc/support/vigne/FY-33-distillation-et-eaux-de-vie.md` : décrire le schéma (saisie et fiche) et ce que veulent dire ses pourcentages ; mettre `verifie_le` à jour.
2. Mettre à jour `claudedocs/recette_cognac.md` :
   - passer D10 en « corrigé dans la branche » ;
   - ajouter à l'étape R3 un geste « vérifier le schéma » après la première et la bonne chauffe.
3. Remplir la section « Réalisé » ci-dessous.

## Commits (locaux)

- SD1 : `refactor(distillation): calcul unique de la chauffe, contenus lus avant la chauffe`, avec `Public: non`.
- SD2 et SD3 : `feat(distillation): schéma dynamique de la chauffe, en saisie et sur la fiche`, avec `Public: oui`.
- SD4 : `docs(distillation): fiche FY-33, schéma de la chauffe`, avec `Public: non`.

Tous portent `Refs #232` et les lignes d'attribution. Aucun push sans l'accord de l'utilisateur.

## Risques suivis

- **Flèches SVG dans jsdom** : `ResizeObserver` et `getBoundingClientRect` y sont absents. Le calque ne trace rien quand les mesures manquent, et les tests portent sur le texte.
- **Instant « avant »** : une chauffe planifiée dans le futur montre une projection, ce que dit le titre.
- **Largeur** : on contrôle la colonne `lg: 6` au point de contrôle de SD2.

## Réalisé

- **SD1** (commit `978f300`) : `heatingFlow` et `flowIssues`, avec `heatingPreview` en projection, et `beforeHeating` ; `CellarFields` lit les contenus avant la chauffe et suit aussi les cuves des fractions.
- **SD2 et SD3** :
  - `HeatingDiagram`, `useHeatingFlow` et `SavedHeatingDiagram` ;
  - la colonne de droite de la saisie, et la fiche au-dessus de `CellarSummary`.

  Retouches après le contrôle dans le navigateur :
  - « vide » pour une cuve vide avant la chauffe ;
  - TAV saisi sur la ligne de charge quand le contenu ne le donne pas.
- **SD4** : la fiche FY-33, l'étape R3 de la recette (gestes de contrôle du schéma), et D10.

**Contrôles :**
- 404 tests web, plus le test du TAV saisi ; typecheck et lint web propres (le seul avertissement, dans `StepModal.tsx`, existait déjà).
- Rendu vérifié sur la base de recette, sur la chauffe en modification et sur sa fiche :
  - le « avant » est bien celui d'avant le soutirage (5 000 l, puis 2 500 l) ;
  - les flèches suivent les cartes ;
  - les fractions sont dans l'ordre d'écoulement.
- Le passage en colonnes empilées, en fenêtre étroite, n'a pas été vérifié dans le navigateur : le redimensionnement de la fenêtre n'a pas pris.
