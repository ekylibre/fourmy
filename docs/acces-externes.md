# Accès externes : clés d'API et applications

*Lots AM4 à AM8 ([conception](../claudedocs/conception_api_mcp.md)). Pour l'exploitant et pour qui branche un logiciel sur Fourmy.*

Un logiciel peut lire les données d'une ferme sans le mot de passe de personne, de deux façons :

- **une clé d'API**, créée dans Fourmy et collée dans le logiciel (un script, un export comptable) ;
- **une application** qui s'autorise elle-même (OAuth) : un assistant IA, un service connecté, l'outil d'un conseiller. L'utilisateur se connecte à Fourmy, choisit la ferme, puis ce que l'application verra.

Dans les deux cas :

- l'accès n'ouvre que **les modules et les activités choisis**, jamais plus que les droits de la personne qui l'a créé ou autorisé, recalculés à chaque appel ;
- il ne modifie **rien directement** : avec « Lecture et propositions » sur les interventions, il **propose** des interventions, que le responsable de la ferme valide dans *À valider* (voir plus bas) ;
- il est **journalisé** (90 jours) et limité à 120 appels par minute et 10 000 par jour ;
- il se **révoque** dans *Ma ferme → Accès externes*, avec effet immédiat.

## Connecter un assistant IA (MCP)

Fourmy est un serveur MCP (*Model Context Protocol*, Streamable HTTP) à l'adresse **`https://<fourmy>/mcp`**, affichée dans *Ma ferme → Accès externes*.

1. Dans l'assistant (Claude, ChatGPT, Le Chat…), ajouter un connecteur MCP personnalisé avec cette adresse.
2. L'assistant découvre seul le serveur d'autorisation (`/.well-known/oauth-protected-resource/mcp`) et ouvre Fourmy : connexion, choix de la ferme, consentement.
3. Ses outils apparaissent ensuite, selon les modules ouverts.

| Outil | Module | Ce qu'il donne |
|---|---|---|
| `fermes` | — | Fermes accessibles et ce que chacune ouvre |
| `parcelles` | Parcellaire | Parcelles, surface, îlot PAC, activités ; recherche |
| `fiche_parcelle` | Parcellaire | Surface, îlot, productions par campagne, points d'eau |
| `interventions_periode` | Interventions | Interventions d'une période ; filtres parcelle, activité, type, statut |
| `detail_intervention` | Interventions | Dates, parcelles, intrants et doses, récoltes, matériels, cibles |
| `interventions_prevues` | Interventions | Interventions prévues à venir |
| `registre_phyto` | Phytosanitaire | Registre d'une campagne : produit, AMM, dose |
| `assolement` | Activités | Surface et parcelles de chaque activité pour une campagne |
| `activites` | Activités | Activités, culture, surface |
| `stock` | Stocks | Stock par article ; recherche par nom ou famille |
| `materiels` | Matériels | Matériels, compteur, entretiens en retard ou bientôt dus |
| `controles_certification` | Certifications | Contrôle HVE ou AB indicatif : verdict, points, écarts |
| `plantations` | Parcellaire | Plantations de vigne (CVI) : parcelle, cépage, surface, année, densité, produit et cru, jeune vigne ; totaux par cépage |
| `receptions` | Stocks | Registre de réception de vendange d'une campagne viticole : tickets, poids, volume, TAV probable, cuves |
| `chai` | Stocks | Contenants (cuves, fûts), capacité et volume du jour ; eau-de-vie en hl d'alcool pur par compte d'âge |
| `proposer_intervention` | Interventions (propositions) | Propose une intervention dictée : type, parcelles, date, produits et doses ; options (mode de taille…), yeux par pied ; ticket de vendange ; opération de chai ou chauffe (contenants et volumes) ; renvoie les contrôles |
| `etat_propositions` | Interventions | Propositions déposées et leur suite (en attente, acceptée, corrigée, refusée, expirée) |

