import type { Sql, TransactionSql } from "postgres";
import { EU_MARKET_CODES, euMarketCode } from "@fourmy/certification-refs";

/**
 * Prix de marché des céréales de l'API agrifood de la Commission européenne
 * (lot E3, décisions A12 et A16, claudedocs/conception_assolement.md §9.1) :
 * relevés français par semaine, en €/t, mis en cache dans `market_prices`.
 * Appelé par le worker, jamais depuis le navigateur. L'API tombe souvent
 * (erreur 500, point d'entrée suspendu depuis le 20/11/2026) : délai court,
 * nouvel essai le lendemain, et le cache comme le jeu Lexicon
 * `eu_market_prices` restent en repli.
 */

export const AGRIFOOD_URL = "https://api.tech.ec.europa.eu/agrifood";
/** `FOURMY_AGRIFOOD_URL` : autre adresse, ou `off` pour ne jamais appeler (tests, hors ligne). */
export const agrifoodBaseFromEnv = (env: Record<string, string | undefined> = process.env): string | null => {
  const url = env.FOURMY_AGRIFOOD_URL?.trim();
  return url === "off" ? null : url || AGRIFOOD_URL;
};

const SUCCESS_EVERY_MS = 7 * 86_400_000;
const RETRY_AFTER_MS = 86_400_000;
/** Pause entre deux codes : l'API limite le nombre d'appels (HTTP 429 « Message throttled out »). */
export const PAUSE_BETWEEN_CODES_MS = 1_000;

/** Élément de réponse de `/api/cereal/prices` (champs lus par Lexicon). */
interface AgrifoodItem {
  memberStateCode?: string;
  beginDate?: string;
  endDate?: string;
  productName?: string;
  marketName?: string;
  stageName?: string;
  unit?: string;
  price?: string | number | null;
}

export interface MarketPriceRow {
  id: string;
  productCode: string;
  specie: string | null;
  productLabel: string;
  market: string;
  stage: string | null;
  unit: string;
  price: number;
  startedOn: string;
  endedOn: string | null;
}

/** « €201,50 », « 1 201.5 » → 201.5 ; null si illisible. */
export function parseAgrifoodPrice(v: string | number | null | undefined): number | null {
  if (typeof v === "number") return Number.isFinite(v) && v > 0 ? v : null;
  if (!v) return null;
  const cleaned = v.replace(/[^0-9,.]/g, "").replace(/,(?=\d{1,2}$)/, ".").replace(/,/g, "");
  const n = Number(cleaned);
  return cleaned && Number.isFinite(n) && n > 0 ? n : null;
}

/** « 13/04/2026 » → « 2026-04-13 » ; null si illisible. */
export function parseAgrifoodDate(v: string | undefined): string | null {
  const m = v?.match(/^(\d{2})\/(\d{2})\/(\d{4})$/);
  return m ? `${m[3]}-${m[2]}-${m[1]}` : null;
}

const UNITS: Record<string, string> = { TONNES: "ton", TONNE: "ton", T: "ton" };

/** Lignes du cache d'une réponse ; les éléments sans prix, sans date ou hors France sont écartés. */
export function readAgrifoodItems(code: string, items: AgrifoodItem[]): MarketPriceRow[] {
  const ref = euMarketCode(code);
  const out: MarketPriceRow[] = [];
  for (const i of items) {
    const price = parseAgrifoodPrice(i.price);
    const startedOn = parseAgrifoodDate(i.beginDate);
    if (price === null || !startedOn || (i.memberStateCode && i.memberStateCode !== "FR")) continue;
    const market = (i.marketName ?? "").trim() || "France";
    out.push({
      id: `${code}_FR_${market}_${startedOn}`,
      productCode: code,
      specie: ref?.specie ?? null,
      productLabel: `${(i.productName ?? ref?.label ?? code).trim()} ${market}`.trim(),
      market,
      stage: i.stageName?.trim() || null,
      unit: UNITS[(i.unit ?? "TONNES").toUpperCase()] ?? (i.unit ?? "ton").toLowerCase(),
      price,
      startedOn,
      endedOn: parseAgrifoodDate(i.endDate),
    });
  }
  return out;
}

/**
 * Réponse 404 de l'API quand elle n'a aucun relevé pour les paramètres
 * (« No results found for the selected parameter(s) », par exemple BLTFOUR ou
 * ORGBRAS pour la France) : ce n'est pas une panne. Un autre 404 (mauvaise
 * adresse) en reste une.
 */
export function isAgrifoodNoData(status: number, body: string): boolean {
  return status === 404 && /no results found|no data available/i.test(body);
}

/**
 * Prix d'un code depuis `since` (AAAA-MM-JJ) ; aucune ligne si l'API n'a pas
 * de relevé pour ce code. Erreur si l'API ne répond pas en 20 s ou pas en 200.
 */
export async function fetchCerealPrices(base: string, code: string, since: string, fetchImpl: typeof fetch = fetch): Promise<MarketPriceRow[]> {
  const [y, m, d] = since.split("-");
  const url = `${base.replace(/\/+$/, "")}/api/cereal/prices?memberStateCodes=FR&productCodes=${encodeURIComponent(code)}&beginDate=${d}/${m}/${y}`;
  const res = await fetchImpl(url, { signal: AbortSignal.timeout(20_000), headers: { Accept: "application/json" } });
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 200);
    if (isAgrifoodNoData(res.status, body)) return [];
    throw new Error(`agrifood ${code} : HTTP ${res.status}${body ? ` — ${body}` : ""}`);
  }
  const json = (await res.json()) as unknown;
  if (!Array.isArray(json)) throw new Error(`agrifood ${code} : réponse inattendue`);
  return readAgrifoodItems(code, json as AgrifoodItem[]);
}

