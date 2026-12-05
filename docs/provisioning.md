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
la laisse de côté (synchronisations, calculs, courriels d'alerte ; migration 0094), sans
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

### À venir (lot L5)

`POST /accounts/{farm_id}/exports` et `GET /exports/{id}` (format `fourmy-farm/1`), `GET /imports/{id}`,
`DELETE /accounts/{farm_id}`.
