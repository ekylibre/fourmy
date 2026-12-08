import { Hono } from "hono";
import { capDeclarationStatus } from "@fourmy/contracts";
import type { Env } from "../context.js";
import { db } from "../db.js";
import { getCapDeclaration, listCapDeclarations } from "../repos/cap-declarations.js";
import { exportCapDeclaration } from "../repos/cap-export.js";
import { BadRequest, intQuery } from "./helpers.js";

/**
 * Déclaration PAC (lot PA2, claudedocs/conception_pac.md §9) : lecture par
 * les membres de la ferme ; réexport du dossier déposé au format telepac
 * (lot PA3). Préparation et contrôles viennent aux lots suivants.
 */
export const capRoutes = new Hono<Env>()
  .get("/cap/declarations", async (c) => c.json(await listCapDeclarations(db(), c.get("farmId"))))
  .get("/cap/declarations/:year", async (c) => {
    const year = intQuery(c.req.param("year"), 0, 2000, 2100, "year");
    const status = capDeclarationStatus.safeParse(c.req.query("status") ?? "filed");
    if (!status.success) throw new BadRequest("status : draft, filed ou archived.");
    return c.json(await getCapDeclaration(db(), c.get("farmId"), year, status.data));
  })
  // Dossier telepac (ISO-8859-1) de la déclaration déposée ; remarques d'écriture en en-tête.
  .get("/cap/declarations/:year/export.xml", async (c) => {
    const year = intQuery(c.req.param("year"), 0, 2000, 2100, "year");
    const file = await exportCapDeclaration(db(), c.get("farmId"), year);
    return c.body(file.bytes, 200, {
      "content-type": "application/xml; charset=ISO-8859-1",
      "content-disposition": `attachment; filename="${file.fileName}"`,
      "x-export-warnings": encodeURIComponent(file.warnings.join(" | ")),
      "cache-control": "private, no-cache",
    });
  });
