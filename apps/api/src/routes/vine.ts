import { Hono } from "hono";
import { vinePlantingMove, vinePlantingPatch, vineSettings } from "@fourmy/contracts";
import { requireOwner, type Env } from "../context.js";
import { db } from "../db.js";
import {
  getVineSettings,
  listPlantings,
  movePlanting,
  parcelVineSummary,
  patchPlanting,
  plantingHistory,
  putVineSettings,
  vineParcelLayers,
} from "../repos/vine-plantings.js";
import { BadRequest, domainCtx, problem, uuidParam } from "./helpers.js";

/** Date `at` d'une requête : ISO valide, sinon erreur. */
function atOf(raw: string | undefined): string | undefined {
  if (!raw) return undefined;
  if (Number.isNaN(Date.parse(raw))) throw new BadRequest("Paramètre « at » : date ISO attendue.");
  return raw;
}

/**
 * Vigne (lot VI6, claudedocs/conception_vigne.md §6) : plantations à une
 * date, correction datée, déplacement, historique ; résumé et trois surfaces
 * d'une parcelle ; couches de la carte ; réglages viticoles de la ferme.
 * Lecture par tous les membres, écriture par le responsable.
 */
export const vineRoutes = new Hono<Env>()
  .get("/vine/plantings", async (c) => {
    const landParcelId = c.req.query("landParcelId") ? uuidParam(c, "landParcelId", "query") : undefined;
    return c.json({ items: await listPlantings(db(), c.get("farmId"), { at: atOf(c.req.query("at")), landParcelId }) });
  })
  .get("/vine/plantings/:id/history", async (c) => c.json({ items: await plantingHistory(db(), c.get("farmId"), uuidParam(c, "id")) }))
  .patch("/vine/plantings/:id", requireOwner, async (c) => {
    const parsed = vinePlantingPatch.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return problem(c, 400, "Corps invalide", parsed.error.message);
    atOf(parsed.data.at);
    return c.json(await patchPlanting(db(), c.get("farmId"), domainCtx(c), uuidParam(c, "id"), parsed.data));
  })
  .post("/vine/plantings/:id/move", requireOwner, async (c) => {
    const parsed = vinePlantingMove.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return problem(c, 400, "Corps invalide", parsed.error.message);
    atOf(parsed.data.at);
    return c.json(await movePlanting(db(), c.get("farmId"), domainCtx(c), uuidParam(c, "id"), parsed.data.landParcelId, parsed.data.at));
  })
  .get("/vine/parcels", async (c) => c.json({ items: await vineParcelLayers(db(), c.get("farmId"), atOf(c.req.query("at"))) }))
  .get("/vine/parcels/:id/summary", async (c) => c.json(await parcelVineSummary(db(), c.get("farmId"), uuidParam(c, "id"), atOf(c.req.query("at")))))
  .get("/farm/settings/vine", async (c) => c.json(await getVineSettings(db(), c.get("farmId"))))
  .put("/farm/settings/vine", requireOwner, async (c) => {
    const parsed = vineSettings.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return problem(c, 400, "Corps invalide", parsed.error.message);
    return c.json(await putVineSettings(db(), c.get("farmId"), domainCtx(c), parsed.data));
  });
