import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ContainerAt, ContainerBatch, ContainerCreate, ContainerMove, ContainerRetire, ContainerUpdate } from "@fourmy/contracts";
import { api, farmPath } from "../../app/api";

/** Chai (lot VI8) : écritures des contenants ; la cuverie se relit par l'instantané. */
function useRefresh() {
  const client = useQueryClient();
  return () => {
    void client.invalidateQueries({ queryKey: ["snapshot"] });
    void client.invalidateQueries({ queryKey: ["contents"] });
  };
}

export function useCreateContainer(farmId: string) {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (body: ContainerCreate) => api.post<ContainerAt>(farmPath(farmId, "/containers"), body), onSuccess: refresh });
}

export function useContainerBatch(farmId: string) {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (body: ContainerBatch) => api.post<{ items: ContainerAt[] }>(farmPath(farmId, "/containers/batch"), body), onSuccess: refresh });
}

export function useUpdateContainer(farmId: string, id: string) {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (body: ContainerUpdate) => api.patch<ContainerAt>(farmPath(farmId, `/containers/${id}`), body), onSuccess: refresh });
}

/** Déplacement daté vers un autre lieu (issue #230, D8). */
export function useMoveContainer(farmId: string, id: string) {
  const refresh = useRefresh();
  const client = useQueryClient();
  return useMutation({
    mutationFn: (body: ContainerMove) => api.post<ContainerAt>(farmPath(farmId, `/containers/${id}/move`), body),
    onSuccess: () => {
      refresh();
      void client.invalidateQueries({ queryKey: ["plan3d"] });
    },
  });
}

export function useRetireContainer(farmId: string, id: string) {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (body: ContainerRetire) => api.post<ContainerAt>(farmPath(farmId, `/containers/${id}/retire`), body), onSuccess: refresh });
}
