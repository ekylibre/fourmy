import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import type { ComplianceResult } from "@fourmy/contracts";
import { server } from "./setup";
import { FARM, renderApp } from "./render";

/**
 * ZNT bâtiments dans la saisie (issue #222, lot ZB5) : bouton « Réduire la
 * zone travaillée » quand une ZNT est en cause, aperçu par parcelle, zone
 * réduite enregistrée avec sa marque, ou parcelle entière gardée. Données
 * inventées.
 */
const FONGICIDE = "00000000-0000-7000-8000-000000000301";
const ZONE = { type: "MultiPolygon", coordinates: [[[[0.5, 44.8], [0.5003, 44.8], [0.5003, 44.8002], [0.5, 44.8002], [0.5, 44.8]]]] };

const result = (indicators: ComplianceResult["checks"][number]["indicators"], receptorZnt: { category: string; distanceM: number }[] = []): ComplianceResult => ({
  level: indicators.some((i) => i.level === "warning") ? "warning" : "ok",
  checkedAt: "2026-06-10T09:00:00.000Z",
  referential: "2026.11.07.1",
  reason: null,
  checks: [
    {
      articleId: FONGICIDE,
      articleName: "Fongicide X",
      level: indicators.some((i) => i.level === "warning") ? "warning" : "ok",
      indicators,
      usages: [{ id: "u1", label: "Vigne — Mildiou", doseLabel: "4 L/ha" }],
      usageId: "u1",
      harvestAllowedFrom: null,
      reentryAllowedFrom: null,
      zntM: null,
      receptorZnt,
    } as ComplianceResult["checks"][number],
  ],
});

const notKept = result([{ code: "znt_buildings", level: "warning", message: "ZNT bâtiments non respectée : Habitation à 7 m de Les Rouffiats, ZNT de 10 m (10 m (culture haute)). Réduisez la zone travaillée." }], [{ category: "dwelling", distanceM: 10 }]);

async function treatmentForm(user: ReturnType<typeof userEvent.setup>) {
  renderApp(`/f/${FARM}/interventions?at=2026-06-10`);
  const button = await screen.findByRole("button", { name: "Nouvelle intervention" });
  await vi.waitFor(() => expect(button).toBeEnabled());
  await user.click(button);
  const form = await screen.findByRole("form", { name: "Saisie de l'intervention" });
  await user.click(within(form).getByRole("combobox", { name: "Intervention" }));
  await user.click(await screen.findByRole("option", { name: "Pulvérisation" }));
  await user.click(within(form).getByRole("combobox", { name: "Parcelles" }));
  await user.click(await screen.findByRole("option", { name: /Les Rouffiats/ }));
  await user.click(within(form).getByRole("combobox", { name: "Produit" }));
  await user.click(await screen.findByRole("option", { name: /Fongicide X/ }));
  await user.type(within(form).getByRole("textbox", { name: "Quantité" }), "4");
  return form;
}

function saved() {
  const bodies: Record<string, unknown>[] = [];
  server.use(
    http.post("*/interventions", async ({ request }) => {
      bodies.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.json({}, { status: 201 });
    }),
    http.post("*/interventions/:id/complete", async ({ request }) => {
      bodies.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.json({ intervention: {}, movements: [], warnings: [] });
    }),
  );
  return bodies;
}

