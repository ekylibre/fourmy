# Documentation utilisateur pour le support — besoins

> Rédigé le 2026-12-11 (brainstorm). Modèle : `lyvre/doc/support/` (fiches
> `LY-xx`, lues par l'agent de support Hermes dans Zammad).
> **Statut : besoins validés le 2026-12-11 (reste Q1, Hermes).** Suite : plan de rédaction (`/sc:workflow`), puis rédaction.

## 1. Objectif

Donner à l'utilisateur de Fourmy (exploitant, salarié, conseiller, comptable)
et à Hermes une fiche courte par question ou par tâche, sur le modèle de
Lyvre. Aujourd'hui `docs/` ne parle qu'aux développeurs : un testeur qui ne
trouve pas un écran (ex. le produit récolté, issue #225) n'a aucune réponse
écrite, et Hermes non plus.

## 2. Décisions prises (11/12)

| # | Décision |
|---|---|
| D1 | Dossier **`doc/support/`** (même chemin que Lyvre), distinct de `docs/` (développeurs) |
| D2 | Identifiants **`FY-xx`**, stables, jamais réutilisés ; `FY-00` = sommaire |
| D3 | **Tous les modules** du menu couverts dès le premier lot |
| D4 | **Même format que Lyvre**, lisible par Hermes : `produit: fourmy`, `statut: brouillon` puis `publie` |
| D5 | **Pas de fiches pour l'application mobile** pour le moment : le web seulement |
| D6 | **Captures d'écran** prévues, prises sur la **ferme de démonstration** uniquement |
| D7 | **Parcours par filière** en plus des fiches par écran |
| D8 | **Une seule PR** pour tout le premier lot |

## 3. Exigences fonctionnelles

### 3.1 Structure

- **EF-1** `doc/support/README.md` (`FY-00`) : public visé, règles des fiches, sommaire par thème.
- **EF-2** Un sous-dossier par thème, chacun avec un `README.md` en tableau `Id | Titre | Fiche`.
- **EF-3** Un fichier par sujet, nommé `FY-xx-sujet-en-kebab.md`. Une dizaine d'identifiants par thème, comme Lyvre (`FY-0x`, `FY-1x`…).

### 3.2 En-tête YAML (identique à Lyvre)

- **EF-4** Champs obligatoires : `id`, `titre`, `produit: fourmy`, `mots_cles` (les mots de l'utilisateur, pas ceux du code), `statut`, `verifie_le`.
- **EF-5** Champs facultatifs :
  - `ecrans` : chemins des pages (`/f/:farmId/interventions`…) ;
  - `filieres` : `grandes_cultures`, `vigne`, `elevage`, `maraichage`, si la fiche ne vaut que pour certaines fermes (équivalent du `structures` de Lyvre) ;
  - `roles` : `owner`, `worker`, `reader`, si l'action est réservée.

### 3.3 Contenu d'une fiche

- **EF-6** `## Résumé` d'abord (2 à 4 phrases qui répondent à la question), puis `## Étapes`, `## À savoir`, `## Problèmes fréquents` (tableau message → que faire).
- **EF-7** Chemins de menu avec chevrons, libellés **exacts** de l'interface : **Stocks › Semences**, bouton **Nouveau produit récolté**.
- **EF-8** Messages d'erreur cités mot pour mot depuis le code (API et web), pour qu'Hermes les retrouve quand l'utilisateur les colle dans un ticket.
- **EF-9** Renvois entre fiches par identifiant (« voir FY-21 »).

### 3.4 Plan des fiches (premier lot, à ajuster pendant la rédaction)

| Thème (dossier) | Fiches prévues |
|---|---|
| **demarrer/** FY-0x | 01 se connecter · 02 fermes : changer, créer, ferme vide ou de démonstration · 03 assistant de démarrage · 04 équipe, invitations et rôles · 05 obtenir de l'aide (Aide de la recette) · 06 reprendre son historique (Ekylibre, DAPLOS, Geofolia, TelePAC, CVI) · 07 recette et jeu d'exemple · 08 tableau de bord et compte |
| **parcellaire/** FY-1x | 10 parcelles : créer, découper, fusionner, renommer · 11 Plan 2D · 12 Plan 3D · 13 activités · 14 assolement prévisionnel · 15 télédétection (NDVI) · 16 modulation · 17 météo |
| **interventions/** FY-2x | 20 saisir une intervention · 21 récolte et produit récolté · 22 traitement phyto (conformité, ZNT, délais) · 23 apport d'engrais · 24 semis · 25 corriger ou annuler · 26 propositions à valider · 27 itinéraires techniques · 28 traces GPS et parcours · 29 irrigation |
| **vigne/** FY-3x | 30 plantations et CVI · 31 vendanges et réception · 32 chai · 33 distillation et eaux-de-vie |
| **stocks-materiels/** FY-4x | 40 état des stocks · 41 semences · 42 produits phyto · 43 fertilisants · 44 matériels et entretien · 45 économique (prix, marges) |
| **reglementaire/** FY-5x | 50 registre phyto · 51 fertilisation azotée · 52 PAC et dossier telepac · 53 contrôle HVE · 54 contrôle AB · 55 conformité Cognac |
| **interoperabilite/** FY-6x | 60 intégrations · 61 agrirouter · 62 accès externes et clés d'API · 63 connecteur Claude (MCP) |
| **parcours/** FY-7x | 70 céréalier : de l'assolement à la récolte et au registre · 71 viticulteur : des plantations au chai · 72 démarrer en reprenant ses données (imports puis vérifications) |

Environ 55 fiches.

### 3.5 Parcours par filière (D7)

- **EF-10** Un parcours enchaîne, dans l'ordre d'une campagne, les tâches d'un profil, en une ou deux phrases par étape, et renvoie aux fiches par identifiant au lieu de les répéter.
- **EF-11** Il porte le champ `filieres` et reste sous les 600 mots.

### 3.6 Captures d'écran (D6)

- **EF-12** Images dans `doc/support/images/`, nommées `FY-xx-sujet-n.png`, insérées avec un texte alternatif qui décrit ce qu'on voit.
- **EF-13** Prises **uniquement sur la ferme de démonstration** (jeu d'exemple), jamais sur une ferme réelle, même avec accord.
- **EF-14** Une ou deux captures au plus par fiche, là où l'écran n'est pas évident (bouton peu visible, carte). Une fiche reste compréhensible sans ses images (Hermes ne lit que le texte).
- **EF-15** Les captures se refont quand l'écran change : `verifie_le` vaut pour le texte et les images.

## 4. Exigences non fonctionnelles

- **ENF-1 Dépôt public** (`ekylibre/fourmy`) : aucune donnée réelle (ferme, personne, parcelle, SIRET), aucun nom de testeur, aucun concurrent nommé, aucun secret ni détail de serveur ou de déploiement.
- **ENF-2 Exactitude** : chaque fiche est vérifiée dans le code ou dans l'application avant `verifie_le`. Une fiche non vérifiée reste `brouillon`.
- **ENF-3 Longueur** : au plus 600 mots environ par fiche ; au-delà, on découpe.
- **ENF-4 Ton** : vouvoiement, phrases courtes, vocabulaire agricole de l'utilisateur.
- **ENF-5 Statut** : tout le premier lot en `brouillon`. Le passage en `publie` se fait par l'utilisateur, fiche par fiche, après relecture.

## 5. Critères d'acceptation

- [ ] `doc/support/README.md` et un `README.md` par thème, sommaire à jour, liens valides.
- [ ] Chaque fiche a un en-tête YAML valide et les champs EF-4.
- [ ] Chaque chemin de menu, bouton et message cité existe dans `apps/web/src` ou `apps/api/src`.
- [ ] Aucune donnée réelle ni nom propre de client, de testeur ou de concurrent (contrôle par recherche avant le commit).
- [ ] Chaque capture vient de la ferme de démonstration et a un texte alternatif.
- [ ] Les parcours FY-70 à FY-72 ne renvoient qu'à des fiches existantes.
- [ ] FY-21 répond à la question du retour de test : « où créer le produit récolté ? ».

## 6. Questions ouvertes

1. **Hermes** : quelle configuration pointe vers le dépôt Lyvre aujourd'hui ? Faut-il y ajouter `fourmy/doc/support` (à faire côté Hermes, hors de ce dépôt) ?

Réglées le 11/12 : mobile (D5), captures (D6), parcours (D7), une seule PR (D8).
