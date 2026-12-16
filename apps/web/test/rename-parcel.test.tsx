import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import type { RenamePreview } from "@fourmy/contracts";
import { server } from "./setup";
import { FARM, renderApp } from "./render";
import { targetLabel } from "../src/features/interventions/InterventionForm";

/**
 * Renommage d'une parcelle depuis sa fiche (issue #221, lot RN3) : aperçu de
 * la cascade, cases cochées par défaut, nom saisi à la main décoché,
 * « Renommer seulement la parcelle ». Lot RN4 : nom des cultures sur la fiche,
 * renommer une culture, retour au nom par défaut, libellé des cibles.
 * Données inventées.
 */
vi.mock("../src/features/map/ParcelMap", async (original) => ({
  ...(await original<typeof import("../src/features/map/ParcelMap")>()),
  ParcelMap: () => <div aria-label="Carte" />,
}));

const base = `*/api/v1/farms/${FARM}`;
const PARCEL = "00000000-0000-7000-8000-0000000000a0";
const VINE = "00000000-0000-7000-8000-0000000000e1";
const PAST = "00000000-0000-7000-8000-0000000000e2";
const MERLOT = "00000000-0000-7000-8000-0000000000f1";
const OLD = "00000000-0000-7000-8000-0000000000f2";
const shape = { type: "MultiPolygon", coordinates: [[[[0.5, 44.8], [0.501, 44.8], [0.501, 44.801], [0.5, 44.8]]]] };

const preview = (to: string): RenamePreview => ({
  parcel: { id: PARCEL, from: "Parcelle 12", to },
  campaigns: [
    { year: 2027, current: true, productions: [{ id: VINE, from: "Parcelle 12 - Vigne", to: `${to} - Vigne`, mode: "default", checked: true, activity: "Vigne", duplicate: false }] },
    { year: 2024, current: false, productions: [{ id: PAST, from: "Parcelle 12 - Maïs - 2024", to: `${to} - Maïs - 2024`, mode: "default", checked: false, activity: "Maïs", duplicate: false }] },
  ],
  plantings: [
    { id: MERLOT, from: "Parcelle 12 - Vigne - Merlot 2024", to: `${to} - Vigne - Merlot 2024`, mode: "default", checked: true, productionId: VINE, variety: "Merlot" },
    { id: OLD, from: "Vieilles vignes", to: `${to} - Vigne - Cabernet 1990`, mode: "manual", checked: false, productionId: VINE, variety: "Cabernet" },
  ],
});

const crops = [
  { id: VINE, name: "Parcelle 12 - Vigne", nameMode: "default", year: 2027, activity: { id: "a1", name: "Vigne", color: null, pictureUrl: null } },
  { id: PAST, name: "Mon maïs", nameMode: "manual", year: 2024, activity: { id: "a2", name: "Maïs", color: null, pictureUrl: null } },
];

function serve() {
  const posts: unknown[] = [];
  server.use(
    http.get(`${base}/land-parcels/:id/sheet`, () =>
      HttpResponse.json({
        id: PARCEL,
        name: "Parcelle 12",
        shape,
        areaM2: 12000,
        center: [0.5005, 44.8005],
        pacIslet: null,
        since: "2020-01-01T00:00:00Z",
        until: null,
        productions: crops,
        cadastre: [],
        cap: [],
        referencesFetchedAt: null,
        water: [],
        interventions: [],
      }),
    ),
    http.get(`${base}/land-parcels/:id/rename-preview`, ({ request }) => HttpResponse.json(preview(new URL(request.url).searchParams.get("name")!))),
    http.post(`${base}/land-parcels/:id/rename`, async ({ request }) => {
      posts.push(await request.json());
      return HttpResponse.json({ renamed: 3 });
    }),
    http.get(`${base}/productions/:id/rename-preview`, ({ request }) => {
      const q = new URL(request.url).searchParams;
      const to = q.get("mode") === "default" ? "Parcelle 12 - Maïs - 2024" : q.get("name")!;
      return HttpResponse.json({ parcel: null, campaigns: [{ year: 2024, current: false, productions: [{ id: PAST, from: "Mon maïs", to, mode: q.get("mode") === "default" ? "default" : "manual", checked: true, activity: "Maïs", duplicate: false }] }], plantings: [] });
    }),
    http.post(`${base}/productions/:id/rename`, async ({ request }) => {
      posts.push(await request.json());
      return HttpResponse.json({ renamed: 1 });
    }),
  );
  return posts;
}

