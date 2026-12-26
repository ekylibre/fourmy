# Onglet Chai de la fiche matériel et recette Cognac : plan de réalisation

*Plan du 26/12/2026. Il s'appuie sur [`besoins_onglet_chai.md`](besoins_onglet_chai.md) (F1 à F5, NF1 à NF5, récits 1 à 4) et sur [`conception_onglet_chai.md`](conception_onglet_chai.md) (D1 à D11). Issue [#232](https://github.com/ekylibre/fourmy/issues/232). Exécution lot par lot avec `/sc:implement`.*

## 1. Règles communes

- **Branche** : une seule, `feat/onglet-chai-232`, partie de `main` à jour (7bb2dcc ou plus récent). Un commit par lot.
- **Commits** : titre `feat(chai): …` ou `docs(chai): …`, une ligne `Public:` (oui pour OC1 et OC2, non pour OC3 et OC4), puis `Refs #232` et les lignes d'attribution. On pousse et on ouvre la PR à la fin, après accord.
- **Avant le push** :

  ```
  NODE_OPTIONS=--no-experimental-webstorage DATABASE_URL=postgres://fourmy:fourmy@localhost:5434/fourmy FOURMY_LEXICON_PACKAGES_URL=off FOURMY_AGRIFOOD_URL=off corepack pnpm turbo run typecheck lint test --continue
  ```

  Pas de prettier. Si Docker Desktop est arrêté, la base sur 5434 manque : les tests de l'API et de la base se font en CI, et on le dit dans la PR.
- **Aucune migration, aucun contrat modifié** (NF1). Si un lot en demande un, on s'arrête et on revient à la conception.
- **Données** :
  - fermes et matériels inventés dans les tests et l'e2e ;
  - les fichiers réels de la ferme pilote ne servent qu'à la base locale de recette et ne sont jamais copiés dans le dépôt ;
  - aucun nom, SIRET, numéro CVI, commune ou lieu-dit réel dans `claudedocs/` (NF4).
- **Chaque lot met à jour la section « Réalisé » de ce plan.**

## 2. Enchaînement

```
OC1 onglet Chai + activité + ?campaign ──┐
OC2 message à liens + relecture au focus ┴─► OC3 fiches d'aide + e2e ─► PR ─► OC4 recette Cognac (base locale)
```

OC1 et OC2 sont indépendants (fichiers distincts). On les fait dans l'ordre : le lien de OC2 vise l'onglet créé par OC1. OC4 se joue sur le code de la branche, avant ou après l'ouverture de la PR. Les défauts trouvés qui relèvent de #232 sont corrigés dans la branche avant la fusion.

## 3. Lots

### OC1 : onglet Chai et activité de l'alambic (taille M)

**Fichiers**
- `apps/web/src/features/vine/queries.ts` : `useVineStatus(farmId, year)` → `{ loading, hasVine }`. `useHasVine` s'appuie dessus, sans changer de signature.
- `apps/web/src/features/equipments/CellarTab.tsx` (nouveau) :
  - `useCellarTab(farmId, sheet)` (D1, D2) ;
  - `CellarTab`, qui contient `CellarPanel` puis `StillActivity` ;
  - `StillActivity` (D5, D6) : comptes par `byStill` et par `heatings` filtrées sur `stillIds[0]`, volumes en hl, dernière chauffe, date limite, lien `cellar/distillation?campaign=AAAA`, état « Aucune chauffe sur la campagne AAAA. ».
- `apps/web/src/features/equipments/CellarPanel.tsx` : retirer `useHasVine` et le `return null` (D2). Le commentaire mentionne l'onglet.
- `apps/web/src/features/equipments/EquipmentSheetPage.tsx` :
  - `TABS` avec `"cellar"` en deuxième ;
  - onglet et panneau sous condition ;
  - repli sur Général quand l'état est `hidden` (D3) ;
  - `<Loading />` pendant `loading` ;
  - `CellarPanel` retiré de `General` ;
  - le commentaire d'en-tête mentionne l'onglet Chai.
- `apps/web/src/features/cellar/DistillationPage.tsx` : millésime initial lu dans `?campaign=`, ajouté à la liste s'il en est absent (D7).

**Tests**
- `apps/web/test/equipments.test.tsx` (ou `vine-cellar.test.tsx`, selon où se trouve le simulacre de fiche avec `cellar`) :
  - alambic : onglet **Chai** présent, bloc absent de Général ;
  - matériel sans rôle de chai sur une ferme sans vigne : pas d'onglet, et `?tab=cellar` affiche Général ;
  - même matériel sur une ferme viticole : onglet présent.
- `apps/web/test/vine-distillation.test.tsx` :
  - onglet d'un alambic avec deux chauffes simulées (une première, une bonne) : « 2 chauffes : 1 première, 1 bonne », charge et AP égales à la ligne `byStill`, dernière date, lien `?campaign=2026` ;
  - alambic sans chauffe : « Aucune chauffe sur la campagne 2026. » ;
  - page Distillation ouverte avec `?campaign=2025` : le sélecteur vaut 2025 et la requête porte sur 2025.

