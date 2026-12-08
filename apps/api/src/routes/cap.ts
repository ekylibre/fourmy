import { Hono } from "hono";
import { capDeclarationStatus } from "@fourmy/contracts";
import type { Env } from "../context.js";
import { db } from "../db.js";
import { getCapDeclaration, listCapDeclarations } from "../repos/cap-declarations.js";
import { BadRequest, intQuery } from "./helpers.js";

/**
 * Déclaration PAC (lot PA2, claudedocs/conception_pac.md §9) : lecture par
 * les membres de la ferme. Préparation, contrôles et écriture du dossier
 * viennent aux lots suivants.
 */
export const capRoutes = new Hono<Env>()
  .get("/cap/declarations", async (c) => c.json(await listCapDeclarations(db(), c.get("farmId"))))
  .get("/cap/declarations/:year", async (c) => {
    const year = intQuery(c.req.param("year"), 0, 2000, 2100, "year");
    const status = capDeclarationStatus.safeParse(c.req.query("status") ?? "filed");
    if (!status.success) throw new BadRequest("status : draft, filed ou archived.");
    return c.json(await getCapDeclaration(db(), c.get("farmId"), year, status.data));
  });
