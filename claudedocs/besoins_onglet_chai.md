# Besoins : onglet Chai de la fiche matériel et recette du parcours Cognac (#232)

Date : 26/12/2026. Ticket : ekylibre/fourmy#232.

## Constat

Quand aucun des matériels choisis dans une chauffe n'est un alambic, `DistillationFields.tsx` affiche :

> Aucun des matériels choisis n'est déclaré comme alambic (fiche du matériel, onglet Chai).

La fiche du matériel n'a pas d'onglet Chai. Le bloc **Chai** (`CellarPanel`) se trouve dans l'onglet **Général**, entre « Identité » et « Réduction de dérive ». La fiche FY-33 contourne le problème en expliquant que le message renvoie au « bloc Chai de l'onglet Général ».

## Décisions prises (brainstorm du 26/12)

| Question | Choix |
|---|---|
| Correction | Créer un vrai onglet **Chai** sur la fiche du matériel |
| Contenu de l'onglet | Le bloc Chai actuel, avec en plus l'activité de l'alambic sur la campagne |
| Visibilité | Même règle qu'aujourd'hui : le matériel est déjà un matériel de chai, ou la ferme a de la vigne |
| Message de la chauffe | Un lien par matériel choisi, qui ouvre sa fiche sur l'onglet Chai |
| Données de la ferme pilote viticole | Recette de tout le parcours Cognac : import, vendange, distillation, eaux-de-vie et conformité |

## Objectifs

1. Le viticulteur qui lit le message de la chauffe trouve l'endroit où déclarer son alambic en un clic.
2. Ce qui concerne le chai, sur un matériel, se trouve à un seul endroit : le réglage (alambic, pressoir, pompe) et ce que l'alambic a distillé.
3. Le parcours Cognac est vérifié de bout en bout sur des données réelles : 246 plantations en Ugni blanc, Petite Champagne, 87,81 ha. Les défauts trouvés deviennent des tickets.

## Exigences fonctionnelles

### F1. Onglet Chai sur la fiche du matériel

- **F1.1** La fiche gagne un onglet **Chai**, placé juste après **Général**. Son adresse est `?tab=cellar`, comme pour les autres onglets.
- **F1.2** L'onglet s'affiche aux mêmes conditions que le bloc aujourd'hui : le matériel est déjà un alambic, un pressoir ou une pompe, ou la ferme a de la vigne sur l'année en cours. Sinon l'onglet est absent, et une adresse `?tab=cellar` ramène sur **Général**.
- **F1.3** Le bloc Chai quitte l'onglet Général. Son contenu et ses droits ne changent pas : affichage pour tous, **Modifier** réservé au responsable de la ferme, choix entre Aucun, Alambic, Pressoir et Pompe, chaudière et charge en hl, case « première chauffe seulement ».
- **F1.4** Le titre de l'onglet reste « Chai », sans compteur.

### F2. Activité de l'alambic

- **F2.1** Si le matériel est un alambic, l'onglet affiche sous le bloc Chai son activité sur la **campagne de distillation en cours** (millésime au sens de `distillationVintageOf`) :
  - nombre de chauffes, en séparant premières et bonnes chauffes ;
  - volume chargé (hl) et alcool pur sorti (hl AP), comme dans le tableau « Par alambic » de Chai › Distillation ;
  - date de la dernière chauffe ;
  - date limite de l'appellation (31 mars), si la ferme en a une.
- **F2.2** Un lien **Voir la campagne** ouvre Chai › Distillation sur la même campagne.
- **F2.3** Sans chauffe sur la campagne, l'onglet affiche « Aucune chauffe sur la campagne {millésime}. ».
- **F2.4** Pour un pressoir ou une pompe, il n'y a pas de bloc d'activité.
- **F2.5** Les chiffres doivent être identiques à ceux de la ligne de cet alambic dans le tableau « Par alambic ». Ils ne doivent pas être calculés une deuxième fois.

### F3. Message de la chauffe

- **F3.1** Quand des matériels sont choisis et qu'aucun n'est un alambic, le message devient : « Aucun des matériels choisis n'est déclaré comme alambic. Déclarez-le dans l'onglet Chai de sa fiche : » suivi d'un lien par matériel choisi, avec son nom.
- **F3.2** Chaque lien ouvre `/f/{ferme}/equipments/{id}?tab=cellar` dans un nouvel onglet du navigateur. La saisie en cours n'est pas perdue.
- **F3.3** Quand l'alambic est déclaré, le message se met à jour au retour sur la saisie, sans recharger la page (réactualisation des données au retour du focus).
- **F3.4** Le message est inchangé quand aucun matériel n'est choisi, et quand un alambic est choisi.

### F4. Documentation

