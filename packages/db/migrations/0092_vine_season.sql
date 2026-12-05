-- Vigne, lot VI3 (claudedocs/conception_vigne.md §2.3) : saison viticole et
-- reconduction des productions de vigne.
--
-- La table des campagnes reste civile. Une production viticole porte, elle,
-- les dates de sa campagne : la campagne N va du 1er novembre N-1 au
-- 31 octobre N (décision V10). Ainsi `fourmy_production_at` renvoie la
-- production de la campagne N dès le 1er novembre N-1.

-- Début de saison par activité (« MM-JJ ») ; 1er novembre pour la vigne et le
-- chai. NULL : saison civile (1er janvier).
ALTER TABLE activities
  ADD COLUMN season_start text CHECK (season_start ~ '^(0[1-9]|1[0-2])-(0[1-9]|[12][0-9]|3[01])$');
UPDATE activities SET season_start = '11-01' WHERE family IN ('vine_farming', 'wine_making');

CREATE FUNCTION fourmy_activity_season_default() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.season_start IS NULL AND NEW.family IN ('vine_farming', 'wine_making') THEN
    NEW.season_start := '11-01';
  END IF;
  RETURN NEW;
END $$;
CREATE TRIGGER activities_season_default BEFORE INSERT ON activities
  FOR EACH ROW EXECUTE FUNCTION fourmy_activity_season_default();

-- Réglages viticoles de la ferme : taux kg/hl, délai d'entrée en production,
-- rendements maximaux par année (conception §2.3).
ALTER TABLE farm_settings ADD COLUMN vine jsonb NOT NULL DEFAULT '{}';

-- Bornes de la campagne `year` pour un début de saison : le début est en N-1
-- (sauf saison civile), la fin la veille du début suivant.
CREATE FUNCTION fourmy_season_bounds(year integer, season_start text, OUT starts_on date, OUT stops_on date)
LANGUAGE sql IMMUTABLE AS $$
  SELECT s, (s + interval '1 year' - interval '1 day')::date
  FROM (SELECT make_date(
                 CASE WHEN coalesce(season_start, '01-01') = '01-01' THEN year ELSE year - 1 END,
                 split_part(coalesce(season_start, '01-01'), '-', 1)::int,
                 split_part(coalesce(season_start, '01-01'), '-', 2)::int) AS s) b
$$;
GRANT EXECUTE ON FUNCTION fourmy_season_bounds(integer, text) TO fourmy_app;

-- Productions viticoles de la campagne `p_year` (ferme qui a une activité
-- viticole) :
--   1. la campagne est créée au besoin (civile) ;
--   2. les productions de vigne de la campagne sans dates reçoivent celles de
--      la saison de leur activité, et le cycle pérenne ;
--   3. si `p_carry`, chaque production de vigne (non déclarée) de la campagne
--      précédente est reconduite sur la même parcelle et la même activité,
--      une seule fois : la production d'origine garde `attrs.carriedTo`, et
--      une production reconduite puis supprimée (vigne arrachée, autre
--      culture au plan) n'est pas recréée. Pas de reconduction non plus si la
--      parcelle n'a plus de plantation en place au début de la saison (une
--      parcelle sans plantation connue est reconduite).
-- Renvoie le nombre de productions créées. Sous RLS (rôle applicatif).
CREATE FUNCTION fourmy_ensure_vine_productions(p_farm uuid, p_year integer, p_carry boolean DEFAULT true) RETURNS integer
LANGUAGE plpgsql AS $$
DECLARE
  camp uuid;
  prev uuid;
  n integer;