- Les outils sont **en lecture**, sauf `proposer_intervention`, proposé seulement si l'accès ouvre « Lecture et propositions » sur les interventions. Un outil d'un module fermé n'est pas proposé.
- Réponses en français : un résumé, puis les données (surfaces en hectares, dates en heure de Paris, doses avec leur unité). Les listes vont par 50, avec un curseur pour la suite.
- Avec plusieurs fermes consenties, le paramètre `ferme` (nom ou identifiant) choisit la ferme ; avec une seule, il est inutile.
- Une intervention partagée avec des activités hors de l'accès est ramenée à sa part (surfaces et quantités) et signalée.
- Chaque appel d'outil est une ligne du journal, au nom de l'outil (canal `mcp`), et compte dans la limite de débit.
- Un script peut se connecter avec une clé d'API (`x-api-key` ou `Authorization: Bearer fmy_…`) au lieu d'OAuth.

## Clés d'API

*Ma ferme → Accès externes → Créer une clé* : un nom, une durée (1 mois, 3 mois, 1 an ou sans expiration) et les droits. La clé (`fmy_…`) n'est affichée qu'une fois.

```http
GET /api/v1/farms/{farmId}/interventions?campaign=2026
x-api-key: fmy_…
```

`Authorization: Bearer fmy_…` est accepté aussi. Une clé n'ouvre que sa ferme.

## Propositions à valider

