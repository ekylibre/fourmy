import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "./setup";
import { FARM, renderApp } from "./render";

/** Jeu d'exemple chargé par billing en recette (C-12, C-13) : bandeau et « Repartir à vide ». */
describe("données d'exemple", () => {
  it("ferme réelle : pas de bandeau", async () => {
    renderApp(`/f/${FARM}?at=2026-10-08`);
    expect((await screen.findAllByRole("navigation")).length).toBeGreaterThan(0);
    // Laisse la requête du mode répondre avant de conclure.
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByText("Données d'exemple")).not.toBeInTheDocument();
  });

  it("ferme d'exemple : le responsable repart à vide après confirmation", async () => {
    const user = userEvent.setup();
    let mode = "sample";
    let resets = 0;
    server.use(
      http.get("*/api/v1/farms/:farmId/farm/data", () => HttpResponse.json({ dataMode: mode })),
      http.post("*/api/v1/farms/:farmId/farm/data/reset", () => {
        resets++;
        mode = "real";
        return HttpResponse.json({ dataMode: "real" });
      }),
    );
    renderApp(`/f/${FARM}?at=2026-10-08`);
    expect(await screen.findByText("Données d'exemple")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Repartir à vide pour mes données" }));
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Effacer le jeu d'exemple" }));
    await vi.waitFor(() => expect(resets).toBe(1));
    await vi.waitFor(() => expect(screen.queryByText("Données d'exemple")).not.toBeInTheDocument());
  });
});
