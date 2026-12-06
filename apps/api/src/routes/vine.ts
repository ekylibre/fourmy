import { Hono } from "hono";
import {
  ageAccountOverrideWrite,
  cellarAnalysisKind,
  cellarAnalysisWrite,
  spiritStockGroupBy,
  vinePlantingMove,
  vinePlantingPatch,
  vineSettings,
} from "@fourmy/contracts";
import { distillationVintageOf, vineCampaignOf } from "@fourmy/domain";
import { createAnalysis, listAnalyses } from "../repos/cellar-analyses.js";
import {
  distillationCampaignOf,
  setAgeAccountOverride,
  spiritStockAt,
} from "../repos/spirits.js";
import {
  harvestReceptions,
  receptionsCsv,
  vineHarvestSummary,
} from "../repos/vine-reception.js";
import { vineCompliance } from "../repos/vine-compliance.js";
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
  if (Number.isNaN(Date.parse(raw)))
    throw new BadRequest("Paramètre « at » : date ISO attendue.");
  return raw;
}

/** Campagne viticole d'une requête : `campaign=2026`, par défaut la campagne en cours. */
function campaignOf(raw: string | undefined): number {
  if (!raw) return vineCampaignOf(new Date().toISOString());
  if (!/^\d{4}$/.test(raw))
    throw new BadRequest("Paramètre « campaign » : année sur quatre chiffres.");
  return Number(raw);
}

/**
 * Vigne (lot VI6, claudedocs/conception_vigne.md §6) : plantations à une
 * date, correction datée, déplacement, historique ; résumé et trois surfaces
 * d'une parcelle ; couches de la carte ; réglages viticoles de la ferme.
 * Lecture par tous les membres, écriture par le responsable.
 */
