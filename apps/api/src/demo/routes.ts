import { timingSafeEqual } from "node:crypto";
import { Hono } from "hono";
import { demoStatus, isDemo, reloadDemo } from "./service.js";

/**
 * Administration de la démo (lot W2.4), hors des routes d'une ferme : appelée
 * par l'orchestration (GitHub Actions, chaque nuit et à chaque étiquette de
 * demo-data) avec le jeton `FOURMY_DEMO_ADMIN_TOKEN`. Introuvable (404) hors
 * d'une instance de démo ou sans jeton configuré.
 *
 *   POST /api/v1/admin/demo/reload  {"ref": "2026.12.0"}  → 202, chargement lancé
 *   GET  /api/v1/admin/demo/status                         → état du dernier chargement
 */
const problem = (status: 401 | 404, title: string) =>
  new Response(JSON.stringify({ type: "about:blank", title, status }), { status, headers: { "content-type": "application/problem+json" } });

function authorized(header: string | undefined, token: string): boolean {
  const given = Buffer.from(header?.match(/^Bearer (.+)$/)?.[1] ?? "");
  const expected = Buffer.from(token);
  return given.length === expected.length && timingSafeEqual(given, expected);
}

export const demoRoutes = new Hono()
  .use(async (c, next) => {
    const token = process.env.FOURMY_DEMO_ADMIN_TOKEN ?? "";
    if (!isDemo() || token.length < 32) return problem(404, "Introuvable");
    if (!authorized(c.req.header("authorization"), token)) return problem(401, "Unauthorized");
    return next();
  })
  .post("/reload", async (c) => {
    const body = (await c.req.json().catch(() => ({}))) as { ref?: unknown };
    const ref = typeof body.ref === "string" && /^[\w.-]{1,64}$/.test(body.ref) ? body.ref : "latest";
    void reloadDemo({ ref });
    return c.json(demoStatus(), 202);
  })
  .get("/status", (c) => c.json(demoStatus()));
