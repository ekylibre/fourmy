import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { demoContainerContents, demoContainersAt, demoPlacesAt } from "@fourmy/mocks";
import { server } from "./setup";
import { FARM, renderApp } from "./render";

/**
 * Chai, lot VI8 : création d'un contenant, fûts en série, contenu en alcool
 * pur et TAV, tableau compact au-delà de 50 contenants. Données inventées.
 */
const PLACE = demoPlacesAt[0]!.id;

describe("chai", () => {
  it("contenu : alcool pur et TAV ; mouvements hors volume signalés ; modifier et réformer", async () => {
    server.use(
      http.get("*/containers/:id/contents", () =>
        HttpResponse.json({ ...demoContainerContents, volumeL: 1000, pureAlcoholL: 640, abv: 64, ignoredMovements: 1, origins: {} }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/cellar`);
    expect(await screen.findByRole("heading", { name: "Chai", level: 1 })).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: `Contenu de ${demoContainersAt[0]!.name}` }));
    const drawer = await screen.findByRole("dialog");
    expect(await within(drawer).findByText(/TAV 64 % vol/)).toBeInTheDocument();
    expect(within(drawer).getByText(/1 mouvement\(s\) hors volume/)).toBeInTheDocument();
    expect(within(drawer).getByRole("button", { name: "Modifier" })).toBeInTheDocument();
    expect(within(drawer).getByRole("button", { name: "Réformer" })).toBeInTheDocument();
  });

  it("nouveau contenant : un fût de chêne, son bois envoyé avec lui", async () => {
    const sent: Record<string, unknown>[] = [];
    server.use(
      http.post("*/containers", async ({ request }) => {
        sent.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(demoContainersAt[0], { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/cellar`);
    await user.click(await screen.findByRole("button", { name: "Nouveau contenant" }));
    const form = await screen.findByRole("form", { name: "Contenant" });
    await user.type(within(form).getByRole("textbox", { name: "Nom" }), "Fût 12");
    await user.click(within(form).getByRole("combobox", { name: "Nature" }));
    await user.click(await screen.findByRole("option", { name: "Fût" }));
    await user.type(within(form).getByRole("textbox", { name: "Capacité (l)" }), "350");
    await user.click(within(form).getByRole("combobox", { name: "Chauffe" }));
    await user.click(await screen.findByRole("option", { name: "Chauffe moyenne" }));
    await user.click(within(form).getByRole("button", { name: "Enregistrer" }));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ name: "Fût 12", placeId: PLACE, kind: "cask", capacityL: 350, attrs: { toast: "medium" } });
  });

  it("fûts en série : nombre et numéros annoncés avant l'envoi", async () => {
    const sent: Record<string, unknown>[] = [];
    server.use(
      http.post("*/containers/batch", async ({ request }) => {
        sent.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ items: [] }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/cellar`);
    await user.click(await screen.findByRole("button", { name: "Fûts en série" }));
    const form = await screen.findByRole("form", { name: "Série de contenants" });
    const to = within(form).getByRole("textbox", { name: "Au n°" });
    await user.clear(to);
    await user.type(to, "120");
    expect(within(form).getByText("120 contenant(s), de F001 à F120.")).toBeInTheDocument();
    await user.click(within(form).getByRole("button", { name: "Créer 120 contenant(s)" }));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ prefix: "F", from: 1, to: 120, digits: 3, kind: "cask", capacityL: 350, material: "oak" });
  });

  it("au-delà de 50 contenants dans un bâtiment : tableau compact", async () => {
    const many = Array.from({ length: 60 }, (_, i) => ({
      ...demoContainersAt[0]!,
      id: `00000000-0000-7000-8000-0000000c${String(i).padStart(4, "0")}`,
      name: `F${String(i + 1).padStart(3, "0")}`,
      volumeL: 300,
      version: { ...demoContainersAt[0]!.version, kind: "cask" as const, capacityL: 350 },
    }));
    server.use(http.get("*/snapshot", async () => HttpResponse.json({ at: "2026-06-01T00:00:00Z", landParcels: [], productions: [], places: demoPlacesAt, containers: many, equipments: [] })));
    renderApp(`/f/${FARM}/cellar`);
    const table = await screen.findByRole("table", { name: /Contenants de/ });
    expect(within(table).getAllByRole("row")).toHaveLength(61);
    expect(screen.queryAllByRole("meter")).toHaveLength(0);
  });
});