**Validation** : typecheck, lint et tests web verts ; les tests existants du bloc Chai passent après avoir ajouté le clic sur l'onglet.

### OC2 : message de la chauffe à liens, relecture au retour (taille S)

**Fichiers**
- `apps/web/src/features/cellar/spirits.ts` : `useStills` devient `useStillTools(farmId, ids)` → `{ stills, others, loading }`, avec `refetchOnWindowFocus: "always"` sur ces seules requêtes (D8, D9). Rechercher les autres appels de `useStills` et les adapter.
- `apps/web/src/features/interventions/CellarFields.tsx` : passer `stills`, `others` et `loading` à `HeatingFields`, à la place de `toolsChosen`.
- `apps/web/src/features/interventions/DistillationFields.tsx` : le message de F3.1 avec un `Anchor` par matériel (`href /f/{ferme}/equipments/{id}?tab=cellar`, `target="_blank"`, `rel="noreferrer"`, texte « {nom} (nouvel onglet) », liens séparés par des virgules). Rien ne s'affiche pendant `loading` (D10, D11).

**Tests** (`apps/web/test/vine-distillation.test.tsx`)
- Première chauffe avec un tracteur simulé, sans `cellar` : le message et le lien « Tracteur … (nouvel onglet) » s'affichent, avec `href` qui se termine par `?tab=cellar` et `target="_blank"`.
- Le simulacre de la fiche renvoie ensuite `cellar.still`, puis `focusManager.setFocused(false)` et `focusManager.setFocused(true)` : le message disparaît et « chaudière de … hl » s'affiche. Remettre `focusManager.setFocused(undefined)` en fin de test.
- Les cas existants restent verts : « Choisissez l'alambic » sans matériel, capacité dépassée.

**Validation** : les tests web sont verts. Vérification à la main sur la base locale si elle est disponible, sinon en OC4.

### OC3 : fiches d'aide et e2e (taille S)

**Fichiers**
- `doc/support/stocks-materiels/FY-44-materiels-et-entretien.md` :
  - liste des onglets avec **Chai** en deuxième ;
  - le texte sur l'alambic, le pressoir et la pompe renvoie à l'onglet **Chai**, qui montre aussi les chauffes de la campagne pour un alambic ;
  - mots-clés : ajouter « onglet Chai ».
- `doc/support/vigne/FY-33-distillation-et-eaux-de-vie.md` : la ligne du tableau des messages reprend le nouveau libellé. La réponse : « Cliquez sur le nom du matériel : sa fiche s'ouvre sur l'onglet **Chai** dans un nouvel onglet. Déclarez-le comme alambic, puis revenez à la saisie : le message se met à jour. » Mentionner aussi le lien **Voir la campagne** de l'onglet.
- Vérifier que le site reprend les fiches sans autre étape (la fiche FY est-elle copiée vers `apps/site` ?). Sinon, suivre la même voie que la PR #228.
- `apps/web/e2e/cellar-still.spec.ts` (nouveau), sur le modèle de `spray-mix.spec.ts` :
  - ferme inventée « Ferme e2e alambic » avec une activité de vigne (`vine_farming`) sur l'année en cours, une cuve de vin, et un matériel « Alambic e2e » sans rôle de chai ;
  - ouvrir la fiche, onglet **Chai**, **Modifier**, **Alambic**, chaudière 25 hl, charge 25 hl, **Enregistrer** ;
  - ouvrir `interventions/new?procedure=first_heating`, choisir le matériel : « Alambic e2e : chaudière de 25 hl, charge de 25 hl » s'affiche, sans le message « Aucun des matériels choisis » ;
  - aucune erreur de page ; la ferme est effacée dans le `finally`.

**Validation** : l'e2e passe en local sur une base neuve migrée si Docker tourne, sinon en CI ; les tests web restent verts.

### OC4 : recette Cognac sur une base locale vide (taille M, hors code)

**Préparation** (avec l'accord de l'utilisateur pour démarrer les services)
1. Docker Desktop démarré, base sur 5434 joignable.
2. `createdb fourmy_cognac`, puis `pnpm migrate` avec `DATABASE_URL=…/fourmy_cognac`.
3. API et web de la branche lancés sur cette base. On note leurs pid, et le web est sur `localhost:5173`.
4. Compte de recette et ferme vide « Ferme pilote viticole » créés par l'API.

