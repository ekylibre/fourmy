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
    return { runId: run.id as string, report: done.report, preview: run.preview };
  };
  const get = (farm: (typeof farms)[number], path: string) => app.request(`/api/v1/farms/${farm.farmId}${path}`, { headers: farm.headers });

  it("import → déclaration déposée : îlots, parcelles PAC, éléments du paysage, géométries d'origine", { timeout: 120_000 }, async () => {
    const farm = farms[0]!;
    const { runId, report } = await importFile(farm);
    expect(report.counts.capDeclaration).toMatchObject({ islets: 4, parcels: 16, landscape: 135, replaced: 0, archived: null });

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
  it("retour après dépôt (lot PA7) : écart à l'aperçu, brouillon archivé, îlot des parcelles, annulation", { timeout: 180_000 }, async () => {
    const farm = farms[0]!;
    await importFile(farm);
    // Brouillon 2026 copié de la déposée, puis modifié : une culture changée, une parcelle retirée, une ajoutée.
    const draft = crypto.randomUUID();
    await sql`INSERT INTO cap_declarations (id, farm_id, year, status, pacage) VALUES (${draft}, ${farm.farmId}, 2026, 'draft', '040000003')`;
    await sql`
      WITH src AS (SELECT i.* FROM cap_islets i JOIN cap_declarations d ON d.id = i.declaration_id
                   WHERE d.farm_id = ${farm.farmId} AND d.status = 'filed'),
           copy AS (INSERT INTO cap_islets (id, farm_id, declaration_id, number, reference, commune_insee, geom, geom_l93)
                    SELECT gen_random_uuid(), farm_id, ${draft}, number, reference, commune_insee, geom, geom_l93 FROM src
                    RETURNING id, number)
      INSERT INTO cap_parcels (id, farm_id, islet_id, number, crop_code, precision, geom, geom_l93, land_parcel_id, origin)
      SELECT gen_random_uuid(), p.farm_id, copy.id, p.number, p.crop_code, p.precision, p.geom, p.geom_l93, p.land_parcel_id, 'derived'
      FROM cap_parcels p JOIN src ON src.id = p.islet_id JOIN copy ON copy.number = src.number`;
    const [first] = await sql<{ islet: number; number: number; crop: string; precision: string | null }[]>`
      SELECT i.number AS islet, p.number, p.crop_code AS crop, p.precision FROM cap_parcels p JOIN cap_islets i ON i.id = p.islet_id
      WHERE i.declaration_id = ${draft} ORDER BY i.number, p.number LIMIT 1`;
    const changed = first!.crop === "MIS" ? "BTH" : "MIS";
    await sql`UPDATE cap_parcels p SET crop_code = ${changed}, precision = NULL FROM cap_islets i
              WHERE i.id = p.islet_id AND i.declaration_id = ${draft} AND i.number = ${first!.islet} AND p.number = ${first!.number}`;
    const [removed] = await sql<{ ref: string }[]>`
      WITH last AS (SELECT p.id, i.number || '.' || p.number AS ref FROM cap_parcels p JOIN cap_islets i ON i.id = p.islet_id
                    WHERE i.declaration_id = ${draft} ORDER BY i.number DESC, p.number DESC LIMIT 1)
      DELETE FROM cap_parcels p USING last WHERE p.id = last.id RETURNING last.ref`;
    await sql`INSERT INTO cap_parcels (id, farm_id, islet_id, number, crop_code, geom, origin)
      SELECT gen_random_uuid(), farm_id, id, 99, 'PTR', geom, 'manual' FROM cap_islets WHERE declaration_id = ${draft} AND number = ${first!.islet}`;
    // Numéro d'îlot effacé sur une parcelle Fourmy reliée : le réimport le remet.
    const [linked] = await sql<{ id: string }[]>`
      UPDATE land_parcel_versions v SET pac_islet = NULL
      WHERE v.id = (SELECT v2.id FROM land_parcel_versions v2 JOIN cap_parcels p ON p.land_parcel_id = v2.land_parcel_id
                    JOIN cap_islets i ON i.id = p.islet_id JOIN cap_declarations d ON d.id = i.declaration_id
                    WHERE d.farm_id = ${farm.farmId} AND d.status = 'filed' AND upper(v2.valid) IS NULL LIMIT 1)
      RETURNING v.land_parcel_id AS id`;

    const { runId, report, preview } = await importFile(farm);
    const ref = `${first!.islet}.${first!.number}`;
    const filedCrop = `${first!.crop}${first!.precision ? `/${first!.precision}` : ""}`;
    const expected = {
      islets: { added: [], removed: [] },
      parcels: { added: [removed!.ref], removed: [`${first!.islet}.99`], cropChanged: [{ ref, from: changed, to: filedCrop }], areaChanged: [] },
      empty: false,
    };
    expect(preview.reconciliation.capDiff).toEqual({ year: 2026, diff: expected });
    expect(report.counts.capDeclaration).toMatchObject({ replaced: 1, archived: { draftId: draft, diff: expected } });
    expect(report.counts.capDeclaration.pacIslets).toBeGreaterThanOrEqual(1);
    const [islet] = await sql<{ pac_islet: string | null }[]>`
      SELECT pac_islet FROM land_parcel_versions WHERE land_parcel_id = ${linked!.id} AND upper(valid) IS NULL`;
    expect(islet!.pac_islet).toMatch(/^\d+$/);

    // Brouillon archivé : lisible avec son écart ; plus de brouillon, ni écriture ni export.
    const archived = await (await get(farm, "/cap/declarations/2026?status=archived")).json();
    expect(archived).toMatchObject({ id: draft, status: "archived", archived: { diff: expected } });
    expect(archived.archived.at).toMatch(/^\d{4}-\d\d-\d\dT/);
    expect(await (await get(farm, "/cap/declarations/2026")).json()).toMatchObject({ status: "filed", archived: null });
    expect((await get(farm, "/cap/declarations/2026?status=draft")).status).toBe(404);
    expect((await get(farm, "/cap/declarations/2026/export.xml?status=archived")).status).toBe(400);
    const parcelId = archived.islets[0].parcels[0].id;
    const patch = await app.request(`/api/v1/farms/${farm.farmId}/cap/declarations/2026/parcels/${parcelId}`, {
      method: "PATCH",
      headers: { ...farm.headers, "if-match": `"${archived.revision}"` },
      body: JSON.stringify({ cropCode: "BTH" }),
    });
    expect(patch.status).toBe(404);

    // Annulation du réimport : le brouillon revient, sans écart.
    const revert = await app.request(`/api/v1/farms/${farm.farmId}/imports/${runId}/revert`, { method: "POST", headers: farm.headers });
    expect(revert.status, await revert.clone().text()).toBe(200);
    expect(await (await get(farm, "/cap/declarations/2026?status=draft")).json()).toMatchObject({ id: draft, status: "draft", archived: null });
    expect((await get(farm, "/cap/declarations/2026?status=archived")).status).toBe(404);
  });
});
