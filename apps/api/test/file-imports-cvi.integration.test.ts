import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import postgres from "postgres";
import { createApp } from "../src/app.js";
import { setupFarm, teardown } from "./helpers.js";

/**
 * Dépôt d'un CVI, lot VI2 : le fichier est reconnu, lu et analysé (aperçu,
 * plantations comptées), mais l'écriture reste bloquée jusqu'au lot VI4.
 * CVI inventé (packages/importers/test/fixtures/gen-vine-fixtures.mjs).
 */
const url = process.env.DATABASE_URL;
const app = createApp();
const cvi = readFileSync(join(import.meta.dirname, "..", "..", "..", "packages", "importers", "test", "fixtures", "cvi-synthetique.csv"));

describe.skipIf(!url)("import CVI : analyse (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let farm: { farmId: string; userId: string; headers: Record<string, string> };

  beforeAll(async () => {
    farm = await setupFarm(sql, "Ferme test CVI");
  });
  afterAll(async () => {
    await sql`DELETE FROM import_runs WHERE farm_id = ${farm.farmId}`;
    await sql`DELETE FROM import_files WHERE farm_id = ${farm.farmId}`;
    await teardown(sql, farm.farmId, [farm.userId]);
    await sql.end();
  });

  it("analyse le CVI et bloque l'application", async () => {
    const form = new FormData();
    form.set("file", new File([cvi], "fiche_de_compte.csv"));
    const res = await app.request(`/api/v1/farms/${farm.farmId}/imports/files`, { method: "POST", headers: { authorization: farm.headers.authorization! }, body: form });
    expect(res.status).toBeLessThan(300);
    const run = await res.json();
    expect(run).toMatchObject({ format: "cvi", status: "analyzed" });
    expect(run.preview).toMatchObject({ readable: true, counts: { vinePlantings: 12, vineAreaHa: 5.3 } });
    expect(run.preview.farm.identity.cvi).toBe("9999900001");

    const apply = await app.request(`/api/v1/farms/${farm.farmId}/imports/${run.id}/apply`, { method: "POST", headers: farm.headers });
    expect(apply.status).toBeGreaterThanOrEqual(400);
  });
});
