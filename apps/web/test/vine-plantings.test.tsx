import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import type { VineParcelLayer, VineParcelSheet, VinePlanting, VineSettings } from "@fourmy/contracts";
import { demoActivities, demoLandParcelsAt } from "@fourmy/mocks";
import { server } from "./setup";
import { FARM, renderApp } from "./render";

/**
 * Vigne, lot VI6 : onglet « Plantations » de la fiche parcelle (résumé, trois
 * surfaces, correction datée), page Vigne → Plantations et son menu, réglages
 * vigne de « Ma ferme », couches de la carte. Données inventées.
 */
vi.mock("../src/features/map/ParcelMap", async (original) => ({
  ...(await original<typeof import("../src/features/map/ParcelMap")>()),
  ParcelMap: ({ parcels }: { parcels: { features: { properties: { name: string; color: string } }[] } }) => (
    <ul aria-label="Carte des parcelles">
      {parcels.features.map((f) => (
        <li key={f.properties.name} data-color={f.properties.color}>
          {f.properties.name}
        </li>
      ))}
    </ul>
  ),
}));

const PARCEL = "00000000-0000-7000-8000-0000000000a0";
const shape = { type: "MultiPolygon", coordinates: [[[[0.5, 44.8], [0.501, 44.8], [0.501, 44.801], [0.5, 44.8]]]] };
const base = `*/api/v1/farms/${FARM}`;

const planting = (over: Partial<VinePlanting>): VinePlanting => ({
  id: "00000000-0000-7000-8000-0000000000b1",
  versionId: "00000000-0000-7000-8000-0000000000c1",
  cadastralRef: "17999-000-0A-0001",
  name: null,
  nameMode: "default",
  orderNo: "00001",
  source: "cvi",
  landParcelId: PARCEL,
  areaM2: 5000,
  varietyCode: "1631",
  varietyLabel: "UGNI BLANC B",
  color: "Blanc",
  rootstockCode: null,
  rootstockLabel: "RSB 1",
  productCode: "9Z001A",
  productLabel: "Vin destiné à l'élaboration de Cognac Fins Bois",
  cru: "Fins Bois",
  plantedOn: "2007-05-15",
  plantingCampaign: "2006-2007",
  plantSpacingCm: 100,
  rowSpacingCm: 300,
  motive: null,
  productionStartOverride: null,
  status: "planted",
  validFrom: "2020-01-01T00:00:00Z",
  validTo: null,
  densityPerHa: 3333.3,
  firstProductionCampaign: 2009,
  productionRule: "appellation",
  appellation: "cognac",
  ...over,
});

const plantings = [
  planting({}),
  planting({
    id: "00000000-0000-7000-8000-0000000000b2",
    versionId: "00000000-0000-7000-8000-0000000000c2",
    orderNo: "00002",
    areaM2: 2000,
    varietyLabel: "COLOMBARD B",
    plantedOn: "2025-05-10",
    firstProductionCampaign: 2027,
  }),
];

const summary: VineParcelSheet = {
  landParcelId: PARCEL,
  campaign: 2026,
  plantingCount: 2,
  areaM2: 7000,
  productiveAreaM2: 5000,
  youngAreaM2: 2000,
  dominantVariety: { label: "UGNI BLANC B", share: 5000 / 7000 },
  varieties: [],
  meanAgeYears: 13.9,
  meanDensityPerHa: 3333.3,
  theoreticalPlants: 2333,
  areas: { parcelM2: 12000, pacM2: 7100, pacYear: 2026, cviM2: 7000, cadastreM2: 12000 },
  appellation: [
    {
      ruleId: "cognac.CG-2",
      level: "warning",
      message: "Cognac : COLOMBARD B (0,2 ha) : écartement de 3,6 m entre rangs (au plus 3,5 m).",
      refs: { parcelIds: [PARCEL] },
      source: "Cahier des charges",
    },
  ],
};

const vineActivity = { id: "00000000-0000-7000-8000-0000000000d1", name: "Vigne", family: "vine_farming", reference: "vine", color: "#7B2D8E" };

