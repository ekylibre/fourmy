import { describe, expect, it } from "vitest";
import { visitorLogins } from "../src/demo/service.js";

/** Comptes de visiteur montrés sur la page de connexion de la démo (ref/farm.yml de demo-data). */
describe("visitorLogins", () => {
  it("garde les comptes à mot de passe, propriétaire d'abord, sans le compte de service", () => {
    const logins = visitorLogins([
      { email: "Ouvrier@ekylibre.org", name: "Ouvrier", role: "worker", password: "p" },
      { email: "duke@demo.ekylibre.org", name: "Duke", role: "service", password: null },
      { email: "demo@ekylibre.org", name: "Visiteur", role: "owner", password: "p" },
    ]);
    expect(logins.map((l) => [l.email, l.role])).toEqual([
      ["demo@ekylibre.org", "owner"],
      ["ouvrier@ekylibre.org", "worker"],
    ]);
  });
});
