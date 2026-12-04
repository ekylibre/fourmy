import { afterEach, describe, expect, it } from "vitest";
import { trustedProxies } from "../src/auth.js";

/** Mandataires de confiance pour l'IP du visiteur (limite de connexions de better-auth). */
describe("trustedProxies", () => {
  afterEach(() => delete process.env.FOURMY_TRUSTED_PROXIES);

  it("liste vide sans réglage : comportement de better-auth inchangé", () => {
    expect(trustedProxies()).toEqual([]);
  });

  it("plages séparées par des virgules, espaces et vides ignorés", () => {
    process.env.FOURMY_TRUSTED_PROXIES = " 10.0.0.0/8, ,172.16.0.0/12 ";
    expect(trustedProxies()).toEqual(["10.0.0.0/8", "172.16.0.0/12"]);
  });
});
