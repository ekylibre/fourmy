import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { readTelepac, type BundleCapDeclaration } from "@fourmy/importers";
import { createApp } from "../src/app.js";
import { pendingImports } from "../src/routes/imports.js";
import { setupFarm, teardown } from "./helpers.js";

/**
 * Déclaration PAC déposée (lot PA2, claudedocs/workflow_pac.md) : un dossier
 * telepac importé devient une déclaration `filed` complète ; isolation par
 * ferme ; réimport sans doublon ; annulation ; reprise des imports antérieurs
 * à la migration 0100 (partie « Reprise » du fichier, rejouée ici).
 */
const url = process.env.DATABASE_URL;
const app = createApp();
const root = join(import.meta.dirname, "..", "..", "..");
const telepac = readFileSync(join(root, "packages", "importers", "test", "fixtures", "telepac-pilote.xml"));
const migration = readFileSync(join(root, "packages", "db", "migrations", "0100_cap_declarations.sql"), "utf8");
const backfill = migration.slice(migration.indexOf("-- Reprise des dossiers telepac"));

/** Déclaration mise dans l'ordre de la base (îlots, parcelles, SNA puis ZDH par numéro). */
const ordered = (d: BundleCapDeclaration) => ({
  ...d,
  islets: [...d.islets].sort((a, b) => a.number - b.number).map((i) => ({ ...i, parcels: [...i.parcels].sort((a, b) => a.number - b.number) })),
  landscape: [...d.landscape].sort((a, b) => a.kind.localeCompare(b.kind) || (a.ref ?? "~").localeCompare(b.ref ?? "~")),
});

/** API Carto absente : aucune parcelle cadastrale ni RPG. */
const noCarto = (() => {
  const realFetch = globalThis.fetch;
  return (async (input: string | URL | Request, init?: RequestInit) => {
    const u = input instanceof Request ? input.url : String(input);
    if (u.includes("apicarto")) return Response.json({ type: "FeatureCollection", features: [] });
    return realFetch(input, init);
  }) as typeof fetch;
})();

