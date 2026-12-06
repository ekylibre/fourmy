import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

/** Recette de la plateforme Ekylibre (APP_ENVIRONMENT=staging, apps/api/src/environment.ts). */
/** `helpUrl` : support de la recette (Zammad), formulaire ou `mailto:`. */
export type EnvironmentInfo = { name: "staging"; helpUrl?: string };

/** Environnement de recette, ou null (404 hors recette : installation libre ou production). */
export function useEnvironment() {
  return useQuery({
    queryKey: ["environment"],
    queryFn: () => api.get<EnvironmentInfo>("/environment").catch(() => null),
    staleTime: 30 * 60_000,
    retry: false,
  });
}

/** Lien d'aide de la recette, s'il est configuré. */
export function useStagingHelp(): string | undefined {
  return useEnvironment().data?.helpUrl;
}

/** Vrai en recette (bandeau « Recette »). */
export function useIsStaging(): boolean {
  return useEnvironment().data?.name === "staging";
}
