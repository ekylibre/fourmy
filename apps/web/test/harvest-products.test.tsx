import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import type { Article } from "@fourmy/contracts";
import { demoArticles } from "@fourmy/mocks";
import { server } from "./setup";
import { FARM, renderApp } from "./render";

/**
 * Issue #225 : à la saisie d'une récolte, le produit récolté se propose
 * d'après l'activité de la parcelle et se crée sur place ; il n'y a plus de
 * liste vide sans issue.
 */
describe("produits récoltés à la saisie (issue #225)", () => {
  it("propose le produit de l'activité, et en crée un autre depuis la section Récolte", async () => {
    const user = userEvent.setup();
    const created: Article[] = [];
    const bodies: unknown[] = [];
    server.use(
      http.get("*/articles", () => HttpResponse.json({ items: [...demoArticles, ...created], nextCursor: null })),
      http.post("*/articles/harvest", async ({ request }) => {
        const body = (await request.json()) as { name: string; kind: Article["kind"]; unit: string };
        bodies.push(body);
        const a: Article = { id: crypto.randomUUID(), farmId: FARM, lexiconRef: null, ...body, createdAt: "2026-12-11T00:00:00.000Z", updatedAt: "2026-12-11T00:00:00.000Z" };
        created.push(a);
        return HttpResponse.json(a, { status: 201 });
      }),
    );
    renderApp(`/f/${FARM}/interventions?at=2026-06-10`);
    const button = await screen.findByRole("button", { name: "Nouvelle intervention" });
    await vi.waitFor(() => expect(button).toBeEnabled());
    await user.click(button);
    const form = await screen.findByRole("form", { name: "Saisie de l'intervention" });
    await user.click(within(form).getByRole("combobox", { name: "Intervention" }));
    await user.click(await screen.findByRole("option", { name: "Moisson" }));
    await user.click(within(form).getByRole("combobox", { name: "Parcelles" }));
    await user.click(await screen.findByRole("option", { name: /Les Rouffiats/ }));

    // Option 2 : la parcelle porte l'activité « Vignes AOP » → produit « Vigne », en kilos.
    await user.click(await within(form).findByRole("button", { name: "Créer « Vigne »" }));
    expect(bodies).toEqual([{ name: "Vigne", kind: "harvest", unit: "kilogram" }]);
    await vi.waitFor(() => expect(within(form).getAllByRole("combobox", { name: "Produit" })[0]).toHaveValue("Vigne"));
    expect(within(form).queryByRole("button", { name: "Créer « Vigne »" })).not.toBeInTheDocument();

    // Option 1 : un autre produit, nommé et créé sur place, part sur une nouvelle ligne.
    await user.click(within(form).getByRole("button", { name: "Nouveau produit récolté" }));
    await user.type(within(form).getByRole("textbox", { name: "Nom du produit" }), "Sarments");
    await user.click(within(form).getByRole("button", { name: "Créer et choisir" }));
    expect(bodies[1]).toEqual({ name: "Sarments", kind: "harvest", unit: "kilogram" });
    await vi.waitFor(() => expect(within(form).getAllByRole("combobox", { name: "Produit" }).map((i) => (i as HTMLInputElement).value)).toEqual(["Vigne", "Sarments"]));
  });
});
