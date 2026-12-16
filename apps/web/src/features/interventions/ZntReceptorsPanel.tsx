import { lazy, Suspense, useMemo, useState } from "react";
import { Alert, Badge, Button, Group, Paper, SegmentedControl, Select, Stack, Switch, Text, TextInput, Title } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { RefreshCw } from "lucide-react";
import type { FeatureCollection, Geometry, Polygon } from "geojson";
import { RECEPTOR_CATEGORY_LABELS, type ReceptorCategory, type ZntReceptorProperties, type ZntReceptors, type ZntReceptorWrite } from "@fourmy/contracts";
import { api, ApiError, farmPath } from "../../app/api";
import { useAt } from "../../app/at";
import { useSnapshot } from "../../app/queries";
import { MapBoundary } from "../../components/MapBoundary";
import { Loading } from "../../components/states";
import { RECEPTOR_COLORS } from "./ZntReceptorsMap";

const ZntReceptorsMap = lazy(() => import("./ZntReceptorsMap").then((m) => ({ default: m.ZntReceptorsMap })));

const CATEGORIES = Object.entries(RECEPTOR_CATEGORY_LABELS).map(([value, label]) => ({ value, label }));
const SOURCE_LABELS: Record<ZntReceptorProperties["source"], string> = {
  ign_building: "Bâtiment IGN",
  ign_activity: "Établissement IGN",
  manual: "Saisi par la ferme",
  place: "Bâtiment de la ferme",
};
const dateTime = (iso: string) => new Date(iso).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" });

export function useZntReceptors(farmId: string, all: boolean) {
  return useQuery({
    queryKey: ["znt-receptors", farmId, all],
    queryFn: () => api.get<ZntReceptors>(farmPath(farmId, `/phyto/znt/receptors${all ? "?all=1" : ""}`)),
    staleTime: 5 * 60_000,
  });
}

/**
 * Bâtiments sensibles autour des parcelles (issue #222, F2 à F4) : chargés de
 * la BD TOPO de l'IGN, à reclasser, ignorer ou compléter (école, hôpital,
 * maison de retraite que l'IGN ne connaît pas).
 */
