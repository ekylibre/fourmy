import { Hono } from "hono";
import { placeCreate, placeRename, placeRetire, placeVersionWrite } from "@fourmy/contracts";
import { requireOwner, type Env } from "../context.js";
import { db } from "../db.js";
import { createPlace, deletePlace, identifyBuildings, placeSummary, renamePlace, retirePlace, retirePreview, StaleRetire, writePlaceVersion } from "../repos/places.js";
import { atOrNow, domainCtx, problem, uuidParam } from "./helpers.js";

/**
 * Bâtiments, locaux et lieux de stockage (issue #230) : identification d'un
 * bâtiment IGN au clic, création, renommage, versions datées, retrait daté,
 * suppression.
 * Lecture pour tous les membres, écriture pour le propriétaire (N1).
 * `GET /places` (lieux à une date) reste dans inventory.ts.
 */
export const placeRoutes = new Hono<Env>()
  .get("/places/identify", async (c) => {
    const lat = Number(c.req.query("lat"));
    const lon = Number(c.req.query("lon"));
    if (!Number.isFinite(lat) || !Number.isFinite(lon)) return problem(c, 400, "Paramètres invalides", "lat et lon sont requis.");
    return c.json(await identifyBuildings(db(), c.get("farmId"), lat, lon));
  })
  .get("/places/:id/summary", async (c) => c.json(await placeSummary(db(), c.get("farmId"), uuidParam(c, "id"), atOrNow(c))))
  .post("/places", requireOwner, async (c) => {
    const parsed = placeCreate.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return problem(c, 400, "Corps invalide", parsed.error.message);
    return c.json(await createPlace(db(), c.get("farmId"), domainCtx(c), parsed.data), 201);
  })
  .patch("/places/:id", requireOwner, async (c) => {
    const parsed = placeRename.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return problem(c, 400, "Corps invalide", parsed.error.message);
    return c.json(await renamePlace(db(), c.get("farmId"), domainCtx(c), uuidParam(c, "id"), parsed.data));
  })
  .post("/places/:id/versions", requireOwner, async (c) => {
    const parsed = placeVersionWrite.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return problem(c, 400, "Corps invalide", parsed.error.message);
    return c.json(await writePlaceVersion(db(), c.get("farmId"), domainCtx(c), uuidParam(c, "id"), parsed.data));
  })
  // Retrait daté (D7) : aperçu de ce qu'il faut déplacer, puis retrait en une transaction.
  .get("/places/:id/retire-preview", async (c) => {
    const on = c.req.query("on") ?? "";
    if (!/^\d{4}-\d{2}-\d{2}$/.test(on)) return problem(c, 400, "Paramètres invalides", "on (AAAA-MM-JJ) est requis.");
    return c.json(await retirePreview(db(), c.get("farmId"), uuidParam(c, "id"), on));
  })
  .post("/places/:id/retire", requireOwner, async (c) => {
    const parsed = placeRetire.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return problem(c, 400, "Corps invalide", parsed.error.message);
    try {
      return c.json(await retirePlace(db(), c.get("farmId"), domainCtx(c), uuidParam(c, "id"), parsed.data));
    } catch (err) {
      if (err instanceof StaleRetire) return c.json({ type: "about:blank", title: "Conflit", status: 409, detail: err.message, preview: err.preview }, 409);
      throw err;
    }
  })
  .delete("/places/:id", requireOwner, async (c) => {
    await deletePlace(db(), c.get("farmId"), domainCtx(c), uuidParam(c, "id"));
    return c.body(null, 204);
  });
