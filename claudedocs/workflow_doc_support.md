# Documentation utilisateur pour le support : plan de réalisation

*Plan du 11/12/2026, d'après [`besoins_doc_support.md`](besoins_doc_support.md) (décisions D1 à D8). Modèle : `lyvre/doc/support/`. Exécution lot par lot avec `/sc:implement`.*

## 1. Règles communes

- **Une seule branche et une seule PR** (D8) : `docs/support-utilisateur`, partie de `main`. **Un commit par lot** (DS0 à DS10), pour une relecture commit par commit. On ne pousse et on n'ouvre la PR qu'après accord, à la fin de DS10.
- **Emplacement** : `doc/support/` (D1). `docs/` reste la documentation développeur ; on n'y touche pas.
- **Fiches** : format Lyvre (besoins §3.2 et §3.3). Tout le lot reste en `statut: brouillon` (ENF-5). `verifie_le: 2026-12-xx`, la date de la vérification.
- **Sources d'une fiche**, dans cet ordre :
  1. les libellés du menu dans `apps/web/src/components/Layout.tsx` ;
  2. l'écran dans `apps/web/src/features/<module>/` : boutons, champs, titres, messages ;
  3. les messages de l'API (`apps/api/src/routes`, `packages/domain/src/*-rules.ts`) : `BadRequest`, `problem(`, `errors.push(` ;
  4. la doc fonctionnelle `docs/<module>.md` et les `claudedocs/besoins_*.md`, pour les règles métier. **On ne recopie jamais une décision de conception** : seulement ce que l'utilisateur voit.
- **Vérification** : un libellé ou un message n'entre dans une fiche que s'il est trouvé tel quel dans le code (contrôlé par `rg`). Un doute se vérifie dans l'application locale (ferme de démonstration).
- **Dépôt public** (ENF-1) : pas de nom de ferme, de personne ou de concurrent. Les exemples sont génériques (« Parcelle du Moulin », « Blé tendre d'hiver »). La liste des noms à bannir reste **hors du dépôt** (voir DS0).
- **Avant le commit de chaque lot** : `corepack pnpm check:doc-support` (DS0).
- **Chaque lot met à jour la section « Réalisé » de ce plan.**

## 2. Enchaînement

```mermaid
flowchart LR
  DS0[DS0 Socle et contrôle] --> DS1[DS1 Démarrer]
  DS0 --> DS2[DS2 Parcellaire]
  DS0 --> DS3[DS3 Interventions]
  DS0 --> DS4[DS4 Vigne]
  DS0 --> DS5[DS5 Stocks et matériels]
  DS0 --> DS6[DS6 Réglementaire]
  DS0 --> DS7[DS7 Interopérabilité]
  DS1 & DS2 & DS3 & DS4 & DS5 & DS6 & DS7 --> DS8[DS8 Parcours]
  DS8 --> DS9[DS9 Captures]
  DS9 --> DS10[DS10 Relecture et PR]
```

DS1 à DS7 sont indépendants : on les fait dans l'ordre ci-dessous, et DS3 commence par FY-21 (le retour de test à l'origine du chantier). Ils peuvent aussi être confiés en parallèle à des sous-agents, un par thème, si vous le demandez.

## 3. Lots

### DS0 — Socle et contrôle

- `doc/support/README.md` (FY-00) : public visé, règles des fiches (reprises de Lyvre et adaptées : `produit: fourmy`, champs `filieres` et `roles`, captures), sommaire des 8 thèmes.
- Un `README.md` par thème, avec le tableau `Id | Titre | Fiche` déjà rempli des titres prévus (une ligne « à rédiger » tant que la fiche manque).
- Dossier `doc/support/images/` (vide).
- **Script `scripts/check-doc-support.mjs`** et commande `check:doc-support` à la racine. Il vérifie :
  - l'en-tête YAML de chaque fiche : champs obligatoires, `produit: fourmy`, `statut` ∈ {brouillon, publie}, `verifie_le` au format date, `filieres` et `roles` dans leurs listes ;
  - que l'`id` est unique et correspond au nom du fichier, que la fiche est listée dans le `README.md` de son thème ;
  - que chaque renvoi « FY-xx » vise une fiche existante, et que les liens et les images existent ;
  - que la fiche commence par `## Résumé` et compte au plus 700 mots, images et en-tête exclus ;
  - **qu'aucun nom banni n'apparaît** : la liste vient d'un fichier hors du dépôt, désigné par `FOURMY_DOC_DENYLIST`. Sans ce fichier, le contrôle est sauté avec un avertissement, si bien que la CI publique passe.
