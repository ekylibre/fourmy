# PAC 2026 : aides découplées, écorégime, aides couplées végétales, MAEC/AB, BCAE 1-4-6-8-9, effectifs animaux

Synthèse factuelle pour les exigences du module PAC de Fourmy (estimation des aides, simulation de l'écorégime, contrôle de la conditionnalité).

## Sources et méthode

| Abréviation | Fichier | Pages |
|---|---|---|
| **DEC** | Dossier-PAC-2026_notice_aides-decouplees | 14 |
| **PRES** | Dossier-PAC-2026_telepac_presentation-demande-aides-ecoregime-effectifs-animaux | 31 |
| **COUP** | Dossier-PAC-2026_notice_aides-couplees (Métropole) | 26 |
| **MAEC** | Dossier-PAC-2026_notice_MAEC-AB | 15 |
| **B1, B4, B6, B8, B9** | Conditionnalite-2026_fiche-technique_BCAE1/4/6/8/9 | 7, 9, 4, 13, 7 |
| **EFB** (hors périmètre, cité pour les coefficients) | Dossier-PAC-2026_notice_elements-biodiversite | 10 |

**Problème d'extraction.** Le texte tiré des PDF par `pdftotext` ne perd pas seulement des apostrophes : il perd des lignes entières, toutes celles qui contiennent une apostrophe typographique (police non mappée). Le barème de l'écorégime et les seuils de non-labour y sont par exemple presque vides. L'OCR des 9 PDF a donc été refait (tesseract `fra`, 300 dpi, hors dépôt). Les tableaux où l'OCR restait ambigu ont été vérifiés sur l'image de la page : barème écorégime DEC p.5, grilles B1 p.6, B4 p.6 et B8 p.11, sanctions MAEC p.9 et p.11. Les coefficients IAE (§ 2.6) ont été relus sur l'image de la notice EFB dans l'autre synthèse : `notices-2026-declaration.md` § 6.

**Il faut ré-extraire les autres .txt du dossier**, notamment notice_generalites, notice_cultures-precisions et RPG_modalites, avant de les utiliser. Ils ont subi la même perte.

Références : « DEC p.5 » = page 5/14 de la notice des aides découplées.

---

## 1. Aides découplées hors écorégime

### 1.1 Aide de base au revenu (DPB)

| Point | Contenu | Source |
|---|---|---|
| Principe | Aide versée si l'exploitant détient des DPB **activés par une surface admissible**. | DEC p.1 |
| Détention des DPB en 2026 (propriété ou temporaire) | Un des trois cas : (a) DPB détenus à l'issue de la campagne 2025 ; (b) bénéficiaire d'un **transfert** en 2026 : formulaire signé au plus tard le **15 mai 2026**, déposé à la DDT(M) ou joint à la télédéclaration au plus tard le **9 juin 2026** ; (c) éligible à une **attribution par la réserve** en 2026 : formulaire signé au plus tard le 15 mai 2026, déposé ou joint avant le 9 juin 2026. | DEC p.1-2 |
| Activation | Avec les **hectares admissibles à disposition au 15 mai 2026**, y compris les hectares en vigne en 2013. La déclaration PAC doit être déposée avant le **15 mai 2026**. | DEC p.2 |
| DPB surnuméraires | Si des DPB ne peuvent pas être activés **deux années consécutives**, le nombre correspondant remonte en réserve **par ordre croissant de valeur**. | DEC p.2 |
| Réserve JA / nouveaux agriculteurs | Ne se demande pas dans le dossier PAC : formulaire dédié à transmettre à la DDT(M) au plus tard le **15 mai 2026**. Distincte de l'ACJA. | PRES p.7 ; DEC p.2 |
| Case telepac | « Aide de base (DPB) - Aide redistributive complémentaire au revenu » : Oui/Non. | PRES p.6 |
| Chargement minimal | Les aides découplées sont conditionnées au respect d'un **taux de chargement minimum** si l'exploitation déclare des parcelles en **SPL** (surfaces peu productives) et/ou **CAE/CEE** (chênaies, châtaigneraies). Les effectifs hors bovins doivent alors être renseignés. Le taux n'est pas donné. | PRES p.4, p.24 |
| Valeur des DPB, convergence | **Non trouvé** dans les notices fournies. | — |
| Surface minimale | **Non trouvé**. La seule mention est le seuil de 10 ha de SAU pour l'absence de contrôle de conditionnalité (§ 5). | — |
| Agriculteur actif | **Non trouvé en détail**. DEC et MAEC renvoient à la « notice Éligibilité du demandeur », absente du dossier. MAEC p.5 précise seulement que les fondations, les associations sans but lucratif et les établissements d'enseignement et de recherche agricoles exerçant directement des activités agricoles sont considérés comme actifs. | MAEC p.5 |
| Montant unitaire | **Non trouvé**. | — |

### 1.2 Aide redistributive complémentaire au revenu (CRISS)

| Point | Contenu | Source |
|---|---|---|
| Nature | Aide découplée d'un **montant fixe au niveau national**, payée sur les **52 premiers hectares admissibles**, à condition d'activer **au moins une fraction de DPB** dans la campagne. | DEC p.2 |
| Demande | Automatique avec la demande d'aide de base. | DEC p.2 |
| Transparence GAEC | Appliquée **au niveau des parts sociales** de chaque associé qui répond individuellement à la définition d'agriculteur actif. Plafond de 52 ha **par associé**. | DEC p.2 |
| Exemple officiel | GAEC de 200 ha, associés A 20 %, B 50 %, C 30 %. A : 40 ha. B : 100 ha plafonnés à 52 ha. C : 60 ha plafonnés à 52 ha. Total **144 ha**. La notice écrit « 1000 ha » pour B, coquille pour 100 ha. | DEC p.2 |
| Montant €/ha | **Non trouvé**. | — |

Formule déduite : surface redistributive = Σ sur les associés actifs de min(part_i × surface admissible, 52). Pour un non-GAEC : min(surface admissible, 52).

### 1.3 Aide complémentaire au revenu pour les jeunes agriculteurs (ACJA)

| Point | Contenu | Source |
|---|---|---|
| Forme | **Montant forfaitaire par exploitation**, indépendant de la surface. Versé pendant **5 années consécutives au maximum**. Activation d'au moins une fraction de DPB obligatoire. | DEC p.2 |
| Définition du JA à la première demande (3 critères cumulatifs) | 1) **40 ans au plus**, c'est-à-dire jusqu'à la veille du 41e anniversaire. 2) Être **agriculteur actif**. En société : assuré ATEXA comme non-salarié au titre de l'activité dans la société. En SA, SAS, SARL ou SCEA comme salarié : assuré AT/MP **et au moins 40 % des parts sociales**. 3) Diplôme agricole de **niveau 4** (Bac pro, BPREA…) ou supérieur, ou compétences équivalentes. | DEC p.3 |
| Compétences équivalentes (au plus tard à la date limite de dépôt) | Soit niveau 3 (CAP, BEP…) ou supérieur, quelle que soit la spécialité, **et 24 mois** d'activité en production agricole sur les **3 dernières années**. Soit **40 mois** d'activité en production agricole sur les **5 dernières années**. Saisonnier et intérim comptent au prorata du temps travaillé. | DEC p.3 |
| Première installation | L'année de la demande ou dans les **5 années civiles précédant** la première demande d'ACJA. Date d'installation = **première affiliation ATEXA** (ou AT/MP pour les dirigeants de SA, SAS ou SARL). Le demandeur doit être dans la même exploitation que celle de la première affiliation. | DEC p.3 |
| Société | Au moins un associé JA à la date de la première demande de la société. Cet associé a intégré la société l'année de la première demande ou dans les 5 années civiles précédentes. Chaque année, un associé doit répondre à la définition de JA. | DEC p.3 |
| Maintien sur 5 ans | Agriculteur actif chaque année et activation de DPB chaque année. | DEC p.3 |
| Ancienne programmation | Les bénéficiaires du paiement JA précédent perçoivent l'ACJA pour les annuités restantes, même sans remplir les nouvelles conditions. | DEC p.4 |
| Transparence GAEC | S'applique **pour chaque associé** remplissant la condition de JA. | DEC p.4 |
| Demande | Case spécifique « Aide complémentaire au revenu pour les jeunes agriculteurs ». | DEC p.4 ; PRES p.7 |
| Pièces | Diplôme, ou preuves d'expérience (fiches de paie, contrats, attestation employeur). En société : derniers statuts à jour. L'affiliation est récupérée auprès de la MSA. | DEC p.4 |
| Montant | **Non trouvé**. | — |

### 1.4 Calendrier commun

