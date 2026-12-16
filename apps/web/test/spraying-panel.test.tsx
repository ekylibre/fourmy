import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import type { AvatarInfo, EquipmentSheet } from "@fourmy/contracts";
import { server } from "./setup";
import { FARM, renderApp } from "./render";

/**
 * Caractéristiques de pulvérisation sur la fiche matériel (issue #223, lot
 * CP3) : débit calculé ou saisi, largeur partagée avec l'avatar, réservé au
 * responsable. Données inventées.
 */
const EQ = "0193a000-0000-7000-8000-00000000e0b1";
const sheet = {
  id: EQ,
  name: "Pulvé traîné",
  kind: "trailed_equipment",
  type: "trailed_sprayer",
  state: "active",
  brand: null,
  brandId: null,
  model: null,
  serialNumber: null,
  year: null,
  meterUnit: null,
  logoAssetId: null,
  logoSource: null,
  lastReading: null,
  tracked: false,
  manufacturerType: null,
  commissionedAt: null,
  aggregates: [],
  technical: null,
  spraying: { driftReductionPct: 75, tankL: 1000, volumeLPerHa: 150, speedKmH: 6, efficiencyPct: 70 },
  externalIds: {},
  notes: null,
  brandInfo: null,
  options: [],
  readings: [],
  history: [],
  trackers: [],
} satisfies EquipmentSheet;
const avatar = {
  params: { workingWidthM: 18 },
  provenance: { workingWidthM: "input" },
  saved: { workingWidthM: 18, lengthM: 6 },
  hash: "h",
  imported: false,
  logoAssetId: null,
} as unknown as AvatarInfo;

function mock(puts: { path: string; body: unknown }[], role = "owner") {
  server.use(
    http.get("*/api/v1/me/farms", () => HttpResponse.json({ userId: "mock", items: [{ id: FARM, name: "Ferme de démonstration", role }] })),
    http.get("*/equipments/:id/sheet", () => HttpResponse.json(sheet)),
    http.get("*/equipments/:id/avatar", () => HttpResponse.json(avatar)),
    http.put("*/equipments/:id/spraying", async ({ request }) => {
      const body = await request.json();
      puts.push({ path: "spraying", body });
      return HttpResponse.json({ spraying: body });
    }),
    http.put("*/equipments/:id/avatar", async ({ request }) => {
      puts.push({ path: "avatar", body: await request.json() });
      return HttpResponse.json(avatar);
    }),
  );
}

describe("pulvérisateur : caractéristiques (#223)", () => {
  it("C1 : débit calculé 7,56 ha/h, puis saisi ; un seul PUT fusionné, la largeur part dans l'avatar", async () => {
    const puts: { path: string; body: unknown }[] = [];
    mock(puts);
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/equipments/${EQ}`);
    const panel = await screen.findByLabelText("Pulvérisation", undefined, { timeout: 5000 });
    const rate = within(panel).getByLabelText("Débit de chantier");
    await vi.waitFor(() => expect(rate).toHaveTextContent("7,56 ha/h"));
    expect(rate).toHaveTextContent("calculé");
    expect(within(panel).getByText("Avatar, saisie")).toBeInTheDocument();

    await user.type(within(panel).getByRole("textbox", { name: /Débit de chantier \(ha\/h\)/ }), "6");
    expect(rate).toHaveTextContent("6 ha/h");
    expect(rate).toHaveTextContent("saisi");
    const width = within(panel).getByRole("textbox", { name: /Largeur de travail/ });
    await user.clear(width);
    await user.type(width, "24");
    await user.click(within(panel).getByRole("button", { name: "Enregistrer" }));
    await vi.waitFor(() => expect(puts).toHaveLength(2));
    expect(puts[0]).toEqual({
      path: "spraying",
      body: { driftReductionPct: 75, tankL: 1000, volumeLPerHa: 150, fieldRateHaH: 6, speedKmH: 6, efficiencyPct: 70, rowsPerPass: null },
    });
    expect(puts[1]).toEqual({ path: "avatar", body: { workingWidthM: 24, lengthM: 6 } });
  });

  it("valeur hors bornes : signalée, rien n'est envoyé", async () => {
    const puts: { path: string; body: unknown }[] = [];
    mock(puts);
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/equipments/${EQ}`);
    const panel = await screen.findByLabelText("Pulvérisation", undefined, { timeout: 5000 });
    const tank = within(panel).getByRole("textbox", { name: /Capacité de la cuve/ });
    await user.clear(tank);
    await user.type(tank, "5");
    expect(within(panel).getByText("Entre 10 et 10 000")).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Enregistrer" })).toBeDisabled();
    expect(puts).toEqual([]);
  });

  it("C8 : un salarié voit les caractéristiques sans les modifier", async () => {
    mock([], "worker");
    renderApp(`/f/${FARM}/equipments/${EQ}`);
    const panel = await screen.findByLabelText("Pulvérisation", undefined, { timeout: 5000 });
    expect(within(panel).getByRole("textbox", { name: /Capacité de la cuve/ })).toBeDisabled();
    expect(within(panel).getByRole("textbox", { name: /Capacité de la cuve/ })).toHaveValue("1000");
    expect(within(panel).queryByRole("button", { name: "Enregistrer" })).toBeNull();
  });
});
