# Provisioning par billing (plateforme Ekylibre)

Sur la plateforme Ekylibre (recette et production), le service **billing** crée et gère les
fermes de ses clients en appelant Fourmy. Billing n'écrit jamais dans la base de Fourmy : il
passe par l'API décrite ici, qui suit le **contrat commun v1** des applications de la plateforme
(conception du staging, §5 ; conception de billing, §22.1). Une installation libre de Fourmy
n'en a pas besoin : sans `FOURMY_OIDC_ISSUER`, ces routes répondent `404`.

## Authentification

Billing obtient un jeton OAuth « client credentials » auprès du realm Keycloak de son
environnement, puis l'envoie dans `Authorization: Bearer <jeton>`. Fourmy vérifie :

| Contrôle | Valeur attendue | Refus |
|---|---|---|
| signature | clés publiques du realm (`<issuer>/protocol/openid-connect/certs`) | `401` |
| `iss` | `FOURMY_OIDC_ISSUER`, exactement | `401` |
| `aud` | `fourmy` | `401` |
| `azp` | `billing-provisioning` | `403` |
| `scope` | contient `provisioning:fourmy` | `403` |

Le realm suit l'environnement : `https://id.ekylibre.farm/realms/ekylibre-dev` en recette,
`…/realms/ekylibre-farm` en production. Un jeton de recette est donc refusé en production, et
l'inverse. Un jeton de connexion d'utilisateur ou une clé d'API de ferme est refusé aussi.

| Variable | Rôle | Défaut |
|---|---|---|
| `FOURMY_OIDC_ISSUER` | émetteur accepté (commun avec la connexion par Keycloak) ; ouvre le provisioning | absent : fermé |
| `FOURMY_PROVISIONING_AUDIENCE` | audience attendue | `fourmy` |
| `FOURMY_PROVISIONING_CLIENT` | client Keycloak de billing | `billing-provisioning` |
| `FOURMY_PROVISIONING_JWKS_URL` | adresse des clés publiques | adresse Keycloak de l'émetteur |

## Routes

Toutes sous `/api/v1/provisioning`. Les erreurs sont en `application/problem+json`.

### `GET /health` (sans jeton)

`200 {"version": "…", "contract": 1, "enabled": true}`

### `POST /accounts`

```json
{ "idempotency_key": "sub-…", "farm_id": "<uuid billing>",
  "holder": {"issuer": "https://id.ekylibre.farm/realms/ekylibre-dev", "sub": "…",
             "email": "…", "name": "…"},
  "farm": {"siret": "12345678901234", "legal_name": "…", "activities": []},
  "options": ["paie"], "quotas": {"users": 3} }
```

- La ferme Fourmy prend l'identifiant de billing (`farms.id` = `farm_id`).
- Le titulaire devient responsable (`owner`). Fourmy le retrouve par son lien Keycloak
  `(issuer, sub)`, sinon par son e-mail, sinon le crée sans mot de passe : il se connecte
  par Keycloak.
- La ferme naît comme dans l'assistant de premier démarrage : réglages, campagne de l'année,
  personne liée au compte et siège.
- La ferme naît vide (`data_mode: "empty"`, voir plus bas).
- Réponse `201 {"external_id", "url", "data_mode"}`. Le même appel rejoué renvoie `200` et la
  même ferme.
- `409` si la clé d'idempotence a déjà servi pour une autre ferme, ou si une ferme Fourmy qui
  ne vient pas de billing porte déjà cet identifiant.
