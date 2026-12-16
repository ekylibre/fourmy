import { Hono, type Context } from "hono";
import type { z } from "zod";
import { capDeclarationStatus, capFixRequest, capIsletWrite, capLandscapeWrite, capParcelWrite, capPrepareRequest, type CapWriteResult } from "@fourmy/contracts";
import { requireOwner, type Env } from "../context.js";
import { db } from "../db.js";
import { getCapDeclaration, listCapDeclarations } from "../repos/cap-declarations.js";
import { capChecks } from "../repos/cap-checks.js";
import { CapBlocking, exportCapDeclaration } from "../repos/cap-export.js";
import {
  applyCapFix,
  createCapIslet,
  createCapLandscape,
  createCapParcel,
  deleteCapObject,
  patchCapIslet,
  patchCapLandscape,
  patchCapParcel,
  StaleCapRevision,
  type CapObject,
} from "../repos/cap-edit.js";
import { prepareCapDeclaration } from "../repos/cap-prepare.js";
import { BadRequest, domainCtx, intQuery, problem, uuidParam } from "./helpers.js";

/**
 * Déclaration PAC (lot PA2, claudedocs/conception_pac.md §9) : lecture par
 * les membres de la ferme ; réexport du dossier déposé au format telepac
 * (lot PA3) ; préparation du brouillon depuis l'assolement par le responsable
 * (lot PA4) ; contrôles aux codes des alertes telepac (lot PA5).
 */
const yearOf = (v: string) => intQuery(v, 0, 2000, 2100, "year");

/** Révision lue, en `If-Match` (« 3 », « "3" » ou « W/"3" »). */
function ifMatch(c: Context<Env>): number | null {
  const m = /^(?:W\/)?"?(\d+)"?$/.exec((c.req.header("if-match") ?? "").trim());
  return m ? Number(m[1]) : null;
}

/** Écriture sur le brouillon : corps validé, révision exigée (428), périmée (412) ; ETag = nouvelle révision. */
async function draftWrite<S extends z.ZodTypeAny>(
  c: Context<Env>,
  schema: S | null,
  run: (year: number, revision: number, body: z.infer<S>) => Promise<CapWriteResult>,
  status: 200 | 201 = 200,
) {
  const year = yearOf(c.req.param("year")!);
  const revision = ifMatch(c);
  if (revision === null) return problem(c, 428, "Révision exigée", "En-tête If-Match : la révision lue de la déclaration.");
  let body: z.infer<S> = undefined as z.infer<S>;
  if (schema) {
    const parsed = schema.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return problem(c, 400, "Corps invalide", parsed.error.message);
    body = parsed.data;
  }
  try {
    const result = await run(year, revision, body);
    return c.json(result, status, { etag: `"${result.revision}"` });
  } catch (err) {
    if (!(err instanceof StaleCapRevision)) throw err;
    return c.json({ type: "about:blank", title: "Révision périmée", status: 412, detail: err.message, current: err.current }, 412, {
      "content-type": "application/problem+json",
    });
  }
}
const OBJECTS: Record<string, CapObject> = { islets: "islets", parcels: "parcels", landscape: "landscape" };
function statusOf(v: string | undefined) {
  const status = capDeclarationStatus.safeParse(v ?? "filed");
  if (!status.success) throw new BadRequest("status : draft, filed ou archived.");
  return status.data;
}

