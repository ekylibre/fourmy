import { describe, expect, it } from "vitest";
import { createApp } from "../src/app.js";
import { sourceUrl } from "../src/source.js";

/** AGPL-3.0, article 13 : chaque utilisateur peut obtenir le source de la version qui tourne. */
describe("code source de la version qui tourne", () => {
  it("dépôt d'Ekylibre par défaut", () => {
    expect(sourceUrl({})).toBe("https://github.com/ekylibre/fourmy");
  });

  it("commit déployé sur une forge connue", () => {
    expect(sourceUrl({ FOURMY_SOURCE_URL: "https://codeberg.org/ferme/fourmy/", FOURMY_COMMIT: "a1b2c3d4e5f6a7b8" })).toBe(
      "https://codeberg.org/ferme/fourmy/tree/a1b2c3d4e5f6",
    );
  });

  it("autre adresse gardée telle quelle", () => {
    const url = "https://exemple.org/sources/fourmy.tar.gz";
    expect(sourceUrl({ FOURMY_SOURCE_URL: url, FOURMY_COMMIT: "a1b2c3d" })).toBe(url);
  });

  it("/api/v1/source : public, avec la licence", async () => {
    const res = await createApp().request("/api/v1/source");
    expect(res.status).toBe(200);
    expect(await res.json()).toMatchObject({ license: "AGPL-3.0-only", url: expect.stringMatching(/^https:\/\//) });
  });
});