- Le script tourne en CI dans le job `check`, sans la liste des noms.
- **Sonde de la ferme de démonstration** : on note quels modules elle couvre (vigne, chai, distillation, Cognac, PAC, HVE, AB). Le résultat décide des captures de DS9 et des exemples des parcours.

**Fin de lot** : `check:doc-support` passe sur le squelette.

### DS1 — Démarrer (FY-01 à FY-08)

| Id | Fiche | Sources principales |
|---|---|---|
| FY-01 | Se connecter (compte Ekylibre, mot de passe, recette) | `features/login`, `docs/provisioning.md` |
| FY-02 | Fermes : changer, créer, ferme vide ou de démonstration | `features/farms`, `features/farm` |
| FY-03 | Assistant de démarrage | `features/onboarding`, `claudedocs/besoins_import_onboarding.md` |
| FY-04 | Équipe, invitations et rôles (responsable, salarié, lecture seule) | `features/team`, `features/invitation`, `docs/equipe-personnes-design.md` |
| FY-05 | Obtenir de l'aide (Aide de la recette) | `components/StagingHelp.tsx`, `apps/api/src/support.ts` |
| FY-06 | Reprendre son historique (Ekylibre, DAPLOS, Geofolia, TelePAC, CVI) | `features/imports`, `docs/imports.md` |
| FY-07 | Recette et jeu d'exemple | `apps/api/src/demo`, `components/Layout.tsx` (bandeaux) |
| FY-08 | Tableau de bord, compte et préférences | `features/dashboard`, `app/prefs.ts` |

### DS2 — Parcellaire et cartes (FY-10 à FY-17)

| Id | Fiche | Sources principales |
|---|---|---|
| FY-10 | Parcelles : créer, découper, fusionner, renommer | `features/parcels`, `docs/parcelles.md` |
| FY-11 | Plan 2D | `features/map`, `docs/carto.md` |
| FY-12 | Plan 3D | `features/map`, `docs/jumeau-3d.md` |
| FY-13 | Activités et cultures de la campagne | `features/activities`, `docs/activites.md` |
| FY-14 | Assolement prévisionnel | `features/crop-plan`, `docs/assolement.md` |
| FY-15 | Télédétection (NDVI) | `features/remote-sensing`, `docs/teledetection.md` |
| FY-16 | Modulation | `features/modulation`, `docs/modulation.md` |
| FY-17 | Météo | `features/weather`, `docs/meteo.md` |

### DS3 — Interventions (FY-20 à FY-29)

| Id | Fiche | Sources principales |
|---|---|---|
| FY-21 | **Récolte et produit récolté** (en premier) | `features/interventions/HarvestProducts.tsx`, `intervention-rules.ts` |
| FY-20 | Saisir une intervention | `InterventionForm.tsx`, `docs/interventions.md` |
| FY-22 | Traitement phyto : conformité, ZNT, délais | `CompliancePanel.tsx`, `features/phyto`, `docs/phyto.md` |
| FY-23 | Apport d'engrais | `features/fertilization`, `docs/fertilisation.md` |
| FY-24 | Semis | `features/seeds/SeedLine.tsx`, `docs/semences.md` |
| FY-25 | Corriger ou annuler une intervention | `InterventionEditPage.tsx`, `intervention-edits.ts` |
| FY-26 | Propositions à valider | `features/proposals` |
| FY-27 | Itinéraires techniques | `features/itk`, `features/itinerary`, `docs/itineraires-techniques.md` |
| FY-28 | Traces GPS et parcours | `docs/parcours-attelages.md`, routes `tracks` |
| FY-29 | Irrigation | `IrrigationFields.tsx` |

