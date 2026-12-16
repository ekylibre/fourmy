import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import type { NamingPreview } from "@fourmy/contracts";
import { server } from "./setup";
import { FARM, renderApp } from "./render";

/**
 * Convention de nommage à l'écran (issue #221, lot RN6, récit R9) : modèle
 * composé avec les boutons de variables, aperçu en direct, enregistrement,
 * puis fenêtre d'application où la campagne passée n'est pas cochée.
 * Données inventées.
 */
const base = `*/api/v1/farms/${FARM}`;
const NOW = "00000000-0000-7000-8000-0000000000e1";
const PAST = "00000000-0000-7000-8000-0000000000e2";

const saved: NamingPreview = {
  sector: "fieldCrops",
  examples: [],
  total: 2,
  parcels: [
    {
      id: "00000000-0000-7000-8000-0000000000a0",
      name: "Les Ormes",
      plantings: [],
      campaigns: [
        { year: 2026, current: true, productions: [{ id: NOW, from: "Les Ormes - Blé tendre - 2026", to: "2026 Les Ormes Blé tendre", mode: "default", checked: true, activity: "Blé tendre", duplicate: false }] },
        { year: 2024, current: false, productions: [{ id: PAST, from: "Les Ormes - Blé tendre - 2024", to: "2024 Les Ormes Blé tendre", mode: "default", checked: false, activity: "Blé tendre", duplicate: false }] },
      ],
    },
  ],
};

describe("convention de nommage", () => {
  it("R9 : modèle composé, aperçu, enregistrement puis application aux lignes cochées", async () => {
    const user = userEvent.setup();
    const puts: unknown[] = [];
    const applies: unknown[] = [];
    server.use(
      http.get(`${base}/farm/settings/naming/preview`, ({ request }) => {
        const production = new URL(request.url).searchParams.get("production");
        if (!production) return HttpResponse.json(saved);
        return HttpResponse.json({ sector: "fieldCrops", examples: production.startsWith("{campaign}") ? [{ from: "Les Ormes - Blé tendre - 2026", to: "2026 Les Ormes Blé tendre" }] : [], parcels: [], total: 0 });
      }),
      http.put(`${base}/farm/settings/naming`, async ({ request }) => {
        const body = await request.json();
        puts.push(body);
        return HttpResponse.json(body as object);
      }),
      http.post(`${base}/farm/settings/naming/apply`, async ({ request }) => {
        applies.push(await request.json());
        return HttpResponse.json({ renamed: 1 });
      }),
    );
    renderApp(`/f/${FARM}/farm?tab=tracks`);
    const region = await screen.findByRole("region", { name: "Noms des cultures" }, { timeout: 10_000 });
    const input = await within(region).findByLabelText("Nom des cultures");
    expect(input).toHaveValue("{parcel} - {activity} - {campaign}");

    await user.clear(input);
    await user.click(within(region).getByRole("button", { name: "campagne" }));
    await user.type(input, " ");
    await user.click(within(region).getByRole("button", { name: "parcelle" }));
    await user.type(input, " ");
    await user.click(within(region).getByRole("button", { name: "activité" }));
    expect(input).toHaveValue("{campaign} {parcel} {activity}");
    expect(await within(region).findByText("2026 Les Ormes Blé tendre")).toBeInTheDocument();

    await user.click(within(region).getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toMatchObject({ fieldCrops: { production: "{campaign} {parcel} {activity}" } });

    const dialog = await screen.findByRole("dialog", { name: "Renommer les noms existants ?" });
    expect(await within(dialog).findByText("Les Ormes")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Renommer la culture Les Ormes - Blé tendre - 2026")).toBeChecked();
    expect(within(dialog).getByLabelText("Renommer la culture Les Ormes - Blé tendre - 2024")).not.toBeChecked();
    await user.click(within(dialog).getByRole("button", { name: "Renommer les noms cochés" }));
    await waitFor(() => expect(applies).toHaveLength(1));
    expect(applies[0]).toEqual({ productions: [NOW], plantings: [] });
  });

  it("modèle sans variable : erreur, enregistrement impossible", async () => {
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/farm?tab=tracks`);
    const region = await screen.findByRole("region", { name: "Noms des cultures" }, { timeout: 10_000 });
    const input = await within(region).findByLabelText("Nom des cultures");
    await user.clear(input);
    await user.type(input, "Sans variable");
    expect(within(region).getByText(/au moins une variable/)).toBeInTheDocument();
    expect(within(region).getByRole("button", { name: "Enregistrer" })).toBeDisabled();
  });
});
