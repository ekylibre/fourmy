import { Hono } from "hono";
import type { ZodType } from "zod";
import { farmCertificationWrite, farmDisplay, farmProfileIdentity, farmSiteWrite, farmSpraying, farmZntSettings } from "@fourmy/contracts";
import { requireOwner, type Env } from "../context.js";
import { db } from "../db.js";
import { resetSampleForRealData } from "../provisioning/sample.js";
import { GeocodeRateLimited, GeocodeUnavailable, geocodeReverse, geocodeSearch } from "../geocode.js";
import {
  createFarmCertification,
  createSite,
  deleteFarmCertification,
  deleteSite,
  getProfile,
  getSpraying,
  putDisplay,
  putSpraying,
  putIdentity,
  updateFarmCertification,
  updateSite,
} from "../repos/farm-profile.js";
import { setLogo } from "../repos/equipments.js";
import { getZntSettings, putZntSettings } from "../repos/znt.js";
import { queueAutoRefresh } from "../ign/cache.js";
import { logoUpload } from "./equipments.js";
import { saveOnboarding } from "../repos/farms.js";
import { z } from "zod";

const onboardingWrite = z
  .object({ step: z.enum(["farm", "files", "preview", "matching", "vine", "settings", "import", "done"]).optional(), completed: z.boolean().optional() })
  .strict();
import { BadRequest, domainCtx, problem, uuidParam } from "./helpers.js";

/**
 * « Ma ferme », lot F1 (claudedocs/conception_ma_ferme.md §5.1). Lecture
 * pour tout membre (E3), écriture et géocodage pour le responsable.
 */

async function body<T>(c: { req: { json: () => Promise<unknown> } }, schema: ZodType<T>): Promise<T> {
  const parsed = schema.safeParse(await c.req.json().catch(() => null));
  if (!parsed.success) throw new BadRequest(parsed.error.issues.map((i) => i.message).join(" ; "));
  return parsed.data;
}

async function geocoding<T>(c: Parameters<typeof problem>[0], run: () => Promise<T>) {
  try {
    return await run();
  } catch (e) {
    if (e instanceof GeocodeRateLimited) {
      c.header("retry-after", "1");
      return problem(c, 429, "Trop de requêtes", "Patientez une seconde avant de relancer la recherche d'adresse.");
    }
    if (e instanceof GeocodeUnavailable) return problem(c, 503, "Géocodage indisponible", "Placez le point sur la carte : l'adresse sera enregistrée telle quelle.");
    throw e;
  }
}

/** Un site a changé : relance du préchargement IGN si la ferme l'a demandé (E12). Sans effet sur la réponse. */
async function refreshIgn(c: Parameters<typeof domainCtx>[0]) {
  await queueAutoRefresh(db(), c.get("farmId"), domainCtx(c)).catch((e) => console.warn(`[ign] relance automatique : ${(e as Error).message}`));
}

