import { useQuery, type QueryClient } from "@tanstack/react-query";
import type {
  ActivityFamily,
  VineParcelLayer,
  VineParcelSheet,
  VinePlanting,
  VineSettings,
} from "@fourmy/contracts";
import { parisMidnight } from "@fourmy/domain";
import { api, farmPath } from "../../app/api";
import { useActivities } from "../../app/queries";

/**
 * Vigne (lot VI6) : lectures des plantations, du résumé d'une parcelle, des
 * couches de la carte et des réglages viticoles.
 */

/** Instant ISO d'un jour de la frise : minuit à Paris (date d'effet). */
export const dayStart = (day: string) =>
  new Date(parisMidnight(day)).toISOString();
/** Fin du jour : les plantations en place ce jour-là, corrections du jour comprises. */
export const dayEnd = (day: string) =>
  new Date(parisMidnight(day) + 86_400_000 - 1).toISOString();

export function useVinePlantings(
  farmId: string,
  day: string,
  landParcelId?: string,
  enabled = true,
) {
  const q = new URLSearchParams({
    at: dayEnd(day),
    ...(landParcelId ? { landParcelId } : {}),
  });
  return useQuery({
    queryKey: ["vine-plantings", farmId, day, landParcelId ?? null],
    queryFn: () =>
      api.get<{ items: VinePlanting[] }>(
        farmPath(farmId, `/vine/plantings?${q}`),
      ),
    select: (r) => r.items,
    enabled,
  });
}

export function useVineParcelSheet(
  farmId: string,
  landParcelId: string,
  day: string,
) {
  return useQuery({
    queryKey: ["vine-parcel", farmId, landParcelId, day],
    queryFn: () =>
      api.get<VineParcelSheet>(
        farmPath(
          farmId,
          `/vine/parcels/${landParcelId}/summary?at=${encodeURIComponent(dayEnd(day))}`,
        ),
      ),
  });
}

export function useVineLayers(farmId: string, day: string, enabled = true) {
  return useQuery({
    queryKey: ["vine-layers", farmId, day],
    queryFn: () =>
      api.get<{ items: VineParcelLayer[] }>(
        farmPath(farmId, `/vine/parcels?at=${encodeURIComponent(dayEnd(day))}`),
      ),
    select: (r) => r.items,
    enabled,
    staleTime: 60_000,
  });
}

export function useVineSettings(farmId: string) {
  return useQuery({
    queryKey: ["vine-settings", farmId],
    queryFn: () =>
      api.get<VineSettings>(farmPath(farmId, "/farm/settings/vine")),
  });
}

/** La ferme a-t-elle une activité viticole (menu Vigne, onglet des réglages) ? */
export function useHasVine(farmId: string, year: number): boolean {
  return useVineStatus(farmId, year).hasVine;
}

/** Comme `useHasVine`, avec l'état de lecture des activités (onglet Chai). */
export function useVineStatus(
  farmId: string,
  year: number,
): { loading: boolean; hasVine: boolean } {
  const activities = useActivities(farmId, year);
  return {
    loading: activities.isLoading,
    hasVine: !!activities.data?.items.some(
      (a) => a.family === ("vine_farming" satisfies ActivityFamily),
    ),
  };
}

/** Après une écriture sur une plantation : tout ce qui en dépend est relu. */
export function invalidateVine(client: QueryClient) {
  for (const key of [
    "vine-plantings",
    "vine-parcel",
    "vine-layers",
    "vine-history",
  ])
    void client.invalidateQueries({ queryKey: [key] });
}
