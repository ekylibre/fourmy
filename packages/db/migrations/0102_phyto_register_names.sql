-- Registre phyto : nom de la culture en place (issue #221, lot RN5).
--
-- La colonne `crop` donnait l'espèce d'une production quelconque de la
-- campagne (ORDER BY p.id) : avec deux cultures dans l'année, le traitement
-- pouvait porter la mauvaise. Elle donne maintenant le nom de la culture en
-- place à la date du traitement (`fourmy_production_at`, 0063), l'espèce en
-- repli ; `crop_species` garde l'espèce de cette même culture.
-- Même définition que 0026 pour le reste ; `security_invoker` gardé.
-- `crop_species` en fin de liste, pour que CREATE OR REPLACE l'accepte.
-- Retour arrière : réappliquer la définition de 0026 après DROP VIEW.

CREATE OR REPLACE VIEW phyto_register AS
SELECT
  i.farm_id,
  i.id                        AS intervention_id,
  i.stopped_at                AS done_at,
  lp.name                     AS parcel_name,
  lpv.area_m2,
  coalesce(prod.name, prod.species) AS crop,
  a.name                      AS product_name,
  a.amm,
  inp.quantity,
  inp.unit,
  fourmy_input_applicators(i.id, inp.id) AS applicators,
  prod.species                AS crop_species
FROM interventions i
JOIN intervention_parameters tgt
  ON tgt.intervention_id = i.id AND tgt.role = 'target' AND tgt.ref_type = 'land_parcel'
JOIN land_parcels lp
  ON lp.id = tgt.ref_id
JOIN land_parcel_versions lpv
  ON lpv.land_parcel_id = lp.id
 AND lpv.valid @> coalesce(i.stopped_at, now())
JOIN intervention_parameters inp
  ON inp.intervention_id = i.id AND inp.role = 'input' AND inp.ref_type = 'article'
JOIN articles a
  ON a.id = inp.ref_id AND a.kind = 'phyto'
LEFT JOIN productions prod
  ON prod.id = fourmy_production_at(lp.id, (coalesce(i.stopped_at, now()) AT TIME ZONE 'Europe/Paris')::date)
WHERE i.status = 'done';

ALTER VIEW phyto_register SET (security_invoker = true);
