# Besoins : créer et gérer les bâtiments dans Fourmy (issue #230)

*Rédigé le 2026-12-16 (brainstorm). Issue : « Chai : créer les bâtiments dans Fourmy ». Statut : besoins validés sur les décisions D1 à D8 ; questions ouvertes au § 8.*

## 1. Contexte et constat

- Les lieux de la ferme sont en base dans `places` (nom) et `place_versions` (version datée : nature `building`, `room` ou `storage`, contour polygonal facultatif, hauteur, source `ign`, `ekylibre` ou `manual`).
- Aucun écran ne crée, renomme ni retire un lieu. Les lieux arrivent par la reprise Ekylibre ; le seul autre ajout est le lieu de repli « Stock non localisé » créé par `repos/interventions.ts`. L'API n'offre que la lecture (`GET /places`, snapshot) et l'enrichissement des hauteurs par l'IGN (`POST /places/ign-heights`).
- Conséquence : une ferme qui démarre sans reprise ne peut pas créer de contenant au chai (**Stocks › Chai** affiche « Ajoutez d'abord un bâtiment pour y ranger des contenants. » sans moyen de le faire). Toute la filière vigne est bloquée (cuves, réception de vendange, distillation). La fiche FY-32 renvoie vers la reprise et le support.
- Ce qui dépend d'un lieu aujourd'hui : contenants (`containers.place_id`, identité non datée, suppression en cascade), mouvements de stock (`stock_movements.place_id`, cause `transfer` déjà prévue), cibles d'intervention de type lieu, plan 3D (bâtiments extrudés, cuves placées dans leur bâtiment, hauteurs IGN), couche des lieux de la carte, colonne « Lieu » des stocks, synchronisation mobile.

## 2. Objectifs

1. Une ferme sans reprise crée ses bâtiments et peut ensuite ranger ses contenants : plus de blocage au chai.
2. Le parcellaire bâti est tenu à jour dans Fourmy (création, renommage, retrait daté), avec son historique, comme les parcelles.
3. La création est rapide : un clic sur le bâti de l'IGN suffit dans le cas courant.

## 3. Décisions de l'utilisateur

| # | Décision |
|---|---|
| D1 | Points d'entrée : **Ma ferme** (onglet dédié), **le chai**, **la carte**, **les stocks**. |
| D2 | Position : **clic sur le bâti de l'IGN** (BD TOPO) qui propose le contour, ou **dessin du contour** à la main. |
| D3 | Natures : les **trois** natures du schéma : bâtiment, local, lieu de stockage. |
| D4 | Contour **obligatoire pour un bâtiment**, facultatif pour un local et un lieu de stockage. |
| D5 | Un **local se rattache à son bâtiment** parent (chai à barriques dans le chai). |
| D6 | Hauteur : **reprise de l'IGN, corrigeable** ; 6 m par défaut sans donnée (comme le plan 3D aujourd'hui). |
| D7 | Retirer un lieu occupé : **retrait daté, qui propose d'abord de déplacer** contenants et stock vers un autre lieu. |
| D8 | Déplacer une cuve vers un autre bâtiment est **daté** : avant la date, la frise, le chai et le plan 3D montrent l'ancien bâtiment. |

## 4. Exigences fonctionnelles

### Créer