function serve() {
  const patches: unknown[] = [];
  const settings: VineSettings[] = [];
  server.use(
    http.get(`${base}/land-parcels/:id/sheet`, () =>
      HttpResponse.json({
        id: PARCEL,
        name: "Les Grands Champs",
        shape,
        areaM2: 12000,
        center: [0.5005, 44.8005],
        pacIslet: null,
        since: "2020-01-01T00:00:00Z",
        until: null,
        productions: [],
        cadastre: [],
        cap: [],
        referencesFetchedAt: null,
        water: [],
        interventions: [],
      }),
    ),
    http.get(`${base}/vine/parcels/:id/summary`, () => HttpResponse.json(summary)),
    http.get(`${base}/vine/plantings`, () => HttpResponse.json({ items: plantings })),
    http.patch(`${base}/vine/plantings/:id`, async ({ request }) => {
      patches.push(await request.json());
      return HttpResponse.json(plantings[0]);
    }),
    http.get(`${base}/activities`, () => HttpResponse.json({ items: [...demoActivities, vineActivity] })),
    http.put(`${base}/farm/settings/vine`, async ({ request }) => {
      const body = (await request.json()) as VineSettings;
      settings.push(body);
      return HttpResponse.json(body);
    }),
  );
  return { patches, settings };
}

