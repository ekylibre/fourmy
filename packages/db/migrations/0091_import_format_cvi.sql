-- Vigne, lot VI2 (claudedocs/conception_vigne.md §4.1) : le CVI (fiche de
-- compte des Douanes, CSV) devient un format de fichier importable.
ALTER TABLE import_files DROP CONSTRAINT import_files_format_check;
ALTER TABLE import_files ADD CONSTRAINT import_files_format_check
  CHECK (format IN ('daplos', 'geofolia', 'telepac', 'cvi'));
ALTER TABLE import_runs DROP CONSTRAINT import_runs_format_check;
ALTER TABLE import_runs ADD CONSTRAINT import_runs_format_check
  CHECK (format IN ('daplos', 'geofolia', 'telepac', 'cvi'));
