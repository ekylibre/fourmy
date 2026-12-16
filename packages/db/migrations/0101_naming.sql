-- Noms des cultures et des plantations, lot RN1 (issue #221,
-- claudedocs/conception_renommage_parcelles.md §2 et §3).
--
-- Une culture (productions) et une plantation (vine_plantings) ont un nom,
-- soit « par défaut » (construit d'après la parcelle avec la convention de la
-- ferme), soit « saisi à la main ». Le nom par défaut est calculé ici, à la
-- création, par un déclencheur : il couvre tous les chemins qui créent des
-- cultures (API, imports, recopie de la vigne, migrateur Ekylibre). Il n'est
-- jamais recalculé de lui-même ensuite (décision D7) : seuls le renommage
-- d'une parcelle avec cascade, le retour au nom par défaut et l'application
-- d'une nouvelle convention le changent, à la demande de l'utilisateur.

ALTER TABLE productions
  ADD COLUMN name      text,
  ADD COLUMN name_mode text NOT NULL DEFAULT 'default' CHECK (name_mode IN ('default', 'manual'));

-- Sur l'identité de la plantation, pas sur ses versions : une nouvelle
-- version (arrachage partiel, correction du CVI) ne change pas le nom. NULL
-- tant que la plantation n'est rattachée à aucune parcelle.
ALTER TABLE vine_plantings
  ADD COLUMN name      text CHECK (name IS NULL OR length(btrim(name)) BETWEEN 1 AND 200),
  ADD COLUMN name_mode text NOT NULL DEFAULT 'default' CHECK (name_mode IN ('default', 'manual'));

-- Convention de nommage de la ferme, par filière :
-- {"fieldCrops": {"production": "…"}, "vine": {"production": "…", "planting": "…"}}.
-- Une clé absente vaut le modèle par défaut (fourmy_naming_defaults).
ALTER TABLE farm_settings ADD COLUMN naming jsonb NOT NULL DEFAULT '{}';

-- ---------------------------------------------------------------------------
-- Modèles
-- ---------------------------------------------------------------------------

-- Modèles par défaut (besoins F30). Seul endroit où ils sont écrits :
-- l'API les lit par GET /settings/naming.
CREATE FUNCTION fourmy_naming_defaults() RETURNS jsonb
LANGUAGE sql IMMUTABLE AS $$
  SELECT '{"fieldCrops": {"production": "{parcel} - {activity} - {campaign}"},
           "vine": {"production": "{parcel} - {activity}",
                    "planting": "{production} - {variety} {plantingYear}"}}'::jsonb
$$;
GRANT EXECUTE ON FUNCTION fourmy_naming_defaults() TO fourmy_app;

