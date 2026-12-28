# Onglet Chai de la fiche matériel et recette Cognac : conception (issue #232)

*Suite de `claudedocs/besoins_onglet_chai.md` (26/12/2026). Conception du 26/12/2026, avant le plan de travail (`/sc:workflow`).*

## 1. Vue d'ensemble

```
Fiche matériel  /f/:farm/equipments/:id?tab=cellar          Saisie d'une chauffe (onglet du navigateur A)
  Tabs : Général · Chai · Entretien · …                       CellarFields (op distill)
  └ CellarTab  (si useCellarTab = visible)                      └ useStillTools(toolIds)  ── GET /equipments/:id/sheet (×n)
     ├ CellarPanel (déplacé, inchangé)  ── PUT /equipments/:id/cellar     refetchOnWindowFocus: "always"
     └ StillActivity (si cellar.still)                          └ HeatingFields
          └ useDistillationCampaign(farm, vintage)                   message + lien par matériel ──► onglet B
               ── GET /cellar/distillation?campaign=AAAA                 /f/:farm/equipments/:id?tab=cellar
               byStill[stillId] + heatings filtrées                        (target=_blank)
          └ « Voir la campagne » ──► /cellar/distillation?campaign=AAAA
```

Tout se passe côté web. Il n'y a **ni migration, ni nouvelle route d'API, ni changement de contrat** (NF1). Deux appels d'API existants sont réutilisés : `GET /equipments/:id/sheet` et `GET /cellar/distillation?campaign=`.

## 2. Décisions de conception

| # | Décision | Raison |
|---|---|---|
| D1 | `"cellar"` s'ajoute à `TABS`, après `"general"`. Sa visibilité vient d'un hook `useCellarTab(farmId, sheet)` qui renvoie `"visible" \| "hidden" \| "loading"` | Une seule règle (F1.2) partagée par la liste des onglets et le panneau. L'état `loading` évite de revenir sur Général pendant que les activités se chargent quand l'adresse vient du lien de la chauffe |
| D2 | Règle : `sheet.cellar` non nul **ou** `useHasVine(farm, année en cours)`. Elle sort de `CellarPanel`, qui perd son `return null` | C'est la règle actuelle, déplacée. Le bloc ne décide plus de son affichage, l'onglet s'en charge |
| D3 | `?tab=cellar` sur un matériel où l'onglet est `hidden` affiche Général. L'adresse n'est pas réécrite | Même comportement qu'un onglet inconnu aujourd'hui. Réécrire l'adresse ajouterait un effet de bord pour rien |
| D4 | `CellarPanel` est déplacé **tel quel** : mêmes droits, même mutation, même invalidation `["equipment-sheet"]` | F1.3 : seul l'emplacement change. Les tests existants sur le bloc restent valables |
| D5 | `StillActivity` lit `useDistillationCampaign(farm.id, distillationVintageOf(day))`, où `day` vient de `useAt()` (le `?at=` de la fiche) | Même clé de cache que la page Distillation, donc le cache est partagé. La campagne suit la date de travail de l'application |
| D6 | Les chiffres viennent de la ligne `byStill` dont `stillId === sheet.id` : chauffes, charge, AP sortie. Le détail premières ou bonnes chauffes et la dernière date se **comptent** sur `heatings` filtrées par `stillIds[0] === sheet.id` | F2.5 : rien n'est recalculé. Le filtre reprend la clé de regroupement de l'API (`stillIds[0]`), donc les comptes égalent `byStill.heatings` |
| D7 | `DistillationPage` lit son millésime initial dans `?campaign=AAAA` (quatre chiffres, sinon la campagne courante). Changer de millésime ne réécrit pas l'adresse | Permet le lien « Voir la campagne » (F2.2) sans changer le comportement de la page |
| D8 | `useStills` devient `useStillTools(farmId, ids)` → `{ stills: Still[]; others: { id; name }[]; loading: boolean }` | Les fiches des matériels choisis sont déjà lues : leur nom y est. Pas de nouvel appel, pas de prop à faire descendre depuis `InterventionForm` |
| D9 | Ces requêtes passent en `refetchOnWindowFocus: "always"`. Le reste de l'application garde `false` | F3.3 : l'alambic est déclaré dans un autre onglet du navigateur, dont le cache est séparé. Avec `true`, le `staleTime` de 60 s empêcherait la relecture pendant une minute. `"always"` relit ces seules fiches (une à trois) à chaque retour |
| D10 | Les liens du message sont des `<Anchor href target="_blank" rel="noreferrer">` avec le nom du matériel et le texte « (nouvel onglet) » | F3.2 et NF3. C'est la même forme que `DemoCard`. Le routeur n'a pas de `basename`, donc l'adresse absolue `/f/…` est valide |
| D11 | `HeatingFields` reçoit `others` à la place du booléen `toolsChosen`. Le message apparaît si `stills` est vide et `others` non vide | Un seul état décide du texte. Pendant le chargement, rien ne s'affiche, ce qui évite un faux « aucun alambic » |

