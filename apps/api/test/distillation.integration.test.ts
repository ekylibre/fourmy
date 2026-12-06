import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import type { VinePlantingCreate } from "@fourmy/contracts";
import { createApp } from "../src/app.js";
import { db } from "../src/db.js";
import { createPlanting } from "../src/repos/vine-plantings.js";
import { setupFarm, teardown } from "./helpers.js";

/**
 * Distillation et eaux-de-vie, lot VI11 : vin → premières chauffes →
 * bonne chauffe → entonnage → réduction → inventaire (part des anges), avec
 * l'alcool pur et le compte d'âge vérifiés à chaque étape, les constats
 * CG-11 à CG-16 et le bilan de campagne. Données inventées.
 */
const url = process.env.DATABASE_URL;
const app = createApp();

const planting: VinePlantingCreate = {
  cadastralRef: "17999-000-0A-0002",
  orderNo: "00001",
  source: "cvi",
  landParcelId: null,
  areaM2: 10_000,
  varietyCode: "1631",
  varietyLabel: "UGNI BLANC B",
  color: "Blanc",
  rootstockCode: null,
  rootstockLabel: null,
  productCode: "9Z001A",
  productLabel: "Vin destiné à l'élaboration de Cognac Fins Bois",
  cru: "Fins Bois",
  plantedOn: "2010-04-15",
  plantingCampaign: "2009-2010",
  plantSpacingCm: 100,
  rowSpacingCm: 300,
  motive: null,
  productionStartOverride: null,
  status: "planted",
  validFrom: "2020-01-01T00:00:00Z",
};

