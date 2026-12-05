import { forgetOffline } from "./offline";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { api } from "./api";
import { createAuthClient } from "better-auth/react";

/**
 * Session (better-auth, ADR-14) : cookie HttpOnly posé par l'API, même
 * origine que la page — le code web ne voit jamais le jeton. La session est
 * lue via TanStack Query (clé `session`).
 */
export const authClient = createAuthClient({
  baseURL: globalThis.location?.origin ?? "",
  // fetch résolu à l'appel (et non capturé au chargement) : intercepteurs de test, polyfills.
  fetchOptions: { customFetchImpl: (input, init) => globalThis.fetch(input, init) },
});

/** Compte de `pnpm --filter @fourmy/api seed:dev`, prérempli en développement seulement. */
export const DEV_EMAIL = import.meta.env.DEV ? (import.meta.env.VITE_DEV_EMAIL ?? "dev@fourmy.local") : "";

export type SessionUser = { id: string; email: string; name: string | null };

/** Lecture de la session (clé `session`), partagée par `useSession` et la connexion. */
export const sessionQuery = {
  queryKey: ["session"],
  queryFn: async (): Promise<SessionUser | null> => {
    const { data } = await authClient.getSession();
    return data ? { id: data.user.id, email: data.user.email, name: data.user.name || null } : null;
  },
  staleTime: 5 * 60_000,
} as const;

export function useSession() {
  return useQuery(sessionQuery);
}

/** Refus de la preuve anti-robot de la démo (ALTCHA, en-tête `x-altcha`). */
export const ALTCHA_REFUSED = "Vérification anti-robot échouée : réessayez.";

/**
 * Connexion ; renvoie un message d'erreur lisible, ou null si réussie.
 * Sur la démo, `altcha` porte la preuve de travail calculée par la page.
 */
export async function signIn(email: string, password: string, altcha?: string): Promise<string | null> {
  const { error } = await authClient.signIn.email(
    { email: email.trim(), password },
    altcha ? { headers: { "x-altcha": altcha } } : undefined,
  );
  if (!error) return null;
  if (error.status === 401) return "E-mail ou mot de passe incorrect.";
  if (error.status === 403 && (error as { code?: string }).code === "demo_altcha") return ALTCHA_REFUSED;
  if (error.status === 429) return "Trop de tentatives : réessayez dans un instant.";
  return error.message ?? "Connexion impossible.";
}

export function useSignOut() {
  const client = useQueryClient();
  return async () => {
    await authClient.signOut();
    client.clear(); // aucune donnée de ferme ne survit à la déconnexion
    await forgetOffline().catch(() => {}); // ni sur ce poste (copies hors ligne)
  };
}

/** Émis par le client d'API sur un 401 : la session a expiré ou a été révoquée. */
export const UNAUTHORIZED_EVENT = "fourmy:unauthorized";

/** Connexion par le compte Ekylibre (plateforme Ekylibre ; apps/api/src/sso.ts), ou null. */
export type SsoInfo = { provider: string; name: string };

/** Fournisseur de connexion de la plateforme ; null hors plateforme (404). */
export function useSso() {
  return useQuery({
    queryKey: ["sso"],
    queryFn: () => api.get<SsoInfo>("/sso").catch(() => null),
    staleTime: 30 * 60_000,
    retry: false,
  });
}

/** Part chez Keycloak ; retour sur `callbackURL`, ou sur la connexion avec `?sso=refused&error=…`. */
export async function signInWithSso(provider: string, callbackURL: string): Promise<string | null> {
  const { error } = await authClient.signIn.social({ provider, callbackURL, errorCallbackURL: "/login?sso=refused" });
  return error ? (error.message ?? "Connexion impossible.") : null;
}

/** Message d'un retour refusé de Keycloak (`?sso=refused&error=…`). */
export function ssoRefusal(params: URLSearchParams): string | null {
  if (params.get("sso") !== "refused") return null;
  if (params.get("error") === "account_not_linked") {
    return "Un compte Fourmy existe déjà à cette adresse : connectez-vous avec votre mot de passe, ou demandez au support Ekylibre de relier vos comptes.";
  }
  return "Votre compte Ekylibre n'ouvre pas Fourmy : vérifiez votre abonnement ou contactez le support Ekylibre.";
}
