-- Vigne, lot VI7 (claudedocs/conception_vigne.md §5.1, §5.2, §3.5) :
-- interventions au vignoble.

-- Options métier de la procédure (mode de taille, zone désherbée…), contrôlées
-- par le catalogue. `purposes` reste réservé aux motifs de traitement.
-- Nullable : les chargeurs (fixtures, démo) insèrent des lignes complètes ; NULL vaut « aucune ».
ALTER TABLE interventions ADD COLUMN options text[] DEFAULT '{}';

-- Données propres à la vigne : yeux francs laissés par pied à la taille (CG-4).
ALTER TABLE interventions ADD COLUMN vine jsonb;

-- Constats des règles d'appellation (Cognac) à la saisie, comme
-- `certification_check` : ils avertissent, ils ne bloquent jamais (V9).
ALTER TABLE interventions ADD COLUMN appellation_check jsonb;
