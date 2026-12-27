import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { demoContainersAt, demoPlacesAt, demoSnapshot } from "@fourmy/mocks";
import type { PlaceIdentify } from "@fourmy/contracts";
import { server } from "./setup";
import { FARM, renderApp } from "./render";

/**
 * Bâtiments (issue #230, lot BA3) : chai sans bâtiment, création au clic sur
 * un bâtiment IGN ou par contour dessiné, onglet Ma ferme › Bâtiments.
 * La carte est simulée : un bouton tient lieu de clic, un autre de dessin.
 * Données inventées.
 */
const SQUARE = { type: "Polygon" as const, coordinates: [[[0.5, 44.8], [0.5003, 44.8], [0.5003, 44.8002], [0.5, 44.8002], [0.5, 44.8]]] as [number, number][][] };

vi.mock("../src/features/places/PlaceMap", () => ({
  PlaceMap: (props: {
    onMapClick?: (ll: { lng: number; lat: number }) => void;
    onProposalClick?: (id: string) => void;
    onDrawn?: (p: unknown) => void;
    drawing?: boolean;
    proposals?: { id: string }[];
    chosen?: string | null;
  }) => (
    <div aria-label="Carte des bâtiments" data-chosen={props.chosen ?? ""}>
      {props.onProposalClick &&
        props.proposals?.map((p) => (
          <button key={p.id} type="button" onClick={() => props.onProposalClick!(p.id)}>
            Clic sur la proposition {p.id}
          </button>
        ))}
      {props.onMapClick && (
        <button type="button" onClick={() => props.onMapClick!({ lng: 0.50015, lat: 44.8001 })}>
          Clic sur la carte
        </button>
      )}
      {props.drawing && (
        <button type="button" onClick={() => props.onDrawn?.(SQUARE)}>
          Tracer le contour
        </button>
      )}
    </div>
  ),
}));

vi.mock("../src/features/map/ParcelMap", async (original) => ({
  ...(await original<typeof import("../src/features/map/ParcelMap")>()),
  ParcelMap: (props: { places: { features: { properties: { id: string; name: string } }[] }; onPlaceSelect?: (id: string) => void }) => (
    <div aria-label="Carte">
      {props.places.features.map((f) => (
        <button key={f.properties.id} type="button" onClick={() => props.onPlaceSelect?.(f.properties.id)}>
          Clic sur {f.properties.name}
        </button>
      ))}
    </div>
  ),
}));

const identified: PlaceIdentify = {
  ign: [{ ignId: "BATIMENT_CHAI", footprint: SQUARE, heightM: 7.5, areaM2: 520, knownPlaceId: null, partial: false }],
  places: [],
  ignUnavailable: false,
};

function emptyFarm() {
  server.use(http.get("*/snapshot", () => HttpResponse.json({ ...demoSnapshot, places: [], containers: [] })));
}

