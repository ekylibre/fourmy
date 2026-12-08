import { screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import { describe, expect, it, vi } from "vitest";
import type { ImportDecisions, ImportPreview, ImportRunView, VineMapView } from "@fourmy/contracts";
import { server } from "./setup";
import { FARM, renderApp } from "./render";

/**
 * Vigne, lot VI5 : étape « Vigne » de l'assistant (visible seulement avec un
 * CVI déposé), résolution d'une parcelle cadastrale ambiguë, regroupement,
 * date d'arrachage ; même composant dans la page Imports. Données inventées.
 */
vi.mock("../src/features/imports/VineMatchMap", () => ({
  VINE_STATUS_COLORS: { sure: "#000", ambiguous: "#000", orphan: "#000", unknown: "#000" },
  VineMatchMap: ({ data, onSelect }: { data: VineMapView; onSelect: (idu: string) => void }) => (
    <ul aria-label="Carte du rapprochement">
      {data.cadastral.map((f) => (
        <li key={f.properties.idu}>
          <button type="button" onClick={() => onSelect(f.properties.idu)}>
            {f.properties.label} ({f.properties.status})
          </button>
        </li>
      ))}
    </ul>
  ),
}));

const P1 = "00000000-0000-7000-8000-0000000000a1";
const P2 = "00000000-0000-7000-8000-0000000000a2";
const P3 = "00000000-0000-7000-8000-0000000000a3";

const vinePreview = (decisions: ImportDecisions): ImportPreview => {
  const ab = decisions.vine?.parcels?.["16999012AB0007"];
  const c = decisions.vine?.parcels?.["179990000C0102"];
  return {
    format: "cvi",
    fileName: "fiche_de_compte.csv",
    readable: true,
    producedBy: null,
    exportedAt: null,
    campaigns: [],
    farm: { identity: { siret: null, pacage: null, name: null, email: null, address: null, cvi: "9999900001" }, siretMatches: null },
    counts: { parcels: 0, productions: 0, areaHa: 0, history: 0, articles: 0, people: 0, workUnits: 0, capIslets: 0, capParcels: 0, landscape: 0, vinePlantings: 12, vineAreaHa: 5.3 },
    operations: [],
    notImported: [],
    warnings: [{ level: "warning", message: "1 parcelle(s) cadastrale(s) à rattachement ambigu : la parcelle qui la recouvre le plus est proposée, à vérifier." }],
    reconciliation: {
      parcels: { create: 0, link: 0, skip: 0 },
      productions: { create: 0, link: 0 },
      history: { create: 0, link: 0 },
      covers: { create: 0, link: 0, skip: 0 },
      capRefs: { islets: 0, parcels: 0, areaGaps: [] },
      landscape: { create: 0, link: 0, byKind: [] },
      campaigns: [],
      activities: [],
      articles: [],
      people: [],
      interventions: { create: 0, alreadyImported: 0, skipped: [], byProcedure: [] },
      vine: {
        parcels: [
          {
            idu: "179990000A0001",
            cadastralRef: "17999-000-0A-0001",
            label: "A 1",
            locality: "LA GRANDE PIECE",
            status: "sure",
            action: "attach",
            landParcelId: P1,
            name: "Grande pièce",
            candidates: [{ landParcelId: P1, name: "Grande pièce", coverage: 1 }],
            plantings: 3,
            areas: { cviM2: 9000, cadastralM2: 10000, contenanceCviM2: 10000 },
          },
          {
            idu: "16999012AB0007",
            cadastralRef: "16999-012-AB-0007",
            label: "AB 7",
            locality: "CHEZ FICTIF",
            status: "ambiguous",
            action: "attach",
            landParcelId: ab?.landParcelId ?? P2,
            name: ab?.landParcelId === P3 ? "Est" : "Ouest",
            candidates: [
              { landParcelId: P2, name: "Ouest", coverage: 0.5 },
              { landParcelId: P3, name: "Est", coverage: 0.5 },
            ],
            plantings: 2,
            areas: { cviM2: 8000, cadastralM2: 10000, contenanceCviM2: 10000 },
          },
          {
            idu: "179990000C0102",
            cadastralRef: "17999-000-0C-0102",
            label: "C 102",
            locality: "LE PUITS",
            status: "orphan",
            action: "create",
            landParcelId: null,
            name: c?.name ?? "Le Puits",
            candidates: [],
            plantings: 1,
            areas: { cviM2: 3000, cadastralM2: 3200, contenanceCviM2: 3200 },
          },
          {
            idu: "169990000D0300",
            cadastralRef: "16999-000-0D-0300",
            label: "D 300",
            locality: "LA BUTTE",
            status: "orphan",
            action: "create",
            landParcelId: null,
            name: "La Butte",
            candidates: [],
            plantings: 1,
            areas: { cviM2: 2500, cadastralM2: 2600, contenanceCviM2: 2600 },
          },
        ],
        counts: { sure: 1, ambiguous: 1, orphan: 2, unknown: 0 },
        landParcels: [],
        vineWithoutCvi: [],
        plantings: { create: 12, update: 0, unchanged: 0, missing: [{ key: "17999-000-ZB-0045#00002", label: "ZB 45 n° 2 · Ugni blanc", areaM2: 4000, grubOn: decisions.vine?.grub?.["17999-000-ZB-0045#00002"] ?? null }] },
        activities: [{ group: "cognac", name: "Vigne Cognac", action: "create", productions: 4 }],
        campaign: 2027,
      },
    },
  };
};

const map: VineMapView = {
  cadastral: ["A 1", "AB 7", "C 102", "D 300"].map((label, i) => ({
    type: "Feature" as const,
    geometry: { type: "MultiPolygon", coordinates: [] },
    properties: {
      idu: ["179990000A0001", "16999012AB0007", "179990000C0102", "169990000D0300"][i]!,
      label,
      status: (["sure", "ambiguous", "orphan", "orphan"] as const)[i]!,
      action: (["attach", "attach", "create", "create"] as const)[i]!,
      landParcelId: null,
    },
  })),
  parcels: [
    { type: "Feature", geometry: { type: "MultiPolygon", coordinates: [] }, properties: { id: P1, name: "Grande pièce" } },
    { type: "Feature", geometry: { type: "MultiPolygon", coordinates: [] }, properties: { id: P2, name: "Ouest" } },
    { type: "Feature", geometry: { type: "MultiPolygon", coordinates: [] }, properties: { id: P3, name: "Est" } },
  ],
};

const cviRun = (decisions: ImportDecisions): ImportRunView => ({
  id: "6f1d3c1e-9f0a-4a57-9a43-5a4e1f8b0c22",
  source: "file:cvi",
  format: "cvi",
  status: "analyzed",
  startedAt: "2026-12-05T10:00:00Z",
  finishedAt: null,
  file: { name: "fiche_de_compte.csv", size: 1000, sha256: "x", uploadedAt: "2026-12-05T10:00:00Z", expiresAt: "2027-01-04T10:00:00Z" },
  preview: vinePreview(decisions),
  decisions,
  report: null,
});

/** API simulée : l'import CVI, ses décisions (aperçu recalculé) et la carte. */
function serve(withCvi = true) {
  const saved: ImportDecisions[] = [];
  let decisions: ImportDecisions = {};
  const base = `*/api/v1/farms/${FARM}`;
  server.use(
    http.get(`${base}/imports`, () => HttpResponse.json({ items: withCvi ? [cviRun(decisions)] : [] })),
    http.get(`${base}/imports/:id/vine-map`, () => HttpResponse.json(map)),
    http.get(`${base}/imports/:id`, () => HttpResponse.json(cviRun(decisions))),
    http.put(`${base}/imports/:id/decisions`, async ({ request }) => {
      decisions = (await request.json()) as ImportDecisions;
      saved.push(decisions);
      return HttpResponse.json(cviRun(decisions));
    }),
    http.put(`${base}/farm/onboarding`, () => HttpResponse.json({ ok: true })),
  );
  return saved;
}

describe("vigne : étape de l'assistant et rattachement du CVI", () => {
  it("étape « Vigne » : un SIRET différent est expliqué et se confirme, puis « Continuer » s'active", async () => {
    const user = userEvent.setup();
    let decisions: ImportDecisions = {};
    const run = () => {
      const r = cviRun(decisions);
      const p = r.preview as ImportPreview;
      p.farm = { ...p.farm, identity: { ...p.farm.identity, siret: "40000000000003" }, siretMatches: false };
      if (!decisions.confirmSiret) p.warnings = [{ level: "blocking", message: "Ce fichier concerne le SIRET 40000000000003, la ferme a le SIRET 12345678901234 : confirmez qu'il s'agit bien de votre ferme.", ref: "siret" }, ...p.warnings];
      return r;
    };
    const base = `*/api/v1/farms/${FARM}`;
    server.use(
      http.get(`${base}/imports`, () => HttpResponse.json({ items: [run()] })),
      http.get(`${base}/imports/:id/vine-map`, () => HttpResponse.json(map)),
      http.get(`${base}/imports/:id`, () => HttpResponse.json(run())),
      http.put(`${base}/imports/:id/decisions`, async ({ request }) => {
        decisions = (await request.json()) as ImportDecisions;
        return HttpResponse.json(run());
      }),
      http.put(`${base}/farm/onboarding`, () => HttpResponse.json({ ok: true })),
    );
    renderApp(`/f/${FARM}/onboarding/vine`);
    const blockers = await screen.findByLabelText("Points bloquants", {}, { timeout: 10_000 });
    expect(within(blockers).getByText(/confirmez qu'il s'agit bien de votre ferme/)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Continuer" })).toBeDisabled();
    await user.click(within(blockers).getByLabelText("Ce fichier concerne bien ma ferme"));
    await waitFor(() => expect(screen.getByRole("button", { name: "Continuer" })).toBeEnabled());
    expect(decisions.confirmSiret).toBe(true);
  });

  it("sans CVI déposé, la frise n'a pas d'étape « Vigne » ; avec un CVI, elle l'a", async () => {
    serve(false);
    const { unmount } = renderApp(`/f/${FARM}/onboarding/matching`);
    expect(await screen.findByRole("heading", { name: "Rapprochements", level: 1 }, { timeout: 10_000 })).toBeInTheDocument();
    expect(screen.queryByText("5. Vigne")).not.toBeInTheDocument();
    expect(screen.getByText("5. Paramétrage")).toBeInTheDocument();
    unmount();

    serve(true);
    renderApp(`/f/${FARM}/onboarding/matching`);
    expect(await screen.findByText("5. Vigne", {}, { timeout: 10_000 })).toBeInTheDocument();
    expect(screen.getByText("6. Paramétrage")).toBeInTheDocument();
  });

  it("étape « Vigne » : parcelle ambiguë rattachée à l'autre candidate, parcelles regroupées, date d'arrachage", async () => {
    const user = userEvent.setup();
    const saved = serve(true);
    renderApp(`/f/${FARM}/onboarding/vine`);
    expect(await screen.findByRole("heading", { name: "Vigne", level: 1 }, { timeout: 10_000 })).toBeInTheDocument();
    const step = await screen.findByLabelText("Vigne (CVI)");
    expect(within(step).getByText("12")).toBeInTheDocument();
    expect(within(step).getByText("1 sûres, 3 à vérifier")).toBeInTheDocument();
    expect(await within(step).findByLabelText("Carte du rapprochement")).toBeInTheDocument();
    expect(screen.getByLabelText("Chai")).toBeInTheDocument();

    // « À vérifier » : la parcelle sûre n'est pas listée.
    const table = within(step).getByRole("table", { name: "Rattachement des parcelles cadastrales" });
    expect(within(table).queryByText("A 1")).not.toBeInTheDocument();

    await user.click(within(step).getByRole("combobox", { name: "Rattachement de AB 7" }));
    await user.click(await screen.findByRole("option", { name: "Est (50 %)" }));
    await waitFor(() => expect(saved.at(-1)?.vine?.parcels?.["16999012AB0007"]).toEqual({ action: "attach", landParcelId: P3 }));

    await user.click(within(step).getByRole("combobox", { name: "Rattachement de D 300" }));
    await user.click(await screen.findByRole("option", { name: "Regrouper dans « Le Puits »" }));
    await waitFor(() => expect(saved.at(-1)?.vine?.parcels?.["169990000D0300"]).toEqual({ action: "create", name: "Le Puits" }));
    expect(saved.at(-1)?.vine?.parcels?.["179990000C0102"]).toEqual({ action: "create", name: "Le Puits" });
    // La décision précédente est gardée.
    expect(saved.at(-1)?.vine?.parcels?.["16999012AB0007"]).toEqual({ action: "attach", landParcelId: P3 });

    const grub = within(step).getByLabelText("Date d'arrachage de ZB 45 n° 2 · Ugni blanc");
    await user.type(grub, "2026-03-15");
    await user.tab();
    await waitFor(() => expect(saved.at(-1)?.vine?.grub).toEqual({ "17999-000-ZB-0045#00002": "2026-03-15" }));

    // Clic sur la carte : la parcelle sûre apparaît dans la liste.
    await user.click(within(step).getByRole("button", { name: "A 1 (sure)" }));
    expect(within(table).getByText("A 1")).toBeInTheDocument();
  });

  it("page Imports : l'aperçu d'un CVI montre le rattachement", async () => {
    const user = userEvent.setup();
    serve(true);
    renderApp(`/f/${FARM}/imports`);
    await user.click((await screen.findAllByRole("button", { name: /Ouvrir l'import/ }, { timeout: 10_000 }))[0]!);
    const apercu = await screen.findByLabelText("Aperçu de l'import", {}, { timeout: 10_000 });
    expect(await within(apercu).findByRole("table", { name: "Rattachement des parcelles cadastrales" })).toBeInTheDocument();
    expect(within(apercu).getByRole("button", { name: "Importer" })).toBeEnabled();
  });
});
