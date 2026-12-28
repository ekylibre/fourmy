# Besoins — schéma dynamique de la chauffe (28/12/2026)

Source : recette Cognac, étape R3 (ticket #232). Saisie d'une **première chauffe** ou d'une **bonne chauffe**
(`/interventions/new?procedure=first_heating` ou `…/edit`).

## Constat

Le formulaire de chauffe calcule déjà, à la frappe (`heatingPreview`), la charge, l'alcool pur chargé et sorti,
le rendement, les refus et les alertes. Il les présente en chiffres sous les fractions.
La colonne de droite de la page est vide pour une distillation.
Rien ne montre d'un coup d'œil d'où vient la charge, où va chaque fraction, ni à quel degré.

## But

Voir la chauffe comme on la conduit au chai : les cuves de charge, l'alambic, puis chaque fraction vers sa cuve,
avec les pourcentages. Le schéma suit la saisie en direct.

## Besoins fonctionnels

- **F1. Place.** Dans la colonne de droite, qui reste visible au défilement. Sous le formulaire sur un petit écran.
- **F2. Charge.** Une cuve par ligne de charge, avec :
  - son nom ;
  - son volume avant la chauffe, puis après (moins le volume chargé) ;
  - son TAV (% vol) ;
  - sa jauge de remplissage (% de la capacité).
- **F3. Alambic.** Les alambics choisis, avec leur charge déclarée (hl), et la charge saisie en hl et en % de la charge déclarée.
  Première chauffe : vin → brouillis. Bonne chauffe : brouillis → eau-de-vie.
- **F4. Fractions.** Une sortie par fraction, dans l'ordre de la chauffe :
  - première chauffe : têtes, brouillis, queues ;
  - bonne chauffe : têtes, cœur, secondes, queues.

  Chacune montre :
  - son volume ;
  - son TAV (% vol) ;
  - sa part du volume chargé (%) ;
  - son alcool pur, et sa part de l'alcool pur chargé (%).
- **F5. Cuves de sortie.** Chaque fraction gardée aboutit à sa cuve, avec :
  - son nom ;
  - son volume avant, puis après ;
  - son TAV après mélange ;
  - sa jauge de remplissage.

  Une fraction écartée s'affiche « écartée », sans cuve.
- **F6. Bilan.** Rendement en alcool pur (%), et l'écart entre la charge et le total des fractions (pertes).
- **F7. Dynamique.** Le schéma se met à jour à chaque frappe, sans enregistrer. Une valeur manquante s'affiche « — » (ou « TAV à saisir »).
- **F8. Alertes sur le schéma.** Les refus et alertes de `heatingPreview` se voient à l'endroit concerné :
  - une fraction qui revient dans une cuve de charge ;
  - deux fractions vers la même cuve ;
  - plus de sortie que de charge ;
  - une charge au-delà de l'alambic ;
  - une cuve de sortie qui déborde.

## Non fonctionnel

- **NF1.** Lisible sans la couleur : chaque pourcentage est écrit, pas seulement figuré.
- **NF2.** Accessible : le schéma a un titre, et son contenu est donné aussi sous forme de liste.
- **NF3.** Mêmes chiffres que le bilan existant : une seule source de calcul (`heatingPreview`, étendu).
- **NF4.** Aucune donnée réelle dans les tests.

## Critères d'acceptation

- Première chauffe de 2 500 l de « Cuve vin 1 » à 10 % vol, avec 800 l de brouillis à 28 % vol vers « Cuve brouillis », plus des têtes et des queues.
  Le schéma montre :
  - la cuve de charge, avant et après ;
  - l'alambic, avec sa charge en % ;
  - trois fractions, avec leur volume, leur TAV et leurs parts ;
  - « Cuve brouillis », avant et après, avec son TAV.
- Chaque frappe change le schéma, sans enregistrer.
- Une fraction envoyée dans « Cuve vin 1 » (cuve de charge) se signale sur le schéma.

## Questions tranchées (28/12)

1. Pourcentages :
   - TAV de chaque cuve et de chaque fraction ;
   - part du volume chargé ;
   - part de l'alcool pur, avec le rendement ;
   - remplissage des cuves, avant et après, alambic compris.
2. Style : **schéma de flux**.
   - À gauche, les cuves de charge.
   - Au centre, l'alambic stylisé.
   - À droite, les fractions et leurs cuves.
   - Des flèches relient le tout.
3. **Aussi sur la fiche** d'une chauffe enregistrée, en lecture seule, avec les volumes enregistrés.
4. Périmètre : **PR #254**, branche feat/onglet-chai-232.

Toutes les questions sont tranchées. Étape suivante : /sc:design.
