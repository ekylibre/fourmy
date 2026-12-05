import { describe, expect, it } from "vitest";
import { fetchCadastralParcelByRef } from "../src/index.js";

const feature = {
  type: "Feature",
  geometry: { type: "MultiPolygon", coordinates: [[[[-3, 45.5], [-2.999, 45.5], [-2.999, 45.501], [-3, 45.5]]]] },
  properties: { idu: "16999012AB0007", code_insee: "16999", nom_com: "SAINT-FICTIF-DU-NE", com_abs: "012", section: "AB", numero: "0007", contenance: 20000 },
};

function recorder(features: unknown[]) {
  const urls: string[] = [];
  const impl = (async (u: string | URL | Request) => {
    urls.push(String(u));
    return Response.json({ type: "FeatureCollection", features });
  }) as typeof fetch;
  return { urls, impl };
}

describe("cadastre : parcelle par référence", () => {
  it("interroge par INSEE, section sur 2 caractères, numéro sur 4 chiffres et préfixe", async () => {
    const { urls, impl } = recorder([feature]);
    const p = await fetchCadastralParcelByRef({ insee: "16999", prefix: "012", section: "AB", number: "7" }, impl, "https://ign.test");
    const q = new URL(urls[0]!).searchParams;
    expect(Object.fromEntries(q)).toEqual({ code_insee: "16999", section: "AB", numero: "0007", com_abs: "012" });
    expect(p).toMatchObject({ idu: "16999012AB0007", areaM2: 20000, commune: "SAINT-FICTIF-DU-NE" });
  });
  it("sans préfixe : pas de com_abs ; section d'une lettre complétée", async () => {
    const { urls, impl } = recorder([]);
    expect(await fetchCadastralParcelByRef({ insee: "17999", prefix: "000", section: "A", number: "0001" }, impl, "https://ign.test")).toBeNull();
    const q = new URL(urls[0]!).searchParams;
    expect(q.get("section")).toBe("0A");
    expect(q.has("com_abs")).toBe(false);
  });
  it("erreur HTTP : exception", async () => {
    const impl = (async () => new Response("", { status: 503 })) as unknown as typeof fetch;
    await expect(fetchCadastralParcelByRef({ insee: "17999", prefix: "000", section: "0A", number: "0001" }, impl)).rejects.toThrow(/503/);
  });
});
