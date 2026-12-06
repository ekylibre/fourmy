import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it } from "vitest";
import { FARM, renderApp } from "./render";

/**
 * Conformité Cognac, lot VI12 : état des seize règles d'une campagne, liens
 * vers la parcelle et la saisie en cause, échéances rappelées. Données
 * inventées (mocks).
 */
describe("réglementaire : conformité Cognac", () => {
  it("seize règles, avertissements reliés à la parcelle et à la chauffe, échéances", async () => {
    renderApp(`/f/${FARM}/control/cognac?at=2026-12-01`);
    expect(await screen.findByRole("heading", { name: "Conformité Cognac", level: 1 })).toBeInTheDocument();
    const table = await screen.findByRole("table", { name: "Règles du cahier des charges" });
    expect(within(table).getAllByRole("row")).toHaveLength(17);
    const bilan = screen.getByLabelText("Bilan des règles");
    expect(within(bilan).getByText("2 en avertissement")).toBeInTheDocument();
    expect(within(bilan).getByText("6 non évaluables")).toBeInTheDocument();

    const cg3 = within(table).getByText("CG-3").closest("tr")!;
    expect(within(cg3 as HTMLElement).getByText("Avertissement")).toBeInTheDocument();
    expect(within(cg3 as HTMLElement).getByRole("link", { name: "Parcelle sans taille" })).toHaveAttribute("href", `/f/${FARM}/land-parcels/00000000-0000-7000-8000-0000000000a0`);
    const cg12 = within(table).getByText("CG-12").closest("tr")!;
    expect(within(cg12 as HTMLElement).getByRole("link", { name: "Bonne chauffe du 03/04/2027" })).toHaveAttribute("href", `/f/${FARM}/interventions/00000000-0000-7000-8000-000000000401`);
    const cg16 = within(table).getByText("CG-16").closest("tr")!;
    expect(within(cg16 as HTMLElement).getByText("Non évaluable")).toBeInTheDocument();
    expect(within(cg16 as HTMLElement).getByText("Aucun entonnage dans la campagne.")).toBeInTheDocument();

    const deadlines = screen.getByLabelText("Échéances");
    expect(within(deadlines).getByText("01/05/2027")).toBeInTheDocument();
    expect(within(deadlines).getByText("Déclaration de revendication de la récolte 2026, en volume d'alcool pur")).toBeInTheDocument();
    expect(within(deadlines).getByText("dans 146 jours")).toBeInTheDocument();
  });

  it("campagne sans plantation destinée au Cognac", async () => {
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/control/cognac?at=2026-12-01`);
    await screen.findByRole("table", { name: "Règles du cahier des charges" });
    await user.click(screen.getByRole("combobox", { name: "Campagne viticole" }));
    await user.click(await screen.findByRole("option", { name: "2025" }));
    expect(await screen.findByText("Aucune plantation destinée au Cognac pendant cette campagne.")).toBeInTheDocument();
    expect(screen.queryByRole("table", { name: "Règles du cahier des charges" })).not.toBeInTheDocument();
  });
});
