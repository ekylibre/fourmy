import { screen, within } from "@testing-library/react";
import { focusManager } from "@tanstack/react-query";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { demoContainerContents, demoContainersAt } from "@fourmy/mocks";
import { server } from "./setup";
import { FARM, renderApp } from "./render";

/**
 * Eaux-de-vie, lot VI11b : chauffe (charge, fractions, bilan, refus annoncé),
 * réduction à un TAV visé, campagne de distillation, stock en alcool pur,
 * compte d'âge imposé à un lot. Données inventées.
 */
const [CUVE1, CUVE2] = demoContainersAt as [(typeof demoContainersAt)[0], (typeof demoContainersAt)[0]];

function captureIntervention() {
  const calls: Record<string, unknown>[] = [];
  server.use(
    http.post("*/interventions", async ({ request }) =>
      HttpResponse.json(calls.push((await request.json()) as Record<string, unknown>) && { id: "00000000-0000-7000-8000-0000000000d3" }, { status: 201 }),
    ),
    http.post("*/interventions/:id/complete", async ({ request }) => {
      calls.push((await request.json()) as Record<string, unknown>);
      return HttpResponse.json({ intervention: {}, movements: [], warnings: [] });
    }),
  );
  return calls;
}

const contents = (volumeL: number, pureAlcoholL: number | null) =>
  http.get("*/containers/:id/contents", ({ params }) =>
    HttpResponse.json({
      ...demoContainerContents,
      containerId: params.id,
      volumeL,
      pureAlcoholL,
      abv: pureAlcoholL === null ? null : (pureAlcoholL / volumeL) * 100,
      origins: {},
    }),
  );

