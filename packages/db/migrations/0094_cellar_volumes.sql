-- Vigne, lot VI8 (claudedocs/conception_vigne.md §2.4) : chai en volume et
-- en alcool pur. Le volume, la masse et l'alcool pur sont trois grandeurs
-- séparées ; le contenu d'un contenant n'additionne plus des kg et des litres.

-- Moût, eau-de-vie (et brouillis), sous-produits (marc, lies, têtes, secondes, queues).
ALTER TABLE articles DROP CONSTRAINT articles_kind_check;
ALTER TABLE articles ADD CONSTRAINT articles_kind_check
  CHECK (kind IN ('phyto', 'fertilizer', 'seed', 'harvest', 'wine', 'must', 'spirit', 'byproduct', 'part', 'fluid', 'other'));

-- Litres d'alcool pur (même signe que `quantity`), masse mesurée ou estimée,
-- et nature de la mesure (V8) : {volume: "measured" | "estimated", mass: …, rateKgPerHl}.
ALTER TABLE stock_movements ADD COLUMN pure_alcohol_l numeric;
ALTER TABLE stock_movements ADD COLUMN mass_kg numeric;
ALTER TABLE stock_movements ADD COLUMN measure jsonb;

-- Pertes (évaporation, lies, casse), distinctes des ajustements d'inventaire.
ALTER TABLE stock_movements DROP CONSTRAINT stock_movements_cause_check;
ALTER TABLE stock_movements ADD CONSTRAINT stock_movements_cause_check
  CHECK (cause IN ('migration', 'intervention', 'purchase', 'sale', 'adjustment', 'transfer', 'loss'));
