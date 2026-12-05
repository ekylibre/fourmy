-- Vigne, lot VI9 (claudedocs/conception_vigne.md §2.6, §5.3) : réception de
-- vendange et analyses de chai. Numéro libre suivant : 0095 a porté les
-- contenants (VI8).

-- Ticket de réception porté par une vendange (manual_vine_harvest,
-- mecanical_vine_harvest) : numéro, poids et volume (mesurés ou estimés),
-- taux kg/hl, mode, transport, cuves de destination, analyse.
ALTER TABLE interventions ADD COLUMN reception jsonb;
CREATE UNIQUE INDEX interventions_reception_ticket ON interventions (farm_id, (reception->>'ticketNo'))
  WHERE reception IS NOT NULL AND status <> 'cancelled';

-- Analyses et relevés : maturité au vignoble, vendange, moût, fermentation
-- (densité, température), vin, eau-de-vie. `values` : {indicateur: valeur}
-- (liste fermée dans contracts/cellar.ts) ; une valeur hors de sa plage
-- plausible avertit sans bloquer.
CREATE TABLE cellar_analyses (
  id uuid PRIMARY KEY,
  farm_id uuid NOT NULL REFERENCES farms(id) ON DELETE CASCADE,
  container_id uuid REFERENCES containers(id) ON DELETE SET NULL,
  intervention_id uuid REFERENCES interventions(id) ON DELETE CASCADE,
  land_parcel_id uuid REFERENCES land_parcels(id) ON DELETE SET NULL,
  sampled_at timestamptz NOT NULL,
  kind text NOT NULL CHECK (kind IN ('maturity', 'harvest', 'must', 'fermentation', 'wine', 'spirit')),
  "values" jsonb NOT NULL,
  lab text,
  document_id uuid,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX cellar_analyses_farm_sampled ON cellar_analyses (farm_id, sampled_at);
CREATE INDEX cellar_analyses_container ON cellar_analyses (container_id) WHERE container_id IS NOT NULL;
CREATE INDEX cellar_analyses_intervention ON cellar_analyses (intervention_id) WHERE intervention_id IS NOT NULL;

ALTER TABLE cellar_analyses ENABLE ROW LEVEL SECURITY;
ALTER TABLE cellar_analyses FORCE ROW LEVEL SECURITY;
CREATE POLICY farm_isolation ON cellar_analyses USING (farm_id = current_farm_id()) WITH CHECK (farm_id = current_farm_id());
GRANT SELECT, INSERT, UPDATE, DELETE ON cellar_analyses TO fourmy_app;
-- Périmètre d'activités : une analyse de chai (ni intervention ni parcelle)
-- suit le module stocks ; une analyse de réception se voit avec son
-- intervention, un contrôle de maturité avec sa parcelle.
CREATE POLICY activity_scope ON cellar_analyses AS RESTRICTIVE FOR SELECT TO fourmy_app
  USING (current_activity_scope() IS NULL
         OR (intervention_id IS NULL AND land_parcel_id IS NULL)
         OR intervention_id IN (SELECT t.intervention_id FROM fourmy_scope_targets() t)
         OR land_parcel_id IN (SELECT fourmy_scope_parcels()));