describe.skipIf(!url)("chai : distillation et eaux-de-vie (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let farm: { farmId: string; userId: string; headers: Record<string, string> };
  const parcel = crypto.randomUUID();
  const place = crypto.randomUUID();
  const still = crypto.randomUUID();
  const c: Record<string, string> = {};
  let wineLot = "";

  beforeAll(async () => {
    farm = await setupFarm(sql, "Ferme test distillation");
    await sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${parcel}, ${farm.farmId}, 'Chez Fictif')`;
    await sql`INSERT INTO places (id, farm_id, name) VALUES (${place}, ${farm.farmId}, 'Chai')`;
    for (const [name, kind, cap, material] of [
      ["Cuve vin", "tank", 30_000, "stainless"],
      ["Brouillis", "tank", 10_000, "stainless"],
      ["Têtes", "tank", 1000, "stainless"],
      ["Secondes", "tank", 5000, "stainless"],
      ["Cuve EDV", "tank", 5000, "stainless"],
      ["Fût 001", "cask", 400, "oak"],
      ["Fût 002", "cask", 400, null],
    ] as const) {
      const id = crypto.randomUUID();
      c[name] = id;
      await sql`INSERT INTO containers (id, farm_id, place_id, name) VALUES (${id}, ${farm.farmId}, ${place}, ${name})`;
      await sql`INSERT INTO container_versions (id, container_id, kind, capacity_l, placement, material, valid)
        VALUES (${crypto.randomUUID()}, ${id}, ${kind}, ${cap}, 'auto', ${material}, tstzrange('2020-01-01', NULL))`;
    }
    await sql`INSERT INTO equipments (id, farm_id, name, kind, cellar) VALUES (${still}, ${farm.farmId}, 'Alambic 1', 'still', ${sql.json({ still: { boilerHl: 25, chargeHl: 23, firstHeatingOnly: false } })})`;
    const ctx = { now: "2025-09-01T10:00:00Z", newId: () => crypto.randomUUID(), actor: farm.userId, origin: "web" as const };
    const p = await createPlanting(db(), farm.farmId, ctx, { ...planting, landParcelId: parcel });
    // Vin du millésime 2025, sorti de fermentation : 200 hl, alcool pur inconnu.
    const article = crypto.randomUUID();
    wineLot = crypto.randomUUID();
    await sql`INSERT INTO articles (id, farm_id, name, kind, unit) VALUES (${article}, ${farm.farmId}, 'Vin', 'wine', 'Litre')`;
    await sql`INSERT INTO lots (id, farm_id, article_id, code, attrs) VALUES (${wineLot}, ${farm.farmId}, ${article}, 'Vin 2025',
      ${sql.json({ vintage: 2025, stage: "wine", origins: [{ landParcelId: parcel, plantingId: p.id, share: 1 }] })})`;
    await sql`INSERT INTO stock_movements (id, farm_id, lot_id, container_id, quantity, unit, occurred_at, cause)
      VALUES (${crypto.randomUUID()}, ${farm.farmId}, ${wineLot}, ${c["Cuve vin"]}, 20000, 'liter', '2025-10-20T10:00:00Z', 'adjustment')`;
  });
  afterAll(async () => {
    await sql`DELETE FROM stock_movements WHERE farm_id = ${farm.farmId}`;
    await sql`DELETE FROM vine_plantings WHERE farm_id = ${farm.farmId}`;
    await teardown(sql, farm.farmId, [farm.userId]);
    await sql.end();
  });

  const send = (method: string, path: string, body?: unknown) =>
    app.request(`/api/v1/farms/${farm.farmId}${path}`, { method, headers: farm.headers, ...(body === undefined ? {} : { body: JSON.stringify(body) }) });
  const ok = async (res: Response, status = 200) => {
    expect(res.status, await res.clone().text()).toBe(status);
    return res.json();
  };
  /** Opération réalisée d'emblée, à l'heure dite (durée 30 min). */
  const operate = async (procedure: string, start: string, extra: Record<string, unknown>) => {
    const stop = new Date(Date.parse(start) + 30 * 60_000).toISOString();
    const planned = await ok(await send("POST", "/interventions", { procedure, plannedAt: start, targets: [], ...extra }), 201);
    const done = await ok(await send("POST", `/interventions/${planned.id}/complete`, { periods: [{ startedAt: start, stoppedAt: stop }], targets: [], ...extra }));
    return { id: planned.id as string, ...(done as { intervention: Record<string, any>; warnings: string[] }) };
  };
  const contents = async (name: string, at: string) => ok(await send("GET", `/containers/${c[name]}/contents?at=${at}`));
  const ap = async (name: string, at: string) => Math.round((await contents(name, at)).composition.reduce((s: number, l: { pureAlcoholL: number | null }) => s + (l.pureAlcoholL ?? 0), 0) * 1000) / 1000;
  const rules = (i: { appellationCheck?: { findings: { ruleId: string }[] } | null }) => (i.appellationCheck?.findings ?? []).map((f) => f.ruleId);

  it("du vin à l'eau-de-vie en fût : alcool pur conservé, filiation, compte d'âge, constats et bilan de campagne", async () => {
    // Analyse du vin : acidité volatile trop forte (CG-11).
    await ok(await send("POST", "/cellar/analyses", { kind: "wine", sampledAt: "2025-11-20T10:00:00Z", containerId: c["Cuve vin"], values: { abv: 9, volatile_acidity: 13 } }), 201);

    // Trois premières chauffes : 23 hl de vin à 9 % vol (207 l AP) → 730 l de brouillis à 27 % vol.
    const firsts = [];
    for (const day of ["01", "02", "03"]) {
      firsts.push(
        await operate("first_heating", `2025-12-${day}T06:00:00Z`, {
          tools: [{ equipmentId: still }],
          cellar: {
            sources: [{ containerId: c["Cuve vin"], volumeL: 2300, abv: 9 }],
            fractions: [
              { kind: "brouillis", volumeL: 730, abv: 27, containerId: c.Brouillis },
              { kind: "heads", volumeL: 10, abv: 60, containerId: null },
              { kind: "tails", volumeL: 50, abv: 3 },
            ],
          },
        }),
      );
    }
    const first = firsts[0]!.intervention;
    expect(first.cellar.balance).toEqual({ chargeL: 2300, chargePureAlcoholL: 207, outputPureAlcoholL: 204.6 });
    expect(rules(first)).toEqual(["cognac.CG-11"]);
    const brouillisLots = firsts.map((f) => f.intervention.cellar.fractions[0].lotId as string);
    const [bl] = await sql`SELECT attrs FROM lots WHERE id = ${brouillisLots[0]!}`;
    expect(bl!.attrs).toMatchObject({ vintage: 2025, stage: "brouillis", fraction: "brouillis" });
    expect(await ap("Brouillis", "2025-12-04T00:00:00Z")).toBe(591.3);
    expect((await contents("Cuve vin", "2025-12-04T00:00:00Z")).volumeL).toBe(20_000 - 3 * 2300);

    // Bonne chauffe : tout le brouillis (2 190 l, 591,3 l AP) → cœur 600 l à 70 % vol, secondes à recycler.
    const second = (
      await operate("second_heating", "2025-12-10T06:00:00Z", {
        tools: [{ equipmentId: still }],
        cellar: {
          sources: [{ containerId: c.Brouillis }],
          fractions: [
            { kind: "heads", volumeL: 20, abv: 78, containerId: c["Têtes"] },
            { kind: "hearts", volumeL: 600, abv: 70, containerId: c["Cuve EDV"] },
            { kind: "seconds", volumeL: 400, abv: 30, containerId: c.Secondes },
            { kind: "tails", volumeL: 100, abv: 4 },
          ],
        },
      })
    ).intervention;
    expect(second.cellar.balance).toEqual({ chargeL: 2190, chargePureAlcoholL: 591.3, outputPureAlcoholL: 559.6 });
    expect(rules(second)).toEqual([]);
    const spiritLot = second.cellar.fractions[1].lotId as string;
    // Filiation : un tiers de chaque brouillis (même alcool pur), qui descend du vin.
    const parents = await sql`SELECT parent_lot_id::text AS id, share::float8 AS share FROM lot_lineage WHERE child_lot_id = ${spiritLot} ORDER BY 1`;
    expect(parents.map((p) => p.id).sort()).toEqual([...brouillisLots].sort());
    for (const p of parents) expect(p.share).toBeCloseTo(1 / 3, 5);
    expect(await ap("Brouillis", "2025-12-11T00:00:00Z")).toBe(0);
    expect(await ap("Cuve EDV", "2025-12-11T00:00:00Z")).toBe(420);
    const compo = await ok(await send("GET", `/containers/${c["Cuve EDV"]}/composition?at=2025-12-11T00:00:00Z`));
    expect(compo.byCru).toEqual([expect.objectContaining({ label: "Fins Bois", share: 1 })]);

    // Stock d'eau-de-vie : compte 00 jusqu'au 31 mars 2026.
    const s1 = await ok(await send("GET", "/cellar/stock?at=2026-03-31T12:00:00Z"));
    expect(s1).toMatchObject({ groupBy: "age_account", totals: { pureAlcoholL: 420, hlPureAlcohol: 4.2 }, rows: [{ key: "-1", label: "Compte 00", volumeL: 600, abv: 70, ageAccount: -1, containers: 1 }] });

    // Chauffe tardive et trop chargée : CG-12 et CG-13 (avertissements, la chauffe est enregistrée).
    const late = (
      await operate("first_heating", "2026-04-02T06:00:00Z", {
        tools: [{ equipmentId: still }],
        cellar: { sources: [{ containerId: c["Cuve vin"], volumeL: 2700, abv: 9 }], fractions: [{ kind: "brouillis", volumeL: 860, abv: 27, containerId: c.Brouillis }] },
      })
    ).intervention;
    expect(rules(late).sort()).toEqual(["cognac.CG-11", "cognac.CG-12", "cognac.CG-13"]);

    // Entonnage : 300 l dans un fût de chêne, 300 l dans un fût sans matériau (CG-16).
    const cask = (
      await operate("spirit_casking", "2026-04-20T06:00:00Z", {
        cellar: {
          sources: [{ containerId: c["Cuve EDV"] }],
          destinations: [
            { containerId: c["Fût 001"], volumeL: 300 },
            { containerId: c["Fût 002"], volumeL: 300 },
          ],
        },
      })
    ).intervention;
    expect(cask.appellationCheck.findings).toEqual([expect.objectContaining({ ruleId: "cognac.CG-16", message: expect.stringContaining("Fût 002") })]);
    expect(await ap("Fût 001", "2026-04-21T00:00:00Z")).toBe(210);

    // Réduction du fût 001 à 60 % vol : 50 l d'eau, alcool pur inchangé.
    const red = (await operate("spirit_reduction", "2026-05-01T06:00:00Z", { cellar: { containers: [c["Fût 001"]], targetAbv: 60 } })).intervention;
    expect(red.cellar.waterL).toBe(50);
    const fut = await contents("Fût 001", "2026-05-02T00:00:00Z");
    expect(fut.volumeL).toBe(350);
    expect(await ap("Fût 001", "2026-05-02T00:00:00Z")).toBe(210);

    // Stock par contenant au 2 mai 2026 : compte 0, 4,2 hl AP.
    const s2 = await ok(await send("GET", "/cellar/stock?at=2026-05-02T00:00:00Z&groupBy=container"));
    expect(s2.rows).toEqual([
      expect.objectContaining({ label: "Fût 001", volumeL: 350, pureAlcoholL: 210, abv: 60, ageAccount: 0 }),
      expect.objectContaining({ label: "Fût 002", volumeL: 300, pureAlcoholL: 210, abv: 70, ageAccount: 0 }),
    ]);
    expect(s2.totals.hlPureAlcohol).toBe(4.2);
    expect((await ok(await send("GET", "/cellar/stock?at=2026-05-02T00:00:00Z&groupBy=place"))).rows).toEqual([expect.objectContaining({ key: place, label: "Chai", containers: 2 })]);

    // Inventaire un an plus tard : part des anges (10 l et 7,7 l d'alcool pur) ; compte 1.
    await operate("cellar_inventory", "2027-05-01T06:00:00Z", { cellar: { measured: [{ containerId: c["Fût 001"], volumeL: 340, abv: 59.5 }] } });
    expect(await ap("Fût 001", "2027-05-02T00:00:00Z")).toBe(202.3);
    const s3 = await ok(await send("GET", "/cellar/stock?at=2027-05-02T00:00:00Z"));
    expect(s3.rows).toEqual([expect.objectContaining({ label: "Compte 1", pureAlcoholL: 412.3, containers: 2 })]);
    // Alcool pur conservé du cœur au fût : 420 l = 202,3 en fût 001 + 210 en fût 002 + 7,7 perdus.
    const [lost] = await sql`SELECT sum(pure_alcohol_l)::float8 AS ap FROM stock_movements WHERE farm_id = ${farm.farmId} AND cause = 'loss'`;
    expect(lost!.ap).toBeCloseTo(-7.7, 3);

    // Compte d'âge imposé (reprise d'un stock) : il vaut à sa date, puis vieillit.
    await ok(await send("PATCH", `/lots/${spiritLot}/age-account`, { override: { account: 2, asOf: "2026-05-02" } }));
    expect((await ok(await send("GET", "/cellar/stock?at=2027-05-02T00:00:00Z"))).rows[0]).toMatchObject({ label: "Compte 3", ageAccount: 3 });
    await ok(await send("PATCH", `/lots/${spiritLot}/age-account`, { override: null }));
    expect((await ok(await send("GET", "/cellar/stock?at=2027-05-02T00:00:00Z"))).rows[0].ageAccount).toBe(1);
    expect((await send("GET", "/cellar/stock?groupBy=lot")).status).toBe(400);

    // Campagne de distillation 2025 : 4 premières chauffes (dont une tardive), une bonne chauffe.
    const camp = await ok(await send("GET", "/cellar/distillation?campaign=2025"));
    expect(camp).toMatchObject({ campaign: 2025, from: "2025-08-01", to: "2026-07-31", deadline: "2026-03-31" });
    expect(camp.heatings).toHaveLength(5);
    expect(camp.heatings.filter((h: { late: boolean }) => h.late)).toHaveLength(1);
    expect(camp.balance).toMatchObject({
      firstHeating: { heatings: 4, chargeL: 9600, chargePureAlcoholL: 864, brouillisL: 3050 },
      secondHeating: { heatings: 1, heartsL: 600, heartsPureAlcoholL: 420 },
      yield: 0.4861,
    });
    expect(camp.byStill).toEqual([expect.objectContaining({ stillId: still, name: "Alambic 1", heatings: 5 })]);
  });

  it("refus : fraction de la mauvaise chauffe, réduction sans eau ni TAV, charge sans TAV ni alcool pur connu", async () => {
    const bad = await send("POST", "/interventions", {
      procedure: "first_heating",
      plannedAt: "2025-12-20T06:00:00Z",
      targets: [],
      cellar: { sources: [{ containerId: c["Cuve vin"] }], fractions: [{ kind: "hearts", volumeL: 100, abv: 70, containerId: c["Cuve EDV"] }] },
    });
    expect(bad.status).toBe(400);
    expect(await bad.text()).toMatch(/Première chauffe/);
    const noWater = await send("POST", "/interventions", { procedure: "spirit_reduction", plannedAt: "2026-05-01T06:00:00Z", targets: [], cellar: { containers: [c["Fût 002"]] } });
    expect(noWater.status).toBe(400);
    // Charge sans TAV : le vin n'a pas d'alcool pur connu, la réalisation est refusée.
    const planned = await ok(
      await send("POST", "/interventions", {
        procedure: "first_heating",
        plannedAt: "2026-06-01T06:00:00Z",
        targets: [],
        cellar: { sources: [{ containerId: c["Cuve vin"], volumeL: 1000 }], fractions: [{ kind: "brouillis", volumeL: 300, abv: 27, containerId: c.Brouillis }] },
      }),
      201,
    );
    const res = await send("POST", `/interventions/${planned.id}/complete`, {
      periods: [{ startedAt: "2026-06-01T06:00:00Z", stoppedAt: "2026-06-01T07:00:00Z" }],
      targets: [],
      cellar: { sources: [{ containerId: c["Cuve vin"], volumeL: 1000 }], fractions: [{ kind: "brouillis", volumeL: 300, abv: 27, containerId: c.Brouillis }] },
    });
    // Règle du domaine : 422, rien n'est écrit.
    expect(res.status).toBe(422);
    expect(await res.text()).toMatch(/TAV de chaque contenant/);
  });
});