export const capRoutes = new Hono<Env>()
  .get("/cap/declarations", async (c) => c.json(await listCapDeclarations(db(), c.get("farmId"))))
  .get("/cap/declarations/:year", async (c) => {
    return c.json(await getCapDeclaration(db(), c.get("farmId"), yearOf(c.req.param("year")), statusOf(c.req.query("status"))));
  })
  // Contrôles (recalcul complet) ; `neighbours=1` interroge aussi le RPG publié (îlots voisins).
  .get("/cap/declarations/:year/checks", async (c) =>
    c.json(await capChecks(db(), c.get("farmId"), yearOf(c.req.param("year")), statusOf(c.req.query("status")), c.req.query("neighbours") === "1")),
  )
  // Dossier telepac (ISO-8859-1), déposé ou brouillon (refusé s'il porte une alerte bloquante) ; remarques d'écriture en en-tête.
  .get("/cap/declarations/:year/export.xml", async (c) => {
    const year = yearOf(c.req.param("year"));
    const status = statusOf(c.req.query("status"));
    if (status === "archived") throw new BadRequest("status : filed ou draft.");
    let file;
    try {
      file = await exportCapDeclaration(db(), c.get("farmId"), year, status);
    } catch (err) {
      if (!(err instanceof CapBlocking)) throw err;
      return c.json({ type: "about:blank", title: "Alertes bloquantes", status: 409, detail: err.message, findings: err.findings }, 409, {
        "content-type": "application/problem+json",
      });
    }
    return c.body(file.bytes, 200, {
      "content-type": "application/xml; charset=ISO-8859-1",
      "content-disposition": `attachment; filename="${file.fileName}"`,
      "x-export-warnings": encodeURIComponent(file.warnings.join(" | ")),
      "cache-control": "private, no-cache",
    });
  })
  // Brouillon tiré de l'assolement : création, ou recalcul des parcelles tirées de l'assolement.
  .post("/cap/declarations/:year/prepare", requireOwner, async (c) => {
    const year = yearOf(c.req.param("year"));
    const parsed = capPrepareRequest.safeParse(await c.req.json().catch(() => ({})));
    if (!parsed.success) return problem(c, 400, "Corps invalide", parsed.error.message);
    const result = await prepareCapDeclaration(db(), c.get("farmId"), year, parsed.data.mode);
    return c.json(result, parsed.data.mode === "create" ? 201 : 200);
  })
  // Écritures sur le brouillon (lot PA5) : contrôles recalculés à chaque écriture.
  .post("/cap/declarations/:year/islets", requireOwner, (c) =>
    draftWrite(c, capIsletWrite, (y, r, b) => createCapIslet(db(), c.get("farmId"), domainCtx(c), y, r, b), 201),
  )
  .patch("/cap/declarations/:year/islets/:id", requireOwner, (c) =>
    draftWrite(c, capIsletWrite, (y, r, b) => patchCapIslet(db(), c.get("farmId"), domainCtx(c), y, r, uuidParam(c, "id"), b)),
  )
  .post("/cap/declarations/:year/parcels", requireOwner, (c) =>
    draftWrite(c, capParcelWrite, (y, r, b) => createCapParcel(db(), c.get("farmId"), domainCtx(c), y, r, b), 201),
  )
  .patch("/cap/declarations/:year/parcels/:id", requireOwner, (c) =>
    draftWrite(c, capParcelWrite, (y, r, b) => patchCapParcel(db(), c.get("farmId"), domainCtx(c), y, r, uuidParam(c, "id"), b)),
  )
  .post("/cap/declarations/:year/landscape", requireOwner, (c) =>
    draftWrite(c, capLandscapeWrite, (y, r, b) => createCapLandscape(db(), c.get("farmId"), domainCtx(c), y, r, b), 201),
  )
  .patch("/cap/declarations/:year/landscape/:id", requireOwner, (c) =>
    draftWrite(c, capLandscapeWrite, (y, r, b) => patchCapLandscape(db(), c.get("farmId"), domainCtx(c), y, r, uuidParam(c, "id"), b)),
  )
  .delete("/cap/declarations/:year/:objects/:id", requireOwner, (c) => {
    const kind = OBJECTS[c.req.param("objects")];
    if (!kind) return problem(c, 404, "Introuvable");
    return draftWrite(c, null, (y, r) => deleteCapObject(db(), c.get("farmId"), domainCtx(c), y, r, kind, uuidParam(c, "id")));
  })
  // Corrections proposées : IP15 (rogner), IP04 (créer une parcelle), IP14 (retirer la partie commune).
  .post("/cap/declarations/:year/fixes", requireOwner, (c) =>
    draftWrite(c, capFixRequest, (y, r, b) => applyCapFix(db(), c.get("farmId"), domainCtx(c), y, r, b)),
  );
