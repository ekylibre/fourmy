---
id: FY-16
titre: "Modulation"
produit: fourmy
mots_cles: [modulation, carte de modulation, dose variable, zonage, zones, console du tracteur, ISO-XML, Shapefile, agrirouter, préconisation, azote, semis modulé]
statut: brouillon
verifie_le: 2026-12-11
ecrans: [/f/:ferme/prescriptions]
---

## Résumé

**Cartes › Modulation** crée des **cartes de modulation** : la parcelle est découpée en zones d'après une image Sentinel-2, une dose est fixée par zone, puis la carte part vers la console du tracteur, en fichier ISO-XML ou Shapefile, ou directement par agrirouter. Une carte peut partir de l'apport prévu au plan de fumure.

## Créer une carte

1. **Cartes › Modulation**, puis **Nouvelle carte** (ou **Créer une carte de modulation**).
2. **1. Zonage** : **Parcelle**, **Indice**, **Image** (dates sans nuage sur la parcelle), **Nombre de zones**, puis **Calculer les zones**.
3. **2. Produit, doses et machine** : **Nom de la carte**, **Produit**, **Unité de dose**, **Dose de base**, **Écart entre zones**, doses minimale et maximale de la machine, **Largeur de travail**.
4. **Enregistrer la carte**.

Depuis le plan de fumure, **Apport du plan de fumure** reprend la dose prévue ; l'option **Garder la dose du plan en moyenne pondérée sur la parcelle** décale les zones pour respecter cette moyenne (voir FY-51).

## Envoyer à la machine

Sur la carte : **Vers la machine**. Téléchargez le fichier, ou **Envoi par agrirouter** : choisissez le **Format d'envoi** et les **Destinataires**, puis **Envoyer** (voir FY-61).

« Envoyé » veut dire accepté par agrirouter ; la console la reçoit à sa prochaine connexion.

## Problèmes fréquents

| Message ou situation | Que faire |
|---|---|
| « Aucune image assez dégagée de cette parcelle dans les 3 dernières années. Vérifiez l'intégration Copernicus (Intégrations). » | Vérifiez Copernicus (voir FY-60) ou choisissez une autre parcelle. |
| **Inférieure à la dose minimale** | Une zone descend sous la dose minimale de la machine : réduisez l'écart entre zones. |
| « agrirouter ne répond pas : la carte est en attente et partira dès le retour de la connexion. » | Rien à faire : l'envoi repart seul. |
| **Partiel** ou **Refusé** dans **Envois** | Vérifiez les destinataires dans agrirouter, puis renvoyez. |
