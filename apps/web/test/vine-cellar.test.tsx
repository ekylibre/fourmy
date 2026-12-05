import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { demoContainersAt } from "@fourmy/mocks";
import { server } from "./setup";
import { FARM, renderApp } from "./render";

/**
 * Vinification, lot VI10b : saisie d'un soutirage depuis la fiche d'un
 * contenant, fiche du contenant (origine du contenu, opérations). Données inventées.
 */
const [CUVE1, CUVE2] = demoContainersAt as [(typeof demoContainersAt)[0], (typeof demoContainersAt)[0]];

describe("chai : vinification", () => {
  it("soutirage partiel : source pré-remplie, volume prélevé, destination et lies partent avec l'intervention", async () => {
    const calls: Record<string, unknown>[] = [];
    server.use(
      http.post("*/interventions", async ({ request }) =>
        HttpResponse.json(calls.push((await request.json()) as Record<string, unknown>) && { id: "00000000-0000-7000-8000-0000000000d2" }, { status: 201 }),
      ),
      http.post("*/interventions/:id/complete", async ({ request }) => {
        calls.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ intervention: {}, movements: [], warnings: [] });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/interventions/new?procedure=partial_wine_transfer&container=${CUVE1.id}&status=done&at=2026-11-10`);
    const form = await screen.findByRole("form", { name: "Saisie de l'intervention" });
    const block = await within(form).findByLabelText("Opération de chai");
    // Parcelles et météo n'ont pas cours au chai.
    expect(within(form).queryByRole("textbox", { name: "Parcelles" })).not.toBeInTheDocument();
    expect((within(block).getByRole("combobox", { name: "Contenants sources 1" }) as HTMLInputElement).value).toMatch(new RegExp(`^${CUVE1.name} ·`));
    await user.type(within(block).getByRole("textbox", { name: "Volume prélevé 1" }), "3000");
    await user.click(within(block).getByRole("combobox", { name: "Contenants de destination 1" }));
    await user.click(await screen.findByRole("option", { name: new RegExp(`^${CUVE2.name} ·`) }));
    await user.type(within(block).getByRole("textbox", { name: "Volume reçu 1" }), "2970");
    await user.type(within(block).getByRole("textbox", { name: /Pertes/ }), "30");
    await user.type(within(block).getByRole("textbox", { name: /SO₂ libre/ }), "12,5");
    await user.click(within(form).getByRole("button", { name: "Enregistrer" }));
    await vi.waitFor(() => expect(calls.length).toBeGreaterThan(0));
    expect(calls[0]).toMatchObject({ procedure: "partial_wine_transfer" });
    expect(calls.at(-1)).toMatchObject({
      targets: [
        { kind: "container", id: CUVE1.id },
        { kind: "container", id: CUVE2.id },
      ],
      cellar: {
        sources: [{ containerId: CUVE1.id, volumeL: 3000 }],
        destinations: [{ containerId: CUVE2.id, volumeL: 2970 }],
        lossL: 30,
        measured: [],
        containers: [],
        analysis: { so2_free: 12.5 },
      },
    });
  });

  it("fiche du contenant : origine du contenu par cépage, opérations lancées sur ce contenant", async () => {
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/cellar?at=2026-11-10`);
    await user.click(await screen.findByRole("button", { name: `Contenu de ${CUVE1.name}` }));
    const origins = await screen.findByLabelText("Origine du contenu");
    expect(within(origins).getByText("UGNI BLANC B")).toBeInTheDocument();
    expect(within(origins).getByText("80 %")).toBeInTheDocument();
    await user.click(within(origins).getByText("Cru"));
    expect(await within(origins).findByText("Fins Bois")).toBeInTheDocument();
    const ops = screen.getByLabelText("Opérations de chai");
    expect(within(ops).getByRole("link", { name: "Soutirage partiel" })).toHaveAttribute(
      "href",
      `/f/${FARM}/interventions/new?procedure=partial_wine_transfer&container=${CUVE1.id}`,
    );
  });
});