| Échéance | Date | Source |
|---|---|---|
| Dépôt du dossier | **15 mai 2026**. Pas de pénalité pour un dépôt les 16, 17 ou 18 mai (pont de l'Ascension). | MAEC p.7 |
| Retard | Réduction de **1 % par jour ouvré**. Au-delà de 25 jours calendaires (**après le 9 juin 2026**) : demande irrecevable. | MAEC p.7 |
| Modification de déclaration | Jusqu'au **20 septembre 2026**, y compris pour changer de voie d'écorégime. | DEC p.11 |
| SIRET | Obligatoire. Sans SIRET, les aides ne sont pas versées (dérogations limitées à certains transfrontaliers). | PRES p.14 |

---

## 2. Écorégime 2026 (Métropole)

### 2.1 Règles générales

- **Accès** : activer au moins une fraction de DPB et respecter les critères d'**une** des trois voies. Une seule voie peut être cochée. (DEC p.4 ; PRES p.8)
- **Assiette du paiement** : le montant unitaire du niveau atteint est versé sur **l'ensemble des surfaces admissibles** de l'exploitation. Montant annuel. (DEC p.4, p.14)
- **Montants par niveau** (base, supérieur, spécifique AB) : **non trouvés** dans les notices fournies. Seul le **bonus haies** est chiffré : **20 €/ha** (DEC p.13).
- **Calculs telepac indicatifs** : telepac calcule le taux d'IAE, le taux de haies et l'éligibilité à la voie des pratiques. Ces résultats restent soumis à l'instruction. La DDT(M) peut proposer de changer de voie si une autre voie est remplie. (PRES p.3, p.15-16)
- **Déclaration des éléments favorables à la biodiversité** : recommandée pour tous, même hors voie IAE. (PRES p.3, p.16)
- **Nouveauté 2026** : la déclaration IAE des jachères, bordures et bandes tampons se fait à l'étape RPG, dans la fiche parcelle. L'écran Écorégime n'est plus qu'en consultation. (PRES p.20)

**Estives** (DEC p.14)

- L'utilisateur éligible sur son exploitation « du bas » touche aussi l'écorégime sur les surfaces d'estive rapatriées, si la voie choisie par le gestionnaire est respectée sur ces surfaces. Le niveau payé sur ces surfaces est celui vérifié sur l'estive et peut différer de celui de l'exploitation.
- Exemple officiel : exploitant bio, 100 ha en propre au niveau spécifique AB, plus 10 ha rapatriés au niveau supérieur (voie des pratiques du gestionnaire).
- Le gestionnaire ne touche pas l'écorégime sur les surfaces rapatriées. Il le touche sur les surfaces qui servent à activer ses propres DPB, s'il est actif et remplit sa voie.

**Cumul avec les MAEC** (DEC p.14 ; MAEC p.8)

- Toutes les MAEC du PSN 2023-2027 sont cumulables avec l'écorégime, **sauf** le bonus haies avec la **MAEC biodiversité-IAE consacrée aux ligneux**.
- Restent concernés deux types d'opération des anciennes MAEC (RDR3) :
  - COUVER06 et COUVER07 : pas de cumul avec la voie IAE si des jachères sont déclarées sur des éléments engagés en MAEC. L'OCR lit « COUVEROG/COUVERO7 », je présume COUVER06/07.
  - SGC_01, SGC_02, SGC_03 et SPE3 : pas de cumul avec le volet diversification de la voie des pratiques.

### 2.2 Catégories de terres (DEC p.5)

La catégorie écorégime de chaque code culture est donnée dans la notice *Cultures et précisions* : colonne « catégorie écorégime », dont la valeur « CP gérée comme une TA ».

| Catégorie | Définition |
|---|---|
| **TA** (terres arables) | Cultures annuelles, prairies temporaires, jachères de 5 ans ou moins. S'y ajoutent : les jachères de plus de 5 ans déclarées IAE (ni valorisées ni traitées du 1er mars au 31 août, ou du 15 avril au 15 octobre pour les mellifères) ; les PT et jachères dont le compteur d'âge est gelé par une MAEC (hors MAEC Création de prairie). Certaines cultures permanentes de plein champ sont rangées en « autres cultures » : asperge, houblon, miscanthus, PPAM dont lavande… |
| **PP** (prairies permanentes) | Herbe ou autres fourragères herbacées (ou non herbacées sous conditions) hors rotation depuis **5 années révolues ou plus**, c'est-à-dire déclarées en herbe (prairie ou jachère) depuis plus de 5 ans, sauf les exceptions TA ci-dessus. |
| **CP** (cultures permanentes) | En place depuis 5 années révolues ou plus, avec des récoltes répétées. |

### 2.3 Voie des pratiques

**Principe** : les exigences portent sur **toutes** les catégories présentes. On applique le barème de diversification aux TA, le non-labour aux PP et la couverture de l'inter-rang aux CP. (DEC p.4)

**Niveau retenu** : un niveau n'est accordé que si **toutes** les exigences de ce niveau sont remplies sur chaque catégorie. Le niveau de l'exploitation est donc le **minimum** des niveaux obtenus par catégorie. (DEC p.9)

**Exonération** : une catégorie (TA, CP ou PP) qui représente **moins de 5 % de la sole admissible** est exonérée. (DEC p.9)

#### 2.3.1 Terres arables : barème de diversification (DEC p.5-6, vérifié sur l'image)

| Bloc | Condition (part des TA sauf mention) | Points |
|---|---|---|
| **Prairies temporaires et jachères (\*)** (un seul palier) | PT ≥ 5 % des TA | 2 |
| | PT ≥ 30 % des TA | 3 |
| | PT ≥ 50 % des TA | 4 |
| **Légumineuses à graines et fourragères** (un seul palier) | Légumineuses ≥ 5 % des TA **ou > 5 ha** | 2 |
| | Légumineuses ≥ 10 % des TA | 3 |
| **Céréales, plantes sarclées, oléagineux** (cumulables, **4 points au plus pour le bloc**) | Céréales d'hiver ≥ 10 % | 1 |
| | Céréales de printemps ≥ 10 % | 1 |
| | Plantes sarclées ≥ 10 % | 1 |
| | Oléagineux d'hiver ≥ 7 % | 1 |
| | Oléagineux de printemps ≥ 5 % | 1 |
| | Si **aucune** des 5 conditions ci-dessus n'est remplie : les 5 catégories réunies ≥ 10 % des TA | 1 |
| **Autres cultures / cultures à potentiel de diversification** (un seul palier) | ≥ 5 % | 1 |
| | ≥ 10 % | 2 |
| | ≥ 25 % | 3 |
| | ≥ 50 % | 4 |
| | ≥ 75 % | 5 |
| **Prairies permanentes** (part de la **SAU**, un seul palier) | PP ≥ 10 % de la SAU | 1 |
| | PP ≥ 40 % de la SAU | 2 |
| | PP ≥ 75 % de la SAU | 3 |
| **Petite surface** | Surface totale en TA **< 10 ha** | 2 |

Seuils de niveau (DEC p.6) :

| Total des points | Niveau |
|---|---|
| **4 points** | niveau de base |
| **5 points ou plus** | niveau supérieur |

Règles de calcul (DEC p.6 ; PRES p.16) :

- **(\*) Jachères** : seules les jachères **déclarées IAE** donnent des points au bloc PT/jachères. Elles doivent être non valorisées du 1er mars au 31 août (15 avril au 15 octobre pour les mellifères) et non traitées. Les jachères non IAE ne donnent pas de points mais restent comptées dans les TA de la SAU.
- **Hiver ou printemps** : une culture implantée **avant le 31/12/2025** compte comme culture d'hiver ; après le 31/12/2025, comme culture de printemps, quelle que soit la variété.
- **Mélanges** : comptés comme légumineuses si les légumineuses sont **prépondérantes**.
- **Bordures et bandes** : les bordures de champ, bordures de forêt (sans production) et bandes tampons n'ont pas de surface admissible propre. Elles sont comptées dans la culture de leur parcelle de rattachement. Exemple : 7,5 ha de blé + 0,5 ha de bordure = 8 ha de blé.
- **Contrôle sur place** : mêmes documents que pour les aides couplées végétales.
- Les CP « gérées comme une TA » entrent dans le barème TA (DEC p.8).

Exemples officiels :

- 5 ha de maïs, 5 ha de blé d'hiver, 4 ha de colza, 1 ha de pois, soit 15 ha de TA. Maïs 1 + blé 1 + colza 1 + pois 2 = **5 points, niveau supérieur**. (DEC p.6)
- 5 ha de maïs, 5 ha de blé, 18 ha de PP, 10 ha de CP, soit une SAU de 38 ha. Maïs 1 + blé 1 + PP ≥ 40 % de la SAU 2 = **4 points, base**. (DEC p.9)

#### 2.3.2 Prairies permanentes : taux de non-labour (DEC p.6-8)

**Seuils**

| Part des PP non labourées | Niveau |
|---|---|
| ≥ 80 % | base |
| ≥ 90 % | supérieur |

**Formule**

- Ratio = surface admissible des PP **non labourées** sur la campagne **et non traitées si elles sont sensibles**, divisée par la surface admissible totale des PP du dossier de l'année.
- Le numérateur et le dénominateur incluent les PP de compensation BCAE 1 et les PP sensibles BCAE 9.
- Les **estives collectives rapatriées** sont exclues. Si le gestionnaire d'estive choisit la voie des pratiques, le critère est vérifié séparément sur l'estive.

**Définition du labour**

- Non-labour : pas de retournement pour ré-ensemencer une surface déjà en herbe en n-1.
- Un travail superficiel reste permis (hersage, déchaumage) si le couvert herbacé reste « en bonne santé ».

**Période et périmètre**

- Période vérifiée : **1er septembre 2025 au 31 août 2026**.
- Seules comptent les parcelles déclarées en PP dans le dossier 2026.
- Une PP retournée et convertie en TA (et déclarée en TA en 2026) sort du calcul et entre dans le barème TA.
- Exemple : 100 ha de PP en 2025, dont 7 ha labourés et passés en blé. En 2026, 93 ha de PP déclarés : ratio de **100 %**.

**Prairies sensibles (BCAE 9)**

- Aucun traitement phytosanitaire ne doit y être appliqué pour qu'elles comptent au numérateur.
- Une exploitation dont toutes les PP sont sensibles atteint le niveau supérieur dès lors qu'elle ne les traite pas.
- La même obligation est rappelée en PRES p.30.

**Exemple** : 3 ha de TA et 18 ha de PP. Labour < 10 % des PP (< 1,8 ha) : supérieur. Labour entre 10 et 20 % (1,8 à 3,6 ha) : base.

**Déclaration** : dans la fiche parcelle RPG, indiquer si la prairie a été labourée ou si un labour est envisagé (DEC p.9).

#### 2.3.3 Cultures permanentes : couverture de l'inter-rang (DEC p.8-9)

**Seuils**

| Inter-rangs (ou surface en CP non conduite en rangs) couverts | Niveau |
|---|---|
| ≥ 75 % | base |
| ≥ 95 % | supérieur |

**Couvert accepté**

- Enherbement ou mulch végétal, spontané ou semé, présent **toute l'année**. Le rang et le pied des arbres n'ont pas à être couverts.
- Les bordures parallèles aux rangs ou à la parcelle peuvent compter.
- Couvert semé à renouveler : le sol nu est toléré pendant la levée.
- Mulch : présent toute l'année. Un mulch issu d'un couvert semé puis broyé a les mêmes tolérances qu'un couvert semé.

**Formule**

- Par parcelle : surface couverte = surface × part des inter-rangs couverts. Un inter-rang couvert sur deux donne 50 %.
- Taux de l'exploitation = Σ surfaces couvertes / Σ surfaces des CP soumises à l'obligation.
- Exemple : (100 % × 5 ha + 50 % × 5 ha) / 10 ha = **75 %**, niveau de base.
- Exemple : (100 % × 8 + 75 % × 2) / 10 = **95 %**, niveau supérieur.

**Exclues de l'obligation** : les CP dont la catégorie écorégime est « **CP gérée comme une TA** » (liste dans *Cultures et précisions*). Elles passent dans le barème TA.

**Déclaration** : niveau de couverture végétale à saisir **par parcelle de CP** dans la fiche parcelle RPG (DEC p.9).

### 2.4 Voie de la certification (DEC p.10-12 ; PRES p.8)

| Niveau | Condition | Pièces et dates |
|---|---|---|
| **Spécifique AB** | Cahier des charges AB appliqué sur **l'ensemble des surfaces au 15 mai 2026**, surfaces certifiées ou en conversion. | Instruction via **CartoBio**, avec accord de transmission (PRES p.28). En principe plus de justificatif papier. Si la DDT(M) le demande : attestation valide au 15 mai 2026. Une perte de certification peut entraîner un reversement. |
| **Supérieur** | Attestation individuelle (y compris par certification collective) **HVE** (certification environnementale de niveau 3, référentiel rénové fin 2022) sur toute l'exploitation. | Certificat valide au **15 mai 2026**. Primo-certifiés selon le référentiel rénové : attribution au plus tard le **31 août 2026** et transmission au plus tard le **20 septembre 2026**. Exploitations viticoles et mixtes primo-certifiées : attribution au plus tard le **31 décembre 2026** et transmission au plus tard le **2 janvier 2027**. Paiement seulement après transmission. |
| **Base** | Certification privée de **niveau 2+** sur toute l'exploitation. Pour 2026, seul le référentiel **CE2+** (FNSEA, AGPB, AGPM) est reconnu. | Établie au plus tard le **31 août 2026**, transmise au plus tard le **20 septembre 2026**, valide pour la campagne. |

**Contenu minimal d'un niveau 2+** (cumulatif, DEC p.10)

- Les exigences du niveau 2 de la certification environnementale.
- Un suivi systématique des obligations de résultat HVE.
- **Et** l'une des deux obligations suivantes :
  - au moins **10 points** sur l'un des **4 indicateurs** HVE ;
  - ou au moins **2 matériels ou OAD** de réduction des intrants de synthèse (liste fixée par arrêté), plus un engagement dans une démarche de recyclage des déchets.

**Exclusions AB** (DEC p.10)

- Un exploitant qui reçoit des aides AB du **second pilier (CAB/MAB) sur toute sa surface admissible** est **exclu du niveau spécifique AB** pour la campagne. Les autres voies lui restent ouvertes.
- Un exploitant **entièrement en conversion** peut prétendre au niveau AB s'il n'est pas engagé en aide AB du second pilier sur toute sa surface.

**Codes ignorés** pour juger la conduite intégrale en AB (DEC p.10) : GRA (gazon), CAR précision 003 (carotte terrapur), JNO (jachère sanitaire), TCR (taillis à courte rotation), SBO (boisement aidé), et les bordures BFS, BOR, BTA.

**Déclaration** : cocher la voie et choisir la certification (bio, HVE ou CE2+). Joindre les justificatifs HVE ou CE2+ (PRES p.8).

### 2.5 Voie des éléments favorables à la biodiversité (IAE) (DEC p.12-13 ; PRES p.16, p.22)

**Seuils**

| Part de la SAU admissible en IAE et jachères (surface équivalente) | Niveau |
|---|---|
| ≥ 7 % | base |
| ≥ 10 % | supérieur |

PRES p.16 écrit « plus de 7 % » ; DEC écrit « au moins 7 % ». Depuis 2024, le seuil de 4 % sur les terres arables n'existe plus : seul le taux de l'exploitation compte.

**Éléments retenus**

- Haies, arbres isolés ou alignés, bosquets, mares, fossés non maçonnés, bordures non productives, murs traditionnels.
- Jachères, y compris mellifères, **déclarées IAE** : non valorisées du 1er mars au 31 août (15 avril au 15 octobre pour les mellifères) et **sans phyto**.
- Les jachères mellifères doivent compter **au moins 5 espèces mellifères**.
- PRES p.21 ajoute « absence de valorisation pendant 6 mois ».

**Superposition** : quand un élément surfacique en porte d'autres (par exemple une haie sur une jachère), on retient la **surface équivalente la plus grande** (DEC p.13).

**Exemple officiel** (DEC p.13)

- 30 ha de SAU, 500 ml de haies (10 000 m², soit 1 ha) et 1,25 ha de jachère : 2,25 ha, soit **7 %**, niveau de base.
- Avec en plus 250 arbres isolés hors jachère (7 500 m²) : 3 ha, soit **10 %**, niveau supérieur.

**Ce que fait telepac** (PRES p.15-21)

- Il détecte et compte automatiquement les éléments topographiques (SNA) numérisés sur ou à côté des TA, CP et PP. On ne peut pas les désélectionner.
- Il calcule en général la « longueur IAE » des éléments linéaires. Elle se corrige avec l'outil « Modifier dimensions ».
- Il liste à part les SNA dont la valeur IAE est inconnue, avec l'attribut manquant.
- Il propose les jachères et bordures **sans vérifier** toutes les conditions, en particulier la largeur minimale des bordures.
- Les bordures (BTA, BFS, BOR) ne remontent que si leur **longueur IAE** est saisie dans la fiche parcelle.

### 2.6 Coefficients de surface équivalente (source EFB, .txt dégradé)

La notice EFB n'existe qu'en .txt dégradé : je n'ai pas pu vérifier ces valeurs sur un PDF. Elles concordent toutefois avec l'exemple de DEC p.13 (haie 20 m²/ml, arbre 30 m²) et avec les valeurs affichées dans les captures telepac de PRES p.18 (arbre 30,00).

| Élément | Équivalence | Conditions lisibles |
|---|---|---|
| Jachère | 1 m² = 1 m² | Herbacée depuis 5 ans ou moins. Ni production ni pâture du 1er mars au 31 août. Fauche ou broyage d'entretien sans exportation autorisé, sauf pendant les 40 jours d'interdiction préfectorale. Codes JAC 001, 003, 004, 005. |
| Jachère mellifère | 1 m² = **1,5 m²** | Du 15 avril au 15 octobre. Liste d'espèces. JAC 002. |
| Bordure non productive (BOR, BTA, BFS) | 1 ml = **9 m²** | Largeur minimale de 1 m dans un cas, 5 m dans les autres : le cas à 1 m est illisible dans le .txt. Longueur IAE à saisir. |
| Haie | 1 ml = **20 m²** | Largeur ≤ 20 m, au moins 2 des 3 strates (arbustes, arbres, autres ligneux). Une discontinuité ≤ 5 m ne coupe pas la haie. |
| Alignement d'arbres | 1 ml = **10 m²** | Écart entre couronnes < 5 m. |
| Arbre isolé | 1 arbre = **30 m²** | — |
| Bosquet | 1 m² = **1,5 m²** | ≤ 50 ares, au moins 3 arbres. |
| Mare | 1 m² = **1,5 m²** | ≤ 50 ares. Hors réservoirs plastique ou béton. |
| Fossé non maçonné | 1 ml = **10 m²** | Largeur ≤ 10 m. Béalières empierrées admises. |
| Mur traditionnel en pierre | 1 ml = **1 m²** | Pierres naturelles, sans béton ni ciment. |

### 2.7 Bonus haies (DEC p.13-14 ; PRES p.8, p.22)

| Point | Contenu |
|---|---|
| Accès | Voie des pratiques ou voie de la certification. **Pas de cumul avec la voie IAE.** Pas de cumul non plus avec la MAEC biodiversité-IAE consacrée aux ligneux. |
| Conditions | 1) Haies ≥ **6 % de la SAU admissible** **et** ≥ **6 % de la surface admissible en TA**, si l'exploitation a des TA. 2) Engagement dans un programme de gestion durable de la haie attesté par une certification privée. En 2026 : **Label Haie** (Réseau Haies France, anciennement Afac-Agroforesteries). |
| Montant | **20 €/ha** sur toutes les surfaces admissibles. |
| Pièces | Certificat Label Haie attribué au plus tard le **31 août 2026**, attestant la conformité au **15 mai 2026**, transmis au plus tard le **20 septembre 2026**. Les haies doivent être numérisées. |
| Calcul telepac | Quantité de haies en ha (équivalent 20 m²/ml) et taux sur l'exploitation et sur les TA. |

