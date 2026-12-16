-- Pulvérisation : volume de bouillie et répartition en cuves (issue #223, lot CP1).
--
-- `spraying` garde les choix de la saisie : volume de bouillie retenu (l/ha),
-- répartition (`full` : cuves pleines et un reste, `equal` : cuves égales),
-- pulvérisateur de référence. La préparation (cuves, produits par cuve, durée)
-- n'est pas stockée : elle se recalcule à l'affichage (@fourmy/domain spray-mix).
-- Les caractéristiques du pulvérisateur vont dans `equipments.spraying` (0106),
-- sans changement de colonne. Aucune reprise : les interventions passées restent sans volume.
-- Retour arrière : DROP COLUMN spraying.

ALTER TABLE interventions ADD COLUMN spraying jsonb;

ALTER TABLE interventions ADD CONSTRAINT interventions_spraying_check CHECK (
  spraying IS NULL OR (
    jsonb_typeof(spraying->'volumeLPerHa') = 'number'
    AND (spraying->>'volumeLPerHa')::numeric BETWEEN 10 AND 2000
    AND coalesce(spraying->>'split', 'full') IN ('full', 'equal')
  )
);
