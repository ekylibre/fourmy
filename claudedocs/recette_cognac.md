# Recette du parcours Cognac et de l'onglet Chai (issue #232)

*Préparée le 26/12/2026 sur la branche `feat/onglet-chai-232` (PR #254), lot OC4 de [`workflow_onglet_chai.md`](workflow_onglet_chai.md). Lieu : poste local, `http://localhost:5173`, base `fourmy_cognac` (port 5434). Ferme : « Ferme pilote viticole (recette) », créée vide puis remplie par les fichiers réels de la ferme pilote. Ces fichiers ne sont pas dans le dépôt, et ce document ne cite aucun nom, numéro ni lieu réel.*

Chaque étape donne le chemin, le geste et ce qu'on doit voir. Notez les écarts dans le tableau du § Défauts. Toutes les données saisies sont inventées ; la base est supprimée à la fin.

## 0. Préparé avant la séance (fait le 26/12)

| Élément | Résultat |
|---|---|
| Base `fourmy_cognac` | Migrée, référentiels (Lexicon, phyto, taxonomie, cadastre en cache) copiés de la base de développement |
| Compte | Compte local de recette, propriétaire de la ferme (identifiants donnés dans la conversation) |
| Import PAC 2025 | 101 parcelles, 101 îlots, 48 éléments du paysage, 4 activités, 221 productions ; aucun échec |
| Import PAC 2026 | 95 parcelles reprises, 5 créées ; 49 éléments du paysage **créés** (voir D1) ; 1 activité créée, 3 reprises |
| Import CVI | 246 plantations, 87,81 ha de vigne ; 3 années de plantation inconnues (9999), 10 rattachements cadastraux ambigus, 2 parcelles « en vigne en 2027 sans plantation de ce CVI » (voir D2) |
| Campagnes créées | 2025, 2026 et 2027 |
| Matériels | « Tracteur recette », « Alambic charentais recette » et « Pressoir recette », **sans rôle de chai** |

## R1. Import et plantations

1. **Vigne › Plantations** : 246 plantations, Ugni blanc, destination Cognac Petite Champagne ou Petite Fine Champagne. Le total fait environ 87,81 ha.
2. Ouvrir une plantation dont l'année est inconnue au CVI : vérifier l'affichage.
3. Vérifier, pour deux ou trois parcelles, le cru et l'aire d'appellation.
4. **Imports** : relire les avertissements du CVI (rattachements ambigus, écarts de surface).

## R2. Chai, matériels et vendange

1. **Lieux** : créer un bâtiment « Chai recette ». **Chai** : y créer une cuve inox « Cuve vin 1 » de 20 000 l et une cuve « Cuve brouillis » de 10 000 l. Créer aussi des fûts « Fût 1 » à « Fût 4 » de 350 l, en chêne.
2. **Matériels › Pressoir recette**, onglet **Chai** : **Modifier**, **Pressoir**, type pneumatique, **Enregistrer**. L'onglet doit montrer « Pressoir pneumatique. », sans bloc d'activité.
3. **Vigne › Vendanges** : saisir la vendange 2026 de trois ou quatre parcelles d'Ugni blanc, avec un rendement réaliste, et le pressoir comme matériel. La réception au chai va dans « Cuve vin 1 ». Le vin titre environ **10 % vol**.
4. Vérifier le rendement par rapport à la limite de l'appellation, puis la composition de « Cuve vin 1 » par cépage.

## R3. Distillation et onglet Chai (objet du ticket)

1. **Message à liens.** Ouvrir **Distillation**, **Première chauffe**. Dans **Matériels**, choisir seulement « Tracteur recette ». Le bloc doit afficher « Aucun des matériels choisis n'est déclaré comme alambic. Déclarez-le dans l'onglet Chai de sa fiche : Tracteur recette (nouvel onglet). ».
2. Ajouter « Alambic charentais recette » aux matériels : deux liens, séparés par une virgule.
3. **Déclaration.** Cliquer sur le lien de l'alambic : sa fiche s'ouvre dans un nouvel onglet, sur l'onglet **Chai**. **Modifier**, **Alambic**, chaudière 25 hl, charge 25 hl, **Enregistrer**. Sous le bloc, « Campagne 2026 » affiche « Aucune chauffe sur la campagne 2026. » et « Distillation à terminer le 31/03/2027 ».
4. **Retour.** Revenir sur l'onglet de la saisie, sans recharger la page. Le message doit laisser la place à « Alambic charentais recette : chaudière de 25 hl, charge de 25 hl. ». Retirer le tracteur des matériels.
5. **Première chauffe** : charge de 2 500 l depuis « Cuve vin 1 », brouillis vers « Cuve brouillis » (environ 800 l à 28 % vol), puis têtes et queues. Enregistrer. Bilan en alcool pur cohérent, sans avertissement de capacité. **Schéma de la chauffe**, à droite, pendant la saisie :
   - « Cuve vin 1 » : volume avant → après (moins 2 500 l) ;
   - l'alambic, avec sa charge à 100 % ;
   - le brouillis : 32 % du volume chargé ;
   - « Cuve brouillis » : avant → après, avec son TAV après mélange ;
   - chaque frappe change les chiffres ;
   - après l'enregistrement, la fiche montre le même schéma.
6. **Bonne chauffe** depuis « Cuve brouillis », avec le cœur vers « Fût 1 » (environ 70 % vol), puis les secondes. Le schéma dit « Bonne chauffe : brouillis → eau-de-vie » et place les fractions dans l'ordre têtes, cœur, secondes, queues. Envoyer le cœur dans « Cuve brouillis » : la carte du cœur doit porter « Refusé : … ». Remettre « Fût 1 », puis enregistrer.
7. **Onglet Chai de l'alambic** : « 2 chauffes : 1 première, 1 bonne. », charge et alcool pur égaux à la ligne de l'alambic dans **Distillation** (tableau « Par alambic »), dernière chauffe à la bonne date. Le lien **Voir la campagne** ouvre Distillation sur 2026.
8. **Distillation** : date limite au 31/03/2027, **à venir**. Aucune chauffe signalée hors délai.
9. **Capacité.** Saisir une première chauffe de 3 000 l : le message « Charge de 30 hl : … est déclaré pour 25 hl. » doit apparaître. Annuler.

## R4. Eaux-de-vie et conformité

1. **Eaux-de-vie** : le stock en alcool pur, par compte d'âge puis par contenant, contient le cœur de « Fût 1 ».
2. **Entonnage** : répartir une partie dans « Fût 2 ». **Réduction** de « Fût 2 » vers un TAV visé plus bas : l'eau nécessaire est annoncée.
3. **Inventaire des fûts** : saisir un volume mesuré un peu inférieur. L'écart (part des anges) est annoncé.
4. **Comptes d'âge** : compte 00 pour le millésime 2026. Vérifier son passage au 1er avril.
5. **Réglementaire › Conformité Cognac**, campagne 2026 : lire chaque règle de CG-1 à CG-16. Chacune doit être juste, ou expliquer pourquoi elle est sans objet (taille non saisie, par exemple). Pour CG-12, la date limite doit être à venir. Pour CG-13, l'alambic doit être reconnu comme charentais.

## Défauts

Classement : **B** bloquant, **G** gênant, **C** cosmétique. Suite : corrigé dans la branche (si le défaut relève de #232) ou ticket séparé, avec l'accord de l'utilisateur.

| # | Étape | Constat | Classe | Suite |
|---|---|---|---|---|
| D1 | Préparation | Import PAC 2026 après PAC 2025 : les éléments du paysage sont **créés** (49) et non reliés à ceux de 2025 (48). Doublons à vérifier sur la carte | à classer | à décider |
| D2 | Préparation | L'aperçu du CVI parle de parcelles « en vigne en **2027** » : la PAC 2026 a-t-elle créé la campagne 2027 ? À vérifier dans **Campagnes** | à classer | à décider |
| D3 | Chai | Nouveau bâtiment, clic sur un bâtiment IGN, Enregistrer : « Corps invalide … too_big ». Contours BD TOPO en 3D refusés à la création | B | Corrigé dans la branche (`ST_Force2D`), API de recette relancée le 27/12 ; voir `besoins_retours_recette_cognac.md` R1 |
| D4 | Chai | Carte du nouveau bâtiment : on ne sait pas quel contour est retenu (blanc) parmi les propositions (jaune) | G | Corrigé dans la branche (légende, couleur franche, clic pour retenir) — R2 |
| D5 | Plantations | Filtres cépage, année, densité (curseur min-max) | évolution | Ticket #255 (R3) |
| D6 | Plantations | Sélecteur « Colonnes affichées » et tri par clic sur l'en-tête | évolution | Ticket #255 (R4) |
| D7 | R2 Vendange | « Plantations travaillées » : libellé sans année (cépage et référence CVI seuls), vingt plantations d'Ugni blanc indiscernables dans une parcelle ; la vendange se saisit par parcelle et non par plantation | B | Libellé corrigé dans la branche (41cdd19) ; saisie par plantation : ticket #256 |
| D8 | R2 Vendange | Ticket de réception actif : la section « Récolte » reste affichée ; la vendange irait au chai et en stock | G | Corrigé dans la branche : Récolte masquée avec le ticket, aucune sortie envoyée |
| D9 | R2 Vendange | Volume par cuve au-delà de sa capacité sans avertissement (15 000 hl saisis dans une cuve de 20 000 l) | G | Corrigé dans la branche : avertissement sous la ligne, contenu actuel compris |
| D10 | R3 Distillation | Pas de schéma de la chauffe : cuves de charge, alambic, fractions et cuves de sortie avec leurs % | évolution | Fait dans la branche (SD1 à SD4) : schéma en saisie et sur la fiche ; `workflow_schema_distillation.md` |
| | | | | |

## Fin

1. Noter le bilan dans ce document et compléter la section « Réalisé » du plan.
2. Arrêter l'API et le web lancés pour la recette (par leur pid), puis supprimer la base `fourmy_cognac`, avec l'accord de l'utilisateur.