**Données**
- R1 :
  - import de `Dossier-PAC-2025…xml`, puis `Dossier-PAC-2026…xml`, puis la fiche de compte CVI (`POST /imports/files`, puis `/imports/:id/apply` avec les choix de l'aperçu) ;
  - contrôle : 246 plantations, 87,81 ha, Ugni blanc, destination Cognac Petite Champagne.
- R2 :
  - matériels « Tracteur recette », « Alambic charentais recette » (sans rôle au départ) et « Pressoir recette » ;
  - cuve de vin de 200 hl ;
  - vendange 2026 sur trois ou quatre parcelles avec un rendement réaliste ;
  - réception au chai et vin à environ 10 % vol.
- R3 et R4 : préparés par l'utilisateur dans le navigateur (le parcours de la recette), ou par l'API pour les étapes répétitives, si l'utilisateur le demande.

**Document** : `claudedocs/recette_cognac.md`, sur le modèle de `recette_cuves_pulverisation.md`.
- Une section par étape, R1 à R4 : chemin, geste et attendu.
- R3 commence par le message à liens avec le tracteur seul, puis la déclaration de l'alambic dans l'onglet Chai, puis le retour à la saisie.
- R4 vérifie la page **Contrôle › Cognac** règle par règle (CG-1 à CG-15) et la date limite du 31/03/2027, qui doit être à venir.
- Un tableau des défauts : gravité, et la suite décidée (corrigé dans la branche ou ticket séparé).

**Fin** : arrêter l'API et le web par leur pid, puis supprimer `fourmy_cognac` avec l'accord de l'utilisateur. Les tickets des défauts hors périmètre sont créés après son accord.

## 4. Points de contrôle

| Après | Contrôle |
|---|---|
| OC1 | Fiche d'un alambic : onglet Chai et chiffres identiques à la ligne de la page Distillation. Ferme sans vigne : pas d'onglet |
| OC2 | Saisie d'une chauffe avec un tracteur : lien, puis déclaration de l'alambic dans l'autre onglet du navigateur et retour : message remplacé par la capacité |
| OC3 | Fiches FY-44 et FY-33 relues ; e2e vert ; suite complète avant le push |
| PR | CI verte (check et e2e), puis accord de l'utilisateur pour pousser et ouvrir la PR |
| OC4 | `recette_cognac.md` rempli, chaque défaut avec sa suite ; base supprimée |

## 5. Risques d'exécution

| Risque | Parade |
|---|---|
| Docker Desktop arrêté : pas de base locale | Les tests web n'en ont pas besoin. L'API et l'e2e passent en CI. OC4 attend que l'utilisateur démarre Docker |
| `focusManager` mal remis à zéro dans le test, ce qui perturbe les tests suivants | `afterEach` remet `focusManager.setFocused(undefined)` |
| L'import CVI d'une ferme vide demande des choix d'aperçu différents de ceux du 08/12 | On garde les choix proposés et on note l'écart dans la recette |
| Les tests existants cherchent le bloc Chai dans Général | On les met à jour en OC1 avec un clic sur l'onglet **Chai** |

## 6. Réalisé

- **OC1 (26/12)** : fait.
  - Nouveaux éléments : `useVineStatus`, `CellarTab.tsx` (`useCellarTab`, `CellarTab`, `StillActivity`), onglet dans `EquipmentSheetPage`, `?campaign=` sur la page Distillation.
  - Écart avec F2.1 : les volumes sont en **litres**, comme dans le tableau « Par alambic » de la page Distillation, et non en hl. C'est la condition pour que les chiffres soient identiques (F2.5).
  - Tests ajoutés :
    - quatre dans `equipments.test.tsx` (onglet sur une ferme viticole, absent sans vigne avec repli sur Général, activité 2 chauffes = ligne `byStill`, alambic sans chauffe) ;
    - un dans `vine-distillation.test.tsx` (`?campaign=2019`).
  - Résultat : 388 tests web verts, typecheck et lint propres.
- **OC2 (26/12)** : fait.
  - `useStills` devient `useStillTools` → `{ stills, others, loading }`, avec `refetchOnWindowFocus: "always"`.
  - `HeatingFields` reçoit `others` et `toolsLoading` à la place de `toolsChosen`. Le message donne un lien par matériel, en nouvel onglet.
  - Test ajouté dans `vine-distillation.test.tsx` : lien et attributs, puis la fiche relue comme alambic après un retour de focus (`focusManager`), et le message remplacé par la capacité.
  - Résultat : 389 tests web verts.
  - Écart connu : un matériel dont la fiche est en erreur n'est ni alambic ni lien, et le message revient alors à « Choisissez l'alambic ».
- **OC3 (26/12)** : fait.
  - FY-44 : onglet **Chai** dans la liste, contenu et conditions d'affichage. FY-33 : nouveau message et lien **Voir la campagne**. Les deux sont vérifiées au 26/12, et `check-doc-support` ne trouve aucune erreur.
  - Le site ne reprend pas `doc/support` : aucune autre étape.
  - Nouveau `e2e/cellar-still.spec.ts`, passé en local sur une base neuve migrée (`fourmy_e2e_chai`, supprimée ensuite).