### 2.8 Ce qui manque pour simuler l'écorégime

- **Montants €/ha** des niveaux base, supérieur et spécifique AB : non trouvés.
- **Classement des codes culture** dans les blocs du barème TA (céréales d'hiver ou de printemps, sarclées, oléagineux, légumineuses, autres cultures, CP gérées comme TA) : renvoi à *Cultures et précisions*, à ré-extraire.
- **Liste des espèces mellifères** : renvoi à la notice EFB.

---

## 3. Aides couplées végétales (Métropole) (COUP)

### 3.1 Règles générales (COUP p.1-2)

- **Quinze régimes** d'aides couplées à la surface en 2026 (COUP p.1).
- **Engagements** (contrat avec un transformateur, un éleveur…) pris au plus tard le **15 mai 2026**. Un engagement postérieur, même pendant le dépôt tardif, rend la demande inéligible.
- **Surface éligible** : surface admissible effectivement implantée en couvert éligible, **hors bordures de champ, bordures de forêt et bandes tampons**.
- **Inter-rangs** : les parcelles en cultures conduites en inter-rangs (codes **CID, CIT**) sont **inéligibles**.
- **Une surface = une seule aide couplée.** Par exemple, une surface ne peut pas toucher à la fois l'aide légumineuses fourragères et l'aide semences de légumineuses.
- Fruits transformés : l'organisation de producteurs (OP) doit figurer sur la liste officielle du ministère.
- **Montants indicatifs**, ajustés selon les demandes et les surfaces éligibles. **Aucun plafond en hectares** n'est donné, hors seuils d'éligibilité.
- Telepac pose d'abord la question « Demandez-vous une aide couplée végétale ? ». Si oui, chaque aide doit recevoir Oui ou Non (PRES p.9).

### 3.2 Tableau des aides

| Aide | Conditions principales | Montant indicatif 2026 | Codes culture (annexe COUP p.13-26) | Source |
|---|---|---|---|---|
| **Légumineuses fourragères** (plaine et piémont / montagne) | Légumineuses fourragères pures en culture principale, ou en mélange contenant **au moins 50 % de semences** de légumineuses à l'implantation (prépondérance en nombre de graines). Toutes les espèces semées en même temps et toutes destinées à l'alimentation animale. Sous-semis exclus. Mélange légumineuses + graminées : seulement l'année du semis. Semences exclues. **Au moins 5 UGB** herbivores ou monogastriques sur l'exploitation, **ou** contrat direct pour la récolte 2026 avec un éleveur qui en détient au moins 5. Les transhumants et les bovins de moins de 6 mois ne comptent pas. | **148 €/ha**, plaine, piémont et montagne | FVL, FVP, LEC, FNU, LOT, LDH, LDP, PHI, PPR, SAI, TRE, VES, GES, PAG, MLF en précision 002 « récolte plante entière ». LUZ 002. MLC 001. MLG 001 (année du semis). | p.2-3, 14-15 |
| **Légumineuses à graines, légumineuses fourragères déshydratées ou en semences** | 1) Protéagineux, soja, légumes secs **récoltés en graines après maturité laiteuse**. Mélange céréales + protéagineux éligible si les protéagineux dépassent 50 % des semences et sont semés en même temps. 2) Légumineuses fourragères pures ou en mélange entre elles, sous **contrat de déshydratation** pour toute la production. 3) Multiplication de **semences certifiées** de luzerne (sauf la variété Greenmed), sainfoin, trèfle, vesce, lotier, minette, fenugrec. Garder les étiquettes de semences. | **105 €/ha** | ARA, FEV, FNU, FVL, FVP, GES, LDH, LDP, LEC, LOT, LUZ, MLF, MPC, PAG, PCH, PHF, PHI, PHS, PPR, SAI, SOJ, TRE, VES, avec les coches semences certifiées, fermières ou déshydratation. | p.4-5, 16-20 |
| **Maraîchage** | **Au moins 0,5 ha** de cultures éligibles **et SAU ≤ 3 ha**. | **1 580 €/ha** | Catégorie 1.8 (AIL, ART, CAR 001, CEL, CHU 001, CCN, EPI, FLA 002, FLP, FRA, LBF, MLO, NVT, OIG, RDI, PHF, POR, PVP, POT, TOM 002), PFR, PHP, MDI. | p.5, 20-26 |
| **Blé dur** | Zone traditionnelle : régions PACA et Occitanie, départements de la Drôme et de l'Ardèche. Semences certifiées incluses. Contrat de livraison avec un collecteur, ou de multiplication, précisant la surface. | **110 €/ha** | BDH, BDP en précision 001 (récolte en grains), avec ou sans coche semences certifiées. | p.5-6, 13 |
| **Prunes d'Ente transformées** | Verger exploité, entretenu et renouvelé. Adhésion à une OP (surface certifiée) ou contrat avec une usine (surface contractualisée). | **945 €/ha** | PRU 001 (plus de 5 ans), 002 (5 ans ou moins) | p.6-7, 13 |
| **Cerises Bigarreau transformées** | Même schéma OP ou contrat. | **587 €/ha** | CBT 001 / 002 | p.7, 14 |
| **Pêches Pavie transformées** | Même schéma. | **560 €/ha** | PVT 001 / 002 | p.7-8, 14 |
| **Poires Williams transformées** | Même schéma. | **1 293 €/ha** | PWT 001 / 002 | p.8-9, 13-14 |
| **Tomates transformées** | OP « tomate d'industrie » ou contrat d'usine. | **1 204 €/ha** | TOM 001 « tomate pour transformation » | p.9, 13 |
| **Pommes de terre féculières** | Contrat de culture avec une féculerie ou une OP, surface explicite, destination fécule. Production de plants exclue. | **172 €/ha** | PTC 002 | p.9-10, 13 |
| **Chanvre** | Industriel ou semences certifiées. Contrat avec un transformateur de la **tige ou de la graine**, ou un multiplicateur. La fleur et la feuille n'ouvrent pas droit à l'aide. Étiquettes officielles et bordereau. Variété éligible obligatoire (le code 000 est inéligible). | **97 €/ha** | CHV, type de produit 001 (tiges ou graines) | p.10, 14 |
| **Houblon** | Surfaces plantées. | **565 €/ha** | HBL | p.11, 13 |
| **Semences de graminées prairiales** | Multiplication de semences certifiées. Variétés au catalogue GEVES (graminées fourragères) ou au catalogue européen, **hors gazon**. Contrat de multiplication (une reconduction est possible). | **43 €/ha** | GRA, coche semences certifiées | p.11, 13 |
| **Riz** | Surfaces en riz. | **132 €/ha** | RIZ 001 | p.12-13 |

