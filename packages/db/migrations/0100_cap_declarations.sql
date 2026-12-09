-- Déclaration PAC (lot PA2, claudedocs/conception_pac.md §3) : la déclaration
-- d'une campagne, ses îlots, ses parcelles PAC et ses éléments du paysage (SNA,
-- ZDH). Une déclaration « déposée » (filed) naît de l'import d'un dossier
-- telepac ; un « brouillon » (draft) est préparé dans Fourmy (lots suivants).
-- Les géométries sont gardées en WGS 84 (affichage, calculs Fourmy) et, pour
-- celles qui viennent du fichier, dans leurs coordonnées Lambert 93 d'origine
-- (aller-retour sans perte, principe P4). `raw` garde ce que Fourmy ne lit pas
-- (principe P3).

CREATE TABLE cap_declarations (
  id               uuid PRIMARY KEY,
  farm_id          uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  year             integer NOT NULL CHECK (year BETWEEN 2000 AND 2100),
  status           text NOT NULL CHECK (status IN ('draft', 'filed', 'archived')),
  revision         integer NOT NULL DEFAULT 0,
  pacage           text CHECK (pacage ~ '^\d{9}$'),
  xsd              text,
  source_import_id uuid REFERENCES import_runs(id) ON DELETE SET NULL,
  prepared_from    jsonb,
  raw              jsonb NOT NULL DEFAULT '{}',
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
-- Une déposée et un brouillon au plus par campagne ; les archivés s'accumulent.
CREATE UNIQUE INDEX cap_declarations_live ON cap_declarations (farm_id, year, status)
  WHERE status IN ('draft', 'filed');
CREATE INDEX cap_declarations_import ON cap_declarations (source_import_id);

CREATE TABLE cap_islets (
  id               uuid PRIMARY KEY,
  farm_id          uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  declaration_id   uuid NOT NULL REFERENCES cap_declarations(id) ON DELETE CASCADE,
  number           integer NOT NULL CHECK (number > 0),
  reference        text CHECK (reference ~ '^\d{12}$'),
  filiation        text NOT NULL DEFAULT 'reference' CHECK (filiation IN ('reference', 'modified', 'new')),
  change_reason    text,
  commune_insee    text,
  geom             geometry(MultiPolygon, 4326) NOT NULL,
  geom_l93         geometry(MultiPolygon, 2154),
  raw              jsonb NOT NULL DEFAULT '{}',
  UNIQUE (declaration_id, number)
);
CREATE INDEX cap_islets_geom_gix ON cap_islets USING gist (geom);

CREATE TABLE cap_parcels (
  id               uuid PRIMARY KEY,
  farm_id          uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  islet_id         uuid NOT NULL REFERENCES cap_islets(id) ON DELETE CASCADE,
  number           integer NOT NULL CHECK (number > 0),
  crop_code        text CHECK (crop_code ~ '^[A-Z0-9]{3}$'),
  precision        text CHECK (precision ~ '^\d{3}$'),
  secondary_code   text CHECK (secondary_code ~ '^[A-Z0-9]{3}$'),
  seed_production  boolean NOT NULL DEFAULT false,
  iae              boolean NOT NULL DEFAULT false,
  no_phyto         boolean NOT NULL DEFAULT false,
  attached_number  integer CHECK (attached_number > 0),
  variety          text,
  inter_row        text,
  declared_area_m2 numeric,
  geom             geometry(MultiPolygon, 4326) NOT NULL,
  geom_l93         geometry(MultiPolygon, 2154),
  land_parcel_id   uuid REFERENCES land_parcels(id) ON DELETE SET NULL,
  production_id    uuid REFERENCES productions(id) ON DELETE SET NULL,
  origin           text NOT NULL CHECK (origin IN ('import', 'derived', 'manual')),
  raw              jsonb NOT NULL DEFAULT '{}',
  UNIQUE (islet_id, number)
);
CREATE INDEX cap_parcels_geom_gix ON cap_parcels USING gist (geom);
CREATE INDEX cap_parcels_land_parcel ON cap_parcels (land_parcel_id);

-- Copie propre à la déclaration : la modifier ne change pas farm_landscape_features
-- (HVE) tant que le dossier n'est pas déposé et réimporté.
CREATE TABLE cap_landscape_items (
  id               uuid PRIMARY KEY,
  farm_id          uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  declaration_id   uuid NOT NULL REFERENCES cap_declarations(id) ON DELETE CASCADE,
  kind             text NOT NULL CHECK (kind IN ('sna', 'zdh')),
  ref              text,
  creation_ref     text,
  category         text,
  type             text,
  width_m          numeric,
  density          text,
  change_reason    text,
  valid_year       integer,
  geom             geometry(Geometry, 4326) NOT NULL,
  geom_l93         geometry(Geometry, 2154),
  feature_id       uuid REFERENCES farm_landscape_features(id) ON DELETE SET NULL,
  raw              jsonb NOT NULL DEFAULT '{}'
);
CREATE INDEX cap_landscape_items_declaration ON cap_landscape_items (declaration_id, kind);
CREATE INDEX cap_landscape_items_geom_gix ON cap_landscape_items USING gist (geom);

ALTER TABLE cap_declarations ENABLE ROW LEVEL SECURITY;
ALTER TABLE cap_declarations FORCE ROW LEVEL SECURITY;
CREATE POLICY farm_isolation ON cap_declarations
  USING (farm_id = current_farm_id()) WITH CHECK (farm_id = current_farm_id());
ALTER TABLE cap_islets ENABLE ROW LEVEL SECURITY;
ALTER TABLE cap_islets FORCE ROW LEVEL SECURITY;
CREATE POLICY farm_isolation ON cap_islets
  USING (farm_id = current_farm_id()) WITH CHECK (farm_id = current_farm_id());
ALTER TABLE cap_parcels ENABLE ROW LEVEL SECURITY;
ALTER TABLE cap_parcels FORCE ROW LEVEL SECURITY;
CREATE POLICY farm_isolation ON cap_parcels
  USING (farm_id = current_farm_id()) WITH CHECK (farm_id = current_farm_id());
ALTER TABLE cap_landscape_items ENABLE ROW LEVEL SECURITY;
ALTER TABLE cap_landscape_items FORCE ROW LEVEL SECURITY;
CREATE POLICY farm_isolation ON cap_landscape_items
  USING (farm_id = current_farm_id()) WITH CHECK (farm_id = current_farm_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON cap_declarations, cap_islets, cap_parcels, cap_landscape_items TO fourmy_app;

-- Périmètre d'activités (lot AM2) : une parcelle PAC se voit avec sa parcelle Fourmy ;
-- sans parcelle reliée, elle relève du seul module (comme l'îlot et la déclaration).
CREATE POLICY activity_scope ON cap_parcels AS RESTRICTIVE FOR SELECT TO fourmy_app
  USING (current_activity_scope() IS NULL
         OR land_parcel_id IS NULL
         OR land_parcel_id IN (SELECT fourmy_scope_parcels()));

-- Reprise des dossiers telepac importés avant cette migration : ils n'ont laissé que
-- les références PAC posées sur les parcelles (une ligne par parcelle recouverte) et
-- les éléments du paysage. On en tire une déclaration déposée par ferme et campagne,
-- sans `raw` ni `geom_l93` : réimporter le fichier donne l'aller-retour complet.
-- Rejouable : seulement pour une campagne sans déclaration déposée, et les îlots,
-- parcelles et éléments ne vont qu'aux déclarations créées ici (même transaction).
CREATE TEMP TABLE cap_backfill_islets AS
SELECT DISTINCT ON (r.farm_id, r.year, r.attrs->>'isletNumber')
       r.farm_id, r.year, (r.attrs->>'isletNumber')::int AS number,
       CASE WHEN r.ref ~ '^\d{12}$' THEN r.ref END AS reference,
       r.attrs->>'commune' AS commune, r.geom, r.attrs->>'runId' AS run_id
FROM parcel_references r
WHERE r.kind = 'cap_islet' AND r.attrs->>'source' = 'telepac' AND r.geom IS NOT NULL
  AND r.year BETWEEN 2000 AND 2100 AND r.attrs->>'isletNumber' ~ '^[1-9]\d{0,8}$'
ORDER BY r.farm_id, r.year, r.attrs->>'isletNumber', r.fetched_at DESC;

INSERT INTO cap_declarations (id, farm_id, year, status, pacage, source_import_id, raw)
SELECT gen_random_uuid(), i.farm_id, i.year, 'filed',
       CASE WHEN f.pacage ~ '^\d{9}$' THEN f.pacage END,
       (SELECT ir.id FROM import_runs ir WHERE ir.id::text = max(i.run_id) AND ir.farm_id = i.farm_id),
       '{"backfill": "parcel_references"}'::jsonb
FROM cap_backfill_islets i JOIN farms f ON f.id = i.farm_id
WHERE NOT EXISTS (SELECT 1 FROM cap_declarations x WHERE x.farm_id = i.farm_id AND x.year = i.year AND x.status = 'filed')
GROUP BY i.farm_id, i.year, f.pacage;

INSERT INTO cap_islets (id, farm_id, declaration_id, number, reference, commune_insee, geom)
SELECT gen_random_uuid(), i.farm_id, d.id, i.number, i.reference, i.commune,
       ST_Multi(ST_CollectionExtract(ST_MakeValid(i.geom), 3))
FROM cap_backfill_islets i
JOIN cap_declarations d ON d.farm_id = i.farm_id AND d.year = i.year AND d.status = 'filed'
 AND d.raw ? 'backfill' AND d.created_at = now();

-- Parcelles PAC : une par référence, rattachée à la parcelle Fourmy qu'elle recouvre le plus.
INSERT INTO cap_parcels (id, farm_id, islet_id, number, crop_code, precision, secondary_code, inter_row,
                         declared_area_m2, geom, land_parcel_id, origin)
SELECT gen_random_uuid(), p.farm_id, ci.id, (p.attrs->>'parcelNumber')::int,
       CASE WHEN p.code ~ '^[A-Z0-9]{3}$' THEN p.code END,
       CASE WHEN p.attrs->>'precision' ~ '^\d{3}$' THEN p.attrs->>'precision' END,
       CASE WHEN p.attrs->>'secondaryCrop' ~ '^[A-Z0-9]{3}$' THEN p.attrs->>'secondaryCrop' END,
       p.attrs->>'interRow', p.area_m2, ST_Multi(ST_CollectionExtract(ST_MakeValid(p.geom), 3)), p.land_parcel_id, 'import'
FROM (
  SELECT DISTINCT ON (r.farm_id, r.year, r.ref) r.*
  FROM parcel_references r
  WHERE r.kind = 'cap' AND r.attrs->>'source' = 'telepac' AND r.geom IS NOT NULL
    AND r.attrs->>'parcelNumber' ~ '^[1-9]\d{0,8}$' AND r.attrs->>'isletNumber' ~ '^[1-9]\d{0,8}$'
  ORDER BY r.farm_id, r.year, r.ref, r.overlap_m2 DESC NULLS LAST
) p
JOIN cap_declarations d ON d.farm_id = p.farm_id AND d.year = p.year AND d.status = 'filed'
 AND d.raw ? 'backfill' AND d.created_at = now()
JOIN cap_islets ci ON ci.declaration_id = d.id AND ci.number = (p.attrs->>'isletNumber')::int
ON CONFLICT (islet_id, number) DO NOTHING;

INSERT INTO cap_landscape_items (id, farm_id, declaration_id, kind, ref, category, type, width_m, density, geom, feature_id)
SELECT gen_random_uuid(), l.farm_id, d.id, CASE WHEN l.cap_type = 'ZDH' THEN 'zdh' ELSE 'sna' END, l.ref,
       l.attrs->>'category', CASE WHEN l.cap_type = 'ZDH' THEN NULL ELSE l.cap_type END, l.width_m, l.attrs->>'density', l.geom, l.id
FROM farm_landscape_features l
JOIN cap_declarations d ON d.farm_id = l.farm_id AND d.year = l.campaign AND d.status = 'filed'
 AND d.raw ? 'backfill' AND d.created_at = now()
WHERE l.source = 'telepac';

DROP TABLE cap_backfill_islets;