export const vineRoutes = new Hono<Env>()
  .get("/vine/plantings", async (c) => {
    const landParcelId = c.req.query("landParcelId")
      ? uuidParam(c, "landParcelId", "query")
      : undefined;
    return c.json({
      items: await listPlantings(db(), c.get("farmId"), {
        at: atOf(c.req.query("at")),
        landParcelId,
      }),
    });
  })
  .get("/vine/plantings/:id/history", async (c) =>
    c.json({
      items: await plantingHistory(db(), c.get("farmId"), uuidParam(c, "id")),
    }),
  )
  .patch("/vine/plantings/:id", requireOwner, async (c) => {
    const parsed = vinePlantingPatch.safeParse(
      await c.req.json().catch(() => null),
    );
    if (!parsed.success)
      return problem(c, 400, "Corps invalide", parsed.error.message);
    atOf(parsed.data.at);
    return c.json(
      await patchPlanting(
        db(),
        c.get("farmId"),
        domainCtx(c),
        uuidParam(c, "id"),
        parsed.data,
      ),
    );
  })
  .post("/vine/plantings/:id/move", requireOwner, async (c) => {
    const parsed = vinePlantingMove.safeParse(
      await c.req.json().catch(() => null),
    );
    if (!parsed.success)
      return problem(c, 400, "Corps invalide", parsed.error.message);
    atOf(parsed.data.at);
    return c.json(
      await movePlanting(
        db(),
        c.get("farmId"),
        domainCtx(c),
        uuidParam(c, "id"),
        parsed.data.landParcelId,
        parsed.data.at,
      ),
    );
  })
  .get("/vine/parcels", async (c) =>
    c.json({
      items: await vineParcelLayers(
        db(),
        c.get("farmId"),
        atOf(c.req.query("at")),
      ),
    }),
  )
  .get("/vine/parcels/:id/summary", async (c) =>
    c.json(
      await parcelVineSummary(
        db(),
        c.get("farmId"),
        uuidParam(c, "id"),
        atOf(c.req.query("at")),
      ),
    ),
  )
  // Réception de vendange (lot VI9) : registre (JSON, CSV ou PDF), récapitulatif.
  .get("/harvest-receptions", async (c) => {
    const campaign = campaignOf(c.req.query("campaign"));
    const items = await harvestReceptions(db(), c.get("farmId"), campaign);
    if (c.req.query("format") === "csv") {
      return c.body(receptionsCsv(items), 200, {
        "content-type": "text/csv; charset=utf-8",
        "content-disposition": `attachment; filename="registre-reception-${campaign}.csv"`,
      });
    }
    // PDF : édition imprimable, enregistrée en PDF par le navigateur (comme le registre phyto).
    if (c.req.query("format") === "pdf")
      return c.redirect(
        `/f/${c.get("farmId")}/print/vine/harvest-receptions?campaign=${campaign}`,
        302,
      );
    return c.json({ campaign, items });
  })
  // Tableau de conformité de l'appellation (lot VI12) : règles CG-n et échéances.
  .get("/vine/compliance", async (c) =>
    c.json(await vineCompliance(db(), c.get("farmId"), campaignOf(c.req.query("campaign")))),
  )
  .get("/vine/harvest-summary", async (c) =>
    c.json(
      await vineHarvestSummary(
        db(),
        c.get("farmId"),
        campaignOf(c.req.query("campaign")),
      ),
    ),
  )
  // Analyses et relevés de chai, contrôles de maturité (lot VI9) : saisis par tout membre, comme les interventions.
  .get("/cellar/analyses", async (c) => {
    const kind = c.req.query("kind");
    if (kind && !cellarAnalysisKind.safeParse(kind).success)
      throw new BadRequest("Paramètre « kind » inconnu.");
    const items = await listAnalyses(db(), c.get("farmId"), {
      containerId: c.req.query("containerId")
        ? uuidParam(c, "containerId", "query")
        : undefined,
      interventionId: c.req.query("interventionId")
        ? uuidParam(c, "interventionId", "query")
        : undefined,
      landParcelId: c.req.query("landParcelId")
        ? uuidParam(c, "landParcelId", "query")
        : undefined,
      kind: kind as never,
      from: atOf(c.req.query("from")),
      to: atOf(c.req.query("to")),
    });
    return c.json({ items });
  })
  .post("/cellar/analyses", async (c) => {
    const parsed = cellarAnalysisWrite.safeParse(
      await c.req.json().catch(() => null),
    );
    if (!parsed.success)
      return problem(
        c,
        400,
        "Corps invalide",
        parsed.error.issues.map((i) => i.message).join(" "),
      );
    return c.json(
      await createAnalysis(db(), c.get("farmId"), domainCtx(c), parsed.data),
      201,
    );
  })
  // Eaux-de-vie (lot VI11) : stock en alcool pur, campagne de distillation, compte d'âge imposé.
  .get("/cellar/stock", async (c) => {
    const groupBy = spiritStockGroupBy.safeParse(
      c.req.query("groupBy") ?? "age_account",
    );
    if (!groupBy.success)
      throw new BadRequest(
        "Paramètre « groupBy » : age_account, container ou place.",
      );
    return c.json(
      await spiritStockAt(
        db(),
        c.get("farmId"),
        atOf(c.req.query("at")) ?? new Date().toISOString(),
        groupBy.data,
      ),
    );
  })
  .get("/cellar/distillation", async (c) => {
    const raw = c.req.query("campaign");
    if (raw && !/^\d{4}$/.test(raw))
      throw new BadRequest("Paramètre « campaign » : une année (millésime).");
    const campaign = raw
      ? Number(raw)
      : distillationVintageOf(new Date().toISOString());
    return c.json(
      await distillationCampaignOf(db(), c.get("farmId"), campaign),
    );
  })
  .patch("/lots/:id/age-account", requireOwner, async (c) => {
    const parsed = ageAccountOverrideWrite.safeParse(
      await c.req.json().catch(() => null),
    );
    if (!parsed.success)
      return problem(c, 400, "Corps invalide", parsed.error.message);
    return c.json(
      await setAgeAccountOverride(
        db(),
        c.get("farmId"),
        uuidParam(c, "id"),
        parsed.data.override,
      ),
    );
  })
  .get("/farm/settings/vine", async (c) =>
    c.json(await getVineSettings(db(), c.get("farmId"))),
  )
  .put("/farm/settings/vine", requireOwner, async (c) => {
    const parsed = vineSettings.safeParse(await c.req.json().catch(() => null));
    if (!parsed.success)
      return problem(c, 400, "Corps invalide", parsed.error.message);
    return c.json(
      await putVineSettings(db(), c.get("farmId"), domainCtx(c), parsed.data),
    );
  });
