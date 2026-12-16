import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import type { PlaceAt, PlaceCreate, PlaceIdentify, PlaceRename, PlaceRetire, PlaceRetirePreview, PlaceRetireResult, PlaceSummary, PlaceVersionWrite } from "@fourmy/contracts";
import { api, farmPath } from "../../app/api";

/**
 * Bâtiments, locaux et lieux de stockage (issue #230) : écritures et lectures
 * propres aux lieux. La liste des lieux à une date vient de l'instantané.
 */
function useRefresh() {
  const client = useQueryClient();
  return () => {
    for (const key of ["snapshot", "places", "place-summary", "plan3d", "stock", "contents"]) void client.invalidateQueries({ queryKey: [key] });
  };
}

export function useCreatePlace(farmId: string) {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (body: PlaceCreate) => api.post<PlaceAt>(farmPath(farmId, "/places"), body), onSuccess: refresh });
}

export function useRenamePlace(farmId: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, ...body }: PlaceRename & { id: string }) => api.patch<PlaceAt>(farmPath(farmId, `/places/${id}`), body),
    onSuccess: refresh,
  });
}

export function useWritePlaceVersion(farmId: string) {
  const refresh = useRefresh();
  return useMutation({
    mutationFn: ({ id, ...body }: PlaceVersionWrite & { id: string }) => api.post<PlaceAt>(farmPath(farmId, `/places/${id}/versions`), body),
    onSuccess: refresh,
  });
}

export function useDeletePlace(farmId: string) {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (id: string) => api.delete(farmPath(farmId, `/places/${id}`)), onSuccess: refresh });
}

/** Aperçu du retrait d'un lieu à une date (ce qu'il faut déplacer d'abord). */
export function useRetirePreview(farmId: string, id: string, on: string) {
  return useQuery({
    queryKey: ["place-retire", farmId, id, on],
    queryFn: () => api.get<PlaceRetirePreview>(farmPath(farmId, `/places/${id}/retire-preview?on=${on}`)),
    enabled: /^\d{4}-\d{2}-\d{2}$/.test(on),
  });
}

export function useRetirePlace(farmId: string, id: string) {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (body: PlaceRetire) => api.post<PlaceRetireResult>(farmPath(farmId, `/places/${id}/retire`), body), onSuccess: refresh });
}

export function usePlaceSummary(farmId: string, id: string | null, at: string) {
  return useQuery({
    queryKey: ["place-summary", farmId, id, at],
    queryFn: () => api.get<PlaceSummary>(farmPath(farmId, `/places/${id}/summary?at=${encodeURIComponent(at)}`)),
    enabled: !!id,
  });
}

export const identifyPlace = (farmId: string, lngLat: { lng: number; lat: number }) =>
  api.get<PlaceIdentify>(farmPath(farmId, `/places/identify?lat=${lngLat.lat}&lon=${lngLat.lng}`));
