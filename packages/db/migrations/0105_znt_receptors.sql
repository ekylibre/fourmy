-- ZNT bâtiments (#222) : bâtiments et lieux sensibles autour des parcelles.
--
-- `znt_receptors` est un cache de la BD TOPO (bâtiments avec leur usage, zones
-- d'activité d'enseignement et de santé), effacé puis réécrit à chaque synchro,
-- plus les lieux saisis par l'exploitant (source 'manual'), que la synchro
-- garde. Les corrections de l'exploitant sur un objet IGN (reclasser, ignorer)
-- vivent à part, par identifiant IGN, pour survivre au rechargement.
-- Aucune donnée personnelle : emprise, usage IGN, nom d'établissement.

CREATE TABLE znt_receptors (
  id          text NOT NULL,                     -- cleabs IGN, ou uuid d'une saisie
  farm_id     uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  source      text NOT NULL CHECK (source IN ('ign_building', 'ign_activity', 'manual')),
  category    text NOT NULL CHECK (category IN ('dwelling', 'vulnerable', 'livestock', 'other')),
  ign_usage   text,                              -- usage IGN (« Résidentiel ») ou nature (« Collège »)
  name        text,                              -- toponyme d'un établissement, libellé d'une saisie
  geom        geometry(Geometry, 4326) NOT NULL,
  created_by  text,
  created_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (farm_id, id)
);
CREATE INDEX znt_receptors_geom ON znt_receptors USING gist (geom);
ALTER TABLE znt_receptors ENABLE ROW LEVEL SECURITY;
ALTER TABLE znt_receptors FORCE ROW LEVEL SECURITY;
CREATE POLICY farm_isolation ON znt_receptors
  USING (farm_id = current_farm_id()) WITH CHECK (farm_id = current_farm_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON znt_receptors TO fourmy_app;

-- Correction d'un objet IGN : nouvelle catégorie, ou NULL pour l'ignorer.
CREATE TABLE znt_receptor_overrides (
  farm_id     uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  ign_id      text NOT NULL,
  category    text CHECK (category IN ('dwelling', 'vulnerable', 'livestock', 'other')),
  note        text,
  updated_by  text,
  updated_at  timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (farm_id, ign_id)
);
ALTER TABLE znt_receptor_overrides ENABLE ROW LEVEL SECURITY;
ALTER TABLE znt_receptor_overrides FORCE ROW LEVEL SECURITY;
CREATE POLICY farm_isolation ON znt_receptor_overrides
  USING (farm_id = current_farm_id()) WITH CHECK (farm_id = current_farm_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON znt_receptor_overrides TO fourmy_app;

-- Emprise couverte par la dernière synchro, par ferme (comme water_syncs).
CREATE TABLE znt_syncs (
  farm_id     uuid PRIMARY KEY REFERENCES farms(id) ON DELETE CASCADE,
  bounds      geometry(Polygon, 4326) NOT NULL,
  items       integer NOT NULL,
  synced_at   timestamptz NOT NULL DEFAULT now(),
  last_error  text
);
ALTER TABLE znt_syncs ENABLE ROW LEVEL SECURITY;
ALTER TABLE znt_syncs FORCE ROW LEVEL SECURITY;
CREATE POLICY farm_isolation ON znt_syncs
  USING (farm_id = current_farm_id()) WITH CHECK (farm_id = current_farm_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON znt_syncs TO fourmy_app;

-- Worker : fermes actives (0098) dont les bâtiments n'ont jamais été chargés
-- ou datent de plus de 30 jours.
CREATE FUNCTION fourmy_znt_due()
RETURNS TABLE (farm_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT f.id FROM farms f
  LEFT JOIN znt_syncs s ON s.farm_id = f.id
  WHERE f.status = 'active'
    AND EXISTS (SELECT 1 FROM land_parcels lp WHERE lp.farm_id = f.id)
    AND (s.farm_id IS NULL OR s.synced_at < now() - interval '30 days')
$$;
REVOKE ALL ON FUNCTION fourmy_znt_due() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fourmy_znt_due() TO fourmy_app;
