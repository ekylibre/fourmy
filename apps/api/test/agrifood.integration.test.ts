import { describe, it, expect } from "vitest";
import postgres from "postgres";
import { EU_MARKET_CODES } from "@fourmy/certification-refs";
import { fetchCerealPrices, fetchCerealProductCodes, isAgrifoodNoData, parseAgrifoodDate, parseAgrifoodPrice, PAUSE_BETWEEN_CODES_MS, readAgrifoodItems, refreshMarketPrices } from "../src/agrifood.js";

/** API agrifood (lot E3) : lecture des réponses, cache, échec, délais entre deux appels. */
describe("agrifood : lecture", () => {
  it("prix et dates", () => {
    expect(parseAgrifoodPrice("€201,50")).toBe(201.5);
    expect(parseAgrifoodPrice("1,201.5")).toBe(1201.5);
    expect(parseAgrifoodPrice("€0,00")).toBeNull();
    expect(parseAgrifoodPrice(null)).toBeNull();
    expect(parseAgrifoodDate("13/04/2026")).toBe("2026-04-13");
    expect(parseAgrifoodDate("2026-04-13")).toBeNull();
  });

  it("éléments : France seulement, sans prix écartés, espèce du code", () => {
    const rows = readAgrifoodItems("MAI", [
      { memberStateCode: "FR", beginDate: "13/04/2026", endDate: "19/04/2026", productName: "Feed maize", marketName: "Bordeaux", stageName: "Rendu Port", unit: "TONNES", price: "€201,50" },
      { memberStateCode: "DK", beginDate: "13/04/2026", productName: "Feed maize", marketName: "Kobenhavn", unit: "TONNES", price: "€190,00" },
      { memberStateCode: "FR", beginDate: "13/04/2026", productName: "Feed maize", marketName: "Rhin", unit: "TONNES", price: null },
    ]);
    expect(rows).toEqual([
      {
        id: "MAI_FR_Bordeaux_2026-04-13",
        productCode: "MAI",
        specie: "zea_mays",
        productLabel: "Feed maize Bordeaux",
        market: "Bordeaux",
        stage: "Rendu Port",
        unit: "ton",
        price: 201.5,
        startedOn: "2026-04-13",
        endedOn: "2026-04-19",
      },
    ]);
  });

  // Réponses réelles de l'API du 16/12/2026 (issue #156).
  const NO_DATA = '{ "error" : "Not Found", "status" : "404", "message" : "No results found for the selected parameter(s).", "technicalErrorMessage" : "No data available for these parameters", "apiSubErrors" : [ ] }';
  const THROTTLED = '{"code":"900802","message":"Message throttled out","description":"You have exceeded your quota ."}';
  const answer = (status: number, body: string) => (async () => new Response(body, { status })) as unknown as typeof fetch;

  it("404 sans relevé : aucune ligne ; autre 404, quota dépassé : erreur", async () => {
    expect(isAgrifoodNoData(404, NO_DATA)).toBe(true);
    expect(isAgrifoodNoData(404, "<html>Not Found</html>")).toBe(false);
    expect(isAgrifoodNoData(500, NO_DATA)).toBe(false);
    expect(await fetchCerealPrices("http://agrifood.test", "BLTFOUR", "2026-09-01", answer(404, NO_DATA))).toEqual([]);
    await expect(fetchCerealPrices("http://agrifood.test", "BLTFOUR", "2026-09-01", answer(404, "<html>Not Found</html>"))).rejects.toThrow("HTTP 404");
    await expect(fetchCerealPrices("http://agrifood.test", "AVO", "2026-09-01", answer(429, THROTTLED))).rejects.toThrow("HTTP 429");
  });

  it("liste des produits : codes sans doublon ; vide, illisible ou en erreur : erreur", async () => {
    const products = JSON.stringify([
      { productName: "Breadmaking common wheat", productCode: "BLTPAN" },
      { productName: "Milling wheat", productCode: "BLTPAN" },
      { productName: "Malting barley - M2RH", productCode: "ORGBRAS" },
    ]);
    expect([...(await fetchCerealProductCodes("http://agrifood.test", answer(200, products)))]).toEqual(["BLTPAN", "ORGBRAS"]);
    await expect(fetchCerealProductCodes("http://agrifood.test", answer(200, "[]"))).rejects.toThrow("liste vide");
    await expect(fetchCerealProductCodes("http://agrifood.test", answer(200, '{"items":[]}'))).rejects.toThrow("liste vide");
    await expect(fetchCerealProductCodes("http://agrifood.test", answer(429, THROTTLED))).rejects.toThrow("HTTP 429");
  });
});

