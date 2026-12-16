import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import { demoPlacesAt, demoSnapshot } from "@fourmy/mocks";
import type { EquipmentSheet } from "@fourmy/contracts";
import { server } from "./setup";
import { FARM, renderApp } from "./render";

/**
 * ZNT bâtiments (issue #222, lot ZB4) : réglage de la ferme, réduction de
 * dérive d'un pulvérisateur, reclassement d'un bâtiment IGN, usage d'un
 * bâtiment de la ferme. Les cartes sont simulées par des boutons. Données
 * inventées.
 */
const SQUARE = { type: "Polygon" as const, coordinates: [[[0.5, 44.8], [0.5003, 44.8], [0.5003, 44.8002], [0.5, 44.8002], [0.5, 44.8]]] as [number, number][][] };

vi.mock("../src/features/interventions/ZntReceptorsMap", async (original) => ({
  ...(await original<typeof import("../src/features/interventions/ZntReceptorsMap")>()),
  ZntReceptorsMap: (props: { receptors: { features: { properties: { id: string } }[] }; onSelect?: (p: unknown) => void; mode?: string; onPoint?: (c: [number, number]) => void }) => (
    <div aria-label="Carte des bâtiments sensibles">
      {props.receptors.features.map((f) => (
        <button key={f.properties.id} type="button" onClick={() => props.onSelect?.(f.properties)}>
          Clic sur {f.properties.id}
        </button>
      ))}
      {props.mode === "point" && (
        <button type="button" onClick={() => props.onPoint?.([0.502, 44.801])}>
          Pointer sur la carte
        </button>
      )}
    </div>
  ),
}));

