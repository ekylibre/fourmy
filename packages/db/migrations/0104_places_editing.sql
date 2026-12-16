-- Bâtiments créés et gérés dans Fourmy, lot BA1 (issue #230,
-- claudedocs/conception_batiments.md §3).
--
-- 1. Un local ou un lieu de stockage se rattache à un bâtiment (parent_id),
--    daté avec la version du lieu : un local re-rattaché au retrait de son
--    bâtiment garde son ancien parent dans l'historique.
-- 2. Le bâtiment BD TOPO d'origine (ign_id) permet de signaler un bâtiment
--    IGN déjà repris.
-- 3. Le lieu de repli « Stock non localisé » est retrouvé par son rôle et non
--    par son nom : le renommer n'en crée plus un second.
-- 4. Le lieu d'un contenant devient daté (container_versions.place_id) :
--    déplacer une cuve ouvre une nouvelle version, et à une date antérieure
--    le chai, le plan 3D et les registres montrent le bâtiment d'alors.
--    containers.place_id reste, au sens de « lieu à la mise en service ».

ALTER TABLE place_versions
  -- Vérifiée en fin de transaction : la suppression d'une ferme (cascade)
  -- efface lieux et versions dans un ordre quelconque.
  ADD COLUMN parent_id uuid REFERENCES places(id) DEFERRABLE INITIALLY DEFERRED,
  ADD COLUMN ign_id    text,
  ADD CONSTRAINT place_versions_parent_kind CHECK (kind <> 'building' OR parent_id IS NULL);
CREATE INDEX place_versions_parent_idx ON place_versions (parent_id) WHERE parent_id IS NOT NULL;

ALTER TABLE places
  ADD COLUMN role       text CHECK (role IN ('fallback')),
  ADD COLUMN retired_on date;
CREATE UNIQUE INDEX places_role_uq ON places (farm_id, role) WHERE role IS NOT NULL;

-- Le plus ancien « Stock non localisé » de chaque ferme devient le repli.
UPDATE places p SET role = 'fallback'
FROM (SELECT DISTINCT ON (farm_id) id FROM places
      WHERE name = 'Stock non localisé' ORDER BY farm_id, created_at, id) f
WHERE p.id = f.id;

ALTER TABLE container_versions ADD COLUMN place_id uuid REFERENCES places(id) DEFERRABLE INITIALLY DEFERRED;
UPDATE container_versions v SET place_id = c.place_id FROM containers c WHERE c.id = v.container_id;
ALTER TABLE container_versions ALTER COLUMN place_id SET NOT NULL;
CREATE INDEX container_versions_place_idx ON container_versions (place_id);

-- Une version insérée sans lieu (reprise Ekylibre, anciens chemins) prend le
-- lieu de mise en service du contenant. Fourmy écrit toujours place_id.
CREATE OR REPLACE FUNCTION fourmy_container_version_place() RETURNS trigger
LANGUAGE plpgsql AS $$
BEGIN
  IF NEW.place_id IS NULL THEN
    SELECT c.place_id INTO NEW.place_id FROM containers c WHERE c.id = NEW.container_id;
  END IF;
  RETURN NEW;
END $$;

CREATE TRIGGER container_versions_place
  BEFORE INSERT ON container_versions
  FOR EACH ROW EXECUTE FUNCTION fourmy_container_version_place();
