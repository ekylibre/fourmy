-- Provisioning (docs/provisioning.md) : le worker laisse de côté les fermes suspendues.
--
-- Le worker choisit son travail par des fonctions SECURITY DEFINER. Une ferme suspendue
-- (abonnement arrêté) n'est plus servie : ni synchronisation, ni calcul, ni courriel d'alerte.
-- Son travail reste en attente et reprend à la réactivation.
--
-- Les fonctions qui listent des fermes sont enveloppées : l'originale devient `<nom>_all`.
-- Les files limitées ou qui réservent une ligne (IFT, météo, envois agrirouter) filtrent dans
-- leur requête, pour qu'une ferme suspendue n'occupe pas la place des autres.
-- Une migration qui redéfinit l'une de ces fonctions doit garder ce filtre.

CREATE FUNCTION fourmy_farm_active(p_farm uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT coalesce((SELECT f.status = 'active' FROM farms f WHERE f.id = p_farm), false)
$$;
REVOKE ALL ON FUNCTION fourmy_farm_active(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION fourmy_farm_active(uuid) TO fourmy_app;

-- Listes de fermes : enveloppes.
ALTER FUNCTION fourmy_water_due() RENAME TO fourmy_water_due_all;
CREATE FUNCTION fourmy_water_due() RETURNS TABLE (farm_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT d.farm_id FROM fourmy_water_due_all() d WHERE fourmy_farm_active(d.farm_id)
$$;

ALTER FUNCTION fourmy_traccar_farms() RENAME TO fourmy_traccar_farms_all;
CREATE FUNCTION fourmy_traccar_farms() RETURNS TABLE (farm_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT d.farm_id FROM fourmy_traccar_farms_all() d WHERE fourmy_farm_active(d.farm_id)
$$;

ALTER FUNCTION fourmy_alert_farms() RENAME TO fourmy_alert_farms_all;
CREATE FUNCTION fourmy_alert_farms() RETURNS TABLE (farm_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT d.farm_id FROM fourmy_alert_farms_all() d WHERE fourmy_farm_active(d.farm_id)
$$;

ALTER FUNCTION fourmy_vine_farms() RENAME TO fourmy_vine_farms_all;
CREATE FUNCTION fourmy_vine_farms() RETURNS TABLE (farm_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT d.farm_id FROM fourmy_vine_farms_all() d WHERE fourmy_farm_active(d.farm_id)
$$;

ALTER FUNCTION fourmy_agrirouter_unread_farms(text[]) RENAME TO fourmy_agrirouter_unread_farms_all;
CREATE FUNCTION fourmy_agrirouter_unread_farms(p_types text[]) RETURNS TABLE (farm_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT d.farm_id FROM fourmy_agrirouter_unread_farms_all(p_types) d WHERE fourmy_farm_active(d.farm_id)
$$;

ALTER FUNCTION fourmy_due_integrations(interval) RENAME TO fourmy_due_integrations_all;
CREATE FUNCTION fourmy_due_integrations(p_every interval) RETURNS TABLE (id uuid, farm_id uuid, provider text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT d.id, d.farm_id, d.provider FROM fourmy_due_integrations_all(p_every) d WHERE fourmy_farm_active(d.farm_id)
$$;

DO $$
DECLARE f text;
BEGIN
  FOREACH f IN ARRAY ARRAY['fourmy_water_due()', 'fourmy_traccar_farms()', 'fourmy_alert_farms()', 'fourmy_vine_farms()',
                           'fourmy_agrirouter_unread_farms(text[])', 'fourmy_due_integrations(interval)'] LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC', f);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO fourmy_app', f);
  END LOOP;
END $$;

-- Files limitées : filtre dans la requête (corps repris de leur dernière définition).
CREATE OR REPLACE FUNCTION fourmy_ift_pending(p_limit integer)
RETURNS TABLE (id uuid, farm_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT i.id, i.farm_id FROM interventions i JOIN farms f ON f.id = i.farm_id AND f.status = 'active'
  WHERE i.status = 'done'
    AND (i.ift IS NULL OR (i.ift->>'status' = 'pending' AND (i.ift->>'retryAt')::timestamptz < now()))
    AND EXISTS (SELECT 1 FROM intervention_parameters p JOIN articles a ON a.id = p.ref_id
                WHERE p.intervention_id = i.id AND p.role = 'input' AND a.kind = 'phyto')
  ORDER BY i.stopped_at DESC NULLS LAST
  LIMIT p_limit
$$;

CREATE OR REPLACE FUNCTION fourmy_weather_pending(p_limit integer)
RETURNS TABLE (id uuid, farm_id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public AS $$
  SELECT i.id, i.farm_id FROM interventions i JOIN farms f ON f.id = i.farm_id AND f.status = 'active'
  WHERE i.status = 'done' AND i.stopped_at IS NOT NULL AND i.stopped_at < now()
    AND (i.weather IS NULL
         OR (NOT (i.weather ? 'icon') AND i.weather->>'source' <> 'manual' AND i.weather->>'kind' <> 'manual'))
    AND EXISTS (SELECT 1 FROM intervention_parameters t WHERE t.intervention_id = i.id AND t.role = 'target' AND t.ref_type = 'land_parcel')
  ORDER BY (i.weather IS NULL) DESC, i.stopped_at DESC
  LIMIT p_limit
$$;

CREATE OR REPLACE FUNCTION fourmy_agrirouter_claim_outbox(lock_for interval, p_farm uuid DEFAULT NULL)
RETURNS TABLE (id uuid, farm_id uuid)
LANGUAGE sql SECURITY DEFINER SET search_path = public AS $$
  UPDATE agrirouter_outbox o
     SET state = 'sending', locked_until = now() + lock_for, attempts = o.attempts + 1
   WHERE o.id = (
     SELECT c.id FROM agrirouter_outbox c JOIN farms f ON f.id = c.farm_id AND f.status = 'active'
      WHERE ((c.state = 'queued' AND c.next_attempt_at <= now())
          OR (c.state = 'sending' AND c.locked_until < now()))
        AND (p_farm IS NULL OR c.farm_id = p_farm)
      ORDER BY c.next_attempt_at
      LIMIT 1
      FOR UPDATE OF c SKIP LOCKED)
  RETURNING o.id, o.farm_id
$$;