- `import` (transfert d'une ferme) : `501` pour l'instant (lot L5.7).

### `GET /accounts/{farm_id}`

`200 {"status": "active"|"suspended", "data_mode": "empty"|"sample"|"real", "created_at", "options", "quotas"}`,
ou `404` si la ferme n'a pas été créée par billing.

### `PATCH /accounts/{farm_id}`

Accepte `{"status"?, "options"?, "quotas"?}`, au moins un champ, et renvoie l'état. Une
ferme `suspended` refuse tout accès à ses membres (`403` sur `/api/v1/farms/{id}/…`) et le worker
la laisse de côté (synchronisations, calculs, courriels d'alerte ; migration 0097), sans
rien perdre : `active` le rend.

### `GET /accounts/{farm_id}/usage`

```json
{ "last_login_at": "…", "active_users_7d": 1, "active_users_30d": 2,
  "counters": {"interventions": 0, "parcels": 0, "documents": 0, "imports": 0},
  "storage_bytes": 12345, "last_export_at": null }
```

Les chiffres sont agrégés, sans libellé ni montant. `storage_bytes` est la somme des tailles
des lignes de la ferme dans les tables qui portent `farm_id`, gardée en cache une heure.

### `POST /accounts/{farm_id}/sample`

`{"action": "load"|"clear", "ref"?: "2026.12.2"}` → `202 {"job_id"}` (en-tête `Location`).

- `load` charge le jeu d'exemple du GAEC JOULIN ([ekylibre/demo-data](https://github.com/ekylibre/demo-data),
  étiquette `ref`, `latest` par défaut), décalé à aujourd'hui, et passe la ferme en `sample`.
  Chaque identifiant du jeu est **renuméroté** pour la ferme (UUID v5 dans l'espace de la
  ferme) : la ferme de démo n'est pas touchée, deux fermes ne partagent rien, et un rechargement
  redonne les mêmes identifiants. La ferme garde son nom, ses membres et ses accès ; les comptes
  de la démo (visiteur, Duke) n'y entrent pas.
- `clear` vide la ferme et la repasse en `empty`.
- Les deux sont **refusés** (`409`) sur une ferme `real` : les données d'un client ne sont
  jamais effacées par billing.

### `GET /jobs/{job_id}`

`{"job_id", "farm_id", "kind", "state": "queued"|"running"|"done"|"failed", "result", "error", "created_at", "finished_at"}`.
Une opération coupée par un redémarrage de Fourmy passe en `failed` : billing la redemande.

## Données de la ferme (`data_mode`)

| Mode | Sens | Passage |
|---|---|---|
| `empty` | ferme créée par billing, rien de saisi | → `real` à la première écriture de données réussie (l'assistant de démarrage et les accès ne comptent pas) ; → `sample` par `sample load` |
| `sample` | jeu d'exemple | → `empty` par `sample clear` ; → `real` quand le titulaire choisit « Repartir à vide pour mes données » (bandeau dans Fourmy) |
| `real` | données du client | définitif |

Exemple et réel ne se mélangent jamais : dans une ferme `sample`, l'application d'un import
(`POST /farms/{id}/imports/{run}/apply`) est refusée (`409`) tant que le titulaire n'est pas reparti à vide.
Les fermes créées dans Fourmy, hors billing, sont `real`.

## Export de la ferme (`fourmy-farm/1`)

### `POST /accounts/{farm_id}/exports`

→ `202 {"export_id"}` (en-tête `Location: /api/v1/provisioning/exports/{export_id}`).

### `GET /exports/{export_id}`

`{"export_id", "farm_id", "state", "error", "size", "sha256", "manifest": {"format", "schema", "counts"}}`.
Une fois `done`, la réponse ajoute `download_url` et `download_expires_at` : lien signé, valable
**24 h, à usage unique** (C-18), sans jeton Keycloak. Chaque lecture de l'export donne un nouveau
lien et annule le précédent. Lien utilisé ou expiré : `410`. Le fichier est gardé 7 jours sur le
volume `fourmy_exports` (`FOURMY_EXPORTS_DIR`), puis effacé ; `last_export_at` de `/usage` donne
le dernier export réussi.

### Format

Archive `.tar.gz` (l'en-tête `x-content-sha256` et le champ `sha256` portent son empreinte) :

- `manifest.json` : `format: "fourmy-farm/1"`, version de Fourmy, `schema` (dernière migration,
  nombre, empreinte de la liste), ferme (`id`, `name`, `data_mode`), date, et pour chaque table
  son fichier, son nombre de lignes, sa taille et son SHA-256 ; tables exclues ; colonnes vidées.
- `tables/<table>.jsonl` : une ligne JSON par enregistrement, colonnes de la table telles qu'en
  base (géométries en EWKT, dates ISO), triées par `id`.

Les tables viennent du **catalogue de la base**, pas d'une liste en dur : toute table qui porte
`farm_id`, et les tables rattachées en cascade à une table exportée (versions de parcelles,
paramètres et périodes d'intervention…). Une nouvelle table de ferme est donc exportée sans
retoucher le code. Restent hors de l'export : les référentiels partagés (`phyto_*`, Lexicon) et
les tables propres à l'instance (comptes et adhésions, accès externes, intégrations aux secrets
chiffrés, journaux, files, fichiers d'import, provisioning). `people.user_id` et
`import_runs.file_id` sont vidés. Les positions GPS (hypertable) sont comprises : c'est
l'essentiel du volume (GAEC JOULIN : 65 000 lignes, dont 63 000 positions, archive de 1 Mo).

## Import (transfert d'une ferme)

### `POST /accounts` avec `import`

`"import": {"url": "<download_url d'un export>", "sha256": "<sha256 de l'export>"}` → `202
{"external_id", "url", "data_mode", "import_id"}` (en-tête `Location: /api/v1/provisioning/imports/{import_id}`).

- La ferme est créée vide, puis l'archive est téléchargée par son lien signé, vérifiée (empreinte
  de l'archive, puis de chaque table, et nombre de lignes du manifeste) et chargée **en une
  transaction** : une erreur n'écrit rien et la ferme reste vide.
- Seul un lien de téléchargement d'export Fourmy (`…/api/v1/provisioning/exports/{id}/download?token=…`)
  est suivi ; tout autre lien : `400`. Le lien n'est pas gardé en base.
- Les identifiants sont **gardés**, sauf celui de la ferme, remplacé par `farm_id`. Importer dans
  l'instance qui porte encore la ferme d'origine échoue donc (doublons) : le transfert se fait
  d'une instance à l'autre (staging → production).
- La ferme garde son titulaire et ses accès ; la fiche de l'export à l'adresse du titulaire lui
  est rattachée. Son mode est celui de la ferme exportée (`real` pour un transfert).
- Les lignes sont chargées déclencheurs suspendus, puis chaque clé étrangère des lignes importées
  est vérifiée et chaque table recomptée.
- Un export d'un schéma plus récent que l'instance est refusé ; d'un schéma plus ancien, il
  passe (colonne absente : valeur par défaut ; colonne disparue : ignorée).
- Rejeu (même `idempotency_key`) : `202` et le même `import_id`. Une ferme déjà créée sans
  import ne peut pas en recevoir un (`409`).

### `GET /imports/{import_id}`

`{"import_id", "farm_id", "state", "counts", "error", "finished_at"}` ; `counts` (table → lignes)
se compare aux `counts` du manifeste de l'export.

## Purge

### `DELETE /accounts/{farm_id}`

Refusée (`409`) tant que la ferme n'est pas suspendue. Sinon `202 {"job_id"}` : la ferme et
toutes ses données sont supprimées, ses exports effacés, et les comptes venus du compte Ekylibre
qui n'ont plus ni ferme ni accès sont supprimés. La ligne de l'opération reste comme trace : la
ferme répond ensuite `410` (`GET` et `DELETE`).

## Export nocturne

`node apps/api/dist/cli/export-farms.js` (`pnpm --filter @fourmy/api farms:export`) exporte chaque
ferme qui porte des données dans `FOURMY_EXPORTS_DIR/<farm_id>/`. Le crochet d'`ek-backup`
(`/etc/restic/pre.d/fourmy-farm-export.sh`, dépôt ekylibre-supervision) le lance chaque nuit
avant restic ; ek-sonde publie `ek_farm_export_timestamp` et l'alerte `ExportFermeEnRetard` part
au-delà de 26 h. `last_export_at` (`/usage`) compte aussi ces exports.

## Vérification

Tests d'intégration (`apps/api/test/provisioning.integration.test.ts`, `sample.integration.test.ts`) :

- jetons refusés : absent, mal signé, realm `ekylibre-farm`, autre audience, sans portée, autre
  client ; session d'un utilisateur Fourmy et clé d'API `fmy_…` d'une ferme (`401`) ;
- création idempotente, conflits, rattachement du titulaire, suspension (accès et worker), usage ;
- jeu d'exemple : renumérotation, deux fermes sans ligne commune, ferme de démo intacte, C-13 ;
- export : deux fermes pleines côte à côte, aucune ligne ni identifiant de l'autre dans l'export,
  lien à usage unique ;
- transfert : export puis import dans une nouvelle ferme, mêmes comptages, rejeu, lien refusé,
  purge (`409`, `202`, puis `410`).

Aller-retour sur le jeu complet du GAEC JOULIN (65 152 lignes, dont 62 964 positions) : export de
1 Mo, import en moins d'une seconde, réexport aux mêmes comptages. Le banc de contrat de billing
(`bin/check-provisioning-contract <url>`, lot L6.9) rejoue ces vérifications contre
fourmy.ekylibre-dev.com.
