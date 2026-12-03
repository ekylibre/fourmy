import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

/** Instance de démonstration (demo.fourmy.org) : jeu chargé depuis ekylibre/demo-data, rechargé chaque nuit. */
export type DemoInfo = { version: string; ref: string; farmId: string; loadedAt: string; today: string; license: string; source: string };

/** Démo chargée sur cette instance, ou null (404 hors démo). */
export function useDemo() {
  return useQuery({
    queryKey: ["demo"],
    queryFn: () => api.get<DemoInfo>("/demo").catch(() => null),
    staleTime: 5 * 60_000,
    retry: false,
  });
}