## 3. Composants

### 3.1 `features/equipments/CellarTab.tsx` (nouveau)

```ts
export function useCellarTab(farmId: string, sheet: EquipmentSheet): "visible" | "hidden" | "loading";
export function CellarTab({ sheet }: { sheet: EquipmentSheet }): JSX.Element;   // CellarPanel + StillActivity
function StillActivity({ sheet }: { sheet: EquipmentSheet }): JSX.Element;    // seulement si sheet.cellar?.still
```

- `useCellarTab` : si `sheet.cellar` est connu, renvoie `visible` sans attendre. Sinon, il lit `useActivities` : `loading` tant que `isLoading`, puis `visible` ou `hidden`. `useHasVine` reçoit pour cela une variante qui expose l'état de chargement, ou le test se fait directement dans le hook.
- `StillActivity`, dans un `Paper` intitulé « Campagne {millésime} » :
  - « {n} chauffes : {p} premières, {b} bonnes » ;
  - « Charge {hl} hl, alcool pur sorti {hl} hl AP » ;
  - « Dernière chauffe le {date} » ;
  - « Distillation à terminer le {deadline} », si la date existe ;
  - le lien « Voir la campagne ».

  Sans ligne `byStill`, il affiche « Aucune chauffe sur la campagne {millésime}. » (F2.3). Les volumes sont affichés en hl, convertis depuis les litres de l'API, comme sur la page Distillation.

### 3.2 `EquipmentSheetPage.tsx`

- `TABS = ["general", "cellar", "maintenance", …]`.
- `const cellarTab = useCellarTab(farm.id, s)`.
- `tab` vaut `"general"` si le paramètre est `cellar` et que `cellarTab === "hidden"`.
- `{cellarTab !== "hidden" && <Tabs.Tab value="cellar">Chai</Tabs.Tab>}`. Le panneau affiche `<Loading />` tant que l'état est `loading`, puis `<CellarTab />`.
- Dans `General`, la ligne `<CellarPanel sheet={s} />` est retirée.

### 3.3 `features/cellar/spirits.ts`

- `useStillTools(farmId, ids)` remplace `useStills`. Ses options : `staleTime: 60_000`, `retry: false`, `refetchOnWindowFocus: "always"`.
- `others` : les fiches chargées qui n'ont pas `cellar.still`, avec `{ id, name }`.
- `loading` : vrai si une fiche demandée n'est pas encore lue.

### 3.4 `DistillationFields.tsx` / `CellarFields.tsx`

```tsx
// HeatingFields : stills, others, loading remplacent toolsChosen
stills.length ? <détail des alambics>
: loading ? null
: others.length ? <>Aucun des matériels choisis n'est déclaré comme alambic. Déclarez-le dans l'onglet Chai de sa fiche :{" "}
                   {others.map(o => <Anchor key href={`/f/${farm.id}/equipments/${o.id}?tab=cellar`} target="_blank" rel="noreferrer">{o.name} (nouvel onglet)</Anchor>)}</>
: "Choisissez l'alambic dans « Matériels » : sa capacité sert aux contrôles."
```

Plusieurs liens sont séparés par des virgules. Le contrôle de capacité (`heatingPreview`) ne change pas.

### 3.5 `DistillationPage.tsx`

```ts
const [params] = useSearchParams();
const asked = params.get("campaign");
const [campaign, setCampaign] = useState(asked && /^\d{4}$/.test(asked) ? Number(asked) : current);
```

Le sélecteur de millésime propose six années à partir de la campagne courante. Si `asked` n'est pas dans cette liste, on l'ajoute, pour que le `Select` affiche la valeur.

## 4. Documentation (F4)

| Fiche | Changement |
|---|---|
| FY-44 | Liste des onglets **Général, Chai, Entretien, …**. Le texte devient « Pour un alambic, un pressoir ou une pompe : onglet **Chai** (chaudière, charge… et, pour un alambic, ses chauffes de la campagne) » |
| FY-33 | Ligne du tableau des messages : le nouveau libellé, et « le lien ouvre l'onglet **Chai** du matériel ; à votre retour sur la saisie, le message se met à jour ». La page Distillation mentionne `?campaign` dans le texte (lien depuis l'onglet) |
| FY-55, FY-71 | Relues : elles ne citent pas l'emplacement du bloc (vérifié le 26/12), donc rien à changer |
| Captures | `captures-support.spec.ts` ne photographie pas la fiche d'un alambic : aucune capture à refaire |