Les aides couplées animales et les aides des DOM (POSEI, Mayotte) sont hors périmètre ; PRES p.10-11 les mentionne seulement.

---

## 4. MAEC et aides à l'agriculture biologique 2023-2027 (MAEC)

### 4.1 Durées

| Situation | Durée | Source |
|---|---|---|
| Conversion AB (CAB) dans l'Hexagone et en Corse | **5 ans** | MAEC p.1, p.4 |
| Nouveaux engagements MAEC en 2026, Hexagone | **3 ans** | MAEC p.1, p.4 |
| Nouveaux engagements MAEC en 2026, Corse | 3 ou 5 ans selon la mesure | MAEC p.1, p.4 |
| Nouveaux engagements MAEC en 2026, DOM | 1 ou 3 ans selon la mesure | MAEC p.1, p.4 |
| Engagements souscrits en 2023, 2024 ou 2025 | 5 ans (MAEC pluriannuelles) ou 1 an (MAEC annuelles) | MAEC p.4 |
| CAB/MAB dans les DOM | Engagement d'un an, attribuable pendant 5 ans | MAEC p.4 |

**Maintien AB (MAB)** : en Métropole, il n'est mentionné que comme une aide des DOM (« nouveaux engagements MAB (DROM uniquement) », PRES p.12). La CAB 2015-2022 reste demandable pour les engagements commencés en 2022.