- **F1** Créer un lieu : nom, nature (bâtiment, local, lieu de stockage), date de mise en service (par défaut aujourd'hui ; antérieure possible pour décrire l'existant).
- **F2** Bâtiment : en cliquant sur la carte, Fourmy propose le ou les bâtiments de la BD TOPO de l'IGN sous le clic, avec contour et hauteur ; l'utilisateur en choisit un. Les lieux déjà connus de la ferme sont affichés pour éviter les doublons.
- **F3** Sans bâtiment IGN au point (construction récente, IGN injoignable), l'utilisateur dessine le contour ; l'outil de dessin des parcelles est réutilisé.
- **F4** Local : choix du bâtiment parent (obligatoire) ; contour facultatif, dessiné dans le bâtiment.
- **F5** Lieu de stockage : contour facultatif ; peut avoir un bâtiment parent (magasin dans un hangar) ou aucun (aire de stockage, silo extérieur).
- **F6** Hauteur : reprise de l'IGN quand le contour en vient, saisissable et corrigeable ; sans valeur, 6 m pour le plan 3D, signalé comme estimé.
- **F7** Source enregistrée : `ign` (contour pris à l'IGN) ou `manual` (dessiné ou sans contour) ; les lieux repris d'Ekylibre gardent `ekylibre`.

### Points d'entrée (D1)

- **F8** **Ma ferme**, nouvel onglet « Bâtiments » : liste des lieux à la date de la frise (nature, parent, surface au sol, hauteur, contenants et stock présents), carte des contours, et toutes les actions (créer, renommer, modifier, retirer).
- **F9** **Chai** : bouton « Nouveau bâtiment » à la place du message bloquant quand la ferme n'en a aucun, et dans le choix du bâtiment d'un nouveau contenant ; après création, retour au formulaire avec le bâtiment choisi.
- **F10** **Carte** (plan 2D) : « Nouveau bâtiment sur la carte », même parcours que la création de parcelle ; cliquer sur un lieu existant ouvre son panneau (nom, nature, contenu) avec ses actions.
- **F11** **Stocks** : « Nouveau lieu de stockage », et le choix d'un lieu existant là où un lieu se choisit (entrée en stock, transfert).

### Modifier, renommer

- **F12** Renommer un lieu (le nom n'est pas daté : le nouveau nom s'affiche partout, historique compris, comme pour les parcelles).
- **F13** Modifier le contour, la hauteur ou la nature à une date d'effet : nouvelle version datée, l'ancienne reste pour les dates passées.
- **F14** Les lieux repris d'Ekylibre et le lieu de repli « Stock non localisé » se modifient comme les autres.

### Retirer (D7)

- **F15** Retirer un lieu à une date : il n'existe plus après cette date ; son historique (versions, mouvements, interventions) reste consultable sur la frise.
- **F16** Si le lieu contient à cette date des contenants en service, du stock ou des locaux, Fourmy les liste et propose, pour chacun, un lieu de destination ; le retrait applique les déplacements à la date choisie, puis clôt le lieu. Un contenant peut aussi être réformé à la place.
- **F17** Un contenant plein se déplace avec son contenu (le vin suit la cuve) ; un stock se déplace par un mouvement de transfert daté.
- **F18** Un lieu qu'aucune donnée ne cite (créé par erreur) peut être supprimé définitivement.

### Déplacer une cuve (D8)

- **F19** Changer le bâtiment d'un contenant à une date, hors retrait aussi (déménagement d'une cuve) ; le placement dans le plan 3D est remis à placer dans le nouveau bâtiment.
- **F20** À une date antérieure, chai, frise, plan 3D et registres montrent le bâtiment d'alors.

### Après

- **F21** Corriger le message du chai et la fiche FY-32 (création possible), compléter FY-06 et la fiche du plan 3D (FY-12) ; nouvelle fiche support « Bâtiments et lieux de stockage ».

## 5. Exigences non fonctionnelles