describe.skipIf(!url)("déclaration PAC déposée (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  const farms: { farmId: string; userId: string; headers: Record<string, string> }[] = [];

  beforeAll(async () => {
    farms.push(await setupFarm(sql, "Ferme test PAC PA2"), await setupFarm(sql, "Ferme test PAC voisine"));
    vi.stubGlobal("fetch", noCarto);
  });
  afterAll(async () => {
    vi.unstubAllGlobals();
    for (const f of farms) {
      await sql`DELETE FROM import_runs WHERE farm_id = ${f.farmId}`;
      await teardown(sql, f.farmId, [f.userId]);
    }
    await sql.end();
  });

  const importFile = async (farm: (typeof farms)[number]) => {
    const form = new FormData();
    form.set("file", new File([telepac], "Dossier-PAC-2026.xml"));
    const run = await (
      await app.request(`/api/v1/farms/${farm.farmId}/imports/files`, { method: "POST", headers: { authorization: farm.headers.authorization! }, body: form })
    ).json();
    const res = await app.request(`/api/v1/farms/${farm.farmId}/imports/${run.id}/apply`, { method: "POST", headers: farm.headers });
    expect(res.status, await res.clone().text()).toBe(202);
    await Promise.all([...pendingImports]);
    const done = await (await app.request(`/api/v1/farms/${farm.farmId}/imports/${run.id}`, { headers: farm.headers })).json();
    expect(done.status, JSON.stringify(done.report)).toBe("completed");
    return { runId: run.id as string, report: done.report };
  };
  const get = (farm: (typeof farms)[number], path: string) => app.request(`/api/v1/farms/${farm.farmId}${path}`, { headers: farm.headers });

  it("import → déclaration déposée : îlots, parcelles PAC, éléments du paysage, géométries d'origine", { timeout: 120_000 }, async () => {
    const farm = farms[0]!;
    const { runId, report } = await importFile(farm);
    expect(report.counts.capDeclaration).toEqual({ islets: 4, parcels: 16, landscape: 135, replaced: 0 });

    const list = await (await get(farm, "/cap/declarations")).json();
    expect(list.declarations).toHaveLength(1);
    expect(list.declarations[0]).toMatchObject({ year: 2026, status: "filed", pacage: "040000003", sourceImportId: runId, backfilled: false, isletCount: 4, parcelCount: 16 });

    const res = await get(farm, "/cap/declarations/2026");
    expect(res.status).toBe(200);
    const d = await res.json();
    expect(d.xsd).toBe("Echanges-producteur-export-2026-V1");
    const numbers = d.islets.map((i: { number: number }) => i.number);
    expect(numbers).toEqual([...numbers].sort((a: number, b: number) => a - b));
    const parcels = d.islets.flatMap((i: { parcels: unknown[] }) => i.parcels);
    expect(parcels).toHaveLength(16);
    expect(d.landscape.filter((l: { kind: string }) => l.kind === "zdh")).toHaveLength(6);
    // Chaque parcelle PAC est reliée à la parcelle et à la culture Fourmy créées par l'import.
    for (const p of parcels) {
      expect(p.origin).toBe("import");
      expect(p.landParcelId).toBeTruthy();
      expect(p.productionId).toBeTruthy();
      expect(p.geometry.type).toBe("MultiPolygon");
    }
    // Surface graphique (Lambert 93) proche de la surface admissible du fichier.
    const p = parcels.find((x: { declaredAreaM2: number | null }) => x.declaredAreaM2)!;
    expect(Math.abs(p.areaM2 - p.declaredAreaM2) / p.declaredAreaM2).toBeLessThan(0.05);
    // Éléments du paysage reliés à ceux de la ferme (HVE).
    expect(d.landscape.every((l: { featureId: string | null }) => l.featureId)).toBe(true);

    const [stored] = await sql<{ l93: number; raw: number; srid: number }[]>`
      SELECT count(*) FILTER (WHERE p.geom_l93 IS NOT NULL)::int AS l93,
             count(*) FILTER (WHERE p.raw <> '{}'::jsonb)::int AS raw,
             max(ST_SRID(p.geom_l93)) AS srid
      FROM cap_parcels p WHERE p.farm_id = ${farm.farmId}`;
    expect(stored).toEqual({ l93: 16, raw: 16, srid: 2154 });
    const [decl] = await sql<{ demandeur: boolean }[]>`
      SELECT raw->'producer'->'unread' @> '[{"at": 0}]'::jsonb AS demandeur FROM cap_declarations WHERE farm_id = ${farm.farmId}`;
    expect(decl!.demandeur).toBe(true);
  });

  it("réexport telepac (lot PA3) : le dossier tiré de la base se relit comme le fichier importé", async () => {
    const farm = farms[0]!;
    const res = await get(farm, "/cap/declarations/2026/export.xml");
    expect(res.status, await res.clone().text()).toBe(200);
    expect(res.headers.get("content-type")).toBe("application/xml; charset=ISO-8859-1");
    expect(res.headers.get("content-disposition")).toBe('attachment; filename="telepac-040000003-2026.xml"');
    expect(res.headers.get("x-export-warnings")).toBe("");
    const bytes = new Uint8Array(await res.arrayBuffer());
    const back = readTelepac(bytes, "export.xml");
    const original = readTelepac(new Uint8Array(telepac), "Dossier-PAC-2026.xml");
    expect(ordered(back.capDeclaration!)).toEqual(ordered(original.capDeclaration!));
    expect(back.farm).toEqual(original.farm);
    expect((await get(farm, "/cap/declarations/2027/export.xml")).status).toBe(404);
  });

  it("isolation : une autre ferme ne voit pas la déclaration", async () => {
    const other = farms[1]!;
    expect((await (await get(other, "/cap/declarations")).json()).declarations).toEqual([]);
    expect((await get(other, "/cap/declarations/2026")).status).toBe(404);
    expect((await get(other, "/cap/declarations/2026/export.xml")).status).toBe(404);
    const counts = await sql.begin(async (tx) => {
      await tx`SET LOCAL ROLE fourmy_app`;
      await tx`SELECT set_config('fourmy.farm_id', ${other.farmId}, true)`;
      return tx<{ n: number }[]>`
        SELECT (SELECT count(*) FROM cap_declarations) + (SELECT count(*) FROM cap_islets)
             + (SELECT count(*) FROM cap_parcels) + (SELECT count(*) FROM cap_landscape_items) AS n`;
    });
    expect(Number(counts[0]!.n)).toBe(0);
  });

  it("paramètres : année hors bornes, statut inconnu, brouillon absent", async () => {
    const farm = farms[0]!;
    expect((await get(farm, "/cap/declarations/1999")).status).toBe(400);
    expect((await get(farm, "/cap/declarations/2026?status=autre")).status).toBe(400);
    expect((await get(farm, "/cap/declarations/2026?status=draft")).status).toBe(404);
  });

  it("réimport du même fichier : la déposée est remplacée, sans doublon", { timeout: 120_000 }, async () => {
    const farm = farms[0]!;
    const { runId, report } = await importFile(farm);
    expect(report.counts.capDeclaration).toMatchObject({ islets: 4, parcels: 16, replaced: 1 });
    const rows = await sql<{ n: number; run: string }[]>`
      SELECT count(*)::int AS n, max(source_import_id::text) AS run FROM cap_declarations WHERE farm_id = ${farm.farmId}`;
    expect(rows[0]).toEqual({ n: 1, run: runId });
    const [parcels] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM cap_parcels WHERE farm_id = ${farm.farmId}`;
    expect(parcels!.n).toBe(16);
  });

  it("annulation de l'import : la déclaration qu'il a créée disparaît", { timeout: 120_000 }, async () => {
    const farm = farms[0]!;
    const [last] = await sql<{ id: string }[]>`SELECT source_import_id AS id FROM cap_declarations WHERE farm_id = ${farm.farmId}`;
    const res = await app.request(`/api/v1/farms/${farm.farmId}/imports/${last!.id}/revert`, { method: "POST", headers: farm.headers });
    expect(res.status, await res.clone().text()).toBe(200);
    const body = await res.json();
    expect(body.revert.deleted.cap_declaration).toBe(1);
    expect((await get(farm, "/cap/declarations/2026")).status).toBe(404);
    const [left] = await sql<{ n: number }[]>`
      SELECT (SELECT count(*) FROM cap_islets WHERE farm_id = ${farm.farmId}) + (SELECT count(*) FROM cap_landscape_items WHERE farm_id = ${farm.farmId}) AS n`;
    expect(Number(left!.n)).toBe(0);
  });

  it("reprise d'une ferme importée avant la migration : déclaration tirée des références PAC", { timeout: 120_000 }, async () => {
    const farm = farms[1]!;
    await importFile(farm);
    // État d'avant PA2 : les références PAC et le paysage, pas de déclaration.
    await sql`DELETE FROM cap_declarations WHERE farm_id = ${farm.farmId}`;
    await sql.unsafe(backfill);
    const d = await (await get(farm, "/cap/declarations/2026")).json();
    expect(d).toMatchObject({ status: "filed", backfilled: true, pacage: "040000003" });
    expect(d.islets).toHaveLength(4);
    expect(d.islets.flatMap((i: { parcels: unknown[] }) => i.parcels)).toHaveLength(16);
    expect(d.landscape).toHaveLength(135);
    // Sans le dossier d'origine, pas de réexport : il faut réimporter.
    const exported = await get(farm, "/cap/declarations/2026/export.xml");
    expect(exported.status).toBe(409);
    expect((await exported.json()).detail).toMatch(/réimportez le dossier TelePAC/);
    // Rejouée, la reprise ne double rien.
    await sql.unsafe(backfill);
    const [n] = await sql<{ n: number }[]>`SELECT count(*)::int AS n FROM cap_declarations WHERE farm_id = ${farm.farmId}`;
    expect(n!.n).toBe(1);
  });
});
