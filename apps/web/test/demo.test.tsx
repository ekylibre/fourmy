import { screen } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { server } from "./setup";
import { FARM, renderApp } from "./render";

/** Démo unifiée (lot W2.5) : bandeau « Démo » et carte de la page Imports sur la ferme de démonstration. */
const info = {
  version: "2026.12.0",
  ref: "2026.12.0",
  farmId: FARM,
  loadedAt: "2026-12-03T03:00:00Z",
  today: "2026-12-03",
  license: "CC-BY-SA-4.0",
  source: "https://github.com/ekylibre/demo-data",
};

describe("ferme de démonstration", () => {
  it("bandeau et carte : version, remise à zéro, licence", async () => {
    server.use(http.get("*/api/v1/demo", () => HttpResponse.json(info)));
    renderApp(`/f/${FARM}/imports`);
    expect(await screen.findByText("Ferme de démonstration")).toBeInTheDocument();
    expect(screen.getByLabelText("Démonstration")).toBeInTheDocument();
    expect(screen.getByText(/version 2026\.12\.0/)).toBeInTheDocument();
    expect(screen.getByRole("link", { name: "CC BY-SA 4.0" })).toHaveAttribute("href", expect.stringContaining("by-sa/4.0"));
  });

  it("instance ordinaire : ni bandeau ni carte", async () => {
    renderApp(`/f/${FARM}/imports`);
    expect(await screen.findByRole("heading", { name: "Imports" })).toBeInTheDocument();
    expect(screen.queryByText("Ferme de démonstration")).not.toBeInTheDocument();
    expect(screen.queryByLabelText("Démonstration")).not.toBeInTheDocument();
  });

  it("carte absente sur une autre ferme que celle de la démo", async () => {
    server.use(http.get("*/api/v1/demo", () => HttpResponse.json({ ...info, farmId: "00000000-0000-4000-8000-000000000000" })));
    renderApp(`/f/${FARM}/imports`);
    expect(await screen.findByLabelText("Démonstration")).toBeInTheDocument();
    expect(screen.queryByText("Ferme de démonstration")).not.toBeInTheDocument();
  });
});