### 4.2 Accès et éligibilité

- **MAEC systèmes** : engager **au moins 90 % des surfaces éligibles** à la mesure. L'exploitation est éligible si **au moins une parcelle** est située dans un territoire qui ouvre la mesure (PAEC).
- **MAEC localisées** : seules les parcelles situées dans un territoire ouvert par arrêté du préfet de région, après avis de la CRAEC, peuvent être engagées.
- **CAB** : ouverte sur tout le territoire national.
- **DOM et Corse** : le siège d'exploitation doit se trouver dans une région où l'aide est ouverte.
- **Bénéficiaires** : agriculteurs actifs ; GAEC avec transparence ; autres bénéficiaires selon la mesure.

Source : MAEC p.4-5.

**Ce qui peut être engagé**

- Éléments localisés dans le **RPG MAEC-Bio**.
- Nouveaux engagements 2026 : uniquement des éléments **surfaciques** (parcelles, regroupements ou parties de parcelles).
- Un même élément ne peut pas porter **plus de 3 MAEC**. Un cumul peut être refusé si les cahiers des charges sont incompatibles.

Source : MAEC p.5.

**Montant**

- Montant annuel = montant unitaire (donné dans la notice de chaque mesure) × surface ou quantité engagée, dans la limite des plafonds éventuels.
- **Montants unitaires et plafonds : non trouvés**. Ils sont dans les notices de territoire et de mesure.
- La demande est **irrecevable** si le montant total engagé est **inférieur à 300 €/an**, pour l'AB comme pour les MAEC.

Source : MAEC p.5.

**Obligations**

- Respect à partir du **15 mai 2026**.
- Conditionnalité sur toute l'exploitation.
- Dossier PAC complet chaque année, avec confirmation des engagements.
- Accès au contrôle : un refus rompt l'engagement.
- Justificatifs conservés pendant toute la durée de l'engagement, plus **4 ans** après échéance.

Source : MAEC p.6.

**Déclaration** : dessiner les éléments dans le RPG MAEC/Bio **et** cocher la case. Les parcelles cibles des MAEC systèmes herbagers et pastoraux, et les parcs des MAEC élevages de monogastriques, s'identifient à l'étape RPG. Les MAEC API et PRM 2023-2027 se demandent au Conseil régional, hors dossier PAC. (MAEC p.7 ; PRES p.13)

**Instruction AB** : sur la base de **CartoBio**. L'attestation de productions animales reste exigée quand elle s'applique. (MAEC p.7)

**Engagements 2022-2025 en cours**

- À confirmer chaque année. Sans confirmation, les éléments sont résiliés et sanctionnés.
- Toute modification est instruite au regard de l'année d'engagement. Un élément supprimé compte comme résilié.
- Un élément résilié sans autorisation est une anomalie **définitive, localisée, totale, d'importance 1**.

Source : MAEC p.2-3, p.14-15.

### 4.3 Régime de sanctions (MAEC p.9-12, vérifié sur l'image)

**Gravité d'une anomalie**

- Gravité = importance (0,01 à 1) × étendue.
- Étendue totale = 1.
- Étendue à seuils = 0 ; 0,25 ; 0,5 ; 0,75 ou 1. Un écart inférieur à 1 % n'est jamais sanctionné.
- Plusieurs anomalies sur un même élément : les gravités s'additionnent, plafonnées à 1.

Exemple d'étendue à seuils, dépassement du chargement en MAEC systèmes herbagers et pastoraux :

| Dépassement | Étendue |
|---|---|
| < 1 % | 0 |
| 1 à 5 % | 0,25 |
| 5 à 10 % | 0,5 |
| 10 à 15 % | 0,75 |
| > 15 % | 1 |

**Quantité en anomalie**

- Anomalie localisée : quantité constatée.
- Anomalie dossier : quantité engagée.
- Élément non engagé (MAEC système) : quantité pondérée par surfaces engagées / surface totale.

**Taux d'écart** = (quantités en anomalie × gravité + quantités résiliées) / quantité engagée à la fin de la campagne précédente. Exemple officiel : (1,5 × 1 + 2 × 0,25) / 15 = 13 %.

| Taux d'écart | Réduction |
|---|---|
| ≤ 20 % et quantité (a) ≤ 0,1 ha | Aucune, mise en conformité demandée |
| ≤ 5 % et (a) ≤ 2 ha | (a) × montant unitaire |
| > 5 % et ≤ 30 % (ou < 5 % avec (a) > 2 ha) | (a) × MU + 1,5 × (a) × MU |
| > 30 % et ≤ 50 % | Totalité de l'annuité |
| > 50 % | Annuité + 0,5 × (a) × MU |

**Plafond** : la réduction ne dépasse pas **1,5 fois l'annuité**.

**Caractère de l'anomalie**

- Réversible : réduction l'année du constat, le contrat continue.
- Définitive : rupture de la partie concernée. Exemple : labour d'une PP engagée.
- Une anomalie réversible constatée 3 fois devient définitive.

**Force majeure** : à déclarer sous **30 jours ouvrés**.

### 4.4 Ce qu'un logiciel doit savoir (synthèse)

- Les engagements par élément du RPG MAEC-Bio : code mesure, année de début, durée (3 ou 5 ans), surface ou quantité, échéance.
- Le respect du cahier des charges par élément, et la règle des 3 MAEC au plus par élément.
- Les incompatibilités : bonus haies et MAEC IAE ligneux ; TO RDR3 et voies de l'écorégime.
- L'exclusion du niveau AB de l'écorégime quand CAB/MAB couvre toute la surface.
- L'alerte sur le seuil de 300 €/an.
- La simulation des sanctions par le taux d'écart.

---

## 5. Conditionnalité : BCAE 1, 4, 6, 8, 9

### 5.1 Règles communes (B1 p.3 ; B4 p.2-3 ; B6 p.1-2 ; B8 p.3)

**Aides soumises à la conditionnalité**

- Paiements directs : aide de base, redistributive, ACJA, écorégime, aides couplées.
- CAB, et MAB en Outre-mer.
- MAEC 2023-2027, dont les forfaitaires, API et PRM.
- Engagements MAEC/Bio antérieurs à 2023 et non échus.
- Protection des troupeaux contre la prédation et gardiennage.
- ICHN, article 72, POSEI.
- Restructuration du vignoble liquidée depuis le 1er janvier 2023.