describe("bâtiments", () => {
  it("B1 : chai vide, Nouveau bâtiment, clic sur le bâtiment IGN, création", async () => {
    emptyFarm();
    const sent: Record<string, unknown>[] = [];
    server.use(
      http.get("*/places/identify", () => HttpResponse.json(identified)),
      http.post("*/places", async ({ request }) => {
        sent.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ ...demoPlacesAt[0], name: "Chai" }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/cellar`);
    expect(await screen.findByText("Pas encore de bâtiment")).toBeInTheDocument();
    await user.click(screen.getByRole("button", { name: "Nouveau bâtiment" }));
    const form = await screen.findByRole("form", { name: "Nouveau lieu" });
    expect(within(form).getByRole("button", { name: "Créer" })).toBeDisabled();
    await user.click(screen.getByRole("button", { name: "Clic sur la carte" }));
    expect(await within(form).findByRole("radio", { name: /520 m² · 7,5 m de haut/ })).toBeChecked();
    expect(within(form).getByRole("textbox", { name: "Hauteur (m)" })).toHaveValue("7.5");
    await user.type(within(form).getByRole("textbox", { name: "Nom" }), "Chai");
    await user.click(within(form).getByRole("button", { name: "Créer" }));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ name: "Chai", kind: "building", parentId: null, heightM: 7.5, ignId: "BATIMENT_CHAI", footprint: SQUARE });
  });

  it("B1b : deux bâtiments IGN, légende, et un clic sur l'autre contour le retient sans nouvelle recherche", async () => {
    emptyFarm();
    let lookups = 0;
    const sent: Record<string, unknown>[] = [];
    server.use(
      http.get("*/places/identify", () => {
        lookups += 1;
        return HttpResponse.json({
          ...identified,
          ign: [...identified.ign, { ignId: "BATIMENT_HANGAR", footprint: SQUARE, heightM: 5.2, areaM2: 102, knownPlaceId: null, partial: false }],
        });
      }),
      http.post("*/places", async ({ request }) => {
        sent.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ ...demoPlacesAt[0], name: "Hangar" }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/cellar`);
    await user.click(await screen.findByRole("button", { name: "Nouveau bâtiment" }));
    const form = await screen.findByRole("form", { name: "Nouveau lieu" });
    await user.click(screen.getByRole("button", { name: "Clic sur la carte" }));
    expect(await within(form).findByRole("radio", { name: /520 m²/ })).toBeChecked();
    const legend = screen.getByLabelText("Légende de la carte");
    expect(within(legend).getByText("Bâtiment retenu")).toBeInTheDocument();
    expect(within(legend).getByText(/Autres bâtiments IGN/)).toBeInTheDocument();
    expect(within(legend).getByText("Déjà dans Fourmy")).toBeInTheDocument();

    await user.click(screen.getByRole("button", { name: "Clic sur la proposition BATIMENT_HANGAR" }));
    expect(within(form).getByRole("radio", { name: /102 m² · 5,2 m de haut/ })).toBeChecked();
    expect(screen.getByLabelText("Carte des bâtiments")).toHaveAttribute("data-chosen", "BATIMENT_HANGAR");
    expect(within(form).getByRole("textbox", { name: "Hauteur (m)" })).toHaveValue("5.2");
    expect(lookups).toBe(1);

    await user.type(within(form).getByRole("textbox", { name: "Nom" }), "Hangar");
    await user.click(within(form).getByRole("button", { name: "Créer" }));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ ignId: "BATIMENT_HANGAR", heightM: 5.2 });
  });

  it("B2 : aucun bâtiment IGN au clic, contour dessiné", async () => {
    emptyFarm();
    const sent: Record<string, unknown>[] = [];
    server.use(
      http.get("*/places/identify", () => HttpResponse.json({ ign: [], places: [], ignUnavailable: false })),
      http.post("*/places", async ({ request }) => {
        sent.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(demoPlacesAt[0], { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/cellar`);
    await user.click(await screen.findByRole("button", { name: "Nouveau bâtiment" }));
    const form = await screen.findByRole("form", { name: "Nouveau lieu" });
    await user.click(screen.getByRole("button", { name: "Clic sur la carte" }));
    expect(await within(form).findByText(/Aucun bâtiment IGN à cet endroit/)).toBeInTheDocument();
    await user.click(within(form).getByRole("button", { name: "Dessiner le contour" }));
    await user.click(screen.getByRole("button", { name: "Tracer le contour" }));
    expect(within(form).getByText(/Contour dessiné/)).toBeInTheDocument();
    await user.type(within(form).getByRole("textbox", { name: "Nom" }), "Hangar neuf");
    await user.click(within(form).getByRole("button", { name: "Créer" }));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ name: "Hangar neuf", kind: "building", ignId: null, heightM: null, footprint: SQUARE });
  });

  it("B3 : un local se crée dans un bâtiment, sans contour", async () => {
    const sent: Record<string, unknown>[] = [];
    server.use(
      http.post("*/places", async ({ request }) => {
        sent.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json(demoPlacesAt[0], { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/farm?tab=places`);
    await user.click(await screen.findByRole("button", { name: "Nouveau lieu" }));
    const form = await screen.findByRole("form", { name: "Nouveau lieu" });
    await user.click(within(form).getByRole("radio", { name: "Local" }));
    await user.type(within(form).getByRole("textbox", { name: "Nom" }), "Chai à barriques");
    expect(within(form).getByRole("button", { name: "Créer" })).toBeDisabled();
    await user.click(within(form).getByRole("combobox", { name: /^Dans le bâtiment/ }));
    await user.click(await screen.findByRole("option", { name: demoPlacesAt[0]!.name }));
    await user.click(within(form).getByRole("button", { name: "Créer" }));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ name: "Chai à barriques", kind: "room", parentId: demoPlacesAt[0]!.id, footprint: null, heightM: null });
  });

  it("Ma ferme › Bâtiments : liste à la date, actions du propriétaire, renommer", async () => {
    const renamed: unknown[] = [];
    server.use(
      http.patch("*/places/:id", async ({ request }) => {
        renamed.push(await request.json());
        return HttpResponse.json({ ...demoPlacesAt[0], name: "Cuverie inox" });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/farm?tab=places`);
    const table = await screen.findByRole("table", { name: "Bâtiments et lieux de stockage" });
    const row = within(table).getByRole("row", { name: new RegExp(demoPlacesAt[0]!.name) });
    expect(within(row).getByText("Bâtiment")).toBeInTheDocument();
    await user.click(within(row).getByRole("button", { name: `Actions sur ${demoPlacesAt[0]!.name}` }));
    await user.click(await screen.findByRole("menuitem", { name: "Renommer" }));
    const form = await screen.findByRole("form", { name: "Renommer le lieu" });
    const input = within(form).getByRole("textbox", { name: "Nouveau nom" });
    await user.clear(input);
    await user.type(input, "Cuverie inox");
    await user.click(within(form).getByRole("button", { name: "Renommer" }));
    await vi.waitFor(() => expect(renamed).toEqual([{ name: "Cuverie inox" }]));
  });

  it("B10 : un salarié voit les bâtiments sans pouvoir les modifier", async () => {
    server.use(http.get("*/api/v1/me/farms", () => HttpResponse.json({ userId: "mock", items: [{ id: FARM, name: "Ferme de démonstration", role: "worker" }] })));
    renderApp(`/f/${FARM}/farm?tab=places`);
    expect(await screen.findByRole("table", { name: "Bâtiments et lieux de stockage" })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: "Nouveau lieu" })).not.toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Actions sur/ })).not.toBeInTheDocument();
  });

  it("B8 : déplacer une cuve vers un autre bâtiment à une date", async () => {
    const other = { ...demoPlacesAt[0]!, id: "00000000-0000-7000-8000-0000000000b9", name: "Chai neuf" };
    const fallback = { ...demoPlacesAt[0]!, id: "00000000-0000-7000-8000-0000000000ba", name: "Stock non localisé", role: "fallback" as const };
    server.use(http.get("*/snapshot", () => HttpResponse.json({ ...demoSnapshot, places: [...demoSnapshot.places, other, fallback] })));
    const sent: unknown[] = [];
    const tank = demoContainersAt[0]!;
    server.use(
      http.post("*/containers/:id/move", async ({ request, params }) => {
        sent.push({ id: params.id, ...((await request.json()) as object) });
        return HttpResponse.json({ ...tank, placeId: other.id });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/cellar`);
    await user.click(await screen.findByRole("button", { name: `Contenu de ${tank.name}` }));
    const drawer = await screen.findByRole("dialog");
    await user.click(within(drawer).getByRole("button", { name: "Modifier" }));
    const edit = await screen.findByRole("form", { name: "Contenant" });
    expect(within(edit).getByRole("textbox", { name: "Bâtiment" })).toHaveAttribute("readonly");
    await user.click(within(edit).getByRole("button", { name: "Déplacer…" }));
    const form = await screen.findByRole("form", { name: "Déplacement" });
    expect(within(form).getByRole("button", { name: "Déplacer" })).toBeDisabled();
    await user.click(within(form).getByRole("combobox", { name: "Vers" }));
    expect(screen.queryByRole("option", { name: "Stock non localisé" })).not.toBeInTheDocument();
    expect(screen.queryByRole("option", { name: demoPlacesAt[0]!.name })).not.toBeInTheDocument();
    await user.click(await screen.findByRole("option", { name: "Chai neuf" }));
    const day = within(form).getByLabelText(/^À partir du/);
    await user.clear(day);
    await user.type(day, "2026-06-01");
    await user.click(within(form).getByRole("button", { name: "Déplacer" }));
    await vi.waitFor(() => expect(sent).toEqual([{ id: tank.id, placeId: other.id, on: "2026-06-01" }]));
  });

  it("B7 : retirer un bâtiment ; aperçu périmé puis retrait avec les destinations", async () => {
    const other = { ...demoPlacesAt[0]!, id: "00000000-0000-7000-8000-0000000000b9", name: "Chai neuf" };
    server.use(http.get("*/snapshot", () => HttpResponse.json({ ...demoSnapshot, places: [...demoSnapshot.places, other] })));
    const place = demoPlacesAt[0]!;
    const tankA = { id: "00000000-0000-7000-8000-0000000000c1", name: "Cuve A", volumeL: 1000, suggestedPlaceId: other.id };
    const tankB = { id: "00000000-0000-7000-8000-0000000000c2", name: "Cuve B", volumeL: 0, suggestedPlaceId: other.id };
    const base = { stock: [], suggestedStockPlaceId: null, children: [], blockers: [] };
    const sent: { containers: unknown[] }[] = [];
    server.use(
      http.get("*/places/:id/retire-preview", ({ request }) =>
        HttpResponse.json({ ...base, on: new URL(request.url).searchParams.get("on"), containers: [tankA] }),
      ),
      http.post("*/places/:id/retire", async ({ request }) => {
        const body = (await request.json()) as { on: string; containers: unknown[] };
        sent.push(body);
        if (sent.length === 1)
          return HttpResponse.json({ title: "Conflit", status: 409, detail: "changé", preview: { ...base, on: body.on, containers: [tankA, tankB] } }, { status: 409 });
        return HttpResponse.json({ moved: 1, retired: 1, transferred: 0, children: 0 });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/farm?tab=places`);
    const table = await screen.findByRole("table", { name: "Bâtiments et lieux de stockage" });
    await user.click(within(table).getByRole("button", { name: `Actions sur ${place.name}` }));
    await user.click(await screen.findByRole("menuitem", { name: "Retirer…" }));
    const form = await screen.findByRole("form", { name: "Retrait du lieu" });
    const day = within(form).getByLabelText(/^Retiré le/);
    await user.clear(day);
    await user.type(day, "2026-12-31");
    expect(await within(form).findByRole("combobox", { name: "Destination de Cuve A" })).toHaveValue("Chai neuf");
    await user.click(within(form).getByRole("button", { name: "Retirer le 31/12/2026" }));
    expect(await within(form).findByText(/Le contenu du lieu a changé/)).toBeInTheDocument();
    // La cuve vide apparue se réforme.
    await user.click(within(form).getByRole("combobox", { name: "Destination de Cuve B" }));
    await user.click(await screen.findByRole("option", { name: "Réformer (vide)" }));
    await user.click(within(form).getByRole("button", { name: "Retirer le 31/12/2026" }));
    await vi.waitFor(() => expect(sent).toHaveLength(2));
    expect(sent[1]).toEqual({
      on: "2026-12-31",
      containers: [
        { id: tankA.id, to: { placeId: other.id } },
        { id: tankB.id, to: { retire: true } },
      ],
      stock: null,
      children: [],
    });
  });

  it("carte : clic sur un bâtiment, panneau avec son contenu ; bâtiment trouvé par la recherche", async () => {
    const place = demoPlacesAt[0]!;
    server.use(
      http.get("*/places/:id/summary", ({ params }) =>
        HttpResponse.json({ id: params.id, at: "", containers: [{ id: "00000000-0000-7000-8000-0000000000c1", name: "Cuve A", volumeL: 1000, capacityL: 5000 }], stock: [], children: [], deletable: false }),
      ),
    );
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/map`);
    await user.click(await screen.findByRole("button", { name: `Clic sur ${place.name}` }));
    const panel = await screen.findByLabelText(`Lieu ${place.name}`);
    expect(await within(panel).findByText(/1 contenant\(s\) : Cuve A/)).toBeInTheDocument();
    expect(within(panel).getByRole("button", { name: "Retirer…" })).toBeInTheDocument();
    await user.click(within(panel).getByRole("button", { name: "Fermer" }));
    expect(screen.queryByLabelText(`Lieu ${place.name}`)).not.toBeInTheDocument();
    const search = screen.getByRole("combobox", { name: "Chercher une parcelle" });
    await user.type(search, place.name.slice(0, 5));
    await user.click(await screen.findByRole("option", { name: new RegExp(`${place.name} \\(bâtiment\\)`) }));
    expect(await screen.findByLabelText(`Lieu ${place.name}`)).toBeInTheDocument();
  });

  it("stocks : « Nouveau lieu de stockage » ouvre la création sur la bonne nature", async () => {
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/stocks`);
    await user.click(await screen.findByRole("button", { name: "Nouveau lieu de stockage" }));
    const form = await screen.findByRole("form", { name: "Nouveau lieu" });
    expect(within(form).getByRole("radio", { name: "Lieu de stockage" })).toBeChecked();
  });
});