export function ZntReceptorsPanel({ farmId, canEdit }: { farmId: string; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const { at } = useAt();
  const snap = useSnapshot(farmId, at);
  const [all, setAll] = useState(false);
  const receptors = useZntReceptors(farmId, all);
  const [selected, setSelected] = useState<ZntReceptorProperties | null>(null);
  const [adding, setAdding] = useState<null | { mode: "point" | "draw"; category: ReceptorCategory; name: string; geometry: ZntReceptorWrite["geometry"] | null }>(null);

  const parcels = useMemo<FeatureCollection>(
    () => ({ type: "FeatureCollection", features: (snap.data?.landParcels ?? []).map((p) => ({ type: "Feature", geometry: p.version.shape as unknown as Geometry, properties: { id: p.id } })) }),
    [snap.data],
  );
  const shown = useMemo<FeatureCollection>(() => {
    const base = (receptors.data ?? { type: "FeatureCollection", features: [] }) as unknown as FeatureCollection;
    if (!adding?.geometry) return base;
    return { ...base, features: [...base.features, { type: "Feature", geometry: adding.geometry as Geometry, properties: { id: "__new", category: adding.category, ignored: false } }] };
  }, [receptors.data, adding]);
  const counts = useMemo(() => {
    const c: Record<string, number> = {};
    for (const f of receptors.data?.features ?? []) {
      const k = f.properties.ignored ? "ignored" : f.properties.category;
      c[k] = (c[k] ?? 0) + 1;
    }
    return c;
  }, [receptors.data]);

  const refresh = () => queryClient.invalidateQueries({ queryKey: ["znt-receptors", farmId] });
  const onError = (e: unknown) => notifications.show({ color: "brique", message: e instanceof ApiError ? e.message : String(e) });
  const sync = useMutation({
    mutationFn: () => api.post<{ items: number }>(farmPath(farmId, "/phyto/znt/sync"), {}),
    onSuccess: (r) => {
      notifications.show({ color: "lichen", message: `Bâtiments rechargés depuis l'IGN (${r?.items ?? 0} objets).` });
      void refresh();
    },
    onError,
  });
  const override = useMutation({
    mutationFn: ({ ignId, category }: { ignId: string; category: ReceptorCategory | null | "restore" }) =>
      category === "restore"
        ? api.delete(farmPath(farmId, `/phyto/znt/overrides/${encodeURIComponent(ignId)}`))
        : api.put(farmPath(farmId, `/phyto/znt/overrides/${encodeURIComponent(ignId)}`), { category }),
    onSuccess: () => {
      setSelected(null);
      void refresh();
    },
    onError,
  });
  const remove = useMutation({
    mutationFn: (id: string) => api.delete(farmPath(farmId, `/phyto/znt/receptors/${encodeURIComponent(id)}`)),
    onSuccess: () => {
      setSelected(null);
      void refresh();
    },
    onError,
  });
  const create = useMutation({
    mutationFn: (body: ZntReceptorWrite) => api.post(farmPath(farmId, "/phyto/znt/receptors"), body),
    onSuccess: () => {
      setAdding(null);
      notifications.show({ color: "lichen", message: "Lieu ajouté." });
      void refresh();
    },
    onError,
  });

  const sel = selected;
  const isIgn = sel && (sel.source === "ign_building" || sel.source === "ign_activity");
  const syncInfo = receptors.data?.sync;

  return (
    <Paper withBorder p="md" aria-label="Bâtiments sensibles">
      <Group justify="space-between" mb={4}>
        <Title order={4}>Bâtiments sensibles autour des parcelles</Title>
        {canEdit && (
          <Button size="xs" variant="default" leftSection={<RefreshCw size={14} aria-hidden />} loading={sync.isPending} onClick={() => sync.mutate()}>
            Recharger depuis l'IGN
          </Button>
        )}
      </Group>
      <Text size="sm" c="dimmed" mb="xs">
        {syncInfo
          ? `Dernier chargement IGN : ${dateTime(syncInfo.syncedAt)}, ${syncInfo.items} objets. Rechargé automatiquement tous les 30 jours.`
          : "Bâtiments IGN pas encore chargés : la distance aux bâtiments n'est pas vérifiée."}
      </Text>
      {syncInfo?.lastError && (
        <Alert color="paille" variant="light" mb="xs">
          Le dernier chargement a échoué ({syncInfo.lastError}) ; les bâtiments déjà chargés restent utilisés.
        </Alert>
      )}
      <Group gap="xs" mb="xs">
        {(["dwelling", "vulnerable", "livestock", "other", "ignored"] as const).map((k) => (
          <Badge key={k} variant="dot" color={RECEPTOR_COLORS[k]} styles={{ root: { textTransform: "none" } }}>
            {k === "ignored" ? "Ignoré" : RECEPTOR_CATEGORY_LABELS[k]} ({counts[k] ?? 0})
          </Badge>
        ))}
        <Switch size="xs" label="Montrer les autres bâtiments" checked={all} onChange={(e) => setAll(e.currentTarget.checked)} />
      </Group>
      <MapBoundary>
        <Suspense fallback={<Loading />}>
          <ZntReceptorsMap
            receptors={shown}
            parcels={parcels}
            selected={sel?.id ?? null}
            mode={adding ? adding.mode : "select"}
            onSelect={setSelected}
            onPoint={(c) => adding && setAdding({ ...adding, geometry: { type: "Point", coordinates: c } })}
            onDrawn={(p: Polygon | null) => adding && setAdding({ ...adding, geometry: p ? { type: "Polygon", coordinates: p.coordinates as never } : null })}
          />
        </Suspense>
      </MapBoundary>

      {sel && !adding && (
        <Stack gap="xs" mt="sm" aria-label="Objet choisi">
          <Text size="sm" fw={500}>
            {sel.name ?? sel.ignUsage ?? RECEPTOR_CATEGORY_LABELS[sel.category]} · {SOURCE_LABELS[sel.source]}
          </Text>
          <Text size="xs" c="dimmed">
            {sel.ignored ? "Ignoré : aucune ZNT." : RECEPTOR_CATEGORY_LABELS[sel.category]}
            {sel.ignCategory ? ` (IGN : ${RECEPTOR_CATEGORY_LABELS[sel.ignCategory]})` : ""}
          </Text>
          {canEdit && isIgn && (
            <Group gap="xs">
              <Select
                size="xs"
                w={300}
                aria-label="Reclasser"
                data={CATEGORIES}
                value={sel.ignored ? null : sel.category}
                onChange={(v) => v && override.mutate({ ignId: sel.id, category: v as ReceptorCategory })}
              />
              {!sel.ignored && (
                <Button size="xs" variant="default" loading={override.isPending} onClick={() => override.mutate({ ignId: sel.id, category: null })}>
                  Ignorer
                </Button>
              )}
              {(sel.ignored || sel.ignCategory) && (
                <Button size="xs" variant="subtle" loading={override.isPending} onClick={() => override.mutate({ ignId: sel.id, category: "restore" })}>
                  Revenir au classement IGN
                </Button>
              )}
            </Group>
          )}
          {canEdit && sel.source === "manual" && (
            <Group>
              <Button size="xs" variant="default" color="brique" loading={remove.isPending} onClick={() => remove.mutate(sel.id)}>
                Supprimer ce lieu
              </Button>
            </Group>
          )}
          {sel.source === "place" && <Text size="xs">Usage modifiable sur la fiche du bâtiment (Stocks › Bâtiments).</Text>}
        </Stack>
      )}

      {canEdit && !adding && (
        <Group mt="sm">
          <Button size="xs" variant="default" onClick={() => { setSelected(null); setAdding({ mode: "point", category: "vulnerable", name: "", geometry: null }); }}>
            Ajouter un lieu
          </Button>
        </Group>
      )}
      {adding && (
        <Stack gap="xs" mt="sm" aria-label="Nouveau lieu">
          <Group gap="sm" align="flex-end">
            <Select size="xs" w={300} label="Catégorie" data={CATEGORIES} value={adding.category} onChange={(v) => v && setAdding({ ...adding, category: v as ReceptorCategory })} />
            <TextInput size="xs" w={240} label="Libellé" placeholder="École, crèche…" value={adding.name} onChange={(e) => setAdding({ ...adding, name: e.currentTarget.value })} />
            <SegmentedControl
              size="xs"
              value={adding.mode}
              onChange={(v) => setAdding({ ...adding, mode: v as "point" | "draw", geometry: null })}
              data={[
                { value: "point", label: "Pointer" },
                { value: "draw", label: "Dessiner le contour" },
              ]}
            />
          </Group>
          <Text size="xs" c="dimmed">
            {adding.mode === "point" ? "Cliquez sur la carte à l'emplacement du lieu." : "Tracez le contour du lieu sur la carte."} Un libellé d'établissement, jamais le nom d'une personne.
          </Text>
          <Group gap="xs">
            <Button
              size="xs"
              disabled={!adding.geometry}
              loading={create.isPending}
              onClick={() => create.mutate({ category: adding.category, name: adding.name.trim() || null, geometry: adding.geometry! })}
            >
              Enregistrer le lieu
            </Button>
            <Button size="xs" variant="subtle" onClick={() => setAdding(null)}>
              Annuler
            </Button>
          </Group>
        </Stack>
      )}
    </Paper>
  );
}
