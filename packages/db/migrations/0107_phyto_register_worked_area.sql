-- Registre phyto : surface travaillée (issue #222, lot ZB3, D7).
--
-- `area_m2` donnait la surface de la parcelle. Elle donne maintenant la surface
-- réellement traitée : surface travaillée enregistrée (zone réduite de la ZNT,
-- plantations, saisie), sinon la parcelle ; comme le registre officiel
-- (repos/registers.ts). La surface d'une zone de travail sans surface
-- enregistrée n'est pas prise : des traces anciennes débordent de la parcelle.
-- Même définition que 0102 pour le reste ; `security_invoker` gardé.
-- Retour arrière : réappliquer la définition de 0102.

CREATE OR REPLACE VIEW phyto_register AS
SELECT
  i.farm_id,
  i.id                        AS intervention_id,
  i.stopped_at                AS done_at,
  lp.name                     AS parcel_name,
  coalesce((tgt.attrs->>'workedAreaM2')::numeric, lpv.area_m2) AS area_m2,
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
