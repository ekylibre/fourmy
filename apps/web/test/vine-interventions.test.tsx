import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import type { VinePlanting } from "@fourmy/contracts";
import { server } from "./setup";
import { FARM, renderApp } from "./render";
import { plantingOptionLabel } from "../src/features/interventions/VineFields";

/**
 * Vigne, lot VI7 : saisie d'une taille. Mode de taille (options du
 * catalogue), yeux par pied, plantations travaillées (surface recalculée),
 * avertissement Cognac affiché sans bloquer l'enregistrement. Données inventées.
 */
const PARCEL = "00000000-0000-7000-8000-0000000000a0";
const planting = (id: string, orderNo: string, areaM2: number, varietyLabel: string): VinePlanting => ({
  id,
  versionId: id.replace(/.$/, "f"),
  cadastralRef: "17999-000-0A-0001",
  name: null,
  nameMode: "default",
  orderNo,
  source: "cvi",
  landParcelId: PARCEL,
  areaM2,
  varietyCode: null,
  varietyLabel,
  color: "Blanc",
  rootstockCode: null,
  rootstockLabel: null,
  productCode: null,
  productLabel: "Vin destiné à l'élaboration de Cognac Fins Bois",
  cru: "Fins Bois",
  plantedOn: "2010-04-15",
  plantingCampaign: "2009-2010",
  plantSpacingCm: 100,
  rowSpacingCm: 300,
  motive: null,
  productionStartOverride: null,
  status: "planted",
  validFrom: "2020-01-01T00:00:00Z",
  validTo: null,
  densityPerHa: 3333.3,
  firstProductionCampaign: 2012,
  productionRule: "appellation",
  appellation: "cognac",
});
const UGNI = "00000000-0000-7000-8000-0000000000b1";
const COLOMBARD = "00000000-0000-7000-8000-0000000000b2";

describe("vigne : saisie d'une intervention au vignoble", () => {
  it("taille : mode, yeux par pied, plantations travaillées ; l'avertissement Cognac n'empêche pas d'enregistrer", async () => {
    const calls: Record<string, unknown>[] = [];
    server.use(
      http.get(`*/api/v1/farms/${FARM}/vine/plantings`, () => HttpResponse.json({ items: [planting(UGNI, "00001", 5000, "UGNI BLANC B"), planting(COLOMBARD, "00002", 3000, "COLOMBARD B")] })),
      http.post(`*/api/v1/farms/${FARM}/control/check`, async ({ request }) => {
        const body = (await request.json()) as { vine?: { budsPerPlant?: number } };
        const over = (body.vine?.budsPerPlant ?? 0) * 3333.3 > 80_000;
        return HttpResponse.json({
          check: null,
          appellation: over
            ? { level: "warning", checkedAt: "2026-01-20T08:00:00Z", findings: [{ ruleId: "cognac.CG-4", level: "warning", message: "Cognac : 25 yeux par pied font jusqu'à 83 333 yeux/ha, au plus 80 000.", refs: {}, source: "Cahier des charges" }] }
            : null,
        });
      }),
      http.post("*/interventions", async ({ request }) => HttpResponse.json(calls.push((await request.json()) as Record<string, unknown>) && {}, { status: 201 })),
      http.post("*/interventions/:id/complete", async ({ request }) => {
        calls.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ intervention: {}, movements: [], warnings: [] });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/interventions?at=2026-06-10`);
    const button = await screen.findByRole("button", { name: "Nouvelle intervention" });
    await vi.waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    const form = await screen.findByRole("form", { name: "Saisie de l'intervention" });
    await user.click(within(form).getByRole("combobox", { name: "Intervention" }));
    await user.click(await screen.findByRole("option", { name: "Taille" }));
    await user.click(within(form).getByRole("combobox", { name: "Parcelles" }));
    await user.click(await screen.findByRole("option", { name: /Les Rouffiats/ }));

    const vine = await within(form).findByLabelText("Champs vigne");
    expect(within(vine).getByText("Mode de taille")).toBeInTheDocument();
    await user.click(within(vine).getByRole("checkbox", { name: "Guyot double" }));
    await user.type(within(vine).getByRole("textbox", { name: /Yeux francs laissés par pied/ }), "25");
    await user.click((await within(vine).findAllByLabelText(/Plantations travaillées : Les Rouffiats/))[0]!);
    await user.click(await screen.findByRole("option", { name: "UGNI BLANC B 2010 · 0,5 ha · A 1 n° 1" }));
    expect(await within(vine).findByText("Surface travaillée : 0,5 ha")).toBeInTheDocument();

    const appellation = await within(form).findByLabelText("Appellation", {}, { timeout: 3000 });
    expect(within(appellation).getByText(/83 333 yeux\/ha/)).toBeInTheDocument();

    await user.click(within(form).getByRole("button", { name: "Enregistrer" }));
    await vi.waitFor(() => expect(calls).toHaveLength(2));
    expect(calls[1]).toMatchObject({
      options: ["guyot_double"],
      vine: { budsPerPlant: 25 },
      targets: [{ kind: "land_parcel", id: PARCEL, plantingIds: [UGNI], workedAreaM2: 5000 }],
    });
  });

  it("pulvérisation : la zone désherbée n'est proposée qu'avec le motif herbicide", async () => {
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/interventions?at=2026-06-10`);
    const button = await screen.findByRole("button", { name: "Nouvelle intervention" });
    await vi.waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    const form = await screen.findByRole("form", { name: "Saisie de l'intervention" });
    await user.click(within(form).getByRole("combobox", { name: "Intervention" }));
    await user.click(await screen.findByRole("option", { name: "Pulvérisation (sans fertilisation)" }));
    expect(within(form).queryByText("Zone désherbée")).toBeNull();
    await user.click(within(form).getByRole("combobox", { name: "Motifs (facultatif)" }));
    await user.click(await screen.findByRole("option", { name: "Herbicide" }));
    expect(await within(form).findByText("Zone désherbée")).toBeInTheDocument();
    expect(within(form).getByRole("checkbox", { name: "Rang (cavaillon)" })).toBeInTheDocument();
  });
});

describe("vigne : libellé des plantations travaillées (recette du 28/12)", () => {
  const base = planting("00000000-0000-7000-8000-0000000000c1", "00003", 5200, "UGNI BLANC B");
  it("cépage et année d'abord, puis surface et référence CVI", () => {
    expect(plantingOptionLabel(base)).toBe("UGNI BLANC B 2010 · 0,52 ha · A 1 n° 3");
  });
  it("année inconnue au CVI", () => {
    expect(plantingOptionLabel({ ...base, plantedOn: null })).toBe("UGNI BLANC B année inconnue · 0,52 ha · A 1 n° 3");
  });
  it("un nom saisi à la main passe devant ; le nom par défaut n'est pas répété", () => {
    expect(plantingOptionLabel({ ...base, name: "Les Vieilles", nameMode: "manual" })).toBe("Les Vieilles — UGNI BLANC B 2010 · 0,52 ha · A 1 n° 3");
    expect(plantingOptionLabel({ ...base, name: "Parcelle - Vigne - UGNI BLANC B 2010", nameMode: "default" })).toBe("UGNI BLANC B 2010 · 0,52 ha · A 1 n° 3");
  });
});
