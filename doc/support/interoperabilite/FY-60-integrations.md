---
id: FY-60
titre: "Intégrations"
produit: fourmy
mots_cles: [intégration, intégrations, connecter un service, météo, meteoblue, OpenWeather, Open-Meteo, station météo, Sencrop, Weenat, Traccar, GPS, Copernicus, Sentinel-2, télédétection, synchronisation]
statut: brouillon
verifie_le: 2026-12-11
ecrans: [/f/:ferme/integrations]
roles: [owner]
---

## Résumé

**Interopérabilité › Intégrations** relie la ferme à des services externes : météo (meteoblue, OpenWeather, Open-Meteo), stations météo (Sencrop, Weenat), traceurs GPS des matériels (Traccar), images satellite (Copernicus, pour Sentinel-2) et échanges avec les machines (agrirouter, voir FY-61). Les accès (jetons, mots de passe) sont chiffrés et ne sont jamais réaffichés. Seul le responsable de la ferme configure les intégrations.

## Configurer un service

1. **Interopérabilité › Intégrations**.
2. Sur le service : **Configurer**.
3. Saisissez les champs demandés (adresse du serveur, identifiant, clé…).
4. **Tester et activer** : Fourmy vérifie la connexion avant d'enregistrer (« Intégration enregistrée (connexion vérifiée). »).

**Synchroniser maintenant** force une mise à jour ; **Synchronisation automatique** la planifie. **Retirer** supprime l'intégration.

## Les services

| Service | Sert à |
|---|---|
| Open-Meteo — météo | Actif par défaut, gratuit et sans clé : prévisions et historique depuis 1940, quand ni meteoblue ni OpenWeather ne sont actifs. |
| meteoblue, OpenWeather | Météo des interventions et conditions de pulvérisation (voir FY-17). |
| Sencrop, Weenat | **Stations météo de la ferme** : mesures au plus près des parcelles. |
| Traccar — traceurs GPS | Positions des matériels, parcours et rejeu (voir FY-28) ; chaque boîtier est rattaché au matériel de même nom. |
| Copernicus — images Sentinel-2 | Végétation, récoltes probables et modulation (voir FY-15 et FY-16). |
| agrirouter | Cartes vers les machines, travaux reçus des consoles (voir FY-61). |

## À savoir

- État d'un service : **Non configurée**, **Désactivée**, **Synchronisation…**, ou en erreur avec le message du service.
- Traccar : la liste **Boîtiers non rattachés** montre les boîtiers sans matériel de même nom ; renommez le matériel ou renseignez son **Identifiant Traccar** (voir FY-44).

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| Le test de connexion échoue | Vérifiez l'adresse et les identifiants chez le fournisseur, puis **Tester et activer** à nouveau. |
| **Dernière synchronisation en échec** | **Synchroniser maintenant** ; si l'échec persiste, vérifiez le compte chez le fournisseur. |
| Pas de bouton **Configurer** | Votre rôle ne le permet pas : demandez au responsable (voir FY-04). |
| **Télédétection non configurée** sur une parcelle | Configurez Copernicus ici. |