**SAU admissible ≤ 10 ha** : pas de contrôle, sauf pour les bénéficiaires d'aides à la restructuration du vignoble depuis le 1er janvier 2023. Les obligations restent dues.

**Exploitation entièrement en AB** (certifiée ou en conversion) : réputée conforme, sans contrôle ni sanction, pour :

- BCAE 1, **à partir de la campagne 2026** (B1 p.3) ;
- BCAE 4 (B4 p.3) ;
- BCAE 6 (B6 p.2).

**Aucune exemption bio n'est mentionnée pour BCAE 8 ni pour BCAE 9.**

Les grilles de réduction en dessous donnent deux taux : au **1er constat** et au **2e constat sur trois ans**.

### 5.2 BCAE 1 : maintien des prairies permanentes (B1)

**Mécanisme régional**

- Ratio annuel de la région = surface admissible en PP / surface admissible totale déclarée.
- Il est comparé au **ratio de référence 2018** de la région (annexe B1 p.7).

| Dégradation du ratio | Obligation |
|---|---|
| > 4 % et < 10 % | **Compensation** : implanter une prairie de compensation pour toute PP convertie depuis la déclaration N-1, à maintenir **5 ans** en herbe. |
| > 10 % | **Réimplantation** des PP converties les années précédentes, et compensation. |

**Définition d'une PP** : herbe depuis **5 années révolues** (6e déclaration ou plus), même si elle a été labourée et ré-ensemencée entre-temps (B1 p.1).

**Situation 2026**

- **Aucune région n'est concernée en 2026** (B1 p.4).
- Les **Hauts-de-France** doivent maintenir 5 ans les prairies de compensation implantées les années antérieures. Telepac a un écran dédié pour cette région (PRES p.31).
- Pour 2027 : évaluation à l'été 2026 sur les déclarations 2026, et information des agriculteurs à l'automne.

**Ratios de référence 2018** (B1 p.7)

| Région | Ratio |
|---|---|
| Auvergne-Rhône-Alpes | 62,05 % |
| Bourgogne-Franche-Comté | 46,46 % |
| Bretagne | 18,83 % |
| Centre-Val de Loire | 13,14 % |
| Corse | 87,26 % |
| Grand Est | 24,33 % |
| Hauts-de-France | 13,00 % |
| Île-de-France | 3,11 % |
| Normandie | 32,94 % |
| Nouvelle-Aquitaine | 32,56 % |
| Occitanie | 42,77 % |
| Pays de la Loire | 27,96 % |
| PACA | 64,87 % |

**Grille de réductions** (B1 p.5-6). L'écart est la somme des écarts rapportée à la surface en PP.

| Écart | Compensation (baisse > 4 %) | Réimplantation (baisse > 10 %) |
|---|---|---|
| ≤ 3 % ou ≤ 2 ha | Alerte informative / alerte informative | 1 % / 3 % |
| > 3 % et ≤ 20 %, et > 2 ha | 1 % / 3 % | 3 % / 9 % |
| > 20 % et ≤ 50 %, et > 2 ha | 3 % / 9 % | 5 % / 15 % |
| > 50 %, et > 2 ha | 5 % / 15 % | 7 % / intentionnelle |

**Calculable automatiquement**

- L'âge des prairies à partir de l'historique des déclarations : PT passant en PP à la 6e déclaration, avec l'exception des jachères IAE et des compteurs gelés par une MAEC.
- La conversion PP → autre culture entre N-1 et N.
- Le suivi des prairies de compensation sur 5 ans, avec alerte en cas de retournement.

**Déclaratif ou externe** : l'activation régionale (publiée par l'administration), le ratio régional et la notification individuelle.

### 5.3 BCAE 4 : bandes tampons le long des cours d'eau (B4)

**Qui est concerné**

- Les exploitants qui ont des terres agricoles **à moins de 5 m d'un cours d'eau** de la carte « cours d'eau BCAE 2026 ».
- Carte prévue à l'article 3 de l'arrêté du 12 mai 2025 modifié, publiée sur Géoportail : `geoportail.gouv.fr/donnees/cours-eau-bcae-2026`.

Source : B4 p.2.

**Largeur**

- **5 m minimum**, sans traitement phytopharmaceutique ni fertilisation, enherbée.
- En **zone vulnérable nitrates**, la largeur est celle de l'arrêté nitrates et **peut atteindre 10 m**.
- La largeur compte le chemin et/ou la ripisylve qui longent le cours d'eau. S'ils font moins de 5 m, une bande complète la largeur.
- Les dispositifs tampons végétalisés en sortie de drainage peuvent empiéter s'ils sont à **au moins 1 m de la berge**.
- Les ZNT s'appliquent aussi, mais sont contrôlées au titre de la santé végétale et non de la BCAE 4.

Source : B4 p.3.

**Couvert**

- Herbacé, arbustif ou arboré ; couvrant, permanent, présent **toute l'année**. Sol nu interdit, sauf chemins.
- Sont exclus : friches, espèces invasives, **switchgrass**, **miscanthus** (à détruire).
- Légumineuses **pures** interdites à l'implantation ; acceptées en mélange avec des graminées. Les légumineuses pures déjà en place sont conservées.
- Cultures pérennes déjà implantées : enherbement complet sur 5 m minimum.
- Jachères faune sauvage, fleuries ou mellifères acceptées si elles suivent le cahier des charges départemental.
- **Annexe 1** (B4 p.7-8) : 12 graminées, 20 légumineuses (en mélange uniquement), 22 dicotylédones autorisées. Restrictions en Corse dans l'aire de l'AOP Miel de Corse.
- **Annexe 2** (B4 p.9) : 14 espèces invasives.

Source : B4 p.4-5, p.7-9.

**Entretien**

- Interdits : fertilisants minéraux ou organiques, phyto (sauf lutte obligatoire par arrêté préfectoral, article L.251-8 du CRPM), entreposage de matériel, stockage (récoltes, fumier), **labour** (sauf dérogation préfectorale contre une espèce invasive).
- Autorisés : amendements calciques et magnésiens, ruches, travail superficiel, broyage et fauche. L'arrêté du 26 mars 2004 sur la date de broyage s'applique par ailleurs.

Source : B4 p.5.

**Grille de réductions** (B4 p.6)

| Non-conformité | 1er constat | 2e constat |
|---|---|---|
| Pas de bande, uniquement sur des cours d'eau **nouvellement qualifiés BCAE en 2026** | Alerte informative | Alerte informative |
| Pas de bande sur une portion du linéaire (autres cours d'eau) | 5 % | 15 % |
| Pas de bande le long de tous les linéaires | Intentionnelle | Intentionnelle |
| Largeur insuffisante sur une partie du linéaire | 3 % | 9 % |
| Pratique d'entretien interdite | 3 % | 9 % |

**Calculable automatiquement**

- L'intersection des géométries de parcelles avec un tampon de 5 m (ou de la largeur zone vulnérable) autour de la couche des cours d'eau BCAE 2026.
- La liste des parcelles concernées et le linéaire riverain.
- La présence d'une parcelle BTA adjacente et sa largeur approximative (surface / longueur).
- Le contrôle des interventions enregistrées : alerte si un traitement phyto, une fertilisation ou un labour est saisi sur une BTA ou sur la bande des 5 m d'une parcelle riveraine.
- La détection de miscanthus ou de switchgrass en bord de cours d'eau.

**Déclaratif ou observation terrain** : nature et couverture réelle du couvert, espèces semées (à confronter aux annexes 1 et 2), stockage, largeur réelle mesurée, chemins et ripisylve, largeur applicable en zone vulnérable (arrêté régional).

### 5.4 BCAE 6 : couverture minimale des sols en période sensible (B6 ; PRES p.29)

Toutes les exploitations, en Métropole et dans les DOM.

**En zone vulnérable**

- Couverture végétale, couverts autorisés, dates d'implantation et de destruction selon le **PAN/PAR** (programmes d'actions nitrates national et régional) en vigueur le jour du contrôle.
- Le contrôle porte sur chaque îlot en zone vulnérable.
- Hors de la période de présence obligatoire, le contrôle se fait sur le **cahier d'enregistrement**. Il doit contenir :
  - l'identification et la surface de la parcelle ;
  - la culture principale et sa date de récolte ;
  - la gestion des résidus pendant l'interculture ;
  - la gestion des repousses et les dates de destruction ;
  - les semis d'interculture : espèces, dates d'implantation et de destruction.
- Les dérogations du PAR (bilan azoté post-récolte, analyse de sol…) doivent être justifiées.
- Pas de cumul des réductions entre ERMG nitrates et BCAE 6.

