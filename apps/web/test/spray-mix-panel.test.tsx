import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { MantineProvider } from "@mantine/core";
import { http, HttpResponse } from "msw";
import { describe, expect, it } from "vitest";
import { demoInterventionHistory, demoInterventions } from "@fourmy/mocks";
import type { EquipmentSummary } from "@fourmy/contracts";
import { SprayMixPanel, type SprayProduct } from "../src/features/interventions/SprayMixPanel";
import { server } from "./setup";
import { FARM, renderApp } from "./render";

/**
 * Préparation de la bouillie (issue #223, lot CP4) : tableau des cuves
 * (récits C3, C4, C7), volume prérempli depuis le pulvérisateur sans écraser
 * une saisie, envoi du bloc `spraying`, lecture sur la fiche. Données inventées.
 */
const SPRAYER = "0193a000-0000-7000-8000-00000000e0c1";
const sprayer: EquipmentSummary = {
  id: SPRAYER,
  name: "Pulvé traîné",
  kind: "trailed_equipment",
  type: "trailed_sprayer",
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
  spraying: { driftReductionPct: null, tankL: 1000, volumeLPerHa: 150, speedKmH: 6, efficiencyPct: 70 },
  workingWidthM: 18,
};
const products: SprayProduct[] = [
  { key: "f", label: "Fongicide", quantity: 2, per: "hectare", unit: "l", unitLabel: "L" },
  { key: "m", label: "Mouillant", quantity: 0.1, per: "hectare", unit: "l", unitLabel: "L" },
];
const panel = (props: Partial<Parameters<typeof SprayMixPanel>[0]> = {}) =>
  render(
    <MantineProvider>
      <SprayMixPanel areaM2={72_400} sprayers={[sprayer]} rowSpacingM={null} products={products} value={{ volumeLPerHa: 150, split: "full", sprayerId: null }} onChange={() => {}} {...props} />
    </MantineProvider>,
  );
const rows = () => within(screen.getByRole("table", { name: "Préparation cuve par cuve" })).getAllByRole("row").map((r) => r.textContent?.replace(/\s/g, " "));

describe("préparation de la bouillie : tableau", () => {
  it("C3 : cuves pleines, 1 086 l en 1 000 + 86 l, 55 min à 7,56 ha/h calculé", () => {
    panel();
    expect(screen.getByText(/Total :/)).toHaveTextContent("Total : 1 086 l sur 7,24 ha");
    expect(rows()).toEqual(["CuveEau (l)Fongicide (L)Mouillant (L)", "Cuve 11 00013,330,67", "Cuve 2861,150,06", "Total1 08614,480,73"]);
    expect(screen.getByLabelText("Durée du chantier")).toHaveTextContent("Durée estimée : 55 min à 7,56 ha/h calculé");
  });

  it("C4 : cuves égales, 2 × 543 l", () => {
    panel({ value: { volumeLPerHa: 150, split: "equal", sprayerId: null } });
    expect(rows().slice(1, 3)).toEqual(["Cuve 15437,240,36", "Cuve 25437,240,36"]);
  });

  it("C7 : capacité inconnue, total seul et pas de durée", () => {
    panel({ sprayers: [{ ...sprayer, spraying: null, workingWidthM: null }] });
    expect(screen.getByText(/Total :/)).toHaveTextContent("1 086 l");
    expect(screen.getByText(/Capacité de la cuve inconnue/)).toBeInTheDocument();
    expect(screen.queryByRole("table")).toBeNull();
    expect(screen.getByLabelText("Durée du chantier")).toHaveTextContent("Durée non estimée");
  });

  it("vigne par rangs : largeur = rangs × écartement moyen", () => {
    panel({ sprayers: [{ ...sprayer, spraying: { ...sprayer.spraying!, rowsPerPass: 4 } }], rowSpacingM: 2.5 });
    // 10 m × 6 km/h × 70 % = 4,2 ha/h ; 7,24 ha → 1 h 45.
    expect(screen.getByLabelText("Durée du chantier")).toHaveTextContent("1 h 45 à 4,2 ha/h");
    expect(screen.getByLabelText("Durée du chantier")).toHaveTextContent("4 rangs × 2,5 m");
  });
});

const DEMO = demoInterventions[0]!;
const detail = (patch: object) => http.get("*/interventions/:id", () => HttpResponse.json({ ...DEMO, history: demoInterventionHistory, ...patch }));
const equipments = http.get("*/equipments", () => HttpResponse.json({ items: [sprayer] }));

describe("préparation de la bouillie : saisie et fiche", () => {
  it("F5 : volume prérempli depuis le pulvérisateur, envoyé ; une saisie n'est pas écrasée", async () => {
    const user = userEvent.setup();
    const bodies: Record<string, unknown>[] = [];
    server.use(
      equipments,
      detail({ status: "planned", periods: [], stoppedAt: null, startedAt: "2026-07-01T08:00:00.000Z", tools: [{ equipmentId: SPRAYER }], spraying: null }),
      http.put("*/interventions/:id", async ({ request }) => {
        bodies.push((await request.json()) as Record<string, unknown>);
        return HttpResponse.json({ intervention: DEMO, warnings: [] });
      }),
    );
    renderApp(`/f/${FARM}/interventions/${DEMO.id}/edit?at=2026-06-30`);
    const box = await screen.findByLabelText("Préparation de la bouillie", undefined, { timeout: 5000 });
    const volume = within(box).getByRole("textbox", { name: "Volume de bouillie (l/ha)" });
    await within(box).findByText("Habituel : 150 l/ha");
    expect(volume).toHaveValue("150");
    await user.clear(volume);
    await user.type(volume, "200");
    await user.click(within(box).getByText("Cuves égales"));
    expect(volume).toHaveValue("200");
    await user.click(screen.getByRole("button", { name: "Enregistrer les modifications" }));
    expect(await screen.findByText("Intervention modifiée.")).toBeInTheDocument();
    expect(bodies[0]).toMatchObject({ procedure: "spraying", spraying: { volumeLPerHa: 200, split: "equal", sprayerId: null } });
  }, 30_000);

  it("F11 : la fiche montre le volume et la préparation en lecture", async () => {
    server.use(equipments, detail({ tools: [{ equipmentId: SPRAYER }], spraying: { volumeLPerHa: 200, split: "full" } }));
    renderApp(`/f/${FARM}/interventions/${DEMO.id}?at=2026-06-30`);
    const box = await screen.findByLabelText("Préparation de la bouillie", undefined, { timeout: 5000 });
    expect(box).toHaveTextContent(/Volume de bouillie : 200 l\/ha/);
    expect(box).toHaveTextContent("cuves pleines");
    expect(within(box).queryByRole("textbox")).toBeNull();
    expect(await within(box).findByRole("table", { name: "Préparation cuve par cuve" })).toBeInTheDocument();
  });
});
