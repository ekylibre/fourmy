import { Hono } from "hono";
import { containerBatch, containerCorrectionWrite, containerCreate, containerMove, containerPlacementWrite, containerRetire, containerUpdate } from "@fourmy/contracts";
import { requireOwner, type Env } from "../context.js";
import { db } from "../db.js";
import { listPlacesAt } from "../repos/places.js";
import {
  listContainersAt,
  containerContentsAt,
  placeContainer,
  correctContainer,
  createContainer,
  createContainerBatch,
  updateContainer,
  retireContainer,
  moveContainer,
} from "../repos/containers.js";
import { stockAt } from "../repos/stock.js";
import { containerCompositionAt } from "../repos/cellar-operations.js";
import { snapshotAt } from "../repos/snapshot.js";
import { atOrNow, domainCtx, problem, uuidParam } from "./helpers.js";

/** Snapshot, bâtiments, cuves et stocks (FR-TIME-1, FR-STK-1, US-3, US-9). */
export const inventoryRoutes = new Hono<Env>()
  .get("/snapshot", async (c) => {
    const snap = await snapshotAt(db(), c.get("farmId"), atOrNow(c));
    if (!c.get("external")) return c.json(snap);
    // Accès restreint (lot AM3) : ouvert avec le parcellaire ; les autres modules seulement s'ils sont ouverts.
    const m = c.get("grant").modules;
    return c.json({
      ...snap,
      places: m.farm === "none" ? [] : snap.places,
      containers: m.stocks === "none" ? [] : snap.containers,
      equipments: m.equipments === "none" ? [] : snap.equipments,
    });
  })
  .get("/places", async (c) => {
    const items = await listPlacesAt(db(), c.get("farmId"), atOrNow(c));
    return c.json({ items, nextCursor: null });
  })
  .get("/containers", async (c) => {
    const items = await listContainersAt(db(), c.get("farmId"), atOrNow(c));
    return c.json({ items, nextCursor: null });
  })
  // Contenants du chai (lot VI8) : création, série de fûts, modification, réforme.
  .post("/containers", requireOwner, async (c) => {
    const parsed = containerCreate.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return problem(c, 400, "Corps invalide", parsed.error.message);
    return c.json(await createContainer(db(), c.get("farmId"), domainCtx(c), parsed.data), 201);
  })
  .post("/containers/batch", requireOwner, async (c) => {
    const parsed = containerBatch.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return problem(c, 400, "Corps invalide", parsed.error.message);
    const items = await createContainerBatch(db(), c.get("farmId"), domainCtx(c), parsed.data);
    return c.json({ items }, 201);
  })
  .patch("/containers/:id", requireOwner, async (c) => {
    const parsed = containerUpdate.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return problem(c, 400, "Corps invalide", parsed.error.message);
    return c.json(await updateContainer(db(), c.get("farmId"), domainCtx(c), uuidParam(c, "id"), parsed.data));
  })
  .post("/containers/:id/retire", requireOwner, async (c) => {
    const parsed = containerRetire.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return problem(c, 400, "Corps invalide", parsed.error.message);
    return c.json(await retireContainer(db(), c.get("farmId"), domainCtx(c), uuidParam(c, "id"), parsed.data));
  })
  // Déplacement daté vers un autre lieu (issue #230, D8).
  .post("/containers/:id/move", requireOwner, async (c) => {
    const parsed = containerMove.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return problem(c, 400, "Corps invalide", parsed.error.message);
    return c.json(await moveContainer(db(), c.get("farmId"), domainCtx(c), uuidParam(c, "id"), parsed.data));
  })
  .get("/containers/:id/contents", async (c) =>
    c.json(await containerContentsAt(db(), c.get("farmId"), uuidParam(c, "id"), atOrNow(c))),
  )
  // Composition d'un contenu jusqu'aux plantations : cépage, cru, millésime, parcelle (lot VI10).
  .get("/containers/:id/composition", async (c) => c.json(await containerCompositionAt(db(), c.get("farmId"), uuidParam(c, "id"), atOrNow(c))))
  .patch("/containers/:id/placement", requireOwner, async (c) => {
    const parsed = containerPlacementWrite.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return problem(c, 400, "Corps invalide", parsed.error.message);
    return c.json(await placeContainer(db(), c.get("farmId"), domainCtx(c), uuidParam(c, "id"), parsed.data));
  })
  .post("/containers/:id/corrections", requireOwner, async (c) => {
    const parsed = containerCorrectionWrite.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success) return problem(c, 400, "Corps invalide", parsed.error.message);
    return c.json(await correctContainer(db(), c.get("farmId"), domainCtx(c), uuidParam(c, "id"), parsed.data));
  })
  .get("/stock", async (c) => {
    const items = await stockAt(db(), c.get("farmId"), {
      at: atOrNow(c),
      articleId: c.req.query("article") ? uuidParam(c, "article", "query") : undefined,
      locationId: c.req.query("place") ? uuidParam(c, "place", "query") : undefined,
    });
    return c.json({ items, nextCursor: null });
  });