export const farmProfileRoutes = new Hono<Env>()
  .get("/farm", async (c) => c.json(await getProfile(db(), c.get("farmId"), c.get("role") === "owner")))
  // Données de la ferme (C-12, C-13) : vide, jeu d'exemple ou réelles ; bandeau « Données d'exemple ».
  .get("/farm/data", (c) => c.json({ dataMode: c.get("dataMode") }))
  // « Repartir à vide pour mes données » : le titulaire efface le jeu d'exemple, la ferme passe en réel.
  .post("/farm/data/reset", requireOwner, async (c) => {
    if (c.get("dataMode") !== "sample") return problem(c, 409, "Conflit", "Seul un jeu d'exemple se vide ainsi : vos données réelles restent.");
    await resetSampleForRealData(c.get("farmId"));
    return c.json({ dataMode: "real" });
  })
  // Assistant de premier démarrage (lot IM6) : étape courante, ou fin.
  .put("/farm/onboarding", requireOwner, async (c) => c.json(await saveOnboarding(db(), c.get("farmId"), await body(c, onboardingWrite))))
  .put("/farm/identity", requireOwner, async (c) => c.json(await putIdentity(db(), c.get("farmId"), domainCtx(c), await body(c, farmProfileIdentity))))
  .post("/farm/certifications", requireOwner, async (c) =>
    c.json(await createFarmCertification(db(), c.get("farmId"), domainCtx(c), await body(c, farmCertificationWrite)), 201),
  )
  .put("/farm/certifications/:id", requireOwner, async (c) =>
    c.json(await updateFarmCertification(db(), c.get("farmId"), domainCtx(c), uuidParam(c, "id"), await body(c, farmCertificationWrite))),
  )
  .delete("/farm/certifications/:id", requireOwner, async (c) => {
    await deleteFarmCertification(db(), c.get("farmId"), domainCtx(c), uuidParam(c, "id"));
    return c.body(null, 204);
  })
  .post("/farm/sites", requireOwner, async (c) => {
    const site = await createSite(db(), c.get("farmId"), domainCtx(c), await body(c, farmSiteWrite));
    await refreshIgn(c);
    return c.json(site, 201);
  })
  .put("/farm/sites/:id", requireOwner, async (c) => {
    const site = await updateSite(db(), c.get("farmId"), domainCtx(c), uuidParam(c, "id"), await body(c, farmSiteWrite));
    await refreshIgn(c);
    return c.json(site);
  })
  .delete("/farm/sites/:id", requireOwner, async (c) => {
    await deleteSite(db(), c.get("farmId"), domainCtx(c), uuidParam(c, "id"));
    await refreshIgn(c);
    return c.body(null, 204);
  })
  .put("/farm/logo", requireOwner, async (c) => c.json(await setLogo(db(), c.get("farmId"), domainCtx(c), { farm: true }, await logoUpload(c))))
  .delete("/farm/logo", requireOwner, async (c) => c.json(await setLogo(db(), c.get("farmId"), domainCtx(c), { farm: true }, null)))
  .put("/settings/display", requireOwner, async (c) => c.json(await putDisplay(db(), c.get("farmId"), domainCtx(c), await body(c, farmDisplay))))
  // Seuils des conditions de pulvérisation (fiche d'une intervention) : lecture par tout membre.
  .get("/settings/spraying", async (c) => c.json(await getSpraying(db(), c.get("farmId"))))
  .put("/settings/spraying", requireOwner, async (c) => c.json(await putSpraying(db(), c.get("farmId"), domainCtx(c), await body(c, farmSpraying))))
  .delete("/settings/spraying", requireOwner, async (c) => c.json(await putSpraying(db(), c.get("farmId"), domainCtx(c), null)))
  // ZNT bâtiments (#222) : charte, distances par catégorie et par produit.
  .get("/settings/znt", async (c) => c.json(await getZntSettings(db(), c.get("farmId"))))
  .put("/settings/znt", requireOwner, async (c) => c.json(await putZntSettings(db(), c.get("farmId"), domainCtx(c), await body(c, farmZntSettings))))
  .delete("/settings/znt", requireOwner, async (c) => c.json(await putZntSettings(db(), c.get("farmId"), domainCtx(c), null)))
  .get("/geocode", requireOwner, async (c) =>
    geocoding(c, async () => c.json(await geocodeSearch(c.req.query("q") ?? "", Number(c.req.query("limit") ?? 5) || 5, c.get("userId")))),
  )
  .get("/geocode/reverse", requireOwner, async (c) => {
    const lat = Number(c.req.query("lat"));
    const lon = Number(c.req.query("lon"));
    if (!Number.isFinite(lat) || !Number.isFinite(lon) || Math.abs(lat) > 90 || Math.abs(lon) > 180) throw new BadRequest("lat et lon attendus");
    return geocoding(c, async () => {
      const r = await geocodeReverse(lat, lon, c.get("userId"));
      return r ? c.json(r) : c.body(null, 204);
    });
  });
