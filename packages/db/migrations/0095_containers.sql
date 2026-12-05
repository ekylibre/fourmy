-- Vigne, lot VI8 (claudedocs/conception_vigne.md §2.5) : contenants du chai.
-- Les analyses (`cellar_analyses`) et la réception de vendange viennent en VI9.

-- Foudre (`vat`) et fût (`cask`). `barrel` est l'ancien nom du fût : il reste
-- lisible, mais l'API n'en crée plus.
ALTER TABLE container_versions DROP CONSTRAINT container_versions_kind_check;
ALTER TABLE container_versions ADD CONSTRAINT container_versions_kind_check
  CHECK (kind IN ('tank', 'vat', 'cask', 'silo', 'barrel'));

-- Matériau (inox, béton, fibre, chêne…) et attributs d'un fût : origine du
-- bois, chauffe, année, état (neuf, roux, vieux).
ALTER TABLE container_versions ADD COLUMN material text;
ALTER TABLE container_versions ADD COLUMN attrs jsonb;

-- Numéro peint sur le contenant (unique dans la ferme) et date de réforme.
ALTER TABLE containers ADD COLUMN code text;
ALTER TABLE containers ADD COLUMN retired_on date;
CREATE UNIQUE INDEX containers_farm_code_key ON containers (farm_id, code) WHERE code IS NOT NULL;

-- Alambic et pressoir (§2.5) : ce sont des matériels, choisis comme outils des
-- interventions de chai. Leurs caractéristiques de chai sont saisies à part de
-- la fiche technique importée (`technical`) :
-- {still: {boilerHl, chargeHl, firstHeatingOnly}} ou {press: {kind}}.
ALTER TABLE equipments ADD COLUMN cellar jsonb;