vi.mock("../src/features/places/PlaceMap", () => ({
  PlaceMap: (props: { onMapClick?: (ll: { lng: number; lat: number }) => void; onDrawn?: (p: unknown) => void; drawing?: boolean }) => (
    <div aria-label="Carte des bâtiments">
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

const EQ = "0193a000-0000-7000-8000-00000000e0a1";
const sprayer = {
  id: EQ,
  name: "Pulvé face par face",
  kind: "sprayer",
  state: "active",
  brand: null,
  brandId: null,
  model: null,
  serialNumber: null,
  year: null,
  meterUnit: null,
  logoAssetId: null,
  logoSource: null,
  lastReading: null,
  tracked: false,
  manufacturerType: null,
  commissionedAt: null,
  aggregates: [],
  technical: null,
  spraying: null,
  externalIds: {},
  notes: null,
  brandInfo: null,
  options: [],
  readings: [],
  history: [],
  trackers: [],
} satisfies EquipmentSheet;

describe("ZNT bâtiments : réglages", () => {
  it("onglet « Préférences réglementaires » : pulvérisation, ZNT et bâtiments sensibles ; anciens liens redirigés (recette du 16/12)", async () => {
    renderApp(`/f/${FARM}/farm?tab=spraying`);
    expect(await screen.findByRole("tab", { name: "Préférences réglementaires", selected: true }, { timeout: 5000 })).toBeInTheDocument();
    expect(await screen.findByLabelText("Seuils de pulvérisation")).toBeInTheDocument();
    expect(screen.getByLabelText("ZNT riverains et bâtiments")).toBeInTheDocument();
    expect(await screen.findByText("Bâtiments sensibles autour des parcelles")).toBeInTheDocument();
  });

  it("réglage de la ferme : charte et lieux vulnérables enregistrés", async () => {
    const puts: Record<string, unknown>[] = [];
    server.use(
      http.put("*/settings/znt", async ({ request }) => {
        const settings = (await request.json()) as Record<string, unknown>;
        puts.push(settings);
        return HttpResponse.json({ settings, isDefault: false, rulesVersion: "arrêté du 4 mai 2017 modifié" });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/farm?tab=regulatory`);
    const panel = await screen.findByLabelText("ZNT riverains et bâtiments", undefined, { timeout: 5000 });
    expect(await within(panel).findByText(/arrêté du 4 mai 2017/)).toBeInTheDocument();
    const save = within(panel).getByRole("button", { name: "Enregistrer" });
    expect(save).toBeDisabled();
    await user.click(within(panel).getByRole("switch", { name: /Charte d'engagements/ }));
    // Sans département, rien ne s'enregistre.
    expect(save).toBeDisabled();
    await user.type(within(panel).getByRole("textbox", { name: "Département" }), "Gironde");
    const vulnerable = within(panel).getByRole("textbox", { name: /Lieux vulnérables/ });
    await user.clear(vulnerable);
    await user.type(vulnerable, "20");
    await user.click(save);
    await vi.waitFor(() => expect(puts).toHaveLength(1));
    expect(puts[0]).toMatchObject({ charter: { department: "Gironde", approvedOn: null }, vulnerableM: 20, farmDwelling: "rule" });
  });

  it("pulvérisateur : réduction de dérive enregistrée depuis sa fiche", async () => {
    const puts: unknown[] = [];
    server.use(
      http.get("*/equipments/:id/sheet", () => HttpResponse.json(sprayer)),
      http.put("*/equipments/:id/spraying", async ({ request }) => {
        puts.push(await request.json());
        return HttpResponse.json({ spraying: puts.at(-1) });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/equipments/${EQ}`);
    const panel = await screen.findByLabelText("Pulvérisation", undefined, { timeout: 5000 });
    expect(within(panel).getByRole("radio", { name: "Aucune" })).toBeChecked();
    await user.click(within(panel).getByText("66 %"));
    await vi.waitFor(() => expect(puts).toEqual([{ driftReductionPct: 66 }]));
  });

  it("bâtiments sensibles : ignorer un bâtiment IGN, ajouter une crèche pointée", async () => {
    const overrides: { ignId: string; body: unknown }[] = [];
    const created: unknown[] = [];
    server.use(
      http.put("*/phyto/znt/overrides/:ignId", async ({ params, request }) => {
        overrides.push({ ignId: String(params.ignId), body: await request.json() });
        return new HttpResponse(null, { status: 204 });
      }),
      http.post("*/phyto/znt/receptors", async ({ request }) => {
        created.push(await request.json());
        return HttpResponse.json({ id: "new" }, { status: 201 });
      }),
    );
    const user = userEvent.setup();
    renderApp(`/f/${FARM}/farm?tab=regulatory`);
    const panel = await screen.findByLabelText("Bâtiments sensibles", undefined, { timeout: 5000 });
    expect(await within(panel).findByText(/Dernier chargement IGN/)).toBeInTheDocument();
    expect(within(panel).getByText("Habitation (1)")).toBeInTheDocument();

    await user.click(await within(panel).findByRole("button", { name: "Clic sur BAT-DEMO-1" }));
    const chosen = within(panel).getByLabelText("Objet choisi");
    expect(within(chosen).getByText(/Résidentiel · Bâtiment IGN/)).toBeInTheDocument();
    await user.click(within(chosen).getByRole("button", { name: "Ignorer" }));
    await vi.waitFor(() => expect(overrides).toEqual([{ ignId: "BAT-DEMO-1", body: { category: null } }]));

    await user.click(within(panel).getByRole("button", { name: "Ajouter un lieu" }));
    const form = within(panel).getByLabelText("Nouveau lieu");
    expect(within(form).getByRole("button", { name: "Enregistrer le lieu" })).toBeDisabled();
    await user.type(within(form).getByRole("textbox", { name: "Libellé" }), "Crèche");
    await user.click(within(panel).getByRole("button", { name: "Pointer sur la carte" }));
    await user.click(within(form).getByRole("button", { name: "Enregistrer le lieu" }));
    await vi.waitFor(() => expect(created).toEqual([{ category: "vulnerable", name: "Crèche", geometry: { type: "Point", coordinates: [0.502, 44.801] } }]));
  });

  it("bâtiment de la ferme : l'usage part avec la création", async () => {
    const sent: Record<string, unknown>[] = [];
    server.use(
      http.get("*/snapshot", () => HttpResponse.json({ ...demoSnapshot, places: [], containers: [] })),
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
    await user.click(within(form).getByRole("button", { name: "Dessiner le contour" }));
    await user.click(screen.getByRole("button", { name: "Tracer le contour" }));
    await user.type(within(form).getByRole("textbox", { name: "Nom" }), "Maison des vignes");
    await user.click(within(form).getByRole("combobox", { name: /^Usage/ }));
    await user.click(await screen.findByRole("option", { name: "Habitation" }));
    await user.click(within(form).getByRole("button", { name: "Créer" }));
    await vi.waitFor(() => expect(sent).toHaveLength(1));
    expect(sent[0]).toMatchObject({ name: "Maison des vignes", kind: "building", usage: "dwelling" });
  });
});
