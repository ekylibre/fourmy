-- ZNT bâtiments (#222) : réglage de la ferme, pulvérisateurs, usage des bâtiments.

-- Réglage ZNT de la ferme : charte départementale, distances par catégorie,
-- réglages par produit (distance de l'autorisation, perturbateur endocrinien),
-- corrections « culture haute ». '{}' = valeurs par défaut du domaine.
ALTER TABLE farm_settings ADD COLUMN znt jsonb NOT NULL DEFAULT '{}';

-- Pulvérisateur : réduction de dérive reconnue ({"driftReductionPct": 66|75|90}).
ALTER TABLE equipments ADD COLUMN spraying jsonb;

-- Usage d'un bâtiment de la ferme, daté avec sa version ; l'habitation et
-- l'élevage portent une ZNT. NULL = non renseigné.
ALTER TABLE place_versions ADD COLUMN usage text
  CHECK (usage IN ('dwelling', 'livestock', 'storage', 'cellar', 'workshop', 'other'));
