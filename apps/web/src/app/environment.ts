import { useQuery } from "@tanstack/react-query";
import { api } from "./api";

/** Recette de la plateforme Ekylibre (APP_ENVIRONMENT=staging, apps/api/src/environment.ts). */
/**
 * `helpUrl` : support de la recette (Zammad), formulaire ou `mailto:` ; `support: "form"` : le
 * bouton « Aide de la recette » ouvre le formulaire identifié (ticket créé par billing), le lien
 * d'aide restant le repli.
 */
export type EnvironmentInfo = { name: "staging"; helpUrl?: string; support?: "form" };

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

/** Vrai quand le formulaire d'aide identifié est ouvert (recette, billing configuré). */
export function useStagingSupportForm(): boolean {
  return useEnvironment().data?.support === "form";
}

/** Adresse e-mail d'un lien `mailto:`, à afficher en clair (copiable), ou null. */
export function mailtoAddress(url: string | undefined): string | null {
  const match = /^mailto:([^?]+)/i.exec(url ?? "");
  if (!match) return null;
  try {
    return decodeURIComponent(match[1]!);
  } catch {
    return match[1]!;
  }
}

/** Vrai en recette (bandeau « Recette »). */
export function useIsStaging(): boolean {
  return useEnvironment().data?.name === "staging";
}