Source : B6 p.2-3.

**Hors zone vulnérable** (B6 p.3)

| Situation | Exigence |
|---|---|
| TA en **interculture longue** (de la récolte d'une culture principale au semis de la culture principale de l'année suivante) | Couverture végétale pendant **6 semaines consécutives**, choisies par l'agriculteur **entre le 1er septembre et le 30 novembre**, pour toute l'exploitation. Couvert semé, repousses, mulch (éventuellement enfoui superficiellement), cannes ou chaumes. |
| **Jachères** | Les 6 semaines d'automne, plus un couvert pendant **au moins 6 mois couvrant le 31 mai et le 31 août**. |
| Arrachage de vergers, de vignes ou de houblon | Couvert (implanté ou spontané) présent **au 31 mai**. |

**Déclaration telepac** (PRES p.29)

- Choisir la **période de présence du couvert hivernal** hors zone vulnérable : au moins 6 semaines entre le 1er septembre et le 30 novembre 2026.
- La liste propose les périodes qui **débutent entre le 01/09/2026 et le 20/10/2026**.
- Choisir « non concerné » si l'exploitation est entièrement en zone vulnérable ou n'a pas d'interculture longue.

**Grille de réductions** (B6 p.4)

| Non-conformité | 1er constat | 2e constat |
|---|---|---|
| Zone vulnérable : couverture partielle, dates ou durée non respectées, couvert non autorisé | 3 % | 9 % |
| Hors zone vulnérable : 6 semaines non respectées ; jachère sans semis ni couvert spontané au 31 mai ; jachère restant en place ou suivie d'une culture de printemps 2026 sans 6 semaines de couverture | 3 % | 9 % |
| Arrachage sans couvert au 31 mai | 5 % | 15 % |

**Calculable automatiquement**

- Le repérage des intercultures longues à partir de la succession des cultures : culture N récoltée, puis culture de printemps N+1.
- La couverture de la fenêtre déclarée par les interventions de semis et de destruction de couvert.
- Pour les jachères : la présence d'un couvert du 31 mai au 31 août.
- La zone vulnérable par intersection géographique, si la couche est disponible.
- La production du **cahier d'enregistrement** à partir des interventions.

**Déclaratif** : choix de la fenêtre de 6 semaines, présence réelle du couvert (repousses, chaumes), dérogations du PAR, règles du PAR (dates par région, non fournies ici).

### 5.5 BCAE 8 : éléments du paysage et taille des haies (B8)

**Obligation de maintien** (B8 p.3-4, p.8-9)

- Maintien des haies, mares et bosquets sur toute la SAU. Telepac fournit une couche graphique de ces éléments.
- **Haie** : unité linéaire de végétation (hors cultures) d'une **largeur maximale de 20 m**, avec au moins 2 éléments parmi arbustes, arbres et autres ligneux.
- Sont **à maintenir** toutes les haies d'une **largeur ≤ 10 m en tout point** au sein d'un îlot, sous le contrôle de l'agriculteur. Pas de hauteur minimale ni maximale.
- **Une discontinuité de plus de 5 m coupe la haie.**
- Les alignements composés uniquement d'arbres et les bosquets ne sont pas des haies.
- Exploitation du bois, coupe à blanc (ponctuelle, pas chaque année, avec des rejets vérifiés ensuite) et recépage sont autorisés.

**Avant l'entrée en vigueur du Régime unique de la haie (RUH)** : la suppression est permise après **déclaration préalable à la DDT(M)** dans trois cas (B8 p.5-6).

- **Cas 1, destruction sans replantation**
  - Arrêté du 14 mars 2023.
  - Nouveau chemin d'accès d'au plus **10 m** de large.
  - Bâtiment avec permis de construire.
  - Gestion sanitaire décidée par l'administration.
  - DFCI (défense de la forêt contre les incendies).
  - Réhabilitation d'un fossé.
  - Aménagement foncier lié à des travaux d'utilité publique, avec conseil environnemental.
- **Cas 2, déplacement avec replantation d'un linéaire équivalent**
  - Dans la limite de **2 % du linéaire de l'exploitation ou 5 m par campagne**, **sans déclaration préalable**.
  - Pour un meilleur emplacement environnemental, sur prescription d'un organisme reconnu.
  - Lors d'un transfert de parcelles : réimplantation sur ou en bordure des parcelles d'origine, ou ailleurs si les parcelles contiguës sont regroupées, **dans les 12 mois** suivant le transfert.
- **Cas 3, remplacement au même endroit.**

**Après l'entrée en vigueur du RUH** (prévue en **juin 2026**, loi du 25 mars 2025) :

- toute destruction, **quelle que soit la longueur**, passe par une déclaration unique préalable au **Guichet unique de la haie** (portail numérique) ;
- il faut respecter l'éventuelle autorisation unique.

Source : B8 p.2, p.6, p.8.

**Mares et bosquets** (B8 p.8-9)

- À maintenir : mares **≤ 50 ares** et bosquets **≤ 50 ares**. Il n'y a plus de seuil minimal de 10 ares depuis 2023.
- **Bosquet** : arbres ou arbustes non linéaires dont les couronnes se chevauchent.
  - Déplacement possible sur autorisation préalable de la DDT(M), seulement dans des cas limités : bâtiment, sanitaire, DFCI, fossé, travaux d'utilité publique, aménagement foncier.
  - Replantation d'un seul tenant, d'une surface au moins égale, à proximité.
- **Mare** : étendue d'eau ≤ 50 ares, hors réservoirs plastique ou béton. La ripisylve jusqu'à 10 m de large peut être incluse. Le comblement est interdit.

**Interdiction de taille** (B8 p.9-10)

- Pas de taille des haies ni de coupe d'arbres **du 16 mars au 15 août inclus**.
- Concerne tous les arbres et haies en bordure ou sur les parcelles, **numérisés ou non** : arbres isolés, alignements, haies, bosquets.
- Ne concerne pas les taillis à courte rotation ni les vergers.
- Entretien au pied de la haie permis, sans tailler les branches.
- Exception de sécurité sur injonction d'une autorité extérieure ; garder la trace.

**Grilles de réductions** (B8 p.11-13)

| Non-conformité | 1er constat | 2e constat |
|---|---|---|
| Haie supprimée ≤ 1 % du linéaire total | Alerte informative | — |
| > 1 % et ≤ 3 % (ou ≤ 20 m) | 1 % | 3 % |
| > 3 % et ≤ 10 % (ou 20 à 60 m) | 3 % | 9 % |
| > 10 % et ≤ 20 % (ou 60 à 100 m) | 5 % | 15 % |
| > 20 % (et > 100 m) | Intentionnelle | Intentionnelle |
| Pas de déclaration préalable (avant RUH) pour un déplacement, un remplacement ou une destruction pourtant conformes | 1 % (sur toutes les aides soumises) | 3 % |
| Mare ou bosquet ≤ 1 % de la surface | Alerte informative | — |
| > 1 % et ≤ 3 % (ou ≤ 1 are) pour chaque catégorie | 1 % | 3 % |
| > 3 % et ≤ 10 % (ou 1 à 5 ares) pour au moins une catégorie | 3 % | 9 % |
| > 10 % et ≤ 20 % (ou 5 à 10 ares) | 5 % | 15 % |
| > 20 % (et > 10 ares) | Intentionnelle | Intentionnelle |
| Destruction de bosquet sans déclaration préalable | 1 % | 3 % |
| **Taille entre le 16 mars et le 15 août** | 3 % | 9 % |

Pour les seuils « ≤ 20 % OU ≤ 100 m » et « ≤ 20 % OU ≤ 10 ares », on applique le critère **le plus favorable** à l'exploitant. Les opérations dérogatoires réglementaires ne sont pas des non-conformités.

**Calculable automatiquement**

- Le linéaire total de haies de l'exploitation, à partir des SNA du RPG.
- La comparaison des linéaires et des surfaces de mares et bosquets entre deux campagnes, et l'écart en % et en m ou ares, pour estimer la tranche de réduction.
- Le contrôle du seuil de 2 % ou 5 m de déplacement sans déclaration.
- Le **contrôle calendaire** : alerte sur toute intervention de taille, d'élagage ou d'abattage saisie entre le 16 mars et le 15 août, sauf sur les parcelles TCR ou en verger.
- Le contrôle de la largeur de haie (≤ 10 m) et des discontinuités (> 5 m) si les géométries sont fines.

**Déclaratif** : déclarations préalables à la DDT(M) ou au Guichet unique, motif dérogatoire, injonction de sécurité, coupe à blanc et reprise des rejets.

### 5.6 BCAE 9 : prairies sensibles en Natura 2000 (B9)