describe("ZNT bâtiments dans la saisie", () => {
  it("ZNT respectée : pas de bouton de réduction", async () => {
    const user = userEvent.setup();
    server.use(http.post("*/phyto/check", () => HttpResponse.json(result([{ code: "znt_buildings", level: "ok", message: "ZNT riverains de 10 m respectée." }], [{ category: "dwelling", distanceM: 10 }]))));
    const form = await treatmentForm(user);
    await within(form).findByText(/ZNT riverains de 10 m respectée/, {}, { timeout: 3000 });
    expect(within(form).queryByRole("button", { name: "Réduire la zone travaillée" })).not.toBeInTheDocument();
  }, 40_000);

  it("réduire : aperçu par parcelle, appliquer, la zone réduite et sa marque partent avec l'intervention", async () => {
    const user = userEvent.setup();
    const reduceBodies: Record<string, unknown>[] = [];
    server.use(
      http.post("*/phyto/check", () => HttpResponse.json(notKept)),
      http.post("*/phyto/znt/reduce", async ({ request }) => {
        const body = (await request.json()) as { targets: { id: string }[] };
        reduceBodies.push(body as unknown as Record<string, unknown>);
        return HttpResponse.json({ targets: body.targets.map((t) => ({ parcelId: t.id, zone: ZONE, areaM2: 24_500, removedM2: 500, fromM2: 25_000 })) });
      }),
    );
    const bodies = saved();
    const form = await treatmentForm(user);
    const panel = await within(form).findByLabelText("Réduction de la zone travaillée", undefined, { timeout: 3000 });
    await user.click(within(panel).getByRole("button", { name: "Réduire la zone travaillée" }));
    const preview = await within(panel).findByRole("table", { name: "Aperçu de la réduction" });
    expect(within(preview).getByText("Les Rouffiats")).toBeInTheDocument();
    expect(within(preview).getByText("2,50 ha")).toBeInTheDocument();
    expect(within(preview).getByText("2,45 ha")).toBeInTheDocument();
    expect(within(preview).getByText("500 m²")).toBeInTheDocument();
    expect(reduceBodies[0]).toMatchObject({ zntWaterM: null, receptorZnt: [{ category: "dwelling", distanceM: 10 }] });
    await user.click(within(panel).getByRole("button", { name: "Appliquer" }));
    // Alerte (orange) : l'intervention s'enregistre sans motif.
    await user.click(within(form).getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByText("Intervention enregistrée.")).toBeInTheDocument();
    const withTargets = bodies.find((b) => Array.isArray(b.targets) && (b.targets as unknown[]).length) as { targets: Record<string, unknown>[] };
    expect(withTargets.targets[0]).toMatchObject({
      kind: "land_parcel",
      workingZone: ZONE,
      workedAreaM2: 24_500,
      zntReduction: { waterM: null, receptorZnt: [{ category: "dwelling", distanceM: 10 }], fromM2: 25_000 },
    });
  }, 40_000);

  it("garder la parcelle entière : rien ne change, l'alerte reste", async () => {
    const user = userEvent.setup();
    server.use(
      http.post("*/phyto/check", () => HttpResponse.json(notKept)),
      http.post("*/phyto/znt/reduce", async ({ request }) => {
        const body = (await request.json()) as { targets: { id: string }[] };
        return HttpResponse.json({ targets: body.targets.map((t) => ({ parcelId: t.id, zone: ZONE, areaM2: 24_500, removedM2: 500, fromM2: 25_000 })) });
      }),
    );
    const bodies = saved();
    const form = await treatmentForm(user);
    const panel = await within(form).findByLabelText("Réduction de la zone travaillée", undefined, { timeout: 3000 });
    await user.click(within(panel).getByRole("button", { name: "Réduire la zone travaillée" }));
    await user.click(await within(panel).findByRole("button", { name: "Garder la parcelle entière" }));
    expect(within(panel).getByRole("button", { name: "Réduire la zone travaillée" })).toBeInTheDocument();
    await user.click(within(form).getByRole("button", { name: "Enregistrer" }));
    expect(await screen.findByText("Intervention enregistrée.")).toBeInTheDocument();
    const withTargets = bodies.find((b) => Array.isArray(b.targets) && (b.targets as unknown[]).length) as { targets: Record<string, unknown>[] };
    expect(withTargets.targets[0]).not.toHaveProperty("workingZone");
    expect(withTargets.targets[0]).not.toHaveProperty("zntReduction");
  }, 40_000);
});