### DS4 — Vigne (FY-30 à FY-33)

| Id | Fiche | Sources principales |
|---|---|---|
| FY-30 | Plantations et CVI | `features/vine`, `docs/vigne.md` |
| FY-31 | Vendanges et réception | `ReceptionFields.tsx`, `docs/vigne.md` |
| FY-32 | Chai | `features/cellar`, `docs/chai.md` |
| FY-33 | Distillation et eaux-de-vie | `features/cellar/DistillationPage.tsx` |

### DS5 — Stocks, matériels et économique (FY-40 à FY-45)

| Id | Fiche | Sources principales |
|---|---|---|
| FY-40 | État des stocks | `features/stock` |
| FY-41 | Semences | `features/seeds`, `docs/semences.md` |
| FY-42 | Produits phyto | `features/phyto` |
| FY-43 | Fertilisants | `features/fertilization` |
| FY-44 | Matériels et entretien | `features/equipments`, `features/maintenance`, `docs/materiels-entretien.md` |
| FY-45 | Économique : prix et marges | `features/economics`, `docs/economie.md` |

### DS6 — Réglementaire (FY-50 à FY-55)

| Id | Fiche | Sources principales |
|---|---|---|
| FY-50 | Registre phyto | `features/register`, `docs/phyto.md` |
| FY-51 | Fertilisation azotée (plan, cahier) | `features/fertilization`, `docs/fertilisation.md` |
| FY-52 | PAC et dossier telepac | `features/cap`, `docs/pac.md` |
| FY-53 | Contrôle HVE | `features/certification`, `docs/controles-hve-ab.md` |
| FY-54 | Contrôle AB | `features/certification`, `docs/controles-hve-ab.md` |
| FY-55 | Conformité Cognac | `features/certification`, `domain/appellation` |

### DS7 — Interopérabilité (FY-60 à FY-63)

| Id | Fiche | Sources principales |
|---|---|---|
| FY-60 | Intégrations (météo, capteurs) | `features/integrations` |
| FY-61 | agrirouter | `features/integrations`, `claudedocs/besoins_agrirouter.md` |
| FY-62 | Accès externes et clés d'API | `features/developers`, `docs/acces-externes.md` |
| FY-63 | Connecteur Claude (MCP) | `features/developers`, `claudedocs/besoins_api_mcp.md` |

### DS8 — Parcours par filière (FY-70 à FY-72)

| Id | Parcours | Enchaîne |
|---|---|---|
| FY-70 | Céréalier : de l'assolement à la récolte et au registre | FY-13, FY-14, FY-24, FY-23, FY-22, FY-21, FY-50, FY-51, FY-52 |
| FY-71 | Viticulteur : des plantations au chai | FY-30, FY-22, FY-31, FY-32, FY-33, FY-50, FY-55 |
| FY-72 | Démarrer en reprenant ses données | FY-02, FY-03, FY-06, FY-10, FY-13, FY-04 |

Une ou deux phrases par étape et des renvois, sans répéter les fiches (EF-10).

### DS9 — Captures d'écran (FY-xx)

- Une spec Playwright `apps/web/e2e/captures-support.spec.ts`, sur le modèle de `captures.spec.ts`. Elle se lance **à la demande** (`CAPTURES=1`, pas en CI), sur la **ferme de démonstration** (D6, EF-13), et écrit dans `doc/support/images/FY-xx-sujet-n.png`. Le compte connecté est masqué, comme dans `captures.spec.ts`.
- On prend les captures des écrans peu évidents d'abord : FY-21 (section Récolte), FY-10 (découpe), FY-14 (assolement), FY-22 (contrôle de conformité), FY-50 (registre), FY-52 (PAC), FY-06 (imports). On ne dépasse pas deux images par fiche (EF-14).
- Chaque image a un texte alternatif qui décrit ce qu'elle montre. La fiche reste compréhensible sans elle.
- Les modules absents de la ferme de démonstration (sonde de DS0) n'ont pas de capture : on n'utilise jamais une ferme réelle.

