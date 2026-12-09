import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type {
  CapDeclaration,
  CapDeclarationList,
  CapFixRequest,
  CapIsletWrite,
  CapLandscapeWrite,
  CapParcelWrite,
  CapPrepareResult,
  CapWriteResult,
  ControlFinding,
} from "@fourmy/contracts";
import { api, ApiError, farmPath } from "../../app/api";

/** Déclaration PAC (lot PA6) : requêtes et écritures du brouillon. */

export type CapStatus = "draft" | "filed" | "archived";

export const capKeys = {
  all: (farmId: string) => ["cap", farmId] as const,
  list: (farmId: string) => ["cap", farmId, "list"] as const,
  year: (farmId: string, year: number) => ["cap", farmId, year] as const,
  declaration: (farmId: string, year: number, status: CapStatus) => ["cap", farmId, year, status] as const,
  checks: (farmId: string, year: number, status: CapStatus) => ["cap", farmId, year, status, "checks"] as const,
};

export interface CapChecks {
  year: number;
  status: string;
  revision: number;
  blocking: number;
  findings: ControlFinding[];
}

export function useCapDeclarations(farmId: string) {
  return useQuery({
    queryKey: capKeys.list(farmId),
    queryFn: () => api.get<CapDeclarationList>(farmPath(farmId, "/cap/declarations")),
    staleTime: 60_000,
  });
}

/** Déclaration d'une campagne ; `null` si elle n'existe pas. */
export function useCapDeclaration(farmId: string, year: number, status: CapStatus) {
  return useQuery({
    queryKey: capKeys.declaration(farmId, year, status),
    queryFn: async () => {
      try {
        return await api.get<CapDeclaration>(farmPath(farmId, `/cap/declarations/${year}?status=${status}`));
      } catch (err) {
        if (err instanceof ApiError && err.status === 404) return null;
        throw err;
      }
    },
    staleTime: 30_000,
  });
}

export function useCapChecks(farmId: string, year: number, status: CapStatus, enabled: boolean) {
  return useQuery({
    queryKey: capKeys.checks(farmId, year, status),
    queryFn: () => api.get<CapChecks>(farmPath(farmId, `/cap/declarations/${year}/checks?status=${status}`)),
    enabled,
    staleTime: 30_000,
  });
}

/** Écriture sur le brouillon : objet, méthode, corps. */
export type CapWrite =
  | { kind: "islets"; id?: string; body: CapIsletWrite }
  | { kind: "parcels"; id?: string; body: CapParcelWrite }
  | { kind: "landscape"; id?: string; body: CapLandscapeWrite }
  | { kind: "delete"; objects: "islets" | "parcels" | "landscape"; id: string }
  | { kind: "fix"; body: CapFixRequest };

/** Message lisible d'une écriture refusée (révision périmée, droits, corps). */
export function capWriteError(err: unknown): string {
  if (err instanceof ApiError && err.status === 412) {
    return "La déclaration a été modifiée ailleurs (autre onglet ou autre personne) : elle vient d'être rechargée, refaites votre modification.";
  }
  if (err instanceof ApiError && err.status === 403) return "Seul le responsable de la ferme modifie la déclaration.";
  return err instanceof Error ? err.message : String(err);
}

/**
 * Écritures avec la révision lue (`If-Match`). Réponse : nouvelle révision et
 * contrôles recalculés, posés dans le cache ; la déclaration est relue.
 * Révision périmée : déclaration et contrôles relus.
 */
export function useCapWrite(farmId: string, year: number, revision: number | undefined) {
  const qc = useQueryClient();
  const base = `/cap/declarations/${year}`;
  return useMutation({
    mutationFn: (w: CapWrite): Promise<CapWriteResult> => {
      const headers = { "if-match": `"${revision ?? 0}"` };
      switch (w.kind) {
        case "fix":
          return api.send("POST", farmPath(farmId, `${base}/fixes`), w.body, headers);
        case "delete":
          return api.send("DELETE", farmPath(farmId, `${base}/${w.objects}/${w.id}`), undefined, headers);
        default:
          return w.id
            ? api.send("PATCH", farmPath(farmId, `${base}/${w.kind}/${w.id}`), w.body, headers)
            : api.send("POST", farmPath(farmId, `${base}/${w.kind}`), w.body, headers);
      }
    },
    onSuccess: (r) => {
      qc.setQueryData<CapChecks>(capKeys.checks(farmId, year, "draft"), { year, status: "draft", revision: r.revision, blocking: r.blocking, findings: r.findings });
      void qc.invalidateQueries({ queryKey: capKeys.declaration(farmId, year, "draft") });
    },
    onError: (err) => {
      if (err instanceof ApiError && err.status === 412) void qc.invalidateQueries({ queryKey: capKeys.year(farmId, year) });
    },
  });
}

/** Préparation (ou recalcul) du brouillon depuis l'assolement (lot PA4). */
export function useCapPrepare(farmId: string, year: number) {
  const qc = useQueryClient();
  return useMutation({
    mutationFn: (mode: "create" | "update") => api.post<CapPrepareResult>(farmPath(farmId, `/cap/declarations/${year}/prepare`), { mode }),
    onSuccess: (r) => {
      qc.setQueryData(capKeys.declaration(farmId, year, "draft"), r.declaration);
      void qc.invalidateQueries({ queryKey: capKeys.all(farmId) });
    },
  });
}

/** Dossier telepac ; brouillon bloqué : ApiError 409 dont le corps porte les alertes (`findings`). */
export async function downloadTelepac(farmId: string, year: number, status: CapStatus): Promise<{ blob: Blob; fileName: string }> {
  const res = await fetch(`${globalThis.location.origin}/api/v1${farmPath(farmId, `/cap/declarations/${year}/export.xml?status=${status}`)}`, {
    credentials: "same-origin",
  });
  if (!res.ok) {
    const body = (await res.json().catch(() => ({}))) as Record<string, unknown>;
    throw new ApiError(res.status, (body.title as string | undefined) ?? `Erreur ${res.status}`, body.detail as string | undefined, body);
  }
  const name = /filename="([^"]+)"/.exec(res.headers.get("content-disposition") ?? "")?.[1] ?? `telepac-${year}.xml`;
  return { blob: await res.blob(), fileName: name };
}

/** Enregistre un fichier côté navigateur. */
export function saveFile(blob: Blob, fileName: string) {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1000);
}
