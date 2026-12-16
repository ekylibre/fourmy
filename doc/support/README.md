---
id: FY-00
titre: Documentation utilisateur de Fourmy (support)
produit: fourmy
mots_cles: [aide, support, sommaire, documentation, mode d'emploi]
statut: brouillon
verifie_le: 2026-12-11
---

## Résumé

Ce dossier contient la documentation utilisateur de Fourmy : une fiche par question ou par tâche, écrite pour la personne qui utilise le logiciel (exploitant, salarié, conseiller, comptable). Il sert aussi de base documentaire à l'agent de support Hermes, qui répond aux messages reçus dans Zammad.

## Règles pour les fiches

- **Un fichier `.md` par sujet**, rangé dans le sous-dossier de son thème et nommé `FY-xx-sujet.md`.
- **En-tête YAML** avec au moins :
  - `id` : identifiant stable `FY-xx`, jamais réutilisé ;
  - `titre` ;
  - `produit: fourmy` ;
  - `mots_cles` : les mots qu'un utilisateur emploierait dans sa question ;
  - `statut` : `brouillon` ou `publie`. **Hermes n'utilise que les fiches au statut `publie`** ;
  - `verifie_le` : date de la dernière vérification dans le logiciel (texte et captures) ;
  - `ecrans` (facultatif) : adresses des pages concernées, par exemple `/f/:ferme/interventions` ;
  - `filieres` (facultatif) : `grandes_cultures`, `vigne`, `elevage`, `maraichage`, si la fiche ne vaut que pour certaines fermes ;
  - `roles` (facultatif) : `owner` (responsable), `worker` (salarié), `reader` (lecture seule), si l'action est réservée.
- **Sections** : `## Résumé` d'abord (deux à quatre phrases qui répondent à la question), puis le détail (`## Étapes`, `## À savoir`, `## Problèmes fréquents`…).
- Les chemins dans le menu s'écrivent avec des chevrons : **Stocks › Semences**. Les boutons et les messages sont repris **mot pour mot** de l'écran.
- Les renvois entre fiches se font par identifiant : « voir FY-21 ».
- **Captures d'écran** : dans `images/`, nommées `FY-xx-sujet-n.png`, prises **uniquement sur la ferme de démonstration**, une ou deux par fiche au plus, avec un texte alternatif. Une fiche doit rester claire sans ses images : Hermes ne lit que le texte.
- Pas de donnée réelle (ferme, personne, parcelle), pas de secret, pas de détail d'exploitation (serveurs, déploiement) : ces sujets restent dans `docs/`.
- Une fiche fait au plus 600 mots environ. Un sujet plus long se découpe.

Le dossier `docs/` (conception, règles métier, exploitation) s'adresse aux développeurs et n'est pas indexé par Hermes.

Avant chaque commit : `corepack pnpm check:doc-support` (en-têtes, identifiants, renvois, liens, longueur).

## Sommaire

| Thème | Dossier |
|---|---|
| Démarrer, fermes, équipe et aide | [demarrer/](demarrer/) |
| Parcellaire, cartes, activités et assolement | [parcellaire/](parcellaire/) |
| Interventions | [interventions/](interventions/) |
| Vigne, vendanges et chai | [vigne/](vigne/) |
| Stocks, matériels et économique | [stocks-materiels/](stocks-materiels/) |
| Réglementaire : registre phyto, fertilisation, PAC, contrôles | [reglementaire/](reglementaire/) |
| Interopérabilité : intégrations, API, connecteur Claude | [interoperabilite/](interoperabilite/) |
| Parcours par filière | [parcours/](parcours/) |
