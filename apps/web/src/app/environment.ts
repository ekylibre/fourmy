import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

/** Recette de la plateforme Ekylibre (APP_ENVIRONMENT=staging, apps/api/src/environment.ts). */
export type EnvironmentInfo = { name: "staging" };

/** Environnement de recette, ou null (404 hors recette : installation libre ou production). */
export function useEnvironment() {
  return useQuery({
    queryKey: ["environment"],
    queryFn: () => api.get<EnvironmentInfo>("/environment").catch(() => null),
    staleTime: 30 * 60_000,
    retry: false,
  });
}

/** Vrai en recette (bandeau « Recette »). */
export function useIsStaging(): boolean {
  return useEnvironment().data?.name === "staging";
}
