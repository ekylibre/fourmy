-- Vigne, lot VI1 (claudedocs/conception_vigne.md §2.1, §2.2) : plantations
-- du CVI sous la parcelle viticole, datées comme les parcelles, et cache des
-- parcelles cadastrales retrouvées par leur référence.

-- Identité d'une plantation : la clé du CVI (référence cadastrale normalisée
-- et numéro d'ordre), stable d'un CVI à l'autre (réimport, R-CVI-6).
CREATE TABLE vine_plantings (
  id             uuid PRIMARY KEY,
  farm_id        uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  -- INSEE (5) - préfixe (3) - section (2) - numéro (4) : 17999-000-ZB-0045.
  cadastral_ref  text NOT NULL CHECK (cadastral_ref ~ '^[0-9][0-9AB][0-9]{3}-[0-9]{3}-[0-9A-Z]{2}-[0-9]{4}$'),
  -- Numéro d'ordre du CVI (00001) ; « M… » pour une plantation saisie à la main.
  order_no       text NOT NULL CHECK (length(order_no) BETWEEN 1 AND 10),
  source         text NOT NULL CHECK (source IN ('cvi', 'manual')),
  created_at     timestamptz NOT NULL DEFAULT now(),
  updated_at     timestamptz NOT NULL DEFAULT now(),
  UNIQUE (farm_id, cadastral_ref, order_no)
);

-- États datés d'une plantation : un surgreffage, un déplacement vers une autre
-- parcelle ou un arrachage ferment la version en cours et en ouvrent une
-- nouvelle. Pas de géométrie : la forme est celle de la parcelle viticole (V3).
CREATE TABLE vine_planting_versions (
  id                         uuid PRIMARY KEY,
  planting_id                uuid NOT NULL REFERENCES vine_plantings(id) ON DELETE CASCADE,
  farm_id                    uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  -- Parcelle viticole de rattachement ; NULL tant que la plantation n'est pas rattachée.
  land_parcel_id             uuid REFERENCES land_parcels(id) ON DELETE SET NULL,
  -- Surface déclarée au CVI.
  area_m2                    numeric NOT NULL CHECK (area_m2 > 0),
  variety_code               text CHECK (length(variety_code) <= 20),
  variety_label              text NOT NULL CHECK (length(variety_label) BETWEEN 1 AND 120),
  color                      text CHECK (length(color) <= 20),
  rootstock_code             text CHECK (length(rootstock_code) <= 20),
  rootstock_label            text CHECK (length(rootstock_label) <= 120),
  -- Code produit des Douanes (1B608E), gardé tel quel.
  product_code               text CHECK (length(product_code) <= 20),
  product_label              text CHECK (length(product_label) <= 250),
  -- Dénomination géographique complémentaire (Petite Champagne…).
  cru                        text CHECK (length(cru) <= 60),
  -- NULL : date inconnue (campagne 9999 du CVI).
  planted_on                 date,
  planting_campaign          text CHECK (planting_campaign ~ '^[0-9]{4}-[0-9]{4}$'),
  plant_spacing_cm           integer CHECK (plant_spacing_cm > 0 AND plant_spacing_cm < 1000),
  row_spacing_cm             integer CHECK (row_spacing_cm > 0 AND row_spacing_cm < 1000),
  -- Motif d'encépagement (« Replantation anticipée »…).
  motive                     text CHECK (length(motive) <= 120),
  -- Première campagne de production saisie à la main ; sinon calculée (V11).
  production_start_override  integer CHECK (production_start_override BETWEEN 1900 AND 2200),
  status                     text NOT NULL CHECK (status IN ('planted', 'grubbed')),
  valid                      tstzrange NOT NULL,
  EXCLUDE USING gist (planting_id WITH =, valid WITH &&)
);
CREATE INDEX vine_planting_versions_planting ON vine_planting_versions (planting_id);
CREATE INDEX vine_planting_versions_parcel ON vine_planting_versions (land_parcel_id);
CREATE INDEX vine_planting_versions_valid_gix ON vine_planting_versions USING gist (valid);
CREATE INDEX vine_plantings_farm ON vine_plantings (farm_id);

DO $$
DECLARE t text;
BEGIN
  FOREACH t IN ARRAY ARRAY['vine_plantings', 'vine_planting_versions'] LOOP
    EXECUTE format('ALTER TABLE %I ENABLE ROW LEVEL SECURITY', t);
    EXECUTE format('ALTER TABLE %I FORCE ROW LEVEL SECURITY', t);
    EXECUTE format('CREATE POLICY farm_isolation ON %I USING (farm_id = current_farm_id()) WITH CHECK (farm_id = current_farm_id())', t);
    EXECUTE format('GRANT SELECT, INSERT, UPDATE, DELETE ON %I TO fourmy_app', t);
  END LOOP;
END $$;

-- Périmètre d'activités (lot AM2) : une version de plantation se voit avec sa
-- parcelle ; une plantation pas encore rattachée n'est pas visible d'un invité restreint.
CREATE POLICY activity_scope ON vine_planting_versions AS RESTRICTIVE FOR SELECT TO fourmy_app
  USING (current_activity_scope() IS NULL OR land_parcel_id IN (SELECT fourmy_scope_parcels()));

-- Parcelles cadastrales retrouvées par leur référence (API Carto de l'IGN),
-- communes à toutes les fermes : données publiques, comme ign_tiles. Pas de
-- farm_id, donc pas de RLS. shape NULL : référence introuvable (cache négatif).
CREATE TABLE cadastral_parcels_cache (
  idu            text PRIMARY KEY CHECK (idu ~ '^[0-9][0-9AB][0-9]{3}[0-9]{3}[0-9A-Z]{2}[0-9]{4}$'),
  insee          text NOT NULL,
  prefix         text NOT NULL,
  section        text NOT NULL,
  number         text NOT NULL,
  contenance_m2  numeric CHECK (contenance_m2 >= 0),
  shape          geometry(MultiPolygon, 4326),
  fetched_at     timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, UPDATE, DELETE ON cadastral_parcels_cache TO fourmy_app;
