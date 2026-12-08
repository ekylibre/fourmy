import { describe, it, expect } from "vitest";
import { screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { http, HttpResponse } from "msw";
import type { CapDeclaration, CapPrepareResult, ControlFinding } from "@fourmy/contracts";
import { capCampaign } from "../src/features/cap/CapPage";
import { server } from "./setup";
import { FARM, renderApp } from "./render";

/** Déclaration PAC (lot PA6) : alertes et correction, récapitulatif et exports, préparation. */

const square = (x: number, y: number, d = 0.001) => ({
  type: "Polygon" as const,
  coordinates: [
    [
      [x, y],
      [x + d, y],
      [x + d, y + d],
      [x, y + d],
      [x, y],
    ],
  ],
});
const ISLET = "00000000-0000-7000-8000-00000000ca01";
const P1 = "00000000-0000-7000-8000-00000000ca11";
const P2 = "00000000-0000-7000-8000-00000000ca12";
const P3 = "00000000-0000-7000-8000-00000000ca13";
const parcel = (id: string, number: number, cropCode: string | null, precision: string | null, areaM2: number) => ({
  id,
  number,
  cropCode,
  precision,
  secondaryCode: null,
  seedProduction: false,
  iae: false,
  noPhyto: false,
  attachedNumber: null,
  variety: null,
  interRow: null,
  declaredAreaM2: null,
  areaM2,
  landParcelId: null,
  productionId: null,
  origin: "derived" as const,
  grassAge: null,
  toCheck: [],
  geometry: square(1, 46),
});

const draft: CapDeclaration = {
  id: "00000000-0000-7000-8000-00000000cad0",
  year: 2027,
  status: "draft",
  revision: 3,
  pacage: "012345678",
  xsd: null,
  sourceImportId: null,
  backfilled: false,
  preparedFrom: null,
  archived: null,
  updatedAt: "2026-12-08T10:00:00Z",
  islets: [
    {
      id: ISLET,
      number: 1,
      reference: "012345678001",
      filiation: "reference",
      changeReason: null,
      toCheck: [],
      communeInsee: "87001",
      areaM2: 60_000,
      geometry: square(1, 46),
      parcels: [parcel(P1, 1, "BTH", "001", 30_000), parcel(P2, 2, "BTH", "001", 12_345), parcel(P3, 3, "PPH", "001", 15_000)],
    },
  ],
  landscape: [],
};

const ip04: ControlFinding = {
  ruleId: "pac.IP04",
  level: "danger",
  message: "Îlot non totalement couvert par des parcelles : îlot 1, 2655 m² sans parcelle.",
  value: 2655,
  unit: "m²",
  threshold: 50,
  refs: { capIds: [ISLET] },
  location: { bbox: [1, 46, 1.001, 46.001] },
  source: "Dossier PAC 2026, notice telepac « RPG, modalités de déclaration » (campagne PAC 2026), p. 34 (alerte 642)",
};
const ip08: ControlFinding = { ruleId: "pac.IP08", level: "warning", message: "Îlots contigus : îlots 1 et 2.", refs: { capIds: [ISLET] }, source: ip04.source };

function capServer(opts: { draft?: CapDeclaration | null; findings?: ControlFinding[]; filed?: CapDeclaration; archived?: CapDeclaration } = {}) {
  let current = opts.draft === undefined ? draft : opts.draft;
  let findings = opts.findings ?? [ip04, ip08];
  const writes: { method: string; url: string; ifMatch: string | null; body: unknown }[] = [];
  const prepares: unknown[] = [];
  const notFound = () => HttpResponse.json({ title: "Introuvable" }, { status: 404 });
  server.use(
    http.get("*/crop-plans/2027", notFound),
    http.get("*/cap/declarations/2027", ({ request }) => {
      const status = new URL(request.url).searchParams.get("status");
      if (status === "draft" && current) return HttpResponse.json(current);
      if (status === "filed" && opts.filed) return HttpResponse.json(opts.filed);
      if (status === "archived" && opts.archived) return HttpResponse.json(opts.archived);
      return notFound();
    }),
    http.get("*/cap/declarations/2027/checks", () =>
      HttpResponse.json({ year: 2027, status: "draft", revision: current?.revision ?? 0, blocking: findings.filter((f) => f.level === "danger").length, findings }),
    ),
    http.post("*/cap/declarations/2027/fixes", async ({ request }) => {
      writes.push({ method: "POST", url: request.url, ifMatch: request.headers.get("if-match"), body: await request.json() });
      findings = [ip08];
      current = { ...current!, revision: current!.revision + 1 };
      return HttpResponse.json({ revision: current.revision, id: P3, blocking: 0, findings }, { headers: { etag: `"${current.revision}"` } });
    }),
    http.post("*/cap/declarations/2027/prepare", async ({ request }) => {
      prepares.push(await request.json());
      current = draft;
      const result: CapPrepareResult = {
        declaration: draft,
        report: { mode: "create", fromYear: 2026, islets: 1, newIslets: 0, parcels: 3, copied: 0, kept: 0, replaced: 3, toCheck: 0, landscape: 0, hedges: [], hedgesUnavailable: null },
      };
      return HttpResponse.json(result, { status: 201 });
    }),
  );
  return { writes, prepares };
}

describe("déclaration PAC", () => {
  it("brouillon archivé au réimport (lot PA7) : écart avec la déposée, en lecture seule, sans export XML", async () => {
    capServer({
      draft: null,
      findings: [],
      filed: { ...draft, status: "filed", revision: 0 },
      archived: {
        ...draft,
        status: "archived",
        archived: {
          at: "2027-05-20T08:00:00Z",
          diff: {
            islets: { added: [], removed: [] },
            parcels: { added: ["1.4"], removed: [], cropChanged: [{ ref: "1.2", from: "BTH/001", to: "ORH/001" }], areaChanged: [{ ref: "1.1", fromM2: 30_000, toM2: 29_000, gapPct: 3.3 }] },
            empty: false,
          },
        },
      },
    });
    renderApp(`/f/${FARM}/pac/2027`);
    expect(await screen.findByText("déposée")).toBeInTheDocument();
    await userEvent.click(screen.getByText("Brouillon archivé"));
    expect(await screen.findByText("brouillon archivé")).toBeInTheDocument();
    const diff = screen.getByRole("list", { name: "Écart avec le brouillon" });
    expect(within(diff).getByText("Parcelles ajoutées dans telepac : 1.4")).toBeInTheDocument();
    expect(within(diff).getByText("Parcelle 1.2 : culture BTH/001 dans le brouillon, ORH/001 déposée")).toBeInTheDocument();
    expect(within(diff).getByText("Parcelle 1.1 : 3,00 ha dans le brouillon, 2,90 ha déposée (3,3 %)")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: "Ma déclaration" }));
    expect(await screen.findByRole("button", { name: /Récapitulatif \(CSV\)/ })).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: /Dossier telepac/ })).not.toBeInTheDocument();
  });

  it("alertes : bloquantes puis informatives ; « Corriger » IP04 envoie la correction avec la révision lue", async () => {
    const { writes } = capServer();
    renderApp(`/f/${FARM}/pac/2027`);
    expect(await screen.findByRole("heading", { name: "Déclaration PAC 2027" })).toBeInTheDocument();
    expect(screen.getByText("brouillon · révision 3")).toBeInTheDocument();
    await userEvent.click(screen.getByRole("tab", { name: /Alertes/ }));
    const blocking = await screen.findByRole("list", { name: "Alertes bloquantes" });
    expect(within(blocking).getByText(/IP04/)).toBeInTheDocument();
    expect(within(screen.getByRole("list", { name: "Alertes informatives" })).getByText(/IP08/)).toBeInTheDocument();
    expect(within(blocking).getByText(/Que faire/)).toBeInTheDocument();
    await userEvent.click(within(blocking).getByRole("button", { name: "Corriger" }));
    expect(await screen.findByText(/Correction IP04 appliquée · aucune alerte bloquante/)).toBeInTheDocument();
    expect(writes).toEqual([{ method: "POST", url: expect.stringContaining("/fixes"), ifMatch: '"3"', body: { rule: "IP04", isletId: ISLET } }]);
    expect(screen.queryByRole("list", { name: "Alertes bloquantes" })).not.toBeInTheDocument();
  });

  it("Ma déclaration : récapitulatif en blocs, vérifications, XML désactivé tant qu'il reste une alerte bloquante", async () => {
    capServer();
    renderApp(`/f/${FARM}/pac/2027`);
    await userEvent.click(await screen.findByRole("tab", { name: "Ma déclaration" }));
    const table = await screen.findByRole("table", { name: "Récapitulatif par culture" });
    const rows = within(table).getAllByRole("row").map((r) => r.textContent ?? "");
    expect(rows[1]).toContain("Terres arables");
    expect(rows[1]).toContain("4,23");
    expect(rows[2]).toMatch(/^BTH.*001.*2\s*4,23$/);
    expect(rows[3]).toContain("Prairies permanentes");
    expect(rows.at(-1)).toContain("5,73");
    expect(within(screen.getByRole("list", { name: "Vérifications avant dépôt" })).getByText("1 alerte(s) bloquante(s) à corriger")).toBeInTheDocument();
    expect(screen.getByRole("button", { name: "Dossier telepac (XML)" })).toBeDisabled();
    expect(screen.getByRole("link", { name: "Imprimer (PDF)" })).toHaveAttribute("href", `/f/${FARM}/print/pac/2027?status=draft`);
  });

  it("sans déclaration : « Préparer la déclaration 2027 » crée le brouillon", async () => {
    const { prepares } = capServer({ draft: null });
    renderApp(`/f/${FARM}/pac/2027`);
    await userEvent.click(await screen.findByRole("button", { name: "Préparer la déclaration 2027" }));
    expect(await screen.findByText(/Brouillon 2027 préparé : 1 îlot\(s\), 3 parcelle\(s\)/)).toBeInTheDocument();
    expect(prepares).toEqual([{ mode: "create" }]);
    expect(await screen.findByText("brouillon · révision 3")).toBeInTheDocument();
  });

  it("campagne à préparer : la suivante à partir du 15 septembre", () => {
    expect(capCampaign(new Date(2026, 8, 14))).toBe(2026);
    expect(capCampaign(new Date(2026, 8, 15))).toBe(2027);
    expect(capCampaign(new Date(2026, 11, 8))).toBe(2027);
    expect(capCampaign(new Date(2027, 4, 15))).toBe(2027);
  });
});
