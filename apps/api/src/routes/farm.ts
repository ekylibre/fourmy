import { Hono } from "hono";
import type { Env } from "../context.js";
import { parcelRoutes } from "./parcels.js";
import { capRoutes } from "./cap.js";
import { vineRoutes } from "./vine.js";
import { inventoryRoutes } from "./inventory.js";
import { placeRoutes } from "./places.js";
import { registerRoutes } from "./registers.js";
import { trackRoutes } from "./tracks.js";
import { interventionRoutes } from "./interventions.js";
import { proposalRoutes } from "./proposals.js";
import { syncRoutes } from "./sync.js";
import { importRoutes } from "./imports.js";
import { articleRoutes } from "./articles.js";
import { plan3dRoutes } from "./plan3d.js";
import { peopleRoutes } from "./people.js";
import { memberRoutes } from "./members.js";
import { integrationRoutes } from "./integrations.js";
import { agrirouterRoutes } from "./agrirouter.js";
import { procedureRoutes } from "./procedures.js";
import { phytoRoutes } from "./phyto.js";
import { activityRoutes } from "./activities.js";
import { certificationRoutes } from "./certifications.js";
import { certificationControlRoutes } from "./certification-controls.js";
import { cropPlanRoutes } from "./crop-plans.js";
import { technicalItineraryRoutes } from "./technical-itineraries.js";
import { plannedInterventionRoutes } from "./planned-interventions.js";
import { itkWorkRoutes } from "./itk-work.js";
import { priceRoutes } from "./prices.js";
import { equipmentRoutes } from "./equipments.js";
import { maintenanceRoutes } from "./maintenance.js";
import { crewTemplateRoutes } from "./crew-templates.js";
import { remoteSensingRoutes } from "./remote-sensing.js";
import { cropModelRoutes } from "./crop-model.js";
import { prescriptionRoutes } from "./prescriptions.js";
import { fertilizerRoutes } from "./fertilizers.js";
import { seedRoutes } from "./seeds.js";
import { fertilizationRoutes } from "./fertilization.js";
import { farmProfileRoutes } from "./farm-profile.js";
import { ignRoutes } from "./ign.js";
import { accessRoutes } from "./accesses.js";

/**
 * Routes métier sous `/api/v1/farms/:farmId` (architecture §5.1), découpées
 * par domaine.
 */
export const farmRoutes = new Hono<Env>()
  .route("/", farmProfileRoutes)
  .route("/", accessRoutes)
  .route("/", ignRoutes)
  .route("/", parcelRoutes)
  .route("/", vineRoutes)
  .route("/", activityRoutes)
  .route("/", certificationRoutes)
  .route("/", certificationControlRoutes)
  .route("/", cropPlanRoutes)
  .route("/", capRoutes)
  .route("/", technicalItineraryRoutes)
  .route("/", plannedInterventionRoutes)
  .route("/", itkWorkRoutes)
  .route("/", priceRoutes)
  .route("/", equipmentRoutes)
  .route("/", maintenanceRoutes)
  .route("/", inventoryRoutes)
  .route("/", placeRoutes)
  .route("/", registerRoutes)
  .route("/", trackRoutes)
  .route("/", interventionRoutes)
  .route("/", proposalRoutes)
  .route("/", crewTemplateRoutes)
  .route("/", syncRoutes)
  .route("/", importRoutes)
  .route("/", articleRoutes)
  .route("/", plan3dRoutes)
  .route("/", remoteSensingRoutes)
  .route("/", cropModelRoutes)
  .route("/", prescriptionRoutes)
  .route("/", fertilizerRoutes)
  .route("/", seedRoutes)
  .route("/", fertilizationRoutes)
  .route("/", peopleRoutes)
  .route("/", memberRoutes)
  .route("/", integrationRoutes)
  .route("/", agrirouterRoutes)
  .route("/", procedureRoutes)
  .route("/", phytoRoutes);
