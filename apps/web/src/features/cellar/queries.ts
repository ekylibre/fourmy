import { useMutation, useQueryClient } from "@tanstack/react-query";
import type { ContainerAt, ContainerBatch, ContainerCreate, ContainerRetire, ContainerUpdate } from "@fourmy/contracts";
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

export function useRetireContainer(farmId: string, id: string) {
  const refresh = useRefresh();
  return useMutation({ mutationFn: (body: ContainerRetire) => api.post<ContainerAt>(farmPath(farmId, `/containers/${id}/retire`), body), onSuccess: refresh });
}
