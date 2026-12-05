-- Provisioning par billing (plateforme Ekylibre, contrat commun v1 ; docs/provisioning.md).
--
-- Billing crée la ferme de son client (`POST /api/v1/provisioning/accounts`) avec son propre
-- identifiant : `farms.id` = `farm_id` de billing, ce qui rend la création idempotente.
-- Une ferme suspendue refuse tout accès (abonnement arrêté) sans rien perdre ; une ferme
-- `sample` porte des données d'exemple, qu'un import réel ne doit pas mélanger (C-13).

ALTER TABLE farms
  ADD COLUMN status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  ADD COLUMN data_mode text NOT NULL DEFAULT 'real' CHECK (data_mode IN ('real', 'sample'));

-- Une ligne par ferme créée par billing ; les fermes créées dans Fourmy n'en ont pas.
-- Hors RLS : lue et écrite seulement par l'API de provisioning (connexion propriétaire).
CREATE TABLE provisioning_accounts (
  farm_id          uuid PRIMARY KEY REFERENCES farms (id) ON DELETE CASCADE,
  idempotency_key  text NOT NULL UNIQUE CHECK (length(idempotency_key) BETWEEN 1 AND 200),
  holder_issuer    text NOT NULL,
  holder_sub       text NOT NULL,
  options          jsonb NOT NULL DEFAULT '[]',
  quotas           jsonb NOT NULL DEFAULT '{}',
  created_at       timestamptz NOT NULL DEFAULT now(),
  updated_at       timestamptz NOT NULL DEFAULT now()
);
REVOKE ALL ON provisioning_accounts FROM fourmy_app;