- **N1** Droits : créer, modifier, déplacer et retirer sont réservés au propriétaire de la ferme ; tous les membres voient les lieux.
- **N2** Historique : toute création, modification, déplacement et retrait laisse une trace dans `audit_log`.
- **N3** Isolement : les lieux restent cloisonnés par ferme (RLS), y compris les recherches de bâtiments IGN.
- **N4** IGN : la recherche de bâti à un point répond en quelques secondes ; IGN injoignable = message et dessin à la main proposé, jamais de blocage.
- **N5** Mobile : les lieux créés ou modifiés descendent par la synchronisation existante.
- **N6** API ouverte et MCP : les lieux restent lisibles ; l'écriture n'y est pas ouverte (comme le renommage, #221).

## 6. Récits utilisateur et critères d'acceptation

**B1. Démarrer le chai sans reprise**
Étant donné une ferme viticole créée de zéro, sans bâtiment, quand j'ouvre **Stocks › Chai**, alors je vois « Nouveau bâtiment » ; je clique sur mon chai sur la carte, Fourmy propose son contour IGN et sa hauteur, je le nomme « Chai » ; de retour au chai, je crée une cuve dans « Chai ».

**B2. Bâtiment absent de l'IGN**
Quand je clique sur un bâtiment construit cette année, alors Fourmy indique qu'aucun bâtiment IGN n'est à ce point et me propose de dessiner le contour ; le bâtiment est créé avec la hauteur par défaut, signalée estimée dans le plan 3D.

**B3. Local dans un bâtiment**
Je crée le local « Chai à barriques » dans le bâtiment « Chai », sans contour ; il apparaît sous « Chai » dans Ma ferme et se choisit comme lieu d'un fût.

**B4. Lieu de stockage**
Depuis **Stocks**, je crée « Magasin phyto » dans le bâtiment « Hangar » ; une entrée en stock peut y être rangée, et la colonne « Lieu » l'affiche.

**B5. Renommer**
Je renomme « Bâtiment 3 » (repris d'Ekylibre) en « Cuverie inox » ; le nouveau nom s'affiche au chai, sur la carte, dans le plan 3D, dans les stocks et sur les interventions passées.

**B6. Corriger un contour**
Je corrige le contour du hangar au 01/01/2027 après une extension ; avant cette date, la carte et le plan 3D montrent l'ancien contour.

**B7. Retirer un bâtiment occupé**
Étant donné « Vieux chai » avec deux cuves pleines et 200 l de produit œnologique, quand je le retire au 31/12/2026, alors Fourmy liste les deux cuves et le stock, propose « Chai » comme destination, et après validation : les cuves et leur vin sont dans « Chai » à partir du 31/12/2026, le stock y est transféré, « Vieux chai » n'existe plus après cette date mais reste visible sur la frise avant.

**B8. Déménager une cuve**
Je déplace la cuve 12 de « Vieux chai » vers « Chai » au 15/03/2027 ; à la frise du 01/03/2027 elle est dans « Vieux chai », au 20/03/2027 dans « Chai », à replacer dans le plan 3D.

**B9. Supprimer une erreur**
Je crée « Chai » en double par erreur ; aucun contenant ni stock ne le cite : je le supprime définitivement.

**B10. Droits**
Un salarié voit les bâtiments et leur contenu mais aucun bouton de création, modification, déplacement ou retrait.

## 7. Hors périmètre

- Plan intérieur détaillé (cloisons, étages) ; un local n'a qu'un contour facultatif.
- Lien entre bâtiment et site de la ferme (siège, sites de Ma ferme) : voir § 8.
- Création de bâtiments en masse depuis l'IGN (tous les bâtiments d'une zone) : voir § 8.
- Écriture des lieux par l'API ouverte et le MCP.

## 8. Questions ouvertes (défauts proposés)

| # | Question | Défaut proposé |
|---|---|---|
| Q1 | Rattacher un bâtiment à un site de la ferme (siège, site secondaire) ? | Non pour l'instant ; le site se déduit de la position si besoin. |
| Q2 | Proposer d'importer d'un coup tous les bâtiments IGN autour du siège ? | Non ; création un par un (évite les hangars voisins). |
| Q3 | Le lieu de repli « Stock non localisé » : visible et renommable comme un autre lieu, ou caché ? | Visible, renommable, avec une mention « créé par Fourmy ». |
| Q4 | Retirer un bâtiment : ses locaux sont-ils retirés avec lui ou à déplacer ? | Proposés au déplacement comme les contenants ; à défaut, retirés avec lui. |
| Q5 | Une cuve déplacée garde-t-elle son numéro et son nom ? | Oui ; seul le bâtiment change. |
| Q6 | Interventions déjà saisies qui ciblent un lieu retiré après leur date : rien à faire ? | Rien : elles restent valides à leur date. |
| Q7 | Nature modifiable après création (bâtiment devenu lieu de stockage) ? | Oui, à une date d'effet (F13), sous réserve du contour obligatoire pour un bâtiment. |
