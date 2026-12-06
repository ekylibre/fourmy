import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  CellarAnalysis,
  CellarAnalysisKind,
  CellarAnalysisWrite,
  HarvestReceptionRow,
  HarvestSummary,
} from "@fourmy/contracts";
import { api, farmPath } from "../../app/api";

/**
 * Vendanges (lot VI9b) : registre de réception, récapitulatif de la
 * campagne viticole, analyses (contrôles de maturité au vignoble).
 */

/** Campagne viticole N : du 1er novembre N-1 au 31 octobre N (heure de Paris, à la journée près). */
export const campaignRange = (campaign: number) => ({
  from: `${campaign - 1}-10-31T23:00:00.000Z`,
  to: `${campaign}-10-31T23:00:00.000Z`,
});

export function useHarvestReceptions(farmId: string, campaign: number) {
  return useQuery({
    queryKey: ["harvest-receptions", farmId, campaign],
    queryFn: () =>
      api.get<{ campaign: number; items: HarvestReceptionRow[] }>(
        farmPath(farmId, `/harvest-receptions?campaign=${campaign}`),
      ),
    select: (r) => r.items,
  });
}

export function useHarvestSummary(farmId: string, campaign: number) {
  return useQuery({
    queryKey: ["harvest-summary", farmId, campaign],
    queryFn: () =>
      api.get<HarvestSummary>(
        farmPath(farmId, `/vine/harvest-summary?campaign=${campaign}`),
      ),
  });
}

export function useAnalyses(
  farmId: string,
  filter: {
    kind?: CellarAnalysisKind;
    from?: string;
    to?: string;
    landParcelId?: string;
    containerId?: string;
  },
) {
  const q = new URLSearchParams(
    Object.entries(filter).filter((e): e is [string, string] => !!e[1]),
  );
  return useQuery({
    queryKey: ["cellar-analyses", farmId, filter],
    queryFn: () =>
      api.get<{ items: CellarAnalysis[] }>(
        farmPath(farmId, `/cellar/analyses?${q}`),
      ),
    select: (r) => r.items,
  });
}

export function useCreateAnalysis(farmId: string) {
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: CellarAnalysisWrite) =>
      api.post<{ analysis: CellarAnalysis; warnings: string[] }>(
        farmPath(farmId, "/cellar/analyses"),
        body,
      ),
    onSuccess: () =>
      void client.invalidateQueries({ queryKey: ["cellar-analyses", farmId] }),
  });
}