describe("vigne : plantations, réglages et carte", () => {
  it("fiche parcelle : onglet Plantations, trois surfaces, correction datée d'un cépage", async () => {
    const user = userEvent.setup();
    const { patches } = serve();
    renderApp(`/f/${FARM}/land-parcels/${PARCEL}?at=2026-06-10`);
    await user.click(await screen.findByRole("tab", { name: "Plantations (2)" }, { timeout: 10_000 }));
    expect(await screen.findByText("En production (2026)")).toBeInTheDocument();
    expect(screen.getByText("0,20 ha de jeunes vignes")).toBeInTheDocument();
    const areas = screen.getByRole("table", { name: "Surfaces de la parcelle" });
    expect(within(areas).getByText("Vigne déclarée à la PAC 2026")).toBeInTheDocument();
    expect(within(areas).getByText("1 % d'écart")).toBeInTheDocument(); // PAC
    expect(within(areas).getAllByText("42 % d'écart")).toHaveLength(2); // cadastre entier et dessin
    // Règles Cognac des plantations (lot VI7) : avertissement affiché.
    expect(within(screen.getByLabelText("Appellation des plantations")).getByText(/écartement de 3,6 m/)).toBeInTheDocument();

    const table = screen.getByRole("table", { name: "Plantations" });
    expect(within(table).getByText("jeune → 2027")).toBeInTheDocument();
    expect(within(table).getByText("19 ans")).toBeInTheDocument();
    await user.click(within(table).getByRole("button", { name: "Actions sur A 1 n° 1" }));
    await user.click(await screen.findByRole("menuitem", { name: "Corriger ou surgreffer" }));
    const dialog = await screen.findByRole("dialog");
    const variety = within(dialog).getByRole("textbox", { name: /Cépage/ });
    await user.clear(variety);
    await user.type(variety, "COLOMBARD B");
    await user.clear(within(dialog).getByLabelText(/Date d'effet/));
    await user.type(within(dialog).getByLabelText(/Date d'effet/), "2026-03-01");
    await user.click(within(dialog).getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(patches).toHaveLength(1));
    expect(patches[0]).toEqual({ varietyLabel: "COLOMBARD B", varietyCode: null, at: "2026-02-28T23:00:00.000Z" });
  });

  it("menu Vigne → Plantations : surfaces, filtre des jeunes vignes", async () => {
    const user = userEvent.setup();
    serve();
    renderApp(`/f/${FARM}/interventions?at=2026-06-10`);
    const nav = await screen.findByRole("navigation", { name: "Menu principal" }, { timeout: 10_000 });
    await user.click(await within(nav).findByRole("button", { name: "Vigne" }));
    await user.click(await within(nav).findByRole("link", { name: "Plantations" }));
    expect(await screen.findByRole("heading", { name: /^Plantations au/ }, { timeout: 10_000 })).toBeInTheDocument();
    expect(screen.getByText("Jeunes vignes", { selector: "p" })).toBeInTheDocument();
    expect(within(screen.getByRole("table", { name: "Plantations" })).getAllByRole("row")).toHaveLength(3);
    await user.click(screen.getByRole("radio", { name: "Jeunes vignes" }));
    expect(within(screen.getByRole("table", { name: "Plantations" })).getAllByRole("row")).toHaveLength(2);
    expect(within(screen.getByRole("table", { name: "Plantations" })).getByText("COLOMBARD B")).toBeInTheDocument();
  });

  it("Vigne → Plantations : tri par en-tête (inconnue en fin), colonne masquée gardée, séparée de la fiche parcelle", async () => {
    const user = userEvent.setup();
    serve();
    const unknown = planting({ id: "00000000-0000-7000-8000-0000000000b3", versionId: "00000000-0000-7000-8000-0000000000c3", orderNo: "00003", plantedOn: null, varietyLabel: "FOLLE BLANCHE B", firstProductionCampaign: null });
    server.use(http.get(`${base}/vine/plantings`, () => HttpResponse.json({ items: [...plantings, unknown] })));
    const varieties = () =>
      within(screen.getByRole("table", { name: "Plantations" }))
        .getAllByRole("row")
        .slice(1)
        .map((r) => within(r).getAllByRole("cell")[2]!.textContent);
    const { unmount } = renderApp(`/f/${FARM}/vine/plantings?at=2026-06-10`);
    const table = await screen.findByRole("table", { name: "Plantations" }, { timeout: 10_000 });
    const year = within(table).getByRole("columnheader", { name: "Année" });
    expect(year).toHaveAttribute("aria-sort", "none");
    await user.click(within(year).getByRole("button", { name: "Année" }));
    expect(year).toHaveAttribute("aria-sort", "ascending");
    expect(varieties()).toEqual(["UGNI BLANC B", "COLOMBARD B", "FOLLE BLANCHE B"]);
    await user.click(within(year).getByRole("button", { name: "Année" }));
    expect(year).toHaveAttribute("aria-sort", "descending");
    expect(varieties()).toEqual(["COLOMBARD B", "UGNI BLANC B", "FOLLE BLANCHE B"]); // date inconnue toujours en fin
    await user.click(within(year).getByRole("button", { name: "Année" }));
    expect(year).toHaveAttribute("aria-sort", "none");
    await user.click(within(table).getByRole("button", { name: "Cépage" }));
    expect(varieties()).toEqual(["COLOMBARD B", "FOLLE BLANCHE B", "UGNI BLANC B"]);

    await user.click(screen.getByRole("button", { name: "Colonnes affichées" }));
    await user.click(await screen.findByRole("checkbox", { name: "Porte-greffe" }));
    expect(within(table).queryByRole("columnheader", { name: "Porte-greffe" })).toBeNull();
    unmount();
    renderApp(`/f/${FARM}/vine/plantings?at=2026-06-10`);
    const again = await screen.findByRole("table", { name: "Plantations" }, { timeout: 10_000 });
    expect(within(again).queryByRole("columnheader", { name: "Porte-greffe" })).toBeNull(); // choix gardé sur le poste
    expect(within(again).getByRole("columnheader", { name: "Parcelle" })).toBeInTheDocument();
  });

  it("Vigne → Plantations : filtres cépage et année, tuiles filtrées, inconnues exclues, Tout afficher", async () => {
    const user = userEvent.setup();
    serve();
    const unknown = planting({ id: "00000000-0000-7000-8000-0000000000b3", versionId: "00000000-0000-7000-8000-0000000000c3", orderNo: "00003", plantedOn: null, varietyLabel: "FOLLE BLANCHE B", firstProductionCampaign: null, areaM2: 1000 });
    server.use(http.get(`${base}/vine/plantings`, () => HttpResponse.json({ items: [...plantings, unknown] })));
    renderApp(`/f/${FARM}/vine/plantings?at=2026-06-10`);
    const table = await screen.findByRole("table", { name: "Plantations" }, { timeout: 10_000 });
    const rows = () => within(table).getAllByRole("row").length - 1;
    const tile = (label: string) => screen.getByText(label, { selector: "p" }).nextElementSibling!.textContent;
    expect(rows()).toBe(3);
    expect(tile("Surface plantée")).toBe("0,80 ha");

    const filters = screen.getByLabelText("Filtres des plantations");
    await user.click(within(filters).getByPlaceholderText("Tous les cépages"));
    await user.click(await screen.findByRole("option", { name: "COLOMBARD B (1)" }));
    expect(rows()).toBe(1);
    expect(tile("Surface plantée")).toBe("0,20 ha");
    expect(screen.getByRole("status")).toHaveTextContent("Filtres actifs : 1 plantation sur 3.");
    await user.click(screen.getByRole("button", { name: "Tout afficher" }));
    await waitFor(() => expect(rows()).toBe(3));

    const from = within(filters).getByRole("slider", { name: "Année de plantation, de" });
    from.focus();
    await user.keyboard("{ArrowRight}");
    await waitFor(() => expect(rows()).toBe(1)); // 2007 sort, la date inconnue aussi
    expect(within(filters).getByText("de 2008 à 2025")).toBeInTheDocument();
    expect(within(filters).getByText("1 plantation sans date exclue")).toBeInTheDocument();
    expect(tile("Surface plantée")).toBe("0,20 ha");
  });

  it("Vigne → Plantations : filtres et tri restitués depuis l'adresse", async () => {
    serve();
    server.use(
      http.get(`${base}/vine/plantings`, () =>
        HttpResponse.json({ items: [...plantings, planting({ id: "00000000-0000-7000-8000-0000000000b4", versionId: "00000000-0000-7000-8000-0000000000c4", orderNo: "00004", areaM2: 9000, plantedOn: "2015-05-01" })] }),
      ),
    );
    renderApp(`/f/${FARM}/vine/plantings?at=2026-06-10&cepage=UGNI%20BLANC%20B&annee=2007-2020&tri=-surface`);
    const table = await screen.findByRole("table", { name: "Plantations" }, { timeout: 10_000 });
    const body = within(table).getAllByRole("row").slice(1);
    expect(body).toHaveLength(2);
    expect(body[0]).toHaveTextContent("0,90 ha");
    expect(within(table).getByRole("columnheader", { name: "Surface" })).toHaveAttribute("aria-sort", "descending");
    const filters = screen.getByLabelText("Filtres des plantations");
    expect(within(filters).getByText("de 2007 à 2020")).toBeInTheDocument();
    expect(within(filters).getByText("UGNI BLANC B (2)")).toBeInTheDocument();
  });

  it("fiche parcelle : colonnes choisies à part de la page Vigne → Plantations, tri par surface", async () => {
    const user = userEvent.setup();
    serve();
    window.localStorage.setItem("fourmy.columns.vine-plantings", JSON.stringify(["portegreffe"]));
    renderApp(`/f/${FARM}/land-parcels/${PARCEL}?at=2026-06-10&tri=-surface`);
    await user.click(await screen.findByRole("tab", { name: "Plantations (2)" }, { timeout: 10_000 }));
    const table = await screen.findByRole("table", { name: "Plantations" });
    expect(within(table).getByRole("columnheader", { name: "Porte-greffe" })).toBeInTheDocument();
    expect(within(table).queryByRole("columnheader", { name: "Parcelle" })).toBeNull();
    expect(within(table).getByRole("columnheader", { name: "Surface" })).toHaveAttribute("aria-sort", "descending");
    expect(within(table).getAllByRole("row")[1]).toHaveTextContent("UGNI BLANC B");
  });

  it("Ma ferme → Vigne : taux kg/hl et rendement maximal enregistrés", async () => {
    const user = userEvent.setup();
    const { settings } = serve();
    renderApp(`/f/${FARM}/farm?tab=vine`);
    const form = await screen.findByLabelText("Réglages vigne", {}, { timeout: 10_000 });
    await user.type(within(form).getByRole("textbox", { name: /Taux de conversion/ }), "130");
    await user.clear(within(form).getByRole("textbox", { name: "Campagne" }));
    await user.type(within(form).getByRole("textbox", { name: "Campagne" }), "2026");
    await user.click(within(form).getByRole("button", { name: "Ajouter" }));
    await user.click(within(form).getByRole("button", { name: "Enregistrer" }));
    await waitFor(() => expect(settings).toHaveLength(1));
    expect(settings[0]).toEqual({ rateKgPerHl: 130, productionDelayYears: 2, plantedBy: "07-31", maxYield: { "2026": { hlPerHa: 100 } } });
  });

  it("carte : couche « Cépage » et sa légende", async () => {
    const user = userEvent.setup();
    serve();
    // Première parcelle de la démonstration, en Ugni blanc ; les autres sans vigne.
    const layers: VineParcelLayer[] = [
      { landParcelId: demoLandParcelsAt[0]!.id, areaM2: 5000, dominantVariety: "UGNI BLANC B", meanAgeYears: 19, dominantProduct: "Cognac Fins Bois", appellation: "cognac", youngAreaM2: 0 },
    ];
    server.use(http.get(`${base}/vine/parcels`, () => HttpResponse.json({ items: layers })));
    renderApp(`/f/${FARM}/map?at=2026-06-10`);
    const panel = await screen.findByLabelText("Couches vigne", {}, { timeout: 10_000 });
    await user.click(within(panel).getByRole("radio", { name: "Cépage" }));
    const legend = await within(panel).findByLabelText("Légende vigne");
    expect(within(legend).getByText("UGNI BLANC B")).toBeInTheDocument();
    const map = screen.getByRole("list", { name: "Carte des parcelles" });
    const colors = within(map).getAllByRole("listitem").map((li) => li.getAttribute("data-color"));
    expect(colors).toContain("#7B2D8E");
    expect(colors).toContain("#8A948E");
  });
});
