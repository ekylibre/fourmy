# Déploiement

Fourmy se déploie avec `docker/compose.deploy.yml` sur n'importe quel hôte
Docker. Environnements prévus :

| Environnement | Où | Domaine |
|---|---|---|
| Dev / tests pilotes | Dokploy `seconde-nature.cloud`, serveur **KMV 8 – Hostinger**, projet « Fourmy », environnement « dev » | `dev.fourmy.org` |
| Production | Dokploy de l'infrastructure **Eyona** | à définir |
| Démo publique | Dokploy d'**Eyona**, projet `demo-fourmy` (stack `docker/compose.demo.stack.yml`) | `demo.fourmy.org` |

La configuration ne dépend pas du serveur : tout passe par des variables
d'environnement. Rejouer le même compose ailleurs suffit.

Le dépôt `ekylibre/fourmy` est **public** depuis novembre 2026 (la page
Installer de fourmy.org donne son `git clone`). Dokploy y accède par
l'application GitHub « Dokploy-ekylibre-org » et redéploie à chaque push sur
`main`.

## Services

| Service | Image | Rôle |
|---|---|---|
| `db` | `timescale/timescaledb-ha:pg17` | PostgreSQL + PostGIS + TimescaleDB, volume `fourmy_pgdata` |
| `api` | `Dockerfile`, cible `api` | API Hono ; applique les migrations au démarrage ; relaie les tuiles IGN (fonds de carte, relief et bâtiments de la 3D) et les garde dans le volume `fourmy_ign_cache` ; sert les fichiers reçus d'agrirouter (volume `fourmy_agrirouter_files`) |
| `worker` | même image, `node apps/api/dist/worker.js` | synchronise les intégrations des fermes (Traccar : chaque minute ; stations Weenat et Sencrop : chaque heure), les parcours GPS (toutes les 5 minutes), le référentiel phyto Lexicon (chaque jour), l'eau autour des fermes (BD TOPO, tous les 30 jours), l'IFT et la météo des interventions réalisées, les heures estimées des matériels depuis Traccar (toutes les 15 minutes) les alertes d'entretien par e-mail (au plus une fois par heure), le préchargement des tuiles IGN autour des fermes (volume `fourmy_ign_cache`, partagé avec `api`) et le quota de ce cache (chaque jour) ; écoute en permanence les événements agrirouter (un seul worker à la fois, verrou en base), range les fichiers reçus dans le volume `fourmy_agrirouter_files` et les confirme à agrirouter |
| `web` | `Dockerfile`, cible `web` (nginx) | application React + relais `/api` → `api` ; service worker `/sw.js` (copie hors ligne des fermes), servi sans cache ; relais `/version.json` → `site` (version affichée en pied de menu) |
| `osrm` | `osrm/osrm-backend:v5.25.0` | routage tracteur auto-hébergé : trajets siège ↔ parcelles des chantiers (temps de travaux de l'assolement) et recalage du rejeu 3D. Graphe dans le volume `fourmy_osrm`, préparé à la main (« OSRM » ci-dessous) ; sans graphe, le service attend et l'API estime les trajets à vol d'oiseau |
| `site` | `ghcr.io/ekylibre/fourmy-site:main`, construite par la CI depuis `docker/site.Dockerfile` (nginx) | site public fourmy.org ; relaie seulement `/api/public/` (formulaire de contact) ; `www` → apex |

Sont exposés **`web`** (dev.fourmy.org, l'application) et **`site`**
(fourmy.org et www.fourmy.org) — domaines et HTTPS par Dokploy/Traefik. Le web et
l'API partagent la même origine : cookies de session sans CORS.

## Variables (Dokploy → Environment)

| Variable | Obligatoire | Contenu |
|---|---|---|
| `PUBLIC_URL` | oui | `https://dev.fourmy.org` — URL publique (sessions, origine web de confiance) |
| `POSTGRES_PASSWORD` | oui | mot de passe de la base (`openssl rand -hex 24`) |
| `BETTER_AUTH_SECRET` | oui | signe les sessions (`openssl rand -base64 48`) ; le changer déconnecte tout le monde |
| `FOURMY_SECRETS_KEY` | oui | chiffre les secrets d'intégration (`openssl rand -base64 32`) ; **la perdre rend les jetons illisibles** (à ressaisir) — la sauvegarder hors du serveur |
| `FOURMY_MOBILE_ORIGINS` | non | `zeromobile://` par défaut (application mobile) |
| `FOURMY_SMTP_HOST`, `_PORT`, `_USER`, `_PASSWORD`, `_FROM` | non | envoi du formulaire de contact de fourmy.org vers `FOURMY_CONTACT_TO` (contact@fourmy.org), et des alertes d'entretien aux membres choisis (page Entretien) ; sans eux, le formulaire répond « indisponible » et les alertes attendent (rien n'est marqué envoyé) |
| `FOURMY_OAUTH_CLIENTS` | non | applications OAuth déclarées d'avance (Aiffel, services maison), en JSON : `[{"clientId","name","redirectUris","clientSecret"?,"uri"?,"write"?}]` ; enregistrées au démarrage de l'API, elles passent par le même consentement que les autres ([accès externes](acces-externes.md)) |
| `SITE_IMAGE` | non | image du site, `ghcr.io/ekylibre/fourmy-site:main` par défaut (prod : une étiquette `sha-…` précise) |
| `FOURMY_LEXICON_PACKAGES_URL` | non | serveur des paquets Lexicon (référentiel phyto, taxonomie, productions de référence et images des activités), `https://lexicon-packages.osfarm.org` par défaut ; `off` pour ne pas synchroniser (`docs/phyto.md`) |
| `FOURMY_LEXICON_API_KEY` | non | clé d'adhérent OSFarm (`lex_…`, portée `bundle:fourmy`) : le worker synchronise alors le bundle `https://lexicon.osfarm.org/bundles/fourmy`, qui ajoute le dictionnaire AgroEDI (libellés et cultures des imports DAPLOS et Geofolia, [`imports.md`](imports.md)) ; sans elle, dépôt public, imports moins précis. Le bundle pourra aussi porter les prix des intrants (engrais, phyto, semences), proposés dans le module Économique ([`economie.md`](economie.md)). Une clé par instance |
| `FOURMY_AGRIFOOD_URL` | non | API agrifood de la Commission européenne (prix de marché des céréales, relevés français) : le worker l'interroge une fois par semaine, réessaie le lendemain d'un échec et garde les prix en cache (`market_prices`, état dans `market_price_fetches`). Par défaut `https://api.tech.ec.europa.eu/agrifood` ; `off` pour ne pas l'appeler. Sans réponse, les prix européens de Lexicon servent de repli |
| — | — | Météo : Open-Meteo sans clé par défaut ; les clés OpenWeather et meteoblue se saisissent par ferme dans **Intégrations** (`docs/meteo.md`), pas en variable du serveur |
| `FOURMY_IFT_API_URL` | **en production** | API IFT du ministère (ouverte, sans compte). Par défaut la **préproduction** `https://ecoagri-pprd.api.agriculture.gouv.fr/ift/v5/api` (local, dev.fourmy.org) ; la production règle `https://ecoagri.api.agriculture.gouv.fr/ift/v5/api` |
| `AGRIROUTER_CLIENT_ID`, `AGRIROUTER_CLIENT_SECRET`, `AGRIROUTER_APPLICATION_ID`, `AGRIROUTER_SOFTWARE_VERSION_ID` | non | application Fourmy enregistrée chez agrirouter (cartes de modulation vers les machines, [`modulation.md`](modulation.md)) ; sans elles, la connexion agrirouter est désactivée. `AGRIROUTER_REDIRECT_URI` vaut `${PUBLIC_URL}/agrirouter/callback` par défaut et doit être déclarée telle quelle dans le client OAuth ; `AGRIROUTER_ENVIRONMENT` : `production` (défaut) ou `qa` |
| `FOURMY_OSRM_URL` | non | service OSRM (profil tracteur), `http://osrm:5000` par défaut, le service `osrm` du compose ([`routage-osrm.md`](routage-osrm.md)) ; s'il ne répond pas, la trace du rejeu reste brute et les trajets des chantiers sont estimés |
| `SIRENE_API_KEY` | non | clé de l'API Sirene de l'INSEE (portail-api.insee.fr) : autocomplétion du SIRET et de la raison sociale dans l'assistant ; sans elle, saisie manuelle |
| `EKYLIBRE_SOURCES_URL` | non | serveur des bases Ekylibre restaurées pour les imports depuis l'interface |
| `FOURMY_IGN_CACHE_MAX_GB` | non | quota du cache des tuiles IGN, 20 Go par défaut (worker) ; au-delà, les tuiles les moins lues hors des zones des fermes sont supprimées d'abord |
| `FOURMY_IGN_PRELOAD_CONCURRENCY` | non | requêtes simultanées vers l'IGN pendant un préchargement, 8 par défaut (worker) |
| `APP_ENVIRONMENT` | plateforme Ekylibre | `staging` (recette) ou `production`, sur l'hébergement d'Ekylibre seulement ; absente : installation libre, rien ne change. `staging` affiche le bandeau « Recette » et exige un `FOURMY_SMTP_FROM` en `@ekylibre-dev.com` ; `production` refuse cette adresse. Toute autre valeur, ou un expéditeur incohérent, **arrête l'API et le worker** au démarrage (`apps/api/src/environment.ts`) |
| `FOURMY_SOURCE_URL` | toute installation | adresse du code source proposée dans le menu du compte (« Code source », article 13 de l'AGPL) ; défaut : `https://github.com/ekylibre/fourmy`. **Si vous hébergez une version modifiée, indiquez votre propre dépôt.** Avec `FOURMY_COMMIT` (commit déployé) et une adresse GitHub, GitLab ou Codeberg, le lien vise ce commit |
| `ZAMMAD_HELP_URL` | non | recette seulement : lien d'aide vers le support de la recette (Zammad), une adresse `https:` ou `mailto:`, affiché à côté du bandeau « Recette » et sur la page de connexion ; une autre forme est ignorée |
| `BILLING_SUPPORT_URL`, `BILLING_SUPPORT_API_KEY` | non | recette seulement : adresse interne de billing et clé `X-Billing-Support-Key`. Les deux présentes, le bouton « Aide de la recette » ouvre un formulaire (objet, message) et billing crée le ticket Zammad au nom de l'utilisateur connecté par son compte Ekylibre (`apps/api/src/support.ts`) ; `ZAMMAD_HELP_URL` reste le repli si le support ne répond pas |
| `FOURMY_OIDC_ISSUER` | plateforme Ekylibre | realm Keycloak de la plateforme : `https://id.ekylibre.farm/realms/ekylibre-dev` en recette, `…/ekylibre-farm` en production (un autre realm que celui d'`APP_ENVIRONMENT` arrête l'API). Ouvre le provisioning par billing ([provisioning.md](provisioning.md)) ; absente : fermé |
| `FOURMY_OIDC_CLIENT_SECRET` | plateforme Ekylibre | secret du client Keycloak `fourmy` (`FOURMY_OIDC_CLIENT_ID`, défaut `fourmy`) : ouvre la connexion par le compte Ekylibre, réservée au groupe `app:fourmy` ; absent : comptes locaux seulement |
| `FOURMY_EXPORTS_DIR` | plateforme Ekylibre | dossier des exports de ferme `fourmy-farm/1` (provisioning et nocturnes), gardés 7 jours ; la pile monte le volume `fourmy_exports` sur `/var/lib/fourmy/store` et pose `/var/lib/fourmy/store/exports` (lu par ek-sonde) ; défaut : dossier temporaire |

Aucun secret dans le dépôt : ils sont générés directement dans Dokploy.

## Premier démarrage

1. Créer le projet et un service **Compose** pointant sur le dépôt
   (`docker/compose.deploy.yml`), branche `main`.
2. Renseigner les variables ci-dessus, déployer.
3. Domaine sur le service `web`, port 80, HTTPS (Let's Encrypt). L'enregistrement
   DNS du domaine pointe vers le serveur.
4. Créer les comptes (mot de passe sur l'entrée standard, jamais en argument) :
   `printf '%s' "$MOT_DE_PASSE" | docker compose exec -T api node apps/api/dist/cli/create-user.js --email … --name …`
5. Rattacher chaque compte à sa ferme : « Ma ferme », onglet **Équipe**
   (responsable), ou au premier démarrage par l'administrateur en base.

## Embarquer un nouvel agriculteur

Un agriculteur qui n'a pas encore de ferme dans Fourmy la crée lui-même avec
l'**assistant de premier démarrage** (`/onboarding`) : sa ferme (pré-remplie
depuis un export), ses fichiers (dossier PAC TelePAC, Geofolia, DAPLOS), un
aperçu, les rapprochements, le paramétrage, l'import, puis le tableau de bord.

1. Créer son compte avec le droit de créer une ferme :
   `printf '%s' "$MOT_DE_PASSE" | docker compose exec -T api node apps/api/dist/cli/create-user.js --email … --name … --onboarding`
   (`users.farm_creation_quota` = 1 ; consommé à la création de la ferme).
2. Lui transmettre l'adresse de Fourmy, son e-mail et son mot de passe. À sa
   première connexion, il arrive dans l'assistant ; s'il ferme la page, il le
   reprend à la même étape.
3. Ses fichiers restent 30 jours sur le serveur, puis sont purgés ; chaque
   import s'annule depuis la page **Imports** de sa ferme.

Un compte sans ce droit et sans ferme voit « Vous n'êtes membre d'aucune
ferme » et l'invitation à contacter l'administrateur.

Un agriculteur qui vient d'Ekylibre dépose sa **sauvegarde de tenant** (zip,
2 Go au plus) dans l'assistant : l'API la reçoit sur le volume
`fourmy_ekylibre_uploads` (partagé avec le worker), le worker la restaure
dans une base jetable sur `EKYLIBRE_SOURCES_URL` (rôle capable de créer une
base et PostGIS : celui de Postgres dans le compose), puis la migre. Prévoir
sur le serveur de base de quoi accueillir la sauvegarde restaurée le temps
de l'import (de l'ordre de deux fois la taille du dump), et sur le volume la
taille du zip. Le relais nginx de l'application accepte 2 Go sur cette seule
route.

## Fermes

Les fermes viennent des exports Ekylibre (lecture seule, jamais l'instance de
production) via `packages/migrator-ekylibre`. Les accès aux services externes
(Traccar…) ne sont **pas** des variables du serveur : chaque ferme les saisit
dans **Intégrations** (responsable). Ils y sont chiffrés avec
`FOURMY_SECRETS_KEY`, testés avant d'être enregistrés et jamais réaffichés.

### Copier une ferme d'une base à une autre

Pour faire tester sur dev.fourmy.org une ferme préparée sur un poste,
`docker/exporter-ferme.sh` l'exporte en un fichier SQL. Les deux bases doivent
avoir les mêmes migrations, et le fichier vérifie ce point lui-même. Les
référentiels (Lexicon, E-Phy, BBCH, taxonomie) ne sont pas copiés : chaque
instance les a déjà.

```sh
docker/exporter-ferme.sh <farm_id> postgres://…/fourmy > ferme.sql
ssh <serveur> 'docker exec -i <conteneur db> sh -c "psql -X -v ON_ERROR_STOP=1 -U \$POSTGRES_USER -d \$POSTGRES_DB"' < ferme.sql
```

Le chargement se fait en une seule transaction : une ferme déjà présente ou
des migrations différentes n'écrivent rien. Ne sont pas copiés :
- les comptes et les adhésions : créer le compte du responsable (§ Premier
  démarrage), le rattacher, puis inviter les autres depuis « Ma ferme » →
  Équipe ;
- les intégrations, dont les accès sont chiffrés avec la clé de la source :
  les ressaisir dans « Intégrations » ;
- le journal d'audit, les événements sortants et les files agrirouter ;
- les fichiers déposés pour un import ([`imports.md`](imports.md)) : les
  imports et leur provenance sont copiés, pour qu'un fichier réimporté sur la
  cible ne crée pas de doublons, mais sans le fichier lui-même.

Le fichier contient des données personnelles. Il ne se commite pas, et il
faut le supprimer après le chargement.

## Vérification

Essai complet de `compose.deploy.yml` en local, en mode production
(2026-11-07) : migrations au démarrage, santé de l'API, application servie
par nginx, connexion à travers le relais (cookie `HttpOnly`), origine
étrangère refusée, inscription fermée, adresse Traccar non HTTPS refusée,
worker actif.

## Site public : version et nouveautés

La version et les nouveautés publiques sont calculées depuis l'historique Git
(`packages/release`). Dokploy clone le dépôt **sans historique** (vérifié au
premier déploiement, 2026-11-07) : l'image du site est donc construite par la
CI (job `site-image` de `.github/workflows/ci.yml`, sur `main`, après des tests
verts), publiée sur `ghcr.io/ekylibre/fourmy-site` (`main` et `sha-…`),
puis tirée par Dokploy (`pull_policy: always`).

- Le paquet GHCR est **public** : il ne contient que le site statique et sa
  configuration nginx, déjà publics. Aucun identifiant côté Dokploy.
- Après publication, la CI relance Dokploy via le secret GitHub
  `DOKPLOY_DEPLOY_WEBHOOK` (webhook du service Compose). Sans ce secret, le
  déploiement est à relancer à la main.
- **Version dans l'application** : l'image `web` est construite par Dokploy,
  sans historique. Elle lit donc la version sur le site : son nginx relaie
  `/version.json` vers le service `site` du même compose (nom résolu à la
  demande, par le DNS de Docker). Sans le site, nginx démarre quand même et
  l'application affiche « Version de développement ». Contrôle :
  `https://dev.fourmy.org/version.json` doit donner le même numéro que
  `https://fourmy.org/version.json` (0.113.0 vérifié le 2026-11-13).
- Les adresses intégrées au site viennent des variables GitHub
  `FOURMY_PUBLIC_APP_URL` et `FOURMY_PUBLIC_SITE_URL` (dev.fourmy.org et
  fourmy.org par défaut). La prod (Eyona) aura sa propre image ou ses propres
  variables.
- Un historique superficiel fait échouer la construction avec un message
  explicite : rien de faux n'est publié.

### Site sur Eyona (migration de décembre 2026)

fourmy.org rejoint la plateforme Eyona, dans le projet Dokploy `demo-fourmy`, à côté de la démo.

- **Pile** : le compose `fourmy-site`, en mode Stack, déploie `docker/compose.site.stack.yml`. Il ne contient qu'un
  service, `site` (`ghcr.io/ekylibre/fourmy-site:main`). Les domaines `fourmy.org` et `www.fourmy.org` pointent vers
  lui, sur le port 80.
- **Mise à jour** : après la bascule, le secret `DOKPLOY_DEPLOY_WEBHOOK` reçoit l'URL de déploiement de ce compose
  (`https://deploy.ekylibre.farm/api/deploy/compose/<jeton>`). La CI relance alors Eyona, et non plus Hostinger.
- **Formulaire de contact** : le nginx relaie `POST /api/public/contact` vers `${CONTACT_URL}`, avec l'en-tête
  `X-Contact-Site: fourmy`. C'est un gabarit, remplacé au démarrage de nginx.
  - Sur Eyona, `CONTACT_URL=http://site-contact:5000/api/contact` : c'est le service commun
    (`ekylibre-supervision/site-contact`). Il envoie par le relais SMTP d'Eyona vers `contact-fourmy@ekylibre.com`,
    et Zammad en fait un ticket du groupe Contact, étiqueté `fourmy`.
  - Par défaut, `CONTACT_URL` vaut `http://api:3000/api/public/contact`, l'API Fourmy du même compose. C'est le cas
    de dev.fourmy.org et de l'auto-hébergement ; l'API envoie alors par `FOURMY_SMTP_*`.
- **Preuve anti-robot** : à l'envoi, la page demande un défi à `/api/public/contact/defi` et joint la solution (`src/lib/preuve.ts`, ALTCHA). Le formulaire demande donc JavaScript. `site-contact` l'exige pour les sites listés dans sa variable `CONTACT_ALTCHA_SITES`.
- **Bouton « Essayer la démo »** : il remplace « Se connecter » et mène à la page `/demo/`, qui ouvre
  `PUBLIC_DEMO_URL` (argument de construction de `docker/site.Dockerfile`, par défaut `https://demo.fourmy.org`).
  `PUBLIC_APP_URL` sert encore aux pages Installer et agrirouter.

## OSRM

Le graphe routier se prépare une fois sur le serveur, hors de Dokploy (2 Go
de RAM environ au pic, quelques minutes), dans le volume Docker `fourmy_osrm`
que lit le service `osrm`. Depuis une copie du dépôt sur le serveur (celle de
Dokploy, ou un `git clone`) :

```sh
docker/osrm/prepare.sh europe/france/aquitaine europe/france/pays-de-la-loire
docker restart $(docker ps -q --filter label=com.docker.compose.service=osrm)
```

Les régions couvrent les fermes servies (ici les deux fermes de test) ; en
ajouter une se fait en relançant `prepare.sh` avec la liste complète. Relancer
le script met aussi la carte à jour. Vérification : le journal du service
commence par `OSRM : graphe aquitaine pays-de-la-loire` ; sinon il affiche
`pas de graphe` et attend. Le volume n'a pas besoin de sauvegarde.

## Plateforme Ekylibre (Eyona) : recette et production

L'hébergement d'Ekylibre sur Eyona utilise `docker/compose.stack.yml` (Dokploy, type *Compose*,
mode *Stack*), le même fichier pour la recette (`fourmy.ekylibre-dev.com`) et la production :

- **images** déjà construites, `FOURMY_API_IMAGE` et `FOURMY_WEB_IMAGE` (applications Dokploy
  `fourmy-api-image` et `fourmy-web-image`, cibles `api` et `web`), étiquetées par version ;
- **tout sur un nœud** (`STAGING_NODE`, défaut `ek-node01`) sauf `fourmy-web`, seul service sur
  `dokploy-network` ; domaine déclaré dans Dokploy vers `fourmy-web`, port 80 ;
- **variables obligatoires** : `APP_ENVIRONMENT`, `PUBLIC_URL`, `POSTGRES_PASSWORD`,
  `BETTER_AUTH_SECRET`, `FOURMY_SECRETS_KEY`, `FOURMY_SMTP_FROM` ; secrets dans Infisical
  (`/fourmy`) ;
- **Keycloak** : `FOURMY_OIDC_ISSUER` (realm de l'environnement) ouvre le provisioning par
  billing ; `FOURMY_OIDC_CLIENT_SECRET` (secret du client `fourmy`, Infisical `/fourmy`) ouvre
  la connexion par le compte Ekylibre ;
- **e-mails** par le relais d'Eyona (`smtp-out05.eyona.com`, port 25, sans authentification) ;
- **OSRM** : volume `OSRM_VOLUME` (défaut `fourmy_osrm`) à remplir sur le nœud avec
  `docker/osrm/prepare.sh` ; vide, le service attend ;
- **sauvegarde** : la base est prise chaque nuit par `ek-backup` (pg_dumpall).

## Démo publique (demo.fourmy.org)

Ferme fictive **GAEC JOULIN**, chargée depuis une version de
[`ekylibre/demo-data`](https://github.com/ekylibre/demo-data) (licence
CC-BY-SA) et remise à zéro chaque nuit. Elle sert aussi de source à Duke,
l'assistant de demo.aiffel.org, par le MCP (`/mcp`) et la clé d'API du compte
`duke@demo.ekylibre.org`. Stack à part : `docker/compose.demo.stack.yml` sur Eyona
(`docker/compose.demo.yml` pour l'essai local ; `db` en version épinglée, `api`, `worker`, `web` ; ni site, ni OSRM, ni SMTP, ni
agrirouter). Inscription fermée ; les comptes viennent du jeu de données.
Volumes : base, cache IGN, et cache des archives de demo-data (une par
étiquette, `/var/cache/fourmy/demo-data`) pour recharger si GitHub ne répond pas.

### Variables

| Variable | Origine |
|---|---|
| `POSTGRES_PASSWORD`, `BETTER_AUTH_SECRET`, `FOURMY_SECRETS_KEY` | à générer (§ Variables) ; Infisical `/demo-fourmy` |
| `FOURMY_DEMO_ADMIN_TOKEN` | Infisical `/demo-fourmy` (32 caractères au moins, sinon les routes d'administration répondent 404) ; partagé avec l'orchestration nocturne de demo-data |
| `FOURMY_DEMO_API_KEY` | Infisical `/demo-shared` : clé `fmy_…` de Duke, la même que celle de demo.aiffel.org ; posée sur `duke@` à chaque chargement |
| `FOURMY_DEMO_ALTCHA_SECRET` | Infisical `/demo-fourmy:ALTCHA_SECRET` (32 caractères au moins) : signe les défis ALTCHA de la page de connexion ; requis par la stack |
| `FOURMY_DEMO_ALTCHA_COST` | facultatif, `1000` (coût PBKDF2 du défi, § ALTCHA) |
| `FOURMY_TRUSTED_PROXIES` | facultatif, `10.0.0.0/8` dans la stack : mandataires (Traefik, nginx) retirés de `X-Forwarded-For` pour la limite de connexions par IP |
| `PUBLIC_URL` | facultatif, `https://demo.fourmy.org` par défaut |
| `FOURMY_LEXICON_API_KEY` | facultatif (référentiel AgroEDI) |
| `FOURMY_DEMO_REPO` | facultatif, `ekylibre/demo-data` par défaut |

### Mise en service

1. Projet Dokploy `demo-fourmy` sur Eyona, comme ekylibre-billing (règle
   « registry obligatoire » de la plateforme) :
   - applications `fourmy-demo-api-image` et `fourmy-demo-web-image` : dépôt
     `ekylibre/fourmy`, branche `main`, build Dockerfile `Dockerfile`, étape
     `api` ou `web`, registry `ekylibre_farm`, 0 réplica (elles construisent et
     poussent l'image) ;
   - compose `fourmy-demo`, mode **Stack**, chemin `docker/compose.demo.stack.yml`,
     avec `FOURMY_DEMO_API_IMAGE` et `FOURMY_DEMO_WEB_IMAGE` (images poussées) et
     `DEMO_NODE` (défaut `ek-node02`, le node qui garde la base).
2. DNS chez Gandi : `demo.fourmy.org` vers l'IP d'Eyona. Domaine sur le
   service `fourmy-demo-web`, port 80, HTTPS (Let's Encrypt).
3. Variables ci-dessus, déployer les deux images puis la stack ; l'API applique
   les migrations au démarrage (Swarm la relance tant que la base ne répond pas).
4. Charger la ferme, dans le conteneur `api` :
   `node apps/api/dist/cli/demo-load.js` (dernière version publiée ; `--ref
   2026.12.0` pour une étiquette). Ou depuis l'extérieur :
   ```sh
   curl -fsS -X POST -H "Authorization: Bearer $FOURMY_DEMO_ADMIN_TOKEN" https://demo.fourmy.org/api/v1/admin/demo/reload
   curl -fsS -H "Authorization: Bearer $FOURMY_DEMO_ADMIN_TOKEN" https://demo.fourmy.org/api/v1/admin/demo/status
   ```
5. Alias `demo.fourmy.org` sur `lan-relay` (réseau `dokploy-network`), pour
   que demo.aiffel.org joigne le MCP sans sortir du serveur.

### ALTCHA (connexion de la démo)

Les identifiants de la démo sont publics : la connexion par formulaire exige une
preuve de travail [ALTCHA](https://altcha.org) (bibliothèques MIT `altcha` et
`altcha-lib`, aucun service tiers). À l'ouverture de `/login`, la page charge le
widget (invisible), demande un défi à `GET /api/v1/demo/altcha` et le résout en
arrière-plan ; la charge utile part dans l'en-tête `x-altcha` de
`POST /api/auth/sign-in/email`, vérifiée avant better-auth (`apps/api/src/demo/altcha.ts`) :
signature HMAC, expiration (20 min), solution, puis usage unique (registre en
mémoire de l'API, valable avec une seule réplique). Refus : 403
`application/problem+json`, `code: "demo_altcha"`.

- Défi : PBKDF2/SHA-256, coût `FOURMY_DEMO_ALTCHA_COST` (1 000), compteur aléatoire
  1 000–2 000 ; ≈ 0,15 s sur un poste, ≈ 1 s attendue sur un téléphone modeste
  (mesures du 04/12/2026).
- Actif seulement avec `FOURMY_DEMO=1` et le secret ; `/api/v1/demo` l'annonce
  (`altcha: true`) à la page. Hors démo : route du défi en 404, aucune vérification.
- Non concernés : clés d'API (Duke, MCP), jetons d'administration de la démo.
  Une application mobile pointée sur la démo serait refusée (elle n'a pas le widget).

### Vérification

- `curl -I https://demo.fourmy.org` : 200 ; `curl https://demo.fourmy.org/api/v1/demo` :
  version chargée, jour, licence (404 tant que rien n'est chargé).
- ALTCHA : `curl https://demo.fourmy.org/api/v1/demo/altcha` rend un défi ;
  `curl -X POST https://demo.fourmy.org/api/auth/sign-in/email -H 'content-type: application/json'
  -d '{"email":"demo@ekylibre.org","password":"…"}'` sans `x-altcha` : 403 `demo_altcha`.
- Connexion avec `demo@ekylibre.org` (mot de passe du jeu de données, rappelé sur
  la page de connexion, bouton « Remplir les identifiants ») : badge
  « Démo », assolement de la campagne, itinéraires, rejeu d'un trajet (US-2).
- MCP avec la clé de Duke :
  ```sh
  curl -sS -H "x-api-key: $FOURMY_DEMO_API_KEY" -H 'content-type: application/json' \
    -H 'accept: application/json, text/event-stream' https://demo.fourmy.org/mcp \
    -d '{"jsonrpc":"2.0","id":1,"method":"tools/call","params":{"name":"parcelles","arguments":{}}}'
  ```

Essai local de la stack (2026-12-03, secrets factices) : migrations, chargement
depuis un clone de demo-data (167 interventions, 62 964 positions), `/api/v1/demo`,
routes d'administration (401 sans jeton), 14 outils MCP avec la clé de Duke
(401 sans clé), worker sans erreur.

**Sauvegarde** : aucune. La base est rechargée chaque nuit et l'image
TimescaleDB est hors du filtre d'`ek-backup` (`postgres:16/17`) : pas de
label `ek-backup.skip` à poser.

## Sauvegardes (à mettre en place)

Le volume `fourmy_ign_cache` n'a pas besoin de sauvegarde : il se reremplit
depuis l'IGN (un préchargement relancé retélécharge les fichiers absents).
Après sa perte, vider `ign_tiles` (`TRUNCATE ign_tiles`) pour que l'état
« en cache » affiché aux fermes redevienne juste.

Le volume `fourmy_agrirouter_files` **doit être sauvegardé** avec la base :
un fichier reçu est confirmé à agrirouter, qui ne le renvoie plus.

Base : sauvegarde Dokploy du volume `fourmy_pgdata` ou `pg_dump` planifié
vers un stockage externe. Garder `FOURMY_SECRETS_KEY` et `BETTER_AUTH_SECRET`
avec les sauvegardes (coffre), sinon une restauration perd les intégrations.