const NO_DATA_BODY = '{ "status" : "404", "message" : "No results found for the selected parameter(s).", "technicalErrorMessage" : "No data available for these parameters" }';
const noSleep = async () => {};
/** Réponse de `/api/cereal/products` : tous les codes de Fourmy, sauf ceux de `except`. */
const productsResponse = (except: string[] = []) =>
  Response.json(EU_MARKET_CODES.filter((c) => !except.includes(c.code)).map((c) => ({ productName: c.label, productCode: c.code })));
const isProducts = (input: string | URL) => new URL(String(input)).pathname.endsWith("/api/cereal/products");

const url = process.env.DATABASE_URL;
class Rollback extends Error {}

describe.skipIf(!url)("agrifood : cache (intégration)", () => {
  it("charge, garde le cache en cas d'échec, attend une semaine après une réussite et un jour après un échec", async () => {
    const sql = postgres(url!, { max: 1, onnotice: () => {} });
    const calls: string[] = [];
    let down = false;
    const fetchImpl = (async (input: string | URL) => {
      calls.push(String(input));
      if (down) return new Response('{"message":"Runtime Error"}', { status: 500 });
      if (isProducts(input)) return productsResponse();
      const code = new URL(String(input)).searchParams.get("productCodes");
      const items =
        code === "MAI" ? [{ memberStateCode: "FR", beginDate: "13/04/2026", endDate: "19/04/2026", productName: "Feed maize", marketName: "Bordeaux", unit: "TONNES", price: "€201,50" }] : [];
      return Response.json(items);
    }) as typeof fetch;
    try {
      await sql
        .begin(async (tx) => {
          await tx`DELETE FROM market_prices`;
          await tx`DELETE FROM market_price_fetches`;
          const t0 = new Date("2026-11-21T10:00:00Z");
          const first = await refreshMarketPrices(tx, { base: "http://agrifood.test", fetchImpl, sleep: noSleep, now: t0 });
          expect(first).toEqual({ status: "loaded", rows: 1 });
          expect(calls[0]).toBe("http://agrifood.test/api/cereal/products");
          expect(calls[1]).toContain("memberStateCodes=FR&productCodes=BLTPAN&beginDate=21/11/2025");
          expect(await tx`SELECT id, specie, price::float8 AS price FROM market_prices`).toEqual([{ id: "MAI_FR_Bordeaux_2026-04-13", specie: "zea_mays", price: 201.5 }]);
          // Moins d'une semaine après une réussite : rien.
          expect((await refreshMarketPrices(tx, { base: "http://agrifood.test", fetchImpl, sleep: noSleep, now: new Date("2026-11-25T10:00:00Z") })).status).toBe("skipped");
          // Une semaine plus tard, API en panne : échec noté, cache gardé.
          down = true;
          const failed = await refreshMarketPrices(tx, { base: "http://agrifood.test", fetchImpl, sleep: noSleep, now: new Date("2026-11-29T10:00:00Z") });
          expect(failed.status).toBe("failed");
          expect(failed.error).toContain("HTTP 500");
          expect((await tx`SELECT count(*)::int AS n FROM market_prices`)[0]!.n).toBe(1);
          const [state] = await tx`SELECT succeeded_at, error FROM market_price_fetches WHERE source = 'agrifood'`;
          expect(state!.succeeded_at.toISOString()).toBe(t0.toISOString());
          expect(state!.error).toContain("HTTP 500");
          // Moins d'un jour après l'échec : pas de nouvel appel ; le lendemain, oui (depuis le dernier prix moins deux semaines).
          down = false;
          expect((await refreshMarketPrices(tx, { base: "http://agrifood.test", fetchImpl, sleep: noSleep, now: new Date("2026-11-29T20:00:00Z") })).status).toBe("skipped");
          calls.length = 0;
          expect((await refreshMarketPrices(tx, { base: "http://agrifood.test", fetchImpl, sleep: noSleep, now: new Date("2026-11-30T11:00:00Z") })).status).toBe("loaded");
          expect(calls[1]).toContain("beginDate=30/03/2026");
          throw new Rollback();
        })
        .catch((e) => {
          if (!(e instanceof Rollback)) throw e;
        });
    } finally {
      await sql.end();
    }
  });

  it("un code sans relevé (404) n'arrête pas le tour ; pause entre deux codes", async () => {
    const sql = postgres(url!, { max: 1, onnotice: () => {} });
    const codes: string[] = [];
    const pauses: number[] = [];
    const fetchImpl = (async (input: string | URL) => {
      if (isProducts(input)) return productsResponse();
      const code = new URL(String(input)).searchParams.get("productCodes")!;
      codes.push(code);
      if (code === "BLTFOUR" || code === "ORGBRAS") return new Response(NO_DATA_BODY, { status: 404 });
      return Response.json([{ memberStateCode: "FR", beginDate: "07/12/2026", endDate: "13/12/2026", productName: code, marketName: "Rouen", unit: "TONNES", price: "€239,65" }]);
    }) as typeof fetch;
    const sleep = async (ms: number) => {
      pauses.push(ms);
    };
    try {
      await sql
        .begin(async (tx) => {
          await tx`DELETE FROM market_prices`;
          await tx`DELETE FROM market_price_fetches`;
          const r = await refreshMarketPrices(tx, { base: "http://agrifood.test", fetchImpl, sleep, now: new Date("2026-12-16T10:00:00Z") });
          expect(r).toEqual({ status: "loaded", rows: EU_MARKET_CODES.length - 2 });
          expect(codes).toEqual(EU_MARKET_CODES.map((c) => c.code));
          // Une pause avant chaque demande de prix, la première suivant la liste des produits.
          expect(pauses).toEqual(Array(EU_MARKET_CODES.length).fill(PAUSE_BETWEEN_CODES_MS));
          const [state] = await tx`SELECT succeeded_at, error FROM market_price_fetches WHERE source = 'agrifood'`;
          expect(state!.succeeded_at).not.toBeNull();
          expect(state!.error).toBeNull();
          throw new Rollback();
        })
        .catch((e) => {
          if (!(e instanceof Rollback)) throw e;
        });
    } finally {
      await sql.end();
    }
  });

  it("un code absent de la liste des produits n'est pas demandé et est signalé ; liste en erreur : échec du tour", async () => {
    const sql = postgres(url!, { max: 1, onnotice: () => {} });
    const codes: string[] = [];
    let productsDown = false;
    const fetchImpl = (async (input: string | URL) => {
      if (isProducts(input)) return productsDown ? new Response('{"message":"Runtime Error"}', { status: 500 }) : productsResponse(["TRI"]);
      codes.push(new URL(String(input)).searchParams.get("productCodes")!);
      return Response.json([]);
    }) as typeof fetch;
    try {
      await sql
        .begin(async (tx) => {
          await tx`DELETE FROM market_prices`;
          await tx`DELETE FROM market_price_fetches`;
          const r = await refreshMarketPrices(tx, { base: "http://agrifood.test", fetchImpl, sleep: noSleep, now: new Date("2026-12-16T10:00:00Z") });
          expect(r).toEqual({ status: "loaded", rows: 0, unknownCodes: ["TRI"] });
          expect(codes).toEqual(EU_MARKET_CODES.map((c) => c.code).filter((c) => c !== "TRI"));
          productsDown = true;
          codes.length = 0;
          const failed = await refreshMarketPrices(tx, { base: "http://agrifood.test", fetchImpl, sleep: noSleep, now: new Date("2026-12-24T10:00:00Z") });
          expect(failed.status).toBe("failed");
          expect(failed.error).toContain("agrifood produits : HTTP 500");
          expect(codes).toEqual([]);
          throw new Rollback();
        })
        .catch((e) => {
          if (!(e instanceof Rollback)) throw e;
        });
    } finally {
      await sql.end();
    }
  });
});
