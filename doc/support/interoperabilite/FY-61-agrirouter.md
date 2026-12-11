---
id: FY-61
titre: "agrirouter"
produit: fourmy
mots_cles: [agrirouter, console, terminal, ISOBUS, ISO-XML, TaskData, TimeLog, envoyer à la machine, recevoir les travaux, carte de modulation, destinataires, route, connexion agrirouter]
statut: brouillon
verifie_le: 2026-12-11
ecrans: [/f/:ferme/integrations]
roles: [owner]
---

## Résumé

agrirouter est une plateforme d'échange de données entre logiciels et machines agricoles. Reliée à Fourmy, elle permet d'envoyer les cartes de modulation et les parcelles aux consoles des tracteurs, et de recevoir les travaux réalisés (fichiers ISO-XML : tâches, enregistrements de travail) pour en faire des interventions. La connexion se fait depuis **Interopérabilité › Intégrations**, par le responsable de la ferme.

## Connecter la ferme

1. **Interopérabilité › Intégrations**, service agrirouter, **Connecter à agrirouter**.
2. Vous êtes redirigé vers agrirouter pour autoriser Fourmy, puis ramené ici (« Ferme connectée à agrirouter. »).
3. Dans agrirouter, reliez vos consoles à Fourmy par une **route**.
4. Dans Fourmy, **Actualiser les destinataires** : les consoles joignables apparaissent dans **Destinataires joignables**.

## Envoyer et recevoir

- Envoyer : depuis une carte de modulation, **Vers la machine**, puis **Envoi par agrirouter** (voir FY-16).
- Recevoir : la page agrirouter liste les **Fichiers reçus d'agrirouter**. Ouvrez un fichier : pour chaque tâche, **Créer l'intervention** la transforme en intervention préremplie (attelage, périodes et parcelles viennent du fichier de la console).

## À savoir

- « Envoyé » veut dire accepté par agrirouter ; la console la reçoit à sa prochaine connexion.
- Une machine « non reconnue » dans un fichier n'est rattachée à aucun matériel de la ferme : la largeur de travail reçue peut être reportée sur la fiche du matériel.
- **Déconnecter** retire la connexion ; **Reconnecter** la rétablit.

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| « agrirouter n'est pas encore configuré sur ce serveur … » | L'administrateur de Fourmy doit d'abord enregistrer Fourmy chez agrirouter : écrivez au support (voir FY-05). |
| « Aucun pour l'instant : dans agrirouter, reliez vos consoles à Fourmy par une route. » | Créez la route dans agrirouter, puis **Actualiser les destinataires**. |
| « Connexion refusée dans agrirouter. » | Recommencez et acceptez l'autorisation dans agrirouter. |
| « La connexion a été défaite dans agrirouter. » | **Reconnecter**. |
| « Seul le responsable d'une ferme peut la connecter à agrirouter. … » | Demandez au responsable (voir FY-04). |
| « agrirouter ne répond pas : la carte est en attente et partira dès le retour de la connexion. » | Rien à faire : l'envoi repart seul. |
