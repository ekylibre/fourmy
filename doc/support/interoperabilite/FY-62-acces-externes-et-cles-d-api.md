---
id: FY-62
titre: "Accès externes et clés d'API"
produit: fourmy
mots_cles: [API, clé d'API, accès externes, x-api-key, développeur, script, export comptable, OAuth, application, révoquer, journal des appels, openapi]
statut: brouillon
verifie_le: 2026-12-11
ecrans: [/f/:ferme/farm, /developpeurs]
roles: [owner]
---

## Résumé

Un logiciel, un script ou un assistant IA lit les données de la ferme par l'API de Fourmy, avec un accès donné par le responsable de la ferme. **Ma ferme › Accès externes** crée les **clés d'API**, liste les applications et assistants autorisés, et tient le **Journal des appels** (90 jours). Un accès se révoque à tout moment. La page **Développeurs** (`/developpeurs`) documente l'API.

## Créer une clé d'API

1. **Ma ferme › Accès externes** › **Créer une clé**.
2. **Nom** (pour la reconnaître : logiciel, personne, usage ; par exemple « Export comptable ») et **Durée de validité** (ou **Sans expiration**).
3. **Copiez la clé maintenant** : elle ne sera plus jamais affichée. Elle commence par `fmy_` et se transmet dans l'en-tête `x-api-key`.

## Applications et assistants

Une application (OAuth) ou un assistant IA (voir FY-63) demande lui-même l'autorisation : vous choisissez la ferme et validez **Autoriser**. Vos propres droits sur la ferme plafonnent ce que vous ouvrez. L'accès apparaît ensuite dans la liste.

## Révoquer

**Révoquer la clé** ou **Retirer l'accès de l'application** : l'accès est refusé dès maintenant.

## À savoir

- Un accès externe consulte ; il ne crée rien directement. Ce qu'il propose passe par les **Propositions à valider** (voir FY-26).
- Le **Journal des appels** montre date, appel, réponse et durée de chaque requête.
- Chaque chemin de l'API commence par l'identifiant de la ferme, affiché dans **Développeurs**.

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| Clé perdue | Elle ne se réaffiche pas : révoquez-la et créez-en une nouvelle. |
| **Expirée** | Créez une nouvelle clé. |
| « Cette demande d'autorisation est invalide ou a expiré. Recommencez depuis l'application. » | Relancez la connexion depuis l'application. |
| « Vous n'êtes membre d'aucune ferme : rien à ouvrir à cette application. » | Connectez-vous avec un compte membre d'une ferme (voir FY-04). |
