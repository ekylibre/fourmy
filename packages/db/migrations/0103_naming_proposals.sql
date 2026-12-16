-- Convention de nommage : noms par défaut proposés pour toute une filière
-- (issue #221, lot RN6, claudedocs/conception_renommage_parcelles.md §4.4).
--
-- `fourmy_naming_proposals` calcule en une passe, dans la base, le nom que
-- chaque culture et chaque plantation de la filière porterait avec les
-- modèles donnés (NULL : la convention enregistrée de la ferme). Elle sert à
-- l'aperçu d'un changement de convention et à son application (N4 : 500
-- parcelles en moins de 10 s, sans un aller-retour par culture).
--
-- Seuls les noms par défaut (`name_mode = 'default'`) sont proposés, et
-- seulement s'ils changent ; un nom saisi à la main n'est jamais touché (D7)
-- mais compte pour les doublons. Par parcelle et campagne, les cultures sont
-- prises dans l'ordre de semis : la règle des doublons garde le nom court à
-- la première. Les plantations prennent le nom proposé de la culture de vigne
-- en place aujourd'hui.
-- Retour arrière : DROP FUNCTION fourmy_naming_proposals(uuid, text, text, text).

CREATE FUNCTION fourmy_naming_proposals(p_farm uuid, p_sector text, p_production_template text DEFAULT NULL, p_planting_template text DEFAULT NULL)
RETURNS TABLE (kind text, id uuid, parcel_id uuid, parcel_name text, year integer, from_name text, to_name text, label text)
LANGUAGE plpgsql VOLATILE AS $$
DECLARE
  g record;
  p record;
  pl record;
  taken text[];
  n text;
  prod uuid;
  proposed jsonb := '{}';
BEGIN
  FOR g IN
    SELECT pr.land_parcel_id, pr.campaign_id, array_agg(pr.id) FILTER (WHERE pr.name_mode = 'default') AS ids
    FROM productions pr
    WHERE pr.farm_id = p_farm AND fourmy_naming_sector(pr.activity_id, pr.nature) = p_sector
    GROUP BY pr.land_parcel_id, pr.campaign_id
    HAVING count(*) FILTER (WHERE pr.name_mode = 'default') > 0
  LOOP
    taken := '{}';
    FOR p IN
      SELECT pr.id, pr.name, pr.activity_id, pr.nature, pr.campaign_id, coalesce(pr.planted_on, pr.started_on) AS sowing,
             c.year, lp.name AS parcel_name, a.name AS activity_name
      FROM productions pr
      JOIN campaigns c ON c.id = pr.campaign_id
      JOIN land_parcels lp ON lp.id = pr.land_parcel_id
      LEFT JOIN activities a ON a.id = pr.activity_id
      WHERE pr.id = ANY (g.ids)
      ORDER BY coalesce(pr.planted_on, pr.started_on) NULLS LAST, pr.created_at, pr.id
    LOOP
      n := fourmy_production_default_name(p_farm, g.land_parcel_id, p.campaign_id, p.activity_id, p.nature, p.sowing,
                                          g.ids, taken, p.parcel_name, p_production_template);
      taken := taken || n;
      proposed := proposed || jsonb_build_object(p.id::text, n);
      IF n IS DISTINCT FROM p.name THEN
        kind := 'production'; id := p.id; parcel_id := g.land_parcel_id; parcel_name := p.parcel_name;
        year := p.year; from_name := p.name; to_name := n; label := p.activity_name;
        RETURN NEXT;
      END IF;
    END LOOP;
  END LOOP;

  IF p_sector = 'vine' THEN
    FOR pl IN
      SELECT vp.id, vp.name, ver.land_parcel_id, lp.name AS parcel_name, ver.variety_label
      FROM vine_plantings vp
      JOIN vine_planting_versions ver ON ver.planting_id = vp.id AND upper_inf(ver.valid)
      JOIN land_parcels lp ON lp.id = ver.land_parcel_id
      WHERE vp.farm_id = p_farm AND vp.name_mode = 'default'
    LOOP
      prod := fourmy_vine_production_at(pl.land_parcel_id, current_date);
      n := fourmy_planting_default_name(pl.id, proposed ->> prod::text, NULL, p_planting_template);
      IF n IS DISTINCT FROM pl.name THEN
        kind := 'planting'; id := pl.id; parcel_id := pl.land_parcel_id; parcel_name := pl.parcel_name;
        year := NULL; from_name := pl.name; to_name := n; label := pl.variety_label;
        RETURN NEXT;
      END IF;
    END LOOP;
  END IF;
END $$;
GRANT EXECUTE ON FUNCTION fourmy_naming_proposals(uuid, text, text, text) TO fourmy_app;