**Fin de lot** : relancer la spec reproduit les mêmes images.

### DS10 — Relecture et PR

- `check:doc-support` avec la liste des noms bannis (locale), puis une recherche manuelle des noms de fermes de test, de testeurs et de concurrents.
- On contrôle par échantillon dans l'application locale au moins une fiche par thème, dont FY-21 en entier.
- Le sommaire est complet et aucune ligne « à rédiger » ne reste.
- Les tests habituels : `typecheck lint test` (le script et la spec de captures sont du code).
- **Push et PR après accord** : une seule PR, un commit par lot, la description donne la liste des fiches et rappelle la question ouverte sur Hermes.

## 4. Points d'arrêt

| Après | On vérifie avec vous |
|---|---|
| DS0 | Format du README et du script ; résultat de la sonde de la ferme de démonstration |
| DS3 | Une fiche type (FY-21) relue avant de rédiger le reste au même gabarit |
| DS10 | Push et ouverture de la PR |

## 5. Risques

| Risque | Parade |
|---|---|
| Libellés qui changent après la rédaction | `verifie_le` sur chaque fiche ; le script peut, plus tard, vérifier les libellés en gras dans le code (hors de ce lot) |
| Ferme de démonstration sans vigne ou sans Cognac | Fiches sans capture pour ces modules ; exemples génériques |
| Nom réel glissé dans un exemple | Liste de noms bannis hors du dépôt, contrôle avant chaque commit et en DS10 |
| Une PR de ~55 fiches longue à relire | Un commit par lot, à relire commit par commit |
| Hermes ne lit pas encore Fourmy | Hors de ce dépôt : à régler côté Hermes (question ouverte Q1) |

## 6. Réalisé

### DS0 — fait le 11/12/2026

