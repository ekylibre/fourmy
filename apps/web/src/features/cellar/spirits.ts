import { useMutation, useQueries, useQuery, useQueryClient } from "@tanstack/react-query";
import type { AgeAccountOverride, ContainerContents, DistillationCampaign, EquipmentSheet, SpiritStock, SpiritStockGroupBy } from "@fourmy/contracts";
import { api, farmPath } from "../../app/api";

/**
 * Eaux-de-vie (lot VI11b) : stock en alcool pur, campagne de distillation,
 * compte d'âge imposé à un lot ; contenus et alambics lus par le formulaire
 * de chauffe.
 */

export function useSpiritStock(farmId: string, at: string, groupBy: SpiritStockGroupBy) {
  return useQuery({
    queryKey: ["spirit-stock", farmId, at, groupBy],
    queryFn: () => api.get<SpiritStock>(farmPath(farmId, `/cellar/stock?${new URLSearchParams({ at, groupBy })}`)),
  });
}

export function useDistillationCampaign(farmId: string, campaign: number) {
  return useQuery({
    queryKey: ["distillation", farmId, campaign],
    queryFn: () => api.get<DistillationCampaign>(farmPath(farmId, `/cellar/distillation?campaign=${campaign}`)),
  });
}

export function useSetAgeAccount(farmId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: ({ lotId, override }: { lotId: string; override: AgeAccountOverride | null }) =>
      api.patch<{ lotId: string; override: AgeAccountOverride | null }>(farmPath(farmId, `/lots/${lotId}/age-account`), { override }),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["contents"] });
      void client.invalidateQueries({ queryKey: ["spirit-stock"] });
    },
  });
}

/** Contenus de plusieurs contenants à un instant (charge d'une chauffe, réduction, inventaire). */
export function useContentsMany(farmId: string, ids: string[], at: string) {
  const unique = [...new Set(ids)];
  const results = useQueries({
    queries: unique.map((id) => ({
      queryKey: ["contents", farmId, id, at],
      queryFn: () => api.get<ContainerContents>(farmPath(farmId, `/containers/${id}/contents?at=${encodeURIComponent(at)}`)),
      staleTime: 30_000,
    })),
  });
  return new Map(unique.map((id, k) => [id, results[k]?.data] as const).filter((e): e is [string, ContainerContents] => !!e[1]));
}

export interface Still {
  id: string;
  name: string;
  boilerHl: number;
  chargeHl: number;
  firstHeatingOnly: boolean;
}

/**
 * Matériels choisis pour une chauffe : les alambics (chaudière et charge) et
 * les autres, nommés pour le lien vers leur onglet Chai (#232). Les fiches
 * sont relues à chaque retour sur l'onglet du navigateur : l'alambic se
 * déclare souvent dans un autre onglet, dont le cache est séparé.
 */
export function useStillTools(farmId: string, equipmentIds: string[]): { stills: Still[]; others: { id: string; name: string }[]; loading: boolean } {
  const results = useQueries({
    queries: equipmentIds.map((id) => ({
      queryKey: ["equipment-sheet", farmId, id],
      queryFn: () => api.get<EquipmentSheet>(farmPath(farmId, `/equipments/${id}/sheet`)),
      staleTime: 60_000,
      retry: false,
      refetchOnWindowFocus: "always" as const,
    })),
  });
  const stills: Still[] = [];
  const others: { id: string; name: string }[] = [];
  for (const r of results) {
    const s = r.data;
    if (!s) continue;
    const still = s.cellar?.still;
    if (still) stills.push({ id: s.id, name: s.name, boilerHl: still.boilerHl, chargeHl: still.chargeHl, firstHeatingOnly: still.firstHeatingOnly ?? false });
    else others.push({ id: s.id, name: s.name });
  }
  return { stills, others, loading: results.some((r) => r.isLoading) };
}