/**
 * Codes produits que l'API connaît (`/api/cereal/products`, tous États membres
 * confondus) : un code peut y figurer sans avoir de relevé français.
 */
export async function fetchCerealProductCodes(base: string, fetchImpl: typeof fetch = fetch): Promise<Set<string>> {
  const res = await fetchImpl(`${base.replace(/\/+$/, "")}/api/cereal/products`, {
    signal: AbortSignal.timeout(20_000),
    headers: { Accept: "application/json" },
  });
  if (!res.ok) {
    const body = (await res.text().catch(() => "")).replace(/\s+/g, " ").slice(0, 200);
    throw new Error(`agrifood produits : HTTP ${res.status}${body ? ` — ${body}` : ""}`);
  }
  const json = (await res.json()) as unknown;
  const codes = Array.isArray(json)
    ? json.map((p) => (p as { productCode?: unknown })?.productCode).filter((c): c is string => typeof c === "string" && c.trim() !== "")
    : [];
  if (!codes.length) throw new Error("agrifood produits : liste vide ou inattendue");
  return new Set(codes.map((c) => c.trim()));
}

export interface RefreshReport {
  status: "skipped" | "loaded" | "failed";
  rows: number;
  error?: string;
  /** Codes de `EU_MARKET_CODES` absents de la liste des produits de l'API : non demandés. */
  unknownCodes?: string[];
}

/**
 * Rafraîchit le cache : au plus une fois par semaine après une réussite, le
 * lendemain après un échec. La liste des produits de l'API est lue d'abord :
 * un code qu'elle ne connaît plus (retiré, renommé) n'est pas demandé et
 * figure dans `unknownCodes`. Les codes sont ensuite demandés un par un, avec
 * une pause entre deux appels. Un code sans relevé ne compte pas comme une erreur ; le
 * premier code en erreur (panne, délai, quota dépassé) arrête le tour ; ce
 * qui est déjà en cache reste.
 */
export async function refreshMarketPrices(
  sql: Sql | TransactionSql,
  {
    base,
    fetchImpl = fetch,
    now = new Date(),
    force = false,
    sleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms)),
  }: { base: string; fetchImpl?: typeof fetch; now?: Date; force?: boolean; sleep?: (ms: number) => Promise<void> },
): Promise<RefreshReport> {
  const [last] = await sql<{ attempted_at: Date; succeeded_at: Date | null }[]>`SELECT attempted_at, succeeded_at FROM market_price_fetches WHERE source = 'agrifood'`;
  if (!force && last) {
    const sinceSuccess = last.succeeded_at ? now.getTime() - last.succeeded_at.getTime() : Infinity;
    const sinceAttempt = now.getTime() - last.attempted_at.getTime();
    if (sinceSuccess < SUCCESS_EVERY_MS || sinceAttempt < RETRY_AFTER_MS) return { status: "skipped", rows: 0 };
  }
  // Depuis le dernier prix en cache (moins deux semaines, pour les corrections), au plus un an en arrière.
  const [newest] = await sql<{ d: string | null }[]>`SELECT max(started_on)::text AS d FROM market_prices`;
  const yearAgo = new Date(now.getTime() - 365 * 86_400_000).toISOString().slice(0, 10);
  const since = newest?.d ? new Date(Date.parse(newest.d) - 14 * 86_400_000).toISOString().slice(0, 10) : yearAgo;
  let rows = 0;
  let unknownCodes: string[] | undefined;
  try {
    const known = await fetchCerealProductCodes(base, fetchImpl);
    unknownCodes = EU_MARKET_CODES.map((c) => c.code).filter((c) => !known.has(c));
    for (const { code } of EU_MARKET_CODES.filter((c) => known.has(c.code))) {
      await sleep(PAUSE_BETWEEN_CODES_MS);
      const list = await fetchCerealPrices(base, code, since < yearAgo ? yearAgo : since, fetchImpl);
      for (const r of list) {
        await sql`
          INSERT INTO market_prices (id, product_code, specie, product_label, market, stage, unit, price, started_on, ended_on, fetched_at)
          VALUES (${r.id}, ${r.productCode}, ${r.specie}, ${r.productLabel}, ${r.market}, ${r.stage}, ${r.unit}, ${r.price}, ${r.startedOn}, ${r.endedOn}, ${now})
          ON CONFLICT (id) DO UPDATE SET price = excluded.price, stage = excluded.stage, ended_on = excluded.ended_on, fetched_at = excluded.fetched_at`;
      }
      rows += list.length;
    }
  } catch (e) {
    const error = (e instanceof Error ? e.message : String(e)).slice(0, 500);
    await sql`
      INSERT INTO market_price_fetches (source, attempted_at, rows, error) VALUES ('agrifood', ${now}, ${rows}, ${error})
      ON CONFLICT (source) DO UPDATE SET attempted_at = excluded.attempted_at, rows = excluded.rows, error = excluded.error`;
    return { status: "failed", rows, error };
  }
  await sql`
    INSERT INTO market_price_fetches (source, attempted_at, succeeded_at, rows, error) VALUES ('agrifood', ${now}, ${now}, ${rows}, NULL)
    ON CONFLICT (source) DO UPDATE SET attempted_at = excluded.attempted_at, succeeded_at = excluded.succeeded_at, rows = excluded.rows, error = NULL`;
  return unknownCodes?.length ? { status: "loaded", rows, unknownCodes } : { status: "loaded", rows };
}