**Qui est concerné**

- Les exploitants qui ont des PP désignées **sensibles** sur la carte Géoportail : `geoportail.gouv.fr/donnees/prairies-sensibles-BCAE`.

Source : B9 p.2.

**Obligation**

- Ni **conversion** vers un autre couvert ni **labour**, y compris un labour suivi d'un ré-ensemencement.
- Les PP sensibles converties ou labourées les années antérieures doivent être remises ou maintenues en herbe. C'est vérifié chaque année.
- Un travail superficiel visant à restaurer le couvert est autorisé.

Source : B9 p.3.

**Écorégime** : sur ces prairies, l'**absence de phyto** est requise pour qu'elles comptent dans le non-labour de la voie des pratiques (DEC p.7 ; PRES p.30).

**Exemptions** (B9 p.3-6)

- **a) Campagnols**
  - Parcelles situées en zone de lutte obligatoire (arrêté préfectoral pris en application de l'arrêté du 14 mai 2014).
  - Labour sans demande préalable.
  - Preuve de l'invasion par **photos géolocalisées et horodatées**.
  - Le ré-ensemencement en herbe est obligatoire : il est vérifié sur 100 % des parcelles.
- **b) Système significativement herbager**
  - Conditions : SAU avec **au moins 75 % de PP**, **et** au moins **25 % de prairies sensibles** **ou** au moins **10 ha** de prairies sensibles. Le calcul se fait sur les **surfaces graphiques**.
  - Droit : retourner **au plus 25 % des prairies sensibles, dans la limite de 40 ha** sur l'ensemble de la programmation.
  - Si les prairies sensibles font au moins 75 % de la SAU : pas de demande préalable.
  - Sinon : **demande préalable** à la DDT(M).
  - Dans les deux cas, une **évaluation des incidences Natura 2000** (EIN) est exigée là où le département l'impose. Une EIN défavorable empêche la dérogation.

**Grille de réductions** (B9 p.7)

| Écart (surface convertie ou labourée / surface en prairie sensible) | 1er constat | 2e constat |
|---|---|---|
| ≤ 3 % ou ≤ 1 ha | 1 % | 3 % |
| > 3 % et ≤ 20 %, et > 1 ha | 3 % | 9 % |
| > 20 % et ≤ 50 %, et > 1 ha | 5 % | 15 % |
| > 50 %, et > 1 ha | Intentionnelle | Intentionnelle |

**Calculable automatiquement**

- L'intersection des parcelles avec la couche des prairies sensibles et la surface sensible par parcelle.
- L'alerte sur toute intervention de labour ou de traitement phyto saisie sur une parcelle sensible.
- L'alerte sur un changement de culture PP → autre.
- L'éligibilité à l'exemption « herbager » : % de PP et de PS dans la SAU graphique, hectares de PS, plafond de 25 % et 40 ha cumulé sur la programmation.
- L'écart en % et en ha, et la tranche de réduction.

**Déclaratif ou externe** : zone de lutte campagnol et photos, autorisation de la DDT(M), EIN et zones où elle est obligatoire.

---

## 6. Effectifs animaux et lien avec l'ICHN (PRES p.3-4, p.12, p.24-27)

**Quand déclarer les effectifs** : dans les cas suivants.

- ICHN.
- Aide aux légumineuses fourragères (seuil de 5 UGB).
- Certaines MAEC.
- Aide AB pour certains couverts.
- Aide de base, redistributive et écorégime quand l'exploitation déclare des **SPL** et/ou des **chênaies ou châtaigneraies (CAE/CEE)**, car un taux de chargement minimal s'applique.

Les **bovins ne sont pas à déclarer** : ils sont connus par l'EDE.

**Bloc 1, hors porcins et volailles** : animaux présents **30 jours consécutifs incluant le 31 mars 2026**, ou présents au 15 mai 2026 pour un exploitant installé après le 31 mars. Les ovins et caprins sont à redéclarer même si une demande d'aide ovine ou caprine a été déposée.

| Catégorie | UGB par tête |
|---|---|
| Ovins de plus d'1 an ou brebis ayant déjà mis bas | 0,15 |
| Caprins de plus d'1 an ou chèvres ayant déjà mis bas | 0,15 |
| Équidés de plus de 8 mois, identifiés, non déclarés à l'entraînement | 1,00 |
| Alpagas de plus de 2 ans | 0,30 |
| Lamas de plus de 2 ans | 0,45 |
| Cerfs et biches de plus de 2 ans | 0,33 |
| Daims et daines de plus de 2 ans | 0,17 |

Les coefficients UGB des porcins et volailles ne sont pas donnés.

**Bloc 2, porcins et volailles** : truies reproductrices de plus de 50 kg, autres porcins, poules pondeuses, autres volailles.

- Plein air hors Corse : **effectif moyen du 16 mai 2025 au 15 mai 2026**, ou au 15 mai 2026 en début d'activité.
- Corse : truies présentes au 15 mai 2026 et encore présentes le jour du contrôle. Un tableau à part sert au chargement des chênaies et châtaigneraies : **porcins sortis pour abattage du 1er octobre 2025 au 30 avril 2026**.

**Bloc 3, numéros SIRE (ICHN)**

- Obligatoires si les équidés servent à atteindre le **minimum ICHN** : **5 UGB**, **3 UGB en Corse**, **2 UGB dans les DOM**.
- Jusqu'à **10 numéros SIRE** au-delà de 5 équidés (conseillé).
- Inutiles si l'exploitant répond Oui à la question « Détenez-vous par ailleurs des UGB bovines… ».

**Bloc 4, transhumance (hors bovins)**

- Animaux envoyés ou reçus en estive ou en hivernage (hiver 2025/2026), avec l'identité de l'estive ou de l'éleveur d'origine.
- En transhumance progressive, seule la première estive est saisie.
- On ne peut pas envoyer plus d'animaux d'une espèce que l'effectif déclaré au bloc 1, ni déclarer plus de jours d'estive que de jours dans l'année.
- L'effectif reste modifiable pendant la période de modification.

**ICHN, ce qui est dit** (PRES p.12)

- Case ICHN.
- Numéros fiscaux du demandeur ou de chaque associé.
- Pension de réversion du régime agricole ou indemnités journalières de la MSA, avec justificatif (sauf Mayotte et Martinique).
- **Non trouvé** : montants, zonage, plages de chargement et règles détaillées. Ils renvoient à la notice ICHN, absente du dossier.

**Pour l'aide aux légumineuses fourragères** : les transhumants et les bovins de moins de 6 mois ne comptent pas. Un éleveur sous contrat doit déposer un dossier PAC avec ses effectifs hors bovins, même s'il ne demande pas d'aide (COUP p.3).

**Calculable** : UGB hors bovins = Σ effectifs × coefficients. Les UGB bovines viennent de la BDNI/EDE, que Fourmy devra importer ou faire saisir.

---

## 7. Autres informations utiles de l'écran « Autres obligations » (PRES p.28-31)

- Accord pour transmettre les données à **CartoBio** (AB, écorégime bio).
- Choix de l'**interlocuteur agréé ISN** (indemnité de solidarité nationale) quand l'exploitation a des prairies.
- Période de couvert hivernal hors zone vulnérable (BCAE 6).
- BCAE 7 : choix entre diversification et rotation, ou exemption. L'exemption pour une **SAU < 30 ha** existe à partir de 2026 (non traitée ici, déjà couverte ailleurs).
- MAEC avec interdiction ou réduction de phyto : bilan IFT 2024/2025 à transmettre.
- Restitution des situations BCAE 1 (Hauts-de-France) et BCAE 9.

## 8. Récapitulatif « non trouvé »

- Valeur et convergence des DPB, surface minimale.
- Définition détaillée de l'agriculteur actif (notice « Éligibilité du demandeur » absente).
- Montants €/ha de l'aide de base, du redistributif et des niveaux base, supérieur et AB de l'écorégime.
- Montant forfaitaire de l'ACJA.
- Montants et plafonds des MAEC, de la CAB et de la MAB (notices de mesure et de territoire).
- Taux de chargement minimal pour SPL et CAE/CEE.
- Règles et montants de l'ICHN.
- Coefficients UGB des porcins et volailles.
- Classement code culture → bloc du barème TA (dans *Cultures et précisions*, à ré-extraire).


*Les PDF cités ont été téléchargés de telepac.agriculture.gouv.fr (« Formulaires et notices 2026 », « Conditionnalité ») le 08/12/2026. Comme les pièces HVE et AB, ils sont gardés en local dans `docs/pac/`, hors du dépôt (`.gitignore`) ; seules les synthèses sont versionnées.*