describe("chai : eaux-de-vie", () => {
  it("bonne chauffe : TAV du contenu repris, cœur gardé en cuve, bilan en alcool pur ; une fraction remise dans la charge est annoncée refusée", async () => {
    const calls = captureIntervention();
    server.use(contents(730, 197.1));
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/interventions/new?procedure=second_heating&container=${CUVE1.id}&status=done&at=2026-01-15`);
    const form = await screen.findByRole("form", { name: "Saisie de l'intervention" });
    const block = await within(form).findByLabelText("Opération de chai");
    expect(within(block).getByText(/Choisissez l'alambic/)).toBeInTheDocument();
    expect(await within(block).findByText("Contenu : 730 l à 27 % vol")).toBeInTheDocument();
    // Fractions proposées : têtes, cœur, secondes, queues.
    const fractions = within(block).getByLabelText("Fractions");
    expect((within(fractions).getByRole("combobox", { name: "Fraction 2" }) as HTMLInputElement).value).toBe("Cœur (eau-de-vie)");
    await user.type(within(fractions).getByRole("textbox", { name: "Volume de la fraction 2" }), "200");
    await user.type(within(fractions).getByRole("textbox", { name: "TAV de la fraction 2" }), "70");
    await user.click(within(fractions).getByRole("combobox", { name: "Contenant de la fraction 2" }));
    await user.click(await screen.findByRole("option", { name: new RegExp(`^${CUVE1.name} ·`) }));
    expect(await within(block).findByText("Une fraction ne peut pas retourner dans un contenant de la charge.")).toBeInTheDocument();
    await user.click(within(fractions).getByRole("combobox", { name: "Contenant de la fraction 2" }));
    await user.click(await screen.findByRole("option", { name: new RegExp(`^${CUVE2.name} ·`) }));
    expect(within(block).queryByText("Refusé à l'enregistrement")).not.toBeInTheDocument();
    const balance = within(block).getByLabelText("Bilan de la chauffe");
    expect(within(balance).getByText("197,1 l")).toBeInTheDocument();
    expect(within(balance).getByText("140 l")).toBeInTheDocument();
    expect(within(balance).getByText("71 %")).toBeInTheDocument();
    await user.click(within(form).getByRole("button", { name: "Enregistrer" }));
    await vi.waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(calls[0]).toMatchObject({ procedure: "second_heating" });
    expect(calls.at(-1)).toMatchObject({
      targets: [
        { kind: "container", id: CUVE1.id },
        { kind: "container", id: CUVE2.id },
      ],
      cellar: {
        sources: [{ containerId: CUVE1.id }],
        destinations: [],
        fractions: [{ kind: "hearts", volumeL: 200, abv: 70, containerId: CUVE2.id }],
      },
    });
  });

  it("réduction à un TAV visé : eau nécessaire annoncée, TAV visé envoyé", async () => {
    const calls = captureIntervention();
    server.use(contents(350, 210));
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/interventions/new?procedure=spirit_reduction&container=${CUVE1.id}&status=done&at=2026-01-15`);
    const form = await screen.findByRole("form", { name: "Saisie de l'intervention" });
    const block = await within(form).findByLabelText("Réduction");
    await user.click(within(block).getByText("TAV visé"));
    await user.type(within(block).getByRole("textbox", { name: "TAV visé" }), "40");
    expect(await within(block).findByText(/Avant : 350 l à 60 % vol · eau : 175 l · après : 525 l à 40 % vol/)).toBeInTheDocument();
    await user.click(within(form).getByRole("button", { name: "Enregistrer" }));
    await vi.waitFor(() => expect(calls.length).toBeGreaterThan(0));
    const sent = calls.at(-1) as { cellar: Record<string, unknown> };
    expect(sent.cellar).toMatchObject({ containers: [CUVE1.id], targetAbv: 40, sources: [], fractions: [] });
    expect(sent.cellar).not.toHaveProperty("waterL");
  });

  it("distillation : bilan de la campagne, chauffe hors délai signalée", async () => {
    renderApp(`/f/${FARM}/cellar/distillation?at=2026-06-01`);
    expect(await screen.findByRole("heading", { name: "Distillation", level: 1 })).toBeInTheDocument();
    const balance = await screen.findByLabelText("Bilan de la campagne");
    expect(within(balance).getByText("67,6 %")).toBeInTheDocument();
    expect(within(balance).getByText("730 l")).toBeInTheDocument();
    expect(screen.getByText("Chauffes après la date limite (CG-12)")).toBeInTheDocument();
    const heatings = screen.getByRole("table", { name: "Chauffes" });
    expect(within(heatings).getAllByText("hors délai")).toHaveLength(1);
    expect(within(heatings).getByText("Bonne chauffe")).toBeInTheDocument();
  });

  it("chauffe sans alambic (#232) : un lien par matériel vers son onglet Chai, message mis à jour au retour sur l'onglet", async () => {
    const TRACTOR = "00000000-0000-7000-8000-000000000101";
    let cellar: unknown = null;
    server.use(
      http.get("*/equipments/:id/sheet", ({ params }) =>
        HttpResponse.json({
          id: params.id,
          name: "Tracteur Claas Arion 430",
          kind: "tractor",
          cellar,
        }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/interventions/new?procedure=first_heating&status=done&at=2026-01-15`);
    const form = await screen.findByRole("form", { name: "Saisie de l'intervention" });
    const block = await within(form).findByLabelText("Opération de chai");
    expect(within(block).getByText(/Choisissez l'alambic/)).toBeInTheDocument();
    await user.click(within(form).getByRole("combobox", { name: "Matériels" }));
    await user.click(await screen.findByRole("option", { name: "Tracteur Claas Arion 430" }));
    const link = await within(block).findByRole("link", { name: "Tracteur Claas Arion 430 (nouvel onglet)" });
    expect(link).toHaveAttribute("href", `/f/${FARM}/equipments/${TRACTOR}?tab=cellar`);
    expect(link).toHaveAttribute("target", "_blank");
    expect(within(block).getByText(/Aucun des matériels choisis n'est déclaré comme alambic/)).toBeInTheDocument();
    // L'alambic est déclaré dans l'autre onglet du navigateur ; retour sur la saisie.
    cellar = { still: { boilerHl: 25, chargeHl: 25, firstHeatingOnly: false } };
    try {
      focusManager.setFocused(false);
      focusManager.setFocused(true);
      expect(await within(block).findByText("Tracteur Claas Arion 430 : chaudière de 25 hl, charge de 25 hl.")).toBeInTheDocument();
      expect(within(block).queryByText(/Aucun des matériels choisis/)).not.toBeInTheDocument();
    } finally {
      focusManager.setFocused(undefined);
    }
  });

  it("distillation : millésime demandé par l'adresse (lien de l'onglet Chai, #232)", async () => {
    const asked: string[] = [];
    server.events.on("request:start", ({ request }) => {
      if (request.url.includes("/cellar/distillation")) asked.push(new URL(request.url).searchParams.get("campaign") ?? "");
    });
    renderApp(`/f/${FARM}/cellar/distillation?campaign=2019&at=2026-06-01`);
    expect(await screen.findByRole("heading", { name: "Distillation", level: 1 })).toBeInTheDocument();
    expect(screen.getByRole("combobox", { name: "Millésime" })).toHaveValue("2019");
    await vi.waitFor(() => expect(asked).toContain("2019"));
    server.events.removeAllListeners();
  });

  it("eaux-de-vie : hl d'alcool pur par compte d'âge, puis par contenant", async () => {
    const asked: string[] = [];
    server.events.on("request:start", ({ request }) => {
      if (request.url.includes("/cellar/stock")) asked.push(new URL(request.url).searchParams.get("groupBy") ?? "");
    });
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/cellar/spirits?at=2026-12-01`);
    const table = await screen.findByRole("table", { name: "Stock d'eau-de-vie" });
    expect(within(table).getByText("Compte 00")).toBeInTheDocument();
    expect(within(table).getByText("6,22")).toBeInTheDocument();
    await user.click(screen.getByText("Contenant"));
    await vi.waitFor(() => expect(asked).toContain("container"));
    expect(await screen.findByRole("columnheader", { name: "Contenant" })).toBeInTheDocument();
    server.events.removeAllListeners();
  });

  it("fiche du contenant : compte d'âge calculé par millésime, imposé par le responsable", async () => {
    const LOT = "00000000-0000-7000-8000-000000000209";
    const sent: unknown[] = [];
    server.use(
      http.get("*/containers/:id/contents", () =>
        HttpResponse.json({
          ...demoContainerContents,
          volumeL: 340,
          pureAlcoholL: 202.3,
          abv: 59.5,
          composition: [{ lotId: LOT, lotCode: "EDV-2024", share: 1, attrs: { stage: "spirit", vintage: 2024 } }],
          origins: {},
        }),
      ),
      http.patch("*/lots/:id/age-account", async ({ request }) => {
        sent.push(await request.json());
        return HttpResponse.json({ lotId: LOT, override: null });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/cellar?at=2026-11-10`);
    await user.click(await screen.findByRole("button", { name: `Contenu de ${CUVE1.name}` }));
    const spirit = await screen.findByLabelText("Eau-de-vie");
    expect(within(spirit).getByText("Compte 1")).toBeInTheDocument();
    await user.click(within(spirit).getByRole("button", { name: "Compte d'âge" }));
    const form = await screen.findByRole("form", { name: "Compte d'âge" });
    await user.click(within(form).getByRole("combobox", { name: "Compte" }));
    await user.click(await screen.findByRole("option", { name: "Compte 3" }));
    await user.click(within(form).getByRole("button", { name: "Enregistrer" }));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toEqual({ override: { account: 3, asOf: "2026-11-10" } });
  });
});