Le commit sera `feat(chai): onglet Chai sur la fiche du matériel …` avec une ligne `Public:`. Le site et les nouveautés suivent, par le mécanisme habituel.

## 5. Tests

| Niveau | Fichier | Cas |
|---|---|---|
| Web | `test/equipments.test.tsx` | Alambic : onglet Chai présent, bloc absent de Général. Ferme sans vigne et matériel sans rôle de chai : pas d'onglet, et `?tab=cellar` affiche Général. Ferme viticole : onglet présent sur un tracteur |
| Web | `test/vine-distillation.test.tsx` | Onglet Chai d'un alambic : chiffres égaux à la ligne `byStill` simulée, détail premières et bonnes chauffes, état « Aucune chauffe ». Lien « Voir la campagne » qui mène à `?campaign=`. Page Distillation ouverte avec `?campaign=2025` |
| Web | `test/vine-distillation.test.tsx` | Chauffe avec un matériel qui n'est pas un alambic : lien nommé avec `href …?tab=cellar` et `target=_blank`. Après un focus de fenêtre, la fiche relue comme alambic fait disparaître le message et afficher la capacité (focus simulé avec `focusManager.setFocused`) |
| e2e | `e2e/cellar-still.spec.ts` (nouveau) | Ferme viticole inventée. Créer un matériel, le déclarer alambic depuis l'onglet Chai, puis ouvrir une première chauffe avec ce matériel : la capacité s'affiche, sans message d'erreur. Données nettoyées à la fin |

Les tests web se lancent avec `NODE_OPTIONS=--no-experimental-webstorage` (Node 25).

## 6. Recette Cognac (F5)

- **Base** : nouvelle base locale `fourmy_cognac` sur le port 5434, migrée par `pnpm migrate`. L'API et le web pointent dessus, sur des ports dédiés. Docker Desktop doit être démarré.
- **Ferme vide** « Ferme pilote viticole », créée par l'API. Import par `POST /imports/files` puis `/apply`, dans l'ordre PAC 2025, PAC 2026, CVI, en gardant les choix de l'aperçu. Contrôle attendu : 246 plantations, 87,81 ha.
- **Données inventées** :
  - matériels : un tracteur, un alambic charentais (chaudière 25 hl, charge 25 hl), un pressoir pneumatique ;
  - vendange 2026 sur quelques parcelles ;
  - vin autour de 10 % vol en cuve ;
  - première chauffe, puis bonne chauffe ;
  - entonnage en fûts, réduction, inventaire.
- **Campagne** : 2026 seule. La date limite du 31/03/2027 est vérifiée comme à venir.
- **Déroulé** : R1 à R4 des besoins, d'abord par l'API pour préparer les données, puis dans le navigateur par l'utilisateur sur `localhost:5173`. Les défauts sont notés dans `claudedocs/recette_cognac.md`, anonymisé (R5).
- **Nettoyage** : arrêter les processus lancés pour la recette, par leur pid, et supprimer la base à la fin, avec l'accord de l'utilisateur.

## 7. Risques

| Risque | Parade |
|---|---|
| `heatings` filtrées par `stillIds[0]` : une chauffe avec deux alambics ne compte que pour le premier | C'est déjà la règle de `byStill`. Les deux affichages restent cohérents. Le cas est rare, puisqu'un alambic charentais travaille seul |
| `refetchOnWindowFocus: "always"` relit les fiches à chaque retour sur l'onglet | Une à trois requêtes légères, seulement pendant la saisie d'une chauffe |
| L'onglet apparaît en retard sur une ferme viticole, le temps de lire les activités | État `loading` (D1). La requête des activités est déjà en cache dans la plupart des parcours |
| La recette révèle des défauts larges dans le parcours Cognac | R5 : on décide au cas par cas, avec un ticket séparé par défaut hors du périmètre de #232 |

## 8. Découpage proposé (affiné par `/sc:workflow`)

1. **OC1** : onglet Chai, `CellarTab`, `StillActivity`, `?campaign=` sur la page Distillation, tests web.
2. **OC2** : message de la chauffe avec liens et rafraîchissement au focus, tests web.
3. **OC3** : fiches FY-44 et FY-33, e2e `cellar-still.spec.ts`.
4. **OC4** : recette Cognac sur une base locale vide, `recette_cognac.md`.
