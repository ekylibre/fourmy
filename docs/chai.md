# Chai : vinification

Le chai suit le volume, l'alcool pur et l'origine de chaque lot, de la
vendange au vin. Les contenants (cuves, foudres, fûts) se gèrent depuis
**Chai** (voir [vigne.md](vigne.md), section « Chai : contenants ») ; la
vendange y entre par le ticket de réception.

> Lot VI10a : opérations et API. Le formulaire et la fiche contenant arrivent
> avec le lot VI10b.

## Opérations

Une opération de chai est une intervention de la catégorie **Chai**. Ses
contenants en sont les cibles : ceux de l'opération y sont ajoutés d'office.

| Procédure | Ce qu'elle fait |
|---|---|
| Pressurage | La vendange sort des contenants sources ; chaque cuve de destination reçoit un **lot de moût** nouveau, rattaché aux lots de vendange pressés (filiation). |
| Débourbage | Le moût passe dans une autre cuve ; les bourbes sont des pertes. |
| Fermentation (levurage, suivi) | Pas de mouvement de volume : les lots de moût des cuves passent au stade **vin**. Levures et intrants en intrants ; relevés (densité, température) en analyse. |
| Soutirage partiel | Un volume quitte la cuve source vers une ou plusieurs destinations. |
| Soutirage complet | La cuve source est vidée, sans volume à saisir. |
| Assemblage | Plusieurs cuves sources (tout ou partie) vers une destination. |
| Ajout œnologique | Intrants consommés sur une cuve, sans mouvement de volume. Le sulfitage et la chaptalisation d'Ekylibre y sont ramenés à la reprise. |
| Inventaire de cuve | Le volume mesuré remplace le contenu : l'écart sort en perte (évaporation) ou entre en ajustement. Avec un TAV mesuré, l'alcool pur est recalé. |
| Livraison en vrac | Le volume sort du chai vers un tiers. |

### Règles

- **Prélèvement au prorata** : une cuve qui contient plusieurs lots en cède à
  chacun au prorata de son volume, avec son alcool pur.
- **Conservation du volume** : prélevé = destinations + pertes. Sans pertes
  saisies, elles valent la différence ; saisies, elles doivent s'y accorder à
  0,5 % près. Des destinations au-delà du prélevé sont refusées.
- Un contenant ne peut pas être à la fois source et destination.
- **Capacité** : un contenant rempli au-delà de sa capacité est signalé, sans
  blocage.
- Les pertes sont enregistrées à part (cause « perte »), pour le bilan de chai.
- **Correction** : les mouvements de l'opération sont contre-passés (volume,
  alcool pur et masse), puis l'opération est rejouée ; les lots de moût déjà
  créés sont réutilisés.

## Composition

La composition d'un contenu remonte la filiation jusqu'aux lots de vendange,
puis à leurs origines (plantations et parts du ticket) : **par cépage, par cru,
par millésime et par parcelle**. Un lot sans origine connue (achat, reprise)
est compté à part.

## API (sous `/api/v1/farms/:farmId`)

| Méthode | Chemin | Rôle |
|---|---|---|
| POST, PUT | `/interventions`, `/interventions/:id/complete`, `/interventions/:id` | bloc `cellar` : `sources[] {containerId, volumeL?}`, `destinations[] {containerId, volumeL}`, `lossL`, `pomaceKg`, `measured[] {containerId, volumeL, abv?}`, `containers[]`, `analysis`, `at` |
| GET | `/containers/:id/composition?at=` | composition par cépage, cru, millésime et parcelle |
| GET | `/cellar/analyses?interventionId=` | analyse copiée d'une opération (moût, fermentation, vin) |
