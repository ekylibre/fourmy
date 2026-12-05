import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import type { HarvestReceptionRow, HarvestSummary } from "@fourmy/contracts";
import { demoContainersAt } from "@fourmy/mocks";
import { server } from "./setup";
import { FARM, renderApp } from "./render";

/**
 * Vendanges, lot VI9b : page de la campagne (tickets, rendement par cru,
 * contrôles de maturité) et saisie d'un ticket sur une vendange. Données inventées.
 */
const PARCEL = "00000000-0000-7000-8000-0000000000a0";
const TANK = demoContainersAt[0]!;
const ticket: HarvestReceptionRow = {
  interventionId: "00000000-0000-7000-8000-0000000000c1",
  procedure: "manual_vine_harvest",
  status: "done",
  ticketNo: "R2026-0001",
  receivedAt: "2026-10-02T07:30:00Z",
  massKg: 12_000,
  volumeHl: 92.3,
  estimated: null,
  rateKgPerHl: 130.01,
  harvestMode: "manual",
  transport: null,
  lastLoad: false,
  articleId: null,
  origins: [],
  destinations: [{ containerId: TANK.id, volumeHl: 92.3, lotId: null }],
  press: null,
  analysis: { potential_abv: 9.5 },
  notes: null,
  parcels: [{ landParcelId: PARCEL, name: "Chez Fictif", share: 1 }],
  varieties: ["UGNI BLANC B"],
  containers: [{ containerId: TANK.id, name: "Cuve 1", volumeHl: 92.3 }],
};
const summary: HarvestSummary = {
  campaign: 2026,
  rows: [],
  byCru: [
    {
      cru: "Fins Bois",
      areaHa: 1,
      hl10: 87.69,
      yieldHl10PerHa: 87.69,
      maxHlPerHa: 100,
      ceilingHlPerHa: 160,
      level: "ok",
      message: null,
    },
    {
      cru: "Bons Bois",
      areaHa: 0.5,
      hl10: 66.73,
      yieldHl10PerHa: 133.46,
      maxHlPerHa: 100,
      ceilingHlPerHa: 160,
      level: "warning",
      message:
        "Bons Bois : 133,5 hl/ha à 10 % vol, au-delà du rendement de la campagne (100 hl/ha).",
    },
  ],
  totals: {
    receptions: 1,
    massKg: 12_000,
    volumeHl: 92.3,
    hl10: 87.69,
    hlPureAlcohol: 8.77,
  },
};

describe("vigne : vendanges", () => {
  it("page Vendanges : tickets de la campagne, dépassement de rendement par cru, contrôle de maturité saisi", async () => {
    const posted: Record<string, unknown>[] = [];
    server.use(
      http.get(`*/api/v1/farms/${FARM}/harvest-receptions`, () =>
        HttpResponse.json({ campaign: 2026, items: [ticket] }),
      ),
      http.get(`*/api/v1/farms/${FARM}/vine/harvest-summary`, () =>
        HttpResponse.json(summary),
      ),
      http.post(
        `*/api/v1/farms/${FARM}/cellar/analyses`,
        async ({ request }) => {
          const body = (await request.json()) as Record<string, unknown>;
          posted.push(body);
          return HttpResponse.json(
            {
              analysis: {
                id: "x",
                ...body,
                containerId: null,
                interventionId: null,
                lab: null,
                createdAt: "2026-09-10T10:00:00Z",
              },
              warnings: [],
            },
            { status: 201 },
          );
        },
      ),
    );
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/vine/harvest?at=2026-10-10`);
    expect(
      await screen.findByRole("heading", { name: "Vendanges 2026" }),
    ).toBeInTheDocument();
    const tickets = await screen.findByRole("table", {
      name: "Tickets de réception",
    });
    expect(
      within(tickets).getByRole("link", { name: "R2026-0001" }),
    ).toBeInTheDocument();
    expect(
      within(tickets).getByText("Chez Fictif (100 %)"),
    ).toBeInTheDocument();
    expect(within(tickets).getByText("9,5 % vol")).toBeInTheDocument();
    expect(
      screen.getByText(/au-delà du rendement de la campagne \(100 hl\/ha\)/),
    ).toBeInTheDocument();
    expect(
      within(
        screen.getByRole("table", { name: "Rendement par cru" }),
      ).getByText("Dépassement"),
    ).toBeInTheDocument();
    expect(
      screen.getByRole("link", { name: /Ticket \(manuelle\)/ }),
    ).toHaveAttribute(
      "href",
      `/f/${FARM}/interventions/new?procedure=manual_vine_harvest&reception=1`,
    );

    await user.click(screen.getByRole("button", { name: "Nouveau contrôle" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Contrôle de maturité",
    });
    await user.click(
      within(dialog).getByRole("combobox", { name: "Parcelle" }),
    );
    await user.click(
      await screen.findByRole("option", { name: "Les Rouffiats" }),
    );
    await user.type(
      within(dialog).getByRole("textbox", { name: /TAV probable/ }),
      "8,7",
    );
    await user.click(
      within(dialog).getByRole("button", { name: "Enregistrer" }),
    );
    await vi.waitFor(() => expect(posted).toHaveLength(1));
    expect(posted[0]).toMatchObject({
      kind: "maturity",
      landParcelId: PARCEL,
      values: { potential_abv: 8.7 },
    });
  });

  it("vendange : le ticket (poids, cuve, TAV probable) part avec l'intervention", async () => {
    const calls: Record<string, unknown>[] = [];
    server.use(
      http.post("*/interventions", async ({ request }) =>
        HttpResponse.json(
          calls.push((await request.json()) as Record<string, unknown>) && {
            id: "00000000-0000-7000-8000-0000000000d1",
          },
          { status: 201 },
        ),
      ),
      http.post("*/interventions/:id/complete", async ({ request }) => {
        calls.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({
          intervention: {},
          movements: [],
          warnings: [],
        });
      }),
    );
    const user = userEvent.setup();
    renderApp(
      `/f/${FARM}/interventions/new?procedure=manual_vine_harvest&reception=1&status=done&parcels=${PARCEL}&at=2026-10-02`,
    );
    const form = await screen.findByRole("form", {
      name: "Saisie de l'intervention",
    });
    const block = await within(form).findByLabelText("Réception de vendange");
    expect(
      within(block).getByRole("switch", { name: "Ticket de réception" }),
    ).toBeChecked();
    await user.type(
      within(block).getByRole("textbox", { name: "Poids (kg)" }),
      "12000",
    );
    await user.click(within(block).getByRole("combobox", { name: "Cuve 1" }));
    await user.click(await screen.findByRole("option", { name: TANK.name }));
    await user.type(
      within(block).getByRole("textbox", { name: "Volume en cuve 1" }),
      "92,3",
    );
    await user.type(
      within(block).getByRole("textbox", { name: /TAV probable/ }),
      "9,5",
    );
    await user.click(within(form).getByRole("button", { name: "Enregistrer" }));
    await vi.waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(calls.at(-1)).toMatchObject({
      targets: [{ kind: "land_parcel", id: PARCEL }],
      reception: {
        massKg: 12_000,
        destinations: [{ containerId: TANK.id, volumeHl: 92.3 }],
        analysis: { potential_abv: 9.5 },
      },
    });
  });
});
