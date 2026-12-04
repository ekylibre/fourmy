import { fireEvent, screen } from "@testing-library/react";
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
  logins: [
    { email: "demo@ekylibre.org", name: "Visiteur de la démo", role: "owner", password: "demo-gaec-joulin" },
    { email: "ouvrier@ekylibre.org", name: "Ouvrier de la démo", role: "worker", password: "demo-gaec-joulin" },
  ],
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

  it("page de connexion : identifiants des visiteurs et remplissage", async () => {
    server.use(http.get("*/api/v1/demo", () => HttpResponse.json(info)));
    renderApp("/login", { signedIn: false });
    expect(await screen.findByText("demo@ekylibre.org")).toBeInTheDocument();
    expect(screen.getByText("ouvrier@ekylibre.org")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Remplir les identifiants" }));
    expect(screen.getByLabelText(/E-mail/)).toHaveValue("demo@ekylibre.org");
    expect(screen.getByLabelText(/Mot de passe/)).toHaveValue("demo-gaec-joulin");
    expect(screen.queryByText(/Demandez-le au responsable/)).not.toBeInTheDocument();
  });

  it("page de connexion hors démo : pas d'identifiants", async () => {
    renderApp("/login", { signedIn: false });
    expect(await screen.findByText(/Demandez-le au responsable/)).toBeInTheDocument();
    expect(screen.queryByText("demo@ekylibre.org")).not.toBeInTheDocument();
  });
});
