-- Provisioning par billing (plateforme Ekylibre, contrat commun v1 ; docs/provisioning.md).
--
-- Billing crée la ferme de son client (`POST /api/v1/provisioning/accounts`) avec son propre
-- identifiant : `farms.id` = `farm_id` de billing, ce qui rend la création idempotente.
-- Une ferme suspendue refuse tout accès (abonnement arrêté) sans rien perdre.
--
-- `data_mode` (C-12, C-13) : une ferme créée par billing naît `empty` ; elle passe à `real` à la
-- première écriture, ou à `sample` quand billing y charge le jeu d'exemple (GAEC JOULIN). Un
-- import réel est refusé dans une ferme `sample` tant qu'elle n'est pas repartie à vide : on ne
-- mélange jamais exemple et réel. Les fermes créées dans Fourmy sont `real`.

ALTER TABLE farms
  ADD COLUMN status text NOT NULL DEFAULT 'active' CHECK (status IN ('active', 'suspended')),
  ADD COLUMN data_mode text NOT NULL DEFAULT 'real' CHECK (data_mode IN ('empty', 'sample', 'real'));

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

-- Opérations longues demandées par billing (contrat : `202` puis ressource à interroger) :
-- jeu d'exemple, export, import. Sans clé étrangère : la trace survit à la purge de la ferme.
CREATE TABLE provisioning_jobs (
  id           uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  farm_id      uuid NOT NULL,
  kind         text NOT NULL CHECK (kind IN ('sample_load', 'sample_clear', 'export', 'import', 'purge')),
  state        text NOT NULL DEFAULT 'queued' CHECK (state IN ('queued', 'running', 'done', 'failed')),
  params       jsonb NOT NULL DEFAULT '{}',
  result       jsonb,
  error        text,
  -- Export : lien de téléchargement signé (C-18), haché ; vidé à l'usage (usage unique).
  download_hash        text,
  download_expires_at  timestamptz,
  created_at   timestamptz NOT NULL DEFAULT now(),
  started_at   timestamptz,
  finished_at  timestamptz
);
CREATE INDEX provisioning_jobs_farm ON provisioning_jobs (farm_id, created_at DESC);
REVOKE ALL ON provisioning_jobs FROM fourmy_app;