async function openDialog(user: ReturnType<typeof userEvent.setup>, name: string) {
  renderApp(`/f/${FARM}/land-parcels/${PARCEL}?at=2026-06-10`);
  await user.click(await screen.findByRole("button", { name: "Renommer" }));
  const dialog = await screen.findByRole("dialog", { name: "Renommer la parcelle" });
  const input = within(dialog).getByLabelText("Nouveau nom");
  await user.clear(input);
  await user.type(input, name);
  return dialog;
}

describe("renommer une parcelle", () => {
  it("cascade : cultures et plantations cochées d'après l'aperçu, nom saisi à la main laissé", async () => {
    const user = userEvent.setup();
    const posts = serve();
    const dialog = await openDialog(user, "Grande pièce");
    expect(await within(dialog).findByText("Grande pièce - Vigne - Merlot 2024")).toBeInTheDocument();
    expect(within(dialog).getByText("saisi à la main")).toBeInTheDocument();
    expect(within(dialog).getByLabelText("Renommer la culture Parcelle 12 - Vigne")).toBeChecked();
    expect(within(dialog).getByLabelText("Renommer la culture Parcelle 12 - Maïs - 2024")).not.toBeChecked();
    expect(within(dialog).getByLabelText("Renommer la plantation Vieilles vignes")).not.toBeChecked();
    // L'utilisateur coche aussi la campagne passée.
    await user.click(within(dialog).getByLabelText("Renommer la culture Parcelle 12 - Maïs - 2024"));
    await user.click(within(dialog).getByRole("button", { name: "Renommer" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({ name: "Grande pièce", productions: [VINE, PAST], plantings: [MERLOT] });
  });

  it("renommer seulement la parcelle : aucune cascade envoyée", async () => {
    const user = userEvent.setup();
    const posts = serve();
    const dialog = await openDialog(user, "Les Ormes");
    await user.click(await within(dialog).findByRole("button", { name: "Renommer seulement la parcelle" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({ name: "Les Ormes", productions: [], plantings: [] });
  });

  it("RN4 : cultures nommées sur la fiche, retour au nom par défaut d'un nom saisi à la main", async () => {
    const user = userEvent.setup();
    const posts = serve();
    renderApp(`/f/${FARM}/land-parcels/${PARCEL}?at=2026-06-10`);
    const table = await screen.findByRole("table", { name: "Cultures par campagne" });
    expect(table).toHaveTextContent("Parcelle 12 - Vigne");
    expect(table).toHaveTextContent("Mon maïs");
    await user.click(within(table).getByRole("button", { name: "Renommer la culture Mon maïs" }));
    const dialog = await screen.findByRole("dialog", { name: "Renommer la culture" });
    await user.click(within(dialog).getByRole("button", { name: "Revenir au nom par défaut" }));
    await waitFor(() => expect(within(dialog).getByLabelText("Nom de la culture")).toHaveValue("Parcelle 12 - Maïs - 2024"));
    await user.click(within(dialog).getByRole("button", { name: "Renommer" }));
    await waitFor(() => expect(posts).toHaveLength(1));
    expect(posts[0]).toEqual({ name: null, plantings: [] });
  });

  it("RN4 : libellé d'une parcelle cible avec les cultures en place", () => {
    expect(targetLabel("Parcelle 12", "1,2 ha", [{ name: "Parcelle 12 - Maïs - 2026" }, { name: "Mon colza" }])).toBe("Parcelle 12 (1,2 ha) — Maïs - 2026, Mon colza");
    expect(targetLabel("Parcelle 12", "1,2 ha", [])).toBe("Parcelle 12 (1,2 ha)");
  });
});
