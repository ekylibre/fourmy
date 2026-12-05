-- Chai, lot VI10 (claudedocs/conception_vigne.md §3.4, §5.4) : opérations de
-- vinification. Le bloc `cellar` d'une intervention de forme `cellar` garde
-- l'opération saisie et résolue : sources et volumes prélevés, destinations
-- et lots créés (pressurage), pertes, inventaire, lots passés en vin.
-- Les mouvements, les lots enfants et `lot_lineage` sont écrits par l'API à
-- la réalisation. Numéro 0099 : 0097 et 0098 portent le provisioning.
ALTER TABLE interventions ADD COLUMN IF NOT EXISTS cellar jsonb;
