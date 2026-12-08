/**
 * @fourmy/importers — imports de fichiers agricoles (EDI DAPLOS, export JSON
 * de Geofolia, dossier PAC XML de TelePAC, CVI des Douanes) vers un modèle commun, sans accès
 * à la base ni au réseau (claudedocs/conception_import_onboarding.md §4).
 * Le rapprochement avec la ferme et l'écriture se font dans l'API.
 */
export * from "./model.js";
export * from "./errors.js";
export * from "./detect.js";
export * from "./aee.js";
export * from "./geo.js";
export * from "./readers.js";
export * from "./preview.js";
export * from "./geofolia.js";
export * from "./interventions.js";
export * from "./covers.js";
export * from "./telepac.js";
export * from "./telepac-write.js";
export * from "./daplos.js";
export * from "./cvi.js";

import { registerReader } from "./readers.js";
import { readGeofolia } from "./geofolia.js";
import { readTelepac } from "./telepac.js";
import { readDaplos } from "./daplos.js";
import { readCvi } from "./cvi.js";

// Lecteurs disponibles (lots IM2 à IM4).
registerReader("geofolia", readGeofolia);
registerReader("telepac", readTelepac);
registerReader("daplos", readDaplos);
registerReader("cvi", readCvi);
