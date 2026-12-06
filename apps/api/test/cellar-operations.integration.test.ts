import { describe, it, expect, beforeAll, afterAll } from "vitest";
import postgres from "postgres";
import type { VinePlantingCreate } from "@fourmy/contracts";
import { createApp } from "../src/app.js";
import { db } from "../src/db.js";
import { createPlanting } from "../src/repos/vine-plantings.js";
import { setupFarm, teardown } from "./helpers.js";

/**
 * Vinification, lot VI10 : vendange → pressurage → fermentation → soutirage
 * → assemblage → inventaire → livraison, avec la composition vérifiée en
 * chemin, les pertes, la capacité et une correction. Données inventées.
 */
const url = process.env.DATABASE_URL;
const app = createApp();

const planting = (over: Partial<VinePlantingCreate>): VinePlantingCreate => ({
  cadastralRef: "17999-000-0A-0001",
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
  ...over,
});

describe.skipIf(!url)("chai : vinification (intégration)", () => {
  const sql = postgres(url!, { max: 1, onnotice: () => {} });
  let farm: { farmId: string; userId: string; headers: Record<string, string> };
  const A = crypto.randomUUID();
  const B = crypto.randomUUID();
  const place = crypto.randomUUID();
  const tanks: Record<string, string> = {};

  beforeAll(async () => {
    farm = await setupFarm(sql, "Ferme test chai");
    for (const [id, name, x] of [
      [A, "Chez Fictif", 0.5],
      [B, "Le Puits", 0.51],
    ] as const) {
      await sql`INSERT INTO land_parcels (id, farm_id, name) VALUES (${id}, ${farm.farmId}, ${name})`;
      await sql`INSERT INTO land_parcel_versions (id, land_parcel_id, shape, area_m2, valid)
        VALUES (${crypto.randomUUID()}, ${id}, ST_GeomFromText(${`MULTIPOLYGON(((${x} 44.8,${x + 0.0013} 44.8,${x + 0.0013} 44.8009,${x} 44.8009,${x} 44.8)))`}, 4326), 10000, tstzrange('2019-01-01', NULL))`;
    }
    await sql`INSERT INTO places (id, farm_id, name) VALUES (${place}, ${farm.farmId}, 'Chai')`;
    for (const [name, cap] of [
      ["Quai", 20_000],
      ["Cuve 1", 10_000],
      ["Cuve 2", 10_000],
      ["Cuve 3", 10_000],
      ["Cuve 4", 5000],
    ] as const) {
      const id = crypto.randomUUID();
      tanks[name] = id;
      await sql`INSERT INTO containers (id, farm_id, place_id, name) VALUES (${id}, ${farm.farmId}, ${place}, ${name})`;
      await sql`INSERT INTO container_versions (id, container_id, kind, capacity_l, placement, valid) VALUES (${crypto.randomUUID()}, ${id}, 'tank', ${cap}, 'auto', tstzrange('2020-01-01', NULL))`;
    }
    const ctx = {
      now: "2026-01-05T10:00:00Z",
      newId: () => crypto.randomUUID(),
      actor: farm.userId,
      origin: "web" as const,
    };
    await createPlanting(db(), farm.farmId, ctx, planting({ landParcelId: A }));
    await createPlanting(
      db(),
      farm.farmId,
      ctx,
      planting({
        orderNo: "00002",
        landParcelId: B,
        varietyLabel: "COLOMBARD B",
        cru: "Bons Bois",
      }),
    );
  });
  afterAll(async () => {
    await sql`DELETE FROM stock_movements WHERE farm_id = ${farm.farmId}`;
    await sql`DELETE FROM vine_plantings WHERE farm_id = ${farm.farmId}`;
    await teardown(sql, farm.farmId, [farm.userId]);
    await sql.end();
  });

  const send = (method: string, path: string, body?: unknown) =>
    app.request(`/api/v1/farms/${farm.farmId}${path}`, {
      method,
      headers: farm.headers,
      ...(body === undefined ? {} : { body: JSON.stringify(body) }),
    });
  const ok = async (res: Response, status = 200) => {
    expect(res.status, await res.clone().text()).toBe(status);
    return res.json();
  };
  let hour = 0;
  /** Opération réalisée d'emblée, une heure après la précédente. */
  const operate = async (procedure: string, extra: Record<string, unknown>) => {
    hour++;
    const start = new Date(Date.UTC(2026, 9, 5, 6 + hour)).toISOString();
    const stop = new Date(Date.UTC(2026, 9, 5, 6 + hour, 30)).toISOString();
    const planned = await ok(
      await send("POST", "/interventions", {
        procedure,
        plannedAt: start,
        targets: [],
        ...extra,
      }),
      201,
    );
    const res = await send("POST", `/interventions/${planned.id}/complete`, {
      periods: [{ startedAt: start, stoppedAt: stop }],
      targets: [],
      ...extra,
    });
    return { id: planned.id as string, res, stop };
  };
  const volume = async (name: string, at = "2026-10-06T00:00:00Z") =>
    (
      await ok(
        await send("GET", `/containers/${tanks[name]}/contents?at=${at}`),
      )
    ).volumeL;
  const compo = async (name: string) =>
    ok(
      await send(
        "GET",
        `/containers/${tanks[name]}/composition?at=2026-10-06T00:00:00Z`,
      ),
    );

  it("de la vendange au vin : pressurage (lots de moût, filiation), fermentation, soutirage, assemblage, inventaire, livraison", async () => {
    // Vendange : 100 hl au quai, 3/4 de Chez Fictif (Ugni blanc, Fins Bois), 1/4 du Puits (Colombard, Bons Bois).
    const targets = [
      { kind: "land_parcel", id: A, share: 0.75 },
      { kind: "land_parcel", id: B, share: 0.25 },
    ];
    const reception = {
      receivedAt: "2026-10-05T06:00:00Z",
      massKg: 13_000,
      destinations: [{ containerId: tanks.Quai, volumeHl: 100 }],
      analysis: { potential_abv: 9.5 },
    };
    const h = await ok(
      await send("POST", "/interventions", {
        procedure: "manual_vine_harvest",
        plannedAt: "2026-10-05T05:00:00Z",
        targets,
        reception,
      }),
      201,
    );
    await ok(
      await send("POST", `/interventions/${h.id}/complete`, {
        periods: [
          {
            startedAt: "2026-10-05T05:00:00Z",
            stoppedAt: "2026-10-05T05:50:00Z",
          },
        ],
        targets,
        reception,
      }),
    );

    // Pressoir continu (CG-9) : averti, jamais bloqué.
    const pressId = crypto.randomUUID();
    await sql`INSERT INTO equipments (id, farm_id, name, kind, cellar) VALUES (${pressId}, ${farm.farmId}, 'Pressoir test', 'press', ${sql.json({ press: { kind: "continuous" } })})`;

    // Pressurage : 6 000 l en cuve 1, 3 800 l en cuve 2 ; 200 l de bourbes.
    const p = await operate("grape_pressing", {
      tools: [{ equipmentId: pressId }],
      cellar: {
        sources: [{ containerId: tanks.Quai }],
        destinations: [
          { containerId: tanks["Cuve 1"], volumeL: 6000 },
          { containerId: tanks["Cuve 2"], volumeL: 3800 },
        ],
        pomaceKg: 2500,
        analysis: { density: 1.075 },
      },
    });
    const pressed = (await ok(p.res)).intervention;
    expect(pressed.targets.map((t: { kind: string }) => t.kind)).toEqual([
      "container",
      "container",
      "container",
    ]);
    expect(pressed.cellar).toMatchObject({ lossL: 200, pomaceKg: 2500 });
    expect(pressed.appellationCheck.findings).toEqual([
      expect.objectContaining({ ruleId: "cognac.CG-9", level: "warning", message: expect.stringContaining("Pressoir test") }),
    ]);
    const mustLot = pressed.cellar.destinations[0].lotId;
    const [lot] = await sql`SELECT code, attrs FROM lots WHERE id = ${mustLot}`;
    expect(lot).toMatchObject({ attrs: { vintage: 2026, stage: "must" } });
    expect(
      (
        await sql`SELECT share::float8 AS share FROM lot_lineage WHERE child_lot_id = ${mustLot}`
      ).map((l) => l.share),
    ).toEqual([1]);
    expect(await volume("Quai")).toBe(0);
    expect(await volume("Cuve 1")).toBe(6000);
    const [{ loss }] =
      await sql`SELECT sum(quantity)::float8 AS loss FROM stock_movements WHERE intervention_id = ${p.id} AND cause = 'loss'`;
    expect(loss).toBe(-200);
    const c1 = await compo("Cuve 1");
    expect(
      c1.byVariety.map((v: { label: string; share: number }) => [
        v.label,
        v.share,
      ]),
    ).toEqual([
      ["UGNI BLANC B", 0.75],
      ["COLOMBARD B", 0.25],
    ]);
    expect(c1.byCru.map((v: { label: string }) => v.label)).toEqual([
      "Fins Bois",
      "Bons Bois",
    ]);
    expect(c1.byVintage).toEqual([
      { key: "2026", label: "2026", share: 1, volumeL: 6000 },
    ]);
    expect(c1.unknownShare).toBe(0);

    // Sulfitage du moût (CG-10) : averti pendant la fermentation ; l'enrichissement toujours.
    const so2 = await operate("enological_addition", {
      options: ["sulfiting"],
      cellar: { containers: [tanks["Cuve 2"]] },
    });
    expect((await ok(so2.res)).intervention.appellationCheck.findings.map((x: { ruleId: string }) => x.ruleId)).toEqual(["cognac.CG-10"]);

    // Fermentation des deux cuves : les lots passent au stade vin ; relevé copié.
    const f = await operate("fermentation", {
      cellar: {
        containers: [tanks["Cuve 1"], tanks["Cuve 2"]],
        analysis: { density: 0.994, temperature_c: 19 },
      },
    });
    expect((await ok(f.res)).intervention.cellar.fermentedLotIds).toHaveLength(
      2,
    );
    expect(
      (
        await sql`SELECT attrs->>'stage' AS stage FROM lots WHERE id = ${mustLot}`
      )[0]!.stage,
    ).toBe("wine");
    expect(
      (await ok(await send("GET", `/cellar/analyses?interventionId=${f.id}`)))
        .items,
    ).toEqual([
      expect.objectContaining({
        kind: "fermentation",
        containerId: tanks["Cuve 1"],
      }),
    ]);

    // Sulfitage du vin fermenté : rien à signaler.
    const so2Wine = await operate("enological_addition", {
      options: ["sulfiting"],
      cellar: { containers: [tanks["Cuve 1"]] },
    });
    expect((await ok(so2Wine.res)).intervention.appellationCheck ?? null).toBeNull();

    // Soutirage partiel : 3 000 l de la cuve 1 vers la cuve 3, 30 l de lies.
    await ok(
      (
        await operate("partial_wine_transfer", {
          cellar: {
            sources: [{ containerId: tanks["Cuve 1"], volumeL: 3000 }],
            destinations: [{ containerId: tanks["Cuve 3"], volumeL: 2970 }],
            lossL: 30,
          },
        })
      ).res,
    );
    expect([await volume("Cuve 1"), await volume("Cuve 3")]).toEqual([
      3000, 2970,
    ]);

    // Assemblage des cuves 2 et 3 en cuve 4 (5 000 l) : au-delà de sa capacité, averti.
    const blend = await ok(
      (
        await operate("wine_blending", {
          cellar: {
            sources: [
              { containerId: tanks["Cuve 2"] },
              { containerId: tanks["Cuve 3"] },
            ],
            destinations: [{ containerId: tanks["Cuve 4"], volumeL: 6770 }],
          },
        })
      ).res,
    );
    expect(blend.warnings.join(" ")).toMatch(
      /Cuve 4 : 6\s770 l après l'opération, au-delà de sa capacité/,
    );
    expect(await volume("Cuve 4")).toBe(6770);
    expect(
      (await compo("Cuve 4")).byVariety.map((v: { share: number }) => v.share),
    ).toEqual([0.75, 0.25]);

    // Inventaire de la cuve 4 : 6 700 l mesurés, 70 l d'évaporation.
    const inv = await operate("cellar_inventory", {
      cellar: { measured: [{ containerId: tanks["Cuve 4"], volumeL: 6700 }] },
    });
    await ok(inv.res);
    expect(await volume("Cuve 4")).toBe(6700);
    // Une perte par lot présent (les deux lots de moût devenus vin).
    expect(
      (
        await sql`SELECT cause FROM stock_movements WHERE intervention_id = ${inv.id}`
      ).map((m) => m.cause),
    ).toEqual(["loss", "loss"]);

    // Livraison en vrac de 1 000 l de la cuve 1, puis corrigée à 500 l.
    const d = await operate("bulk_delivery", {
      cellar: { sources: [{ containerId: tanks["Cuve 1"], volumeL: 1000 }] },
    });
    const delivered = (await ok(d.res)).intervention;
    expect(await volume("Cuve 1")).toBe(2000);
    const fixed = await send("PUT", `/interventions/${d.id}`, {
      procedure: "bulk_delivery",
      periods: delivered.periods.map(
        (x: { startedAt: string; stoppedAt: string }) => ({
          startedAt: x.startedAt,
          stoppedAt: x.stoppedAt,
        }),
      ),
      targets: [],
      cellar: { sources: [{ containerId: tanks["Cuve 1"], volumeL: 500 }] },
      reason: "Bon de livraison corrigé",
    });
    await ok(fixed);
    expect(await volume("Cuve 1")).toBe(2500);
  });

  it("refus : soutirage complet avec un volume, destinations au-delà du prélevé, contenant source et destination, parcelle en cible", async () => {
    const at = "2026-10-07T08:00:00Z";
    const plan = (procedure: string, extra: Record<string, unknown>) =>
      send("POST", "/interventions", {
        procedure,
        plannedAt: at,
        targets: [],
        ...extra,
      });
    expect(
      (
        await plan("complete_wine_transfer", {
          cellar: {
            sources: [{ containerId: tanks["Cuve 1"], volumeL: 10 }],
            destinations: [{ containerId: tanks["Cuve 3"], volumeL: 10 }],
          },
        })
      ).status,
    ).toBe(400);
    expect(
      (
        await plan("partial_wine_transfer", {
          targets: [{ kind: "land_parcel", id: A }],
          cellar: {
            sources: [{ containerId: tanks["Cuve 1"], volumeL: 10 }],
            destinations: [{ containerId: tanks["Cuve 3"], volumeL: 10 }],
          },
        })
      ).status,
    ).toBe(422);
    const over = await operate("partial_wine_transfer", {
      cellar: {
        sources: [{ containerId: tanks["Cuve 1"], volumeL: 100 }],
        destinations: [{ containerId: tanks["Cuve 3"], volumeL: 150 }],
      },
    });
    expect(over.res.status).toBe(422);
    expect(await over.res.text()).toMatch(/plus que les 100 l prélevés/);
    const same = await operate("partial_wine_transfer", {
      cellar: {
        sources: [{ containerId: tanks["Cuve 1"], volumeL: 100 }],
        destinations: [{ containerId: tanks["Cuve 1"], volumeL: 100 }],
      },
    });
    expect(same.res.status).toBe(422);
  });
});