Un accès qui ouvre **« Lecture et propositions »** sur le module Interventions (clé d'API, ou application qui demande la portée `fourmy:write` et à qui l'utilisateur l'ouvre au consentement) peut proposer des interventions. L'écriture n'existe que sur ce module ; ailleurs, elle est ramenée à la lecture.

1. **Dépôt** : `POST /api/v1/farms/{farmId}/proposals`, ou l'outil `proposer_intervention`. Le corps est celui d'une intervention (`payload`, même contrat que `POST /interventions`) et un `message` facultatif pour le responsable.
   - Les parcelles doivent être dans les activités de l'accès (sinon 422), et le contenu est vérifié comme à l'enregistrement (produit inconnu, unité… : 422).
   - Les contrôles sont faits tout de suite, **sans rien écrire** : phytosanitaire (autorisation, dose, ZNT, délais), nitrates, HVE, AB et cahier des charges de l'appellation (`checks.appellation`, avertissements seulement). Ils reviennent dans la réponse (`checks`), feux rouges compris.
   - Vigne et chai : une vendange porte son ticket (`reception`), une opération de chai ou une chauffe son bloc `cellar` (sans parcelle : les contenants deviennent les cibles). Les lots de vendange et les mouvements de chai naissent à l'acceptation. Les contenants sont hors du périmètre d'activités : un accès limité à certaines activités ne peut pas en désigner (422).
2. **Validation** : le logo de Fourmy, en haut à droite de l'écran, mène les responsables de la ferme à *À valider* ; un indicateur y donne le nombre de propositions en attente.
   - *Vérifier et enregistrer* ouvre le formulaire d'intervention prérempli, ticket de vendange, opération de chai et options compris. On corrige si besoin et on enregistre : l'intervention est écrite par le chemin habituel (contrôles refaits, registre, stocks), avec l'origine « Proposée par un assistant IA » ou « Proposée par l'API ».
   - *Refuser*, avec un motif facultatif que l'accès verra.
   - Seul un responsable (*owner*) accepte ou refuse.
3. **Suivi** : `GET /proposals` (ou l'outil `etat_propositions`) donne à l'accès ses propres propositions et leur état : en attente, acceptée (avec ou sans correction, et l'intervention créée), refusée (et le motif), expirée.
4. **Durée** : sans suite, une proposition expire après 90 jours ; refusée ou expirée, elle est effacée 90 jours plus tard. Les acceptées restent, liées à leur intervention.

À la création d'un accès en écriture (clé, ou application à qui l'on ouvre les propositions), les responsables de la ferme reçoivent un e-mail. Le journal de l'accès indique les propositions déposées par chaque appel.

## Documentation de l'API (OpenAPI)

- **`GET /api/v1/openapi.json`** : document OpenAPI 3.1, public, généré à partir de la liste des routes ouvertes (`apps/api/src/external/routes.ts`). Il décrit chaque route accessible avec une clé ou un jeton, et seulement celles-là : chemin, paramètres, schéma de réponse (et corps de `POST /proposals`), module (`x-fourmy-module`), niveau (`x-fourmy-level` : `read` ou `write`) et sécurité (`apiKey`, `oauth2`).
- **Page `/developpeurs`** : authentification (clé, OAuth, MCP), un premier appel `curl`, et la référence par module, avec un filtre. *Accès externes* y renvoie avec l'identifiant de la ferme (`?ferme=…`), qui remplit les exemples.
- **Schémas de réponse** (`packages/contracts/src/responses/`, un fichier par module) : tirés des types TypeScript des routes. Le test `apps/api/test/openapi.integration.test.ts` fait passer les réponses réelles d'une ferme importée (jeu Geofolia anonymisé) par leur schéma : une route qui change de forme fait échouer le test.
- **Ajouter une route ouverte** : une ligne dans `OPEN_ROUTES`, avec son schéma de réponse (export de `@fourmy/contracts/responses`) et ses paramètres de requête.

## Applications (OAuth 2.1)

Fourmy est un serveur d'autorisation OAuth 2.1 : code d'autorisation avec **PKCE obligatoire**, jetons d'accès d'une heure, jetons de rafraîchissement.

| Point | Adresse |
|---|---|
| Métadonnées du serveur | `/.well-known/oauth-authorization-server/api/auth` |
| Métadonnées de la ressource MCP | `/.well-known/oauth-protected-resource/mcp` |
| Enregistrement dynamique | `POST /api/auth/oauth2/register` |
| Autorisation | `/api/auth/oauth2/authorize` |
| Jeton | `POST /api/auth/oauth2/token` |

- **Scopes** : `fourmy:read` (lecture), `fourmy:write` (propositions d'intervention ; le serveur MCP la demande aussi, l'utilisateur choisit au consentement de l'ouvrir ou non), et `offline_access` pour le rafraîchissement. Le détail (ferme, modules, activités) ne passe pas par les scopes : l'utilisateur le choisit à l'écran de consentement.
- **Ressource** (RFC 8707) : l'application **doit** demander `resource=https://<fourmy>/api/v1` (API REST) ou `https://<fourmy>/mcp` (serveur MCP). Le jeton est alors un JWT lié à cette ressource ; sans ressource, le jeton n'est pas accepté.
- **Identification du client** : enregistrement dynamique, ou *Client ID Metadata Document* (l'identifiant est l'URL HTTPS d'un document qui décrit l'application, profil MCP 2026-07-28).
- **Une ferme par consentement.** Pour une autre ferme, l'application relance une autorisation et l'utilisateur choisit l'autre ferme ; le même jeton sert ensuite pour toutes les fermes consenties.

```http
GET /api/v1/farms/{farmId}/activities
Authorization: Bearer eyJ…
```

Le jeton porte la ferme choisie dans la revendication `fourmy_farm`.

### Écran de consentement

1. Connexion à Fourmy si besoin.
2. **Ferme** : celle que l'application pourra consulter (choisie d'office s'il n'y en a qu'une).
3. **Consentement** : l'application, la ferme, les modules et les activités ouverts, puis *Autoriser* ou *Refuser*. Si l'application a demandé `fourmy:write`, le module Interventions propose aussi « Lecture et propositions » ; la lecture reste le choix par défaut.

À la première connexion d'une application à une ferme, ses responsables reçoivent un e-mail. L'application apparaît dans *Accès externes* avec la mention « Application » ; la retirer efface son consentement et ses jetons.

### Applications déclarées d'avance

Les services maison (Aiffel, offre commune) sont déclarés par l'hébergeur, dans la variable `FOURMY_OAUTH_CLIENTS` de l'API :

```json
[{ "clientId": "aiffel", "name": "Aiffel", "redirectUris": ["https://aiffel.example/oauth/callback"], "clientSecret": "…32 caractères au moins…" }]
```

Avec `"write": true`, l'application peut demander `fourmy:write` (propositions). Sans `clientSecret`, l'application est un client public (PKCE seul). Elles passent par le même écran de consentement que les autres.

## À venir

- **Outil MCP des marges** ([#178](https://github.com/ekylibre/fourmy/issues/178)) : les marges par activité, calculées aujourd'hui dans l'application web, demandent un calcul côté serveur avant d'être ouvertes à l'API et aux assistants.
- **Page « Mes accès »** ([#179](https://github.com/ekylibre/fourmy/issues/179)) : dans *Mon compte*, les clés et applications de toutes mes fermes ; un membre en lecture seule pourra y créer une clé en lecture.