- `doc/support/README.md` (FY-00), 8 sommaires de thème (49 fiches prévues, « à rédiger »), `doc/support/images/`.
- `scripts/check-doc-support.mjs`, commande `check:doc-support`, étape ajoutée au job `check` de la CI. Contrôle vérifié sur une copie volontairement fausse : les 10 erreurs posées sont signalées.
- Liste des noms bannis : `~/.config/fourmy/doc-support-denylist.txt` sur le poste (hors dépôt), à passer par `FOURMY_DOC_DENYLIST`. Les prénoms des testeurs n'y sont pas (trop de faux positifs, « Pierre ») : à relire à la main en DS10.
- **Sonde de la ferme de démonstration** (`ekylibre/demo-data`, `fourmy/gaec-joulin.json`, campagnes 2024 à 2026) : 7 activités de grandes cultures et fourrages (maïs ensilage, blé tendre d'hiver, prairie temporaire, méteil, tournesol, soja, luzerne), 28 parcelles, 167 interventions (récoltes, semis, pulvérisations, fertilisation, travail du sol, fauche), 36 matériels, 5 personnes, traces GPS, 23 articles dont 7 produits récoltés. **Ni vigne, ni chai, ni distillation, ni Cognac** : pas de capture pour FY-30 à FY-33, FY-55 ni FY-71 (exemples génériques). Elle n'est pas chargée dans la base locale : à charger (`demo:load`) avant DS9.

### FY-21 — fiche type, validée le 11/12/2026

Modèle retenu pour les autres fiches : `ecrans` avec `:ferme`, vouvoiement, mots-clés incluant les phrases que l'utilisateur tape, captures en DS9.

### DS1 — fait le 11/12/2026

FY-01 à FY-08 rédigées (211 à 358 mots). Libellés vérifiés dans le code avec un script de comparaison (gras et guillemets) ; seuls restent des textes calculés à l'affichage (« Se connecter avec mon compte » + nom du fournisseur). Choix de rédaction :
- FY-01 : pas de réinitialisation du mot de passe dans Fourmy aujourd'hui (aucune route) ; la fiche renvoie vers une nouvelle invitation ou le support.
- FY-08 : « Tableau de bord et date de la frise » (au lieu de « compte et préférences », traités dans FY-02 avec **Ma ferme**).

### DS2 — fait le 11/12/2026

FY-10 à FY-17 rédigées, libellés vérifiés dans le code. Choix de rédaction :
- FY-10 : renommer une parcelle n'est pas possible à l'écran (seuls les morceaux d'une découpe se nomment ; issue #221 ouverte) ; la fiche le dit et renvoie au support.
- Messages de fusion repris de `packages/carto/src/edit.ts`.

### DS3 — fait le 11/12/2026

FY-20, FY-22 à FY-29 rédigées (180 à 416 mots), au gabarit de FY-21. Messages de contrôle repris de `packages/domain` (intervention-rules, phyto) ; seuil de vent réglementaire 19 km/h (`REGULATORY_WIND_KMH`). Effets de l'annulation vérifiés dans `repos/interventions.ts` (mouvements de stock inversés, parcours GPS libérés). Validation et refus des propositions réservés au responsable (`requireOwner`).

### DS4 — fait le 11/12/2026

FY-30 à FY-33 rédigées (filière vigne), libellés des procédures de chai repris de `FOURMY_LABELS` (`packages/contracts/src/procedures.ts`). Constat : aucun écran ne crée de bâtiment (seule la reprise Ekylibre en apporte) ; FY-32 renvoie vers FY-06 et le support. Pas de capture possible sur la ferme de démonstration (ni vigne ni chai).

### DS5 — fait le 11/12/2026

FY-40 à FY-45 rédigées. Constats à signaler (hors doc) :
- aucun écran de saisie d'achat ni d'inventaire de magasin : les entrées en stock viennent des imports, des récoltes et des réceptions ; FY-40 le dit ;
- le message « … (fiche du matériel, onglet Chai) » parle d'un onglet qui n'existe pas : le bloc Chai est dans l'onglet Général ; FY-33 et FY-44 le précisent.

### DS6 — fait le 11/12/2026

FY-50 à FY-55 rédigées. Règles Cognac reprises de `packages/certification-refs/src/appellations/cognac-2022.ts` (CG-1 à CG-16). Préparation PAC : culture en place au 1er juin (`cap-prepare.ts`), sans exiger d'assolement validé. FY-53 renvoie à la grille officielle de l'organisme (CT6b en attente).

### DS7 — fait le 11/12/2026

FY-60 à FY-63 rédigées. Fournisseurs repris de `INTEGRATION_PROVIDERS` (`packages/contracts/src/integrations.ts`) ; adresse MCP = origine + `/mcp` ; une clé d'API n'a que nom et durée (pas de choix de droits à la création).

### DS8 — fait le 11/12/2026

FY-70 à FY-72 rédigées : une phrase par étape et des renvois. Les 49 fiches prévues sont écrites ; `check:doc-support` : 0 erreur, 0 avertissement.

### DS9 — fait le 11/12/2026

Spec `apps/web/e2e/captures-support.spec.ts` (à la demande, `CAPTURES=1`), sur la démo GAEC JOULIN chargée par `demo:load` (version 2026.12.2). Elle ne fait que lire : le compte e2e est ajouté comme responsable le temps des captures, puis retiré par `global-teardown`. 9 images (FY-08, 10, 11, 13, 20, 21, 22, 44, 50), une par fiche, avec texte alternatif. Pas de capture pour FY-14 (assolement), FY-52 (PAC) ni FY-06 (imports) : la démo n'a ni assolement, ni déclaration, ni import, et les créer modifierait la ferme. Les noms des intervenants de la démo (données publiques CC-BY-SA) apparaissent dans FY-20 et FY-50.
