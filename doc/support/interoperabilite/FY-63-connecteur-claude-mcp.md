---
id: FY-63
titre: "Connecteur Claude (MCP)"
produit: fourmy
mots_cles: [MCP, connecteur, Claude, ChatGPT, Le Chat, assistant IA, IA, poser une question, connecter un assistant, serveur MCP, adresse MCP, proposer une intervention]
statut: brouillon
verifie_le: 2026-12-11
ecrans: [/f/:ferme/farm]
---

## Résumé

Fourmy se connecte à un assistant IA (Claude, ChatGPT, Le Chat…) par le protocole MCP. L'assistant peut alors consulter la ferme en langage naturel : parcelles, interventions, assolement, stocks, matériels, registres et contrôles. Il ne peut rien modifier : il peut seulement **proposer** une intervention, que le responsable valide (voir FY-26).

## Connecter un assistant

1. **Ma ferme › Accès externes**, bloc **Connecter un assistant IA** : copiez l'**Adresse du serveur MCP** (l'adresse de Fourmy suivie de `/mcp`).
2. Dans l'assistant, ajoutez un connecteur personnalisé avec cette adresse.
3. L'assistant vous renvoie vers Fourmy : connectez-vous, choisissez la **Ferme** et validez **Autoriser**.
4. L'assistant apparaît dans la liste des accès externes (voir FY-62).

## Exemples de questions

- « Quels traitements ont été faits sur la parcelle des Grands Champs ce printemps ? »
- « Que reste-t-il en stock comme fertilisants ? »
- « Quelles interventions sont prévues la semaine prochaine ? »
- « Prépare une intervention de semis de blé sur … » (proposition à valider).

## À savoir

- Vos propres droits sur la ferme plafonnent ce que l'assistant voit : un module ou une activité que vous ne voyez pas reste fermé.
- Avec plusieurs fermes autorisées, l'assistant demande ou choisit la ferme.
- Une intervention proposée par l'assistant porte la mention « Proposée par un assistant IA ».
- Pour retirer l'accès : **Retirer l'accès de l'application** dans **Accès externes**.

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| L'assistant ne voit pas la ferme | Refaites l'autorisation en choisissant la bonne ferme ; une autre ferme demande une nouvelle autorisation. |
| « Autorisation interrompue » | Relancez la connexion depuis l'assistant. |
| L'assistant dit ne pas pouvoir enregistrer | C'est voulu : il propose, le responsable valide (voir FY-26). |