- **F4.1** FY-44 : la liste des onglets devient **Général**, **Chai**, **Entretien**, **Pièces**, **Technique**, **Relevés**, **Historique**, **Parcours**, **3D**. La phrase sur l'alambic renvoie à l'onglet **Chai**.
- **F4.2** FY-33 : la ligne du tableau des messages reprend le nouveau libellé et dit que le lien ouvre l'onglet Chai.
- **F4.3** FY-55 (« fiche de l'alambic ») et FY-71 (parcours viticulteur) sont relues, et corrigées si elles citent l'emplacement du bloc.
- **F4.4** Le changement est visible du public : le commit est `feat(…)` avec une ligne `Public:`.

### F5. Recette du parcours Cognac (ferme pilote viticole, en local)

La base de recette est locale. Les fichiers réels ne sont jamais copiés dans le dépôt.

- **R1. Import et plantations.** Importer PAC 2025, PAC 2026 puis la fiche de compte CVI. Attendu : 246 plantations, 87,81 ha, cépage Ugni blanc, destination « Cognac Petite Champagne ou Petite Fine Champagne ». Vérifier les crus et l'aire d'appellation.
- **R2. Vendange et vin à distiller.** Saisir la récolte de quelques parcelles et la réception au chai, puis remplir une cuve de vin. Vérifier le rendement par rapport à la limite de l'appellation.
- **R3. Distillation.**
  - Créer un alambic charentais fictif (chaudière 25 hl, charge 25 hl) **depuis l'onglet Chai**.
  - Saisir une première chauffe avec un matériel qui n'est pas un alambic : le message doit afficher son lien.
  - Puis saisir la première et la bonne chauffe avec l'alambic.
  - Vérifier le bilan en alcool pur, la page Distillation, l'onglet Chai de l'alambic et la date limite du 31 mars.
- **R4. Eaux-de-vie et conformité.** Faire l'entonnage, une réduction et l'inventaire des fûts, puis vérifier les comptes d'âge. Contrôler la page Contrôle › Cognac, de CG-1 à CG-15 : chaque règle doit être juste ou expliquée.
- **R5. Compte rendu.** Chaque défaut est classé (bloquant, gênant, cosmétique) dans `claudedocs/recette_cognac.md`, sans nom de ferme ni de personne. Pour chaque défaut, on décide s'il est corrigé dans ce chantier ou s'il fait l'objet d'un ticket séparé.

## Exigences non fonctionnelles

- **NF1** Aucune migration de base : on réorganise l'interface et on réutilise la campagne de distillation existante (`byStill`). Si un nouvel appel d'API s'avère nécessaire, il est en lecture seule.
- **NF2** Le chargement de l'onglet Chai ne doit pas ralentir les autres onglets : l'activité ne se charge qu'à l'ouverture de l'onglet.
- **NF3** Accessibilité : chaque lien du message porte le nom du matériel et le texte « (nouvel onglet) ». L'onglet est atteignable au clavier, comme les autres.
- **NF4** Le dépôt est public : la ferme y est appelée « ferme pilote viticole ». Aucun nom, SIRET, numéro CVI, commune ou lieu-dit réel n'y figure.
- **NF5** Tests :
  - test web de l'onglet : affiché ou absent selon F1.2, activité, état sans chauffe ;
  - test web du message avec ses liens ;
  - e2e : déclarer l'alambic depuis l'onglet Chai, puis saisir une chauffe sans message d'erreur. Les données sont inventées.

## Récits et critères d'acceptation

1. **En tant que** viticulteur qui saisit sa première chauffe avec le mauvais matériel, **je veux** un lien vers la fiche de ce matériel **pour** le déclarer comme alambic sans chercher.
   - Quand je choisis « Tracteur X » seul, je vois un lien « Tracteur X (nouvel onglet) ».
   - Ce lien ouvre l'onglet Chai de sa fiche.
2. **En tant que** responsable de la ferme, **je veux** un onglet Chai sur la fiche de mon alambic **pour** régler sa chaudière et sa charge, et voir ce qu'il a distillé cette campagne.
   - Les chiffres de l'onglet égalent ceux de la ligne de l'alambic dans Chai › Distillation.
3. **En tant qu'**exploitant sans vigne, **je ne veux pas** voir d'onglet Chai sur mes tracteurs.
   - Ferme sans plantation et matériel sans rôle de chai : pas d'onglet.
4. **En tant qu'**équipe Fourmy, **nous voulons** une recette Cognac complète sur une vraie ferme **pour** trouver les défauts avant les viticulteurs.
   - Le document `recette_cognac.md` existe, et chaque défaut a une suite : corrigé ou ticket.

## Hors périmètre

- Les autres rôles de chai (cuve, fût) restent gérés par le module Chai, pas par la fiche matériel.
- Il n'y a pas d'historique des chauffes au-delà de la campagne en cours dans l'onglet : la page Distillation garde ce rôle.
- La correction des défauts trouvés en recette se décide au cas par cas (R5).

## Questions tranchées (26/12)

1. **Rafraîchissement (F3.3).** Le message doit se mettre à jour tout seul au retour sur l'onglet de saisie, sans recharger la page. Une explication ne suffit pas.
2. **Recette.** On part d'une ferme vide, recréée à partir des fichiers : PAC 2025, PAC 2026, puis CVI.
3. **Vendange (R2).** Les volumes et le TAV sont inventés mais réalistes, autour de 10 % vol.
4. **Calendrier.** Seule la campagne 2026 est testée. La date limite du 31 mars 2027 est vérifiée à venir, pas dépassée.
