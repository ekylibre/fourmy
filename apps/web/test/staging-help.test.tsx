import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { server } from "./setup";
import { FARM, renderApp } from "./render";

/** Bouton « Aide de la recette » du bandeau : formulaire identifié (billing → Zammad) ou repli. */
const HELP = "mailto:support-staging@ekylibre.com";
const ADDRESS = "support-staging@ekylibre.com";

function staging(info: Record<string, unknown>) {
  server.use(http.get("*/api/v1/environment", () => HttpResponse.json({ name: "staging", ...info })));
}

async function openHelp() {
  const user = userEvent.setup();
  renderApp(`/f/${FARM}?at=2026-06-30`);
  await user.click(await screen.findByRole("button", { name: "Aide de la recette" }));
  return { user, dialog: within(await screen.findByRole("dialog")) };
}

describe("aide de la recette", () => {
  it("formulaire : envoie objet, message, ferme et clé d'idempotence ; annonce le numéro", async () => {
    staging({ helpUrl: HELP, support: "form" });
    const sent: Record<string, unknown>[] = [];
    let release: () => void = () => {};
    const gate = new Promise<void>((r) => (release = r));
    server.use(
      http.post("*/api/v1/support/tickets", async ({ request }) => {
        sent.push((await request.json()) as Record<string, unknown>);
        await gate;
        return HttpResponse.json({ ticket_number: "31042" }, { status: 201 });
      }),
    );
    const { user, dialog } = await openHelp();
    const send = dialog.getByRole("button", { name: "Envoyer" });
    expect(send).toBeDisabled();
    await user.type(dialog.getByRole("textbox", { name: /Objet/ }), "Parcelle absente");
    await user.type(dialog.getByRole("textbox", { name: /Message/ }), "La parcelle du Pré ne s'affiche pas.");
    await user.click(send);
    // Pendant l'envoi : bouton désactivé, un second clic ne part pas.
    await vi.waitFor(() => expect(dialog.getByRole("button", { name: /Envoyer/ })).toBeDisabled());
    await user.click(dialog.getByRole("button", { name: /Envoyer/ })).catch(() => {});
    release();
    expect(await dialog.findByText("Demande n° 31042 envoyée, la réponse arrivera par e-mail.")).toBeInTheDocument();
    expect(sent).toHaveLength(1);
    expect(sent[0]).toMatchObject({ farm_id: FARM, subject: "Parcelle absente", message: "La parcelle du Pré ne s'affiche pas." });
    expect(sent[0]!.request_id).toMatch(/^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/);
    expect(sent[0]).not.toHaveProperty("issuer");
    expect(sent[0]).not.toHaveProperty("sub");
  });

  it("support indisponible (503) : erreur lisible et adresse du support en clair", async () => {
    staging({ helpUrl: HELP, support: "form" });
    server.use(
      http.post("*/api/v1/support/tickets", () =>
        HttpResponse.json(
          { title: "Support indisponible", status: 503, detail: "Le support ne répond pas pour le moment.", helpUrl: HELP },
          { status: 503, headers: { "content-type": "application/problem+json" } },
        ),
      ),
    );
    const { user, dialog } = await openHelp();
    await user.type(dialog.getByRole("textbox", { name: /Objet/ }), "Objet");
    await user.type(dialog.getByRole("textbox", { name: /Message/ }), "Message");
    await user.click(dialog.getByRole("button", { name: "Envoyer" }));
    expect(await dialog.findByText("Le support ne répond pas pour le moment.")).toBeInTheDocument();
    expect(dialog.getByTestId("help-address")).toHaveTextContent(ADDRESS);
    expect(dialog.getByRole("link", { name: "Ouvrir la messagerie" })).not.toHaveAttribute("target");
  });

  it("support pas encore prêt (409) : message du serveur, sans repli", async () => {
    staging({ helpUrl: HELP, support: "form" });
    server.use(
      http.post("*/api/v1/support/tickets", () =>
        HttpResponse.json(
          { title: "Support pas encore prêt", status: 409, detail: "Le support de cette ferme n'est pas encore prêt : réessayez dans quelques minutes." },
          { status: 409, headers: { "content-type": "application/problem+json" } },
        ),
      ),
    );
    const { user, dialog } = await openHelp();
    await user.type(dialog.getByRole("textbox", { name: /Objet/ }), "Objet");
    await user.type(dialog.getByRole("textbox", { name: /Message/ }), "Message");
    await user.click(dialog.getByRole("button", { name: "Envoyer" }));
    expect(await dialog.findByText(/pas encore prêt/)).toBeInTheDocument();
    expect(dialog.queryByTestId("help-address")).not.toBeInTheDocument();
  });

  it("sans formulaire : adresse du support en clair, mailto dans le même onglet", async () => {
    staging({ helpUrl: HELP });
    const { dialog } = await openHelp();
    expect(dialog.getByTestId("help-address")).toHaveTextContent(ADDRESS);
    const link = dialog.getByRole("link", { name: "Ouvrir la messagerie" });
    expect(link).toHaveAttribute("href", HELP);
    expect(link).not.toHaveAttribute("target");
    expect(dialog.queryByRole("button", { name: "Envoyer" })).not.toBeInTheDocument();
  });

  it("recette sans support configuré : pas de bouton", async () => {
    staging({});
    renderApp(`/f/${FARM}?at=2026-06-30`);
    expect(await screen.findByLabelText("Recette")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Aide de la recette" })).not.toBeInTheDocument();
  });
});
