import { fireEvent, screen, waitFor } from "@testing-library/react";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { server } from "./setup";
import { renderApp } from "./render";

/**
 * ALTCHA sur la connexion de la démo : la preuve calculée par le widget part dans l'en-tête
 * `x-altcha` ; un refus de l'API (403 demo_altcha) relance un défi. Le vrai widget (Web Workers,
 * WebCrypto) ne tourne pas sous jsdom : un élément factice annonce « verified » avec une preuve connue.
 */
let proofs = 0;
vi.mock("altcha", () => {
  class FakeAltcha extends HTMLElement {
    connectedCallback() {
      this.verify();
    }
    verify() {
      const payload = `preuve-${++proofs}`;
      setTimeout(() => this.dispatchEvent(new CustomEvent("statechange", { detail: { state: "verified", payload } })), 10);
    }
    reset() {
      this.dispatchEvent(new CustomEvent("statechange", { detail: { state: "unverified" } }));
    }
  }
  if (!customElements.get("altcha-widget")) customElements.define("altcha-widget", FakeAltcha);
  return {};
});
vi.mock("altcha/i18n/fr-fr", () => ({}));

const demo = (altcha: boolean) =>
  http.get("*/api/v1/demo", () =>
    HttpResponse.json({
      version: "2026.12.0", ref: "2026.12.0", farmId: "x", loadedAt: "2026-12-04T00:00:00Z", today: "2026-12-04",
      license: "CC-BY-SA-4.0", source: "https://github.com/ekylibre/demo-data", altcha,
      logins: [{ email: "demo@ekylibre.org", name: "Visiteur", role: "owner", password: "demo-gaec-joulin" }],
    }),
  );

describe("connexion de la démo avec ALTCHA", () => {
  it("la preuve du widget part dans l'en-tête x-altcha", async () => {
    const seen: (string | null)[] = [];
    server.use(
      demo(true),
      http.post("*/api/auth/sign-in/email", ({ request }) => {
        seen.push(request.headers.get("x-altcha"));
        return HttpResponse.json({ redirect: false, token: "mock", user: { id: "u", email: "demo@ekylibre.org", name: "Visiteur" } });
      }),
    );
    const { router } = renderApp("/login", { signedIn: false });
    fireEvent.click(await screen.findByRole("button", { name: "Remplir les identifiants" }));
    await waitFor(() => expect(document.querySelector("altcha-widget")).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Se connecter" }));
    await waitFor(() => expect(seen).toHaveLength(1));
    expect(seen[0]).toMatch(/^preuve-\d+$/);
    await waitFor(() => expect(router.state.location.pathname).not.toBe("/login"));
  });

  it("refus anti-robot : message, nouveau défi, la seconde tentative part avec une autre preuve", async () => {
    const seen: (string | null)[] = [];
    server.use(
      demo(true),
      http.post("*/api/auth/sign-in/email", ({ request }) => {
        seen.push(request.headers.get("x-altcha"));
        return HttpResponse.json(
          { type: "about:blank", title: "Vérification anti-robot échouée", status: 403, code: "demo_altcha" },
          { status: 403 },
        );
      }),
    );
    renderApp("/login", { signedIn: false });
    fireEvent.click(await screen.findByRole("button", { name: "Remplir les identifiants" }));
    await waitFor(() => expect(document.querySelector("altcha-widget")).not.toBeNull());
    fireEvent.click(screen.getByRole("button", { name: "Se connecter" }));
    expect(await screen.findByText(/Vérification anti-robot échouée/)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: "Se connecter" }));
    await waitFor(() => expect(seen).toHaveLength(2));
    expect(seen[0]).not.toBe(seen[1]);
  });

  it("démo sans ALTCHA (secret absent) : ni widget ni en-tête", async () => {
    const seen: (string | null)[] = [];
    server.use(
      demo(false),
      http.post("*/api/auth/sign-in/email", ({ request }) => {
        seen.push(request.headers.get("x-altcha"));
        return HttpResponse.json({ redirect: false, token: "mock", user: { id: "u", email: "demo@ekylibre.org", name: "Visiteur" } });
      }),
    );
    renderApp("/login", { signedIn: false });
    fireEvent.click(await screen.findByRole("button", { name: "Remplir les identifiants" }));
    fireEvent.click(screen.getByRole("button", { name: "Se connecter" }));
    await waitFor(() => expect(seen).toHaveLength(1));
    expect(seen[0]).toBeNull();
    expect(document.querySelector("altcha-widget")).toBeNull();
  });
});