BEGIN
  PERFORM set_config('fourmy.farm_id', p_farm::text, true);
  -- Ferme sans vigne : rien (pas même la campagne).
  IF NOT EXISTS (SELECT 1 FROM activities WHERE farm_id = p_farm AND family = 'vine_farming') THEN RETURN 0; END IF;
  SELECT id INTO camp FROM campaigns WHERE farm_id = p_farm AND year = p_year ORDER BY created_at LIMIT 1;
  IF camp IS NULL THEN
    camp := gen_random_uuid();
    INSERT INTO campaigns (id, farm_id, year, starts_on, stops_on)
    VALUES (camp, p_farm, p_year, make_date(p_year, 1, 1), make_date(p_year, 12, 31));
  END IF;

  UPDATE productions p
  SET started_on = coalesce(p.started_on, b.starts_on), stopped_on = coalesce(p.stopped_on, b.stops_on),
      cycle = coalesce(p.cycle, 'perennial'), updated_at = now()
  FROM activities a, LATERAL fourmy_season_bounds(p_year, a.season_start) b
  WHERE p.farm_id = p_farm AND p.campaign_id = camp AND p.nature = 'vine' AND NOT p.declared
    AND a.id = p.activity_id AND (p.started_on IS NULL OR p.stopped_on IS NULL OR p.cycle IS NULL);

  IF NOT p_carry THEN RETURN 0; END IF;
  SELECT id INTO prev FROM campaigns WHERE farm_id = p_farm AND year = p_year - 1 ORDER BY created_at LIMIT 1;
  IF prev IS NULL THEN RETURN 0; END IF;

  WITH carried AS (
  INSERT INTO productions (id, farm_id, campaign_id, land_parcel_id, nature, cultivation, activity_id,
                           declared, attrs, started_on, stopped_on, cycle, cultivation_mode)
  SELECT DISTINCT ON (p.land_parcel_id, p.activity_id)
         gen_random_uuid(), p.farm_id, camp, p.land_parcel_id, 'vine', p.cultivation, p.activity_id,
         false, (coalesce(p.attrs, '{}'::jsonb) - 'cropPlan' - 'forecasts') || jsonb_build_object('carriedFrom', p.id::text),
         b.starts_on, b.stops_on, 'perennial', p.cultivation_mode
  FROM productions p
  JOIN activities a ON a.id = p.activity_id AND a.family = 'vine_farming'
  CROSS JOIN LATERAL fourmy_season_bounds(p_year, a.season_start) b
  WHERE p.farm_id = p_farm AND p.campaign_id = prev AND p.nature = 'vine' AND NOT p.declared
    AND NOT coalesce(p.attrs, '{}'::jsonb) ? 'carriedTo'
    AND NOT EXISTS (SELECT 1 FROM productions q
                    WHERE q.campaign_id = camp AND q.land_parcel_id = p.land_parcel_id AND q.activity_id = p.activity_id)
    AND (NOT EXISTS (SELECT 1 FROM vine_planting_versions v WHERE v.land_parcel_id = p.land_parcel_id)
         OR EXISTS (SELECT 1 FROM vine_planting_versions v
                    WHERE v.land_parcel_id = p.land_parcel_id AND v.status = 'planted'
                      AND v.valid @> (b.starts_on::timestamp AT TIME ZONE 'Europe/Paris')))
  ORDER BY p.land_parcel_id, p.activity_id, p.started_on DESC NULLS LAST, p.id
  RETURNING (attrs->>'carriedFrom')::uuid AS source
  ), marked AS (
    UPDATE productions p SET attrs = coalesce(p.attrs, '{}'::jsonb) || jsonb_build_object('carriedTo', p_year)
    FROM carried c WHERE p.id = c.source RETURNING p.id
  )
  SELECT count(*) INTO n FROM marked;
  RETURN n;
END $$;
GRANT EXECUTE ON FUNCTION fourmy_ensure_vine_productions(uuid, integer, boolean) TO fourmy_app;

-- Worker : fermes qui ont une activité viticole (SECURITY DEFINER, comme fourmy_water_due).
CREATE FUNCTION fourmy_vine_farms()
RETURNS TABLE (farm_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT DISTINCT a.farm_id FROM activities a WHERE a.family = 'vine_farming'
$$;
REVOKE ALL ON FUNCTION fourmy_vine_farms() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fourmy_vine_farms() TO fourmy_app;