-- Modèle de la ferme pour une filière ('fieldCrops' | 'vine') et un type
-- ('production' | 'planting'), ou celui par défaut.
CREATE FUNCTION fourmy_naming_template(p_farm uuid, p_sector text, p_kind text) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT coalesce(
    nullif(btrim((SELECT s.naming #>> ARRAY[p_sector, p_kind] FROM farm_settings s WHERE s.farm_id = p_farm)), ''),
    fourmy_naming_defaults() #>> ARRAY[p_sector, p_kind])
$$;
GRANT EXECUTE ON FUNCTION fourmy_naming_template(uuid, text, text) TO fourmy_app;

-- Rendu d'un modèle. Les {clés} sont remplacées par leur valeur ; une valeur
-- vide est omise avec son séparateur (besoins F8) :
--   - le texte avant la première variable est gardé ;
--   - entre deux variables gardées, le séparateur est le texte qui suit la
--     première des deux dans le modèle ;
--   - le texte après la dernière variable n'est gardé que si elle a une
--     valeur.
-- « {production} - {variety} {plantingYear} » sans année donne
-- « Grande pièce - Vigne - Merlot » ; sans culture, « Merlot 2024 ».
-- Espaces réduits, résultat vide → NULL.
CREATE FUNCTION fourmy_naming_render(p_template text, p_values jsonb) RETURNS text
LANGUAGE plpgsql IMMUTABLE AS $$
DECLARE
  lits text[] := regexp_split_to_array(p_template, '\{[A-Za-z]+\}');
  keys text[] := ARRAY(SELECT m[1] FROM regexp_matches(p_template, '\{([A-Za-z]+)\}', 'g') AS m);
  out text := lits[1];
  sep text := NULL;
  val text;
  last_kept boolean := false;
  i integer;
BEGIN
  IF p_template IS NULL THEN RETURN NULL; END IF;
  FOR i IN 1 .. coalesce(array_length(keys, 1), 0) LOOP
    val := nullif(btrim(coalesce(p_values ->> keys[i], '')), '');
    IF val IS NULL THEN
      last_kept := false;
      CONTINUE;
    END IF;
    out := out || coalesce(sep, '') || val;
    sep := lits[i + 1];
    last_kept := true;
  END LOOP;
  IF last_kept OR coalesce(array_length(keys, 1), 0) = 0 THEN
    out := out || coalesce(lits[array_length(lits, 1)], '');
  END IF;
  out := btrim(regexp_replace(out, '\s+', ' ', 'g'));
  RETURN nullif(out, '');
END $$;
GRANT EXECUTE ON FUNCTION fourmy_naming_render(text, jsonb) TO fourmy_app;

-- Filière d'une culture : la vigne (activité de la famille vine_farming, ou
-- culture de nature vigne sans activité), sinon les grandes cultures.
CREATE FUNCTION fourmy_naming_sector(p_activity uuid, p_nature text) RETURNS text
LANGUAGE sql STABLE AS $$
  SELECT CASE
    WHEN (SELECT a.family FROM activities a WHERE a.id = p_activity) = 'vine_farming' THEN 'vine'
    WHEN p_activity IS NULL AND p_nature = 'vine' THEN 'vine'
    ELSE 'fieldCrops'
  END
$$;
GRANT EXECUTE ON FUNCTION fourmy_naming_sector(uuid, text) TO fourmy_app;

-- ---------------------------------------------------------------------------
-- Nom par défaut d'une culture
-- ---------------------------------------------------------------------------

-- Champs pris un à un : le déclencheur l'appelle sur la ligne NEW, qui n'est
-- pas encore en base. Paramètres d'aperçu :
--   p_exclude     cultures à ne pas compter dans les doublons (la culture
--                 elle-même, et celles qu'une cascade renomme) ;
--   p_taken       noms déjà proposés dans la même cascade ;
--   p_parcel_name nouveau nom de la parcelle ;
--   p_template    modèle à essayer (nouvelle convention).
-- Doublon (D10) : si une autre culture de la même parcelle et de la même
-- campagne porte déjà ce nom, la date de semis s'ajoute à la fin. Sans date,
-- le nom reste en double (signalé à l'écran). Repli sur le nom de la parcelle
-- si le modèle ne donne rien. VOLATILE : un déclencheur BEFORE voit ainsi les
-- lignes déjà insérées par la même instruction.
CREATE FUNCTION fourmy_production_default_name(
  p_farm uuid, p_parcel uuid, p_campaign uuid, p_activity uuid, p_nature text, p_sowing date,
  p_exclude uuid[] DEFAULT '{}', p_taken text[] DEFAULT '{}',
  p_parcel_name text DEFAULT NULL, p_template text DEFAULT NULL
) RETURNS text
LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  parcel_name text := coalesce(p_parcel_name, (SELECT lp.name FROM land_parcels lp WHERE lp.id = p_parcel));
  n text;
BEGIN
  n := fourmy_naming_render(
    coalesce(p_template, fourmy_naming_template(p_farm, fourmy_naming_sector(p_activity, p_nature), 'production')),
    jsonb_build_object(
      'parcel', parcel_name,
      'activity', (SELECT a.name FROM activities a WHERE a.id = p_activity),
      'campaign', (SELECT c.year::text FROM campaigns c WHERE c.id = p_campaign),
      'sowingDate', to_char(p_sowing, 'DD/MM/YYYY')));
  n := coalesce(n, parcel_name);
  IF p_sowing IS NOT NULL AND (
       n = ANY (coalesce(p_taken, '{}'))
       OR EXISTS (SELECT 1 FROM productions q
                  WHERE q.land_parcel_id = p_parcel AND q.campaign_id = p_campaign AND q.name = n
                    AND NOT q.id = ANY (coalesce(p_exclude, '{}')))) THEN
    n := n || ' - ' || to_char(p_sowing, 'DD/MM/YYYY');
  END IF;
  RETURN n;
END $$;
GRANT EXECUTE ON FUNCTION fourmy_production_default_name(uuid, uuid, uuid, uuid, text, date, uuid[], text[], text, text) TO fourmy_app;

-- Nom par défaut recalculé pour une culture existante (cascade, retour au
-- nom par défaut, nouvelle convention).
CREATE FUNCTION fourmy_production_default_name_of(
  p_production uuid, p_exclude uuid[] DEFAULT '{}', p_taken text[] DEFAULT '{}',
  p_parcel_name text DEFAULT NULL, p_template text DEFAULT NULL
) RETURNS text
LANGUAGE sql VOLATILE AS $$
  SELECT fourmy_production_default_name(p.farm_id, p.land_parcel_id, p.campaign_id, p.activity_id, p.nature,
                                        coalesce(p.planted_on, p.started_on),
                                        array_append(coalesce(p_exclude, '{}'), p.id), p_taken, p_parcel_name, p_template)
  FROM productions p WHERE p.id = p_production
$$;
GRANT EXECUTE ON FUNCTION fourmy_production_default_name_of(uuid, uuid[], text[], text, text) TO fourmy_app;

-- ---------------------------------------------------------------------------
-- Nom par défaut d'une plantation
-- ---------------------------------------------------------------------------

-- Culture de vigne en place un jour sur une parcelle : datée et en place,
-- sinon celle de la campagne la plus récente.
CREATE FUNCTION fourmy_vine_production_at(p_parcel uuid, p_day date) RETURNS uuid
LANGUAGE sql STABLE AS $$
  SELECT p.id
  FROM productions p
  JOIN campaigns c ON c.id = p.campaign_id
  LEFT JOIN activities a ON a.id = p.activity_id
  WHERE p.land_parcel_id = p_parcel AND NOT p.declared
    AND (a.family = 'vine_farming' OR (p.activity_id IS NULL AND p.nature = 'vine'))
    AND c.year <= extract(year FROM p_day)::int + 1
  ORDER BY (p.started_on IS NOT NULL AND p_day BETWEEN p.started_on AND coalesce(p.stopped_on, 'infinity'::date)) DESC,
           c.year DESC, p.id
  LIMIT 1
$$;
GRANT EXECUTE ON FUNCTION fourmy_vine_production_at(uuid, date) TO fourmy_app;

-- Valeurs de la version en cours de la plantation. NULL si elle n'est
-- rattachée à aucune parcelle (le nom est donné au rattachement).
--   p_production_name nom proposé de la culture (aperçu d'une cascade) ;
--   p_parcel_name     nouveau nom de la parcelle ;
--   p_template        modèle à essayer.
CREATE FUNCTION fourmy_planting_default_name(
  p_planting uuid, p_production_name text DEFAULT NULL, p_parcel_name text DEFAULT NULL, p_template text DEFAULT NULL
) RETURNS text
LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  v record;
  prod uuid;
  n text;
BEGIN
  SELECT pl.farm_id, ver.land_parcel_id, ver.variety_label, ver.rootstock_label, ver.product_label, ver.planted_on,
         lp.name AS parcel_name
  INTO v
  FROM vine_plantings pl
  JOIN vine_planting_versions ver ON ver.planting_id = pl.id AND upper_inf(ver.valid)
  LEFT JOIN land_parcels lp ON lp.id = ver.land_parcel_id
  WHERE pl.id = p_planting
  ORDER BY lower(ver.valid) DESC
  LIMIT 1;
  IF v.land_parcel_id IS NULL THEN RETURN NULL; END IF;
  prod := fourmy_vine_production_at(v.land_parcel_id, current_date);
  n := fourmy_naming_render(
    coalesce(p_template, fourmy_naming_template(v.farm_id, 'vine', 'planting')),
    jsonb_build_object(
      'production', coalesce(p_production_name, (SELECT p.name FROM productions p WHERE p.id = prod)),
      'parcel', coalesce(p_parcel_name, v.parcel_name),
      'activity', (SELECT a.name FROM productions p JOIN activities a ON a.id = p.activity_id WHERE p.id = prod),
      'variety', v.variety_label,
      'plantingYear', extract(year FROM v.planted_on)::int::text,
      'rootstock', v.rootstock_label,
      'product', v.product_label));
  RETURN coalesce(n, v.variety_label);
END $$;
GRANT EXECUTE ON FUNCTION fourmy_planting_default_name(uuid, text, text, text) TO fourmy_app;

-- ---------------------------------------------------------------------------
-- Déclencheurs
-- ---------------------------------------------------------------------------

CREATE FUNCTION fourmy_productions_default_name() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  NEW.name := fourmy_production_default_name(NEW.farm_id, NEW.land_parcel_id, NEW.campaign_id, NEW.activity_id,
                                             NEW.nature, coalesce(NEW.planted_on, NEW.started_on), ARRAY[NEW.id]);
  NEW.name_mode := 'default';
  RETURN NEW;
END $$;
CREATE TRIGGER productions_default_name BEFORE INSERT ON productions
  FOR EACH ROW WHEN (NEW.name IS NULL) EXECUTE FUNCTION fourmy_productions_default_name();

-- Une plantation reçoit son nom à son premier rattachement à une parcelle ;
-- un nom déjà posé n'est jamais touché.
CREATE FUNCTION fourmy_vine_planting_versions_default_name() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.land_parcel_id IS NOT NULL AND upper_inf(NEW.valid) THEN
    UPDATE vine_plantings SET name = fourmy_planting_default_name(NEW.planting_id), name_mode = 'default'
    WHERE id = NEW.planting_id AND name IS NULL;
  END IF;
  RETURN NULL;
END $$;
CREATE TRIGGER vine_planting_versions_default_name AFTER INSERT OR UPDATE OF land_parcel_id ON vine_planting_versions
  FOR EACH ROW EXECUTE FUNCTION fourmy_vine_planting_versions_default_name();

-- ---------------------------------------------------------------------------
-- Recopie des cultures de vigne (0092) : un nom saisi à la main est recopié ;
-- un nom par défaut est laissé au déclencheur, qui le reconstruit pour la
-- nouvelle campagne (le même avec le modèle par défaut de la vigne).
-- ---------------------------------------------------------------------------

CREATE OR REPLACE FUNCTION fourmy_ensure_vine_productions(p_farm uuid, p_year integer, p_carry boolean DEFAULT true) RETURNS integer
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
                           declared, attrs, started_on, stopped_on, cycle, cultivation_mode, name, name_mode)
  SELECT DISTINCT ON (p.land_parcel_id, p.activity_id)
         gen_random_uuid(), p.farm_id, camp, p.land_parcel_id, 'vine', p.cultivation, p.activity_id,
         false, (coalesce(p.attrs, '{}'::jsonb) - 'cropPlan' - 'forecasts') || jsonb_build_object('carriedFrom', p.id::text),
         b.starts_on, b.stops_on, 'perennial', p.cultivation_mode,
         CASE WHEN p.name_mode = 'manual' THEN p.name END, p.name_mode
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

-- ---------------------------------------------------------------------------
-- Existant (besoins F5) : cultures dans l'ordre de semis, pour que la
-- première d'une parcelle et d'une campagne garde le nom court ; puis les
-- plantations rattachées, dont le nom part de celui de la culture. Pas de
-- trace dans audit_log : ce ne sont pas des renommages.
-- ---------------------------------------------------------------------------

DO $$
DECLARE
  r record;
BEGIN
  FOR r IN
    SELECT p.id FROM productions p
    ORDER BY p.farm_id, p.land_parcel_id, p.campaign_id, coalesce(p.planted_on, p.started_on) NULLS LAST, p.created_at, p.id
  LOOP
    UPDATE productions SET name = fourmy_production_default_name_of(r.id) WHERE id = r.id;
  END LOOP;
  FOR r IN SELECT pl.id FROM vine_plantings pl ORDER BY pl.farm_id, pl.cadastral_ref, pl.order_no LOOP
    UPDATE vine_plantings SET name = fourmy_planting_default_name(r.id) WHERE id = r.id;
  END LOOP;
END $$;

ALTER TABLE productions ALTER COLUMN name SET NOT NULL,
  ADD CONSTRAINT productions_name_len CHECK (length(btrim(name)) BETWEEN 1 AND 200);
