import { useEffect, useMemo, useState } from "react";
import { Alert, Badge, Button, Checkbox, Group, Modal, Stack, Table, Text, TextInput, Tooltip } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { TriangleAlert } from "lucide-react";
import type { NameMode, RenamePreview, RenamePreviewPlanting, RenameResult } from "@fourmy/contracts";
import { api, ApiError, farmPath } from "../../app/api";
import { useFarm } from "../../app/farm";

/**
 * Renommer une parcelle, une culture ou une plantation (issue #221,
 * claudedocs/conception_renommage_parcelles.md §6). L'aperçu vient de l'API ;
 * l'utilisateur coche ce qu'il renomme en cascade ; le serveur recalcule les
 * noms des lignes cochées.
 */

const errorMessage = (e: unknown) => (e instanceof ApiError ? e.message : String(e));

/** Après un renommage : tout ce qui affiche un nom (fiche, carte, assolement, vigne, registres). */
function useRenamed(onClose: () => void) {
  const queryClient = useQueryClient();
  return (r: RenameResult) => {
    notifications.show({ color: "lichen", message: r.renamed ? `${r.renamed} nom${r.renamed > 1 ? "s" : ""} changé${r.renamed > 1 ? "s" : ""}.` : "Aucun nom changé." });
    void queryClient.invalidateQueries();
    onClose();
  };
}

/** Cases cochées : celles proposées par l'aperçu, modifiées par l'utilisateur (gardées d'un aperçu à l'autre). */
export function useChecks(preview: Pick<RenamePreview, "campaigns" | "plantings"> | undefined) {
  const [overrides, setOverrides] = useState<Map<string, boolean>>(new Map());
  const defaults = useMemo(() => {
    const m = new Map<string, boolean>();
    for (const c of preview?.campaigns ?? []) for (const p of c.productions) m.set(p.id, p.checked);
    for (const p of preview?.plantings ?? []) m.set(p.id, p.checked);
    return m;
  }, [preview]);
  const isChecked = (id: string) => overrides.get(id) ?? defaults.get(id) ?? false;
  const set = (ids: string[], value: boolean) =>
    setOverrides((o) => {
      const next = new Map(o);
      for (const id of ids) next.set(id, value);
      return next;
    });
  return { isChecked, set };
}
type Checks = ReturnType<typeof useChecks>;

const ManualBadge = ({ mode }: { mode: NameMode }) =>
  mode === "manual" ? (
    <Badge size="xs" variant="light" color="gray">
      saisi à la main
    </Badge>
  ) : null;

function PlantingRows({ list, checks }: { list: RenamePreviewPlanting[]; checks: Checks }) {
  return list.map((p) => (
    <Table.Tr key={p.id}>
      <Table.Td pl="lg">
        <Checkbox aria-label={`Renommer la plantation ${p.from ?? p.variety}`} checked={checks.isChecked(p.id)} onChange={(e) => checks.set([p.id], e.currentTarget.checked)} disabled={!p.to} />
      </Table.Td>
      <Table.Td>
        <Group gap={6}>
          <Text size="sm">{p.from ?? p.variety}</Text>
          <ManualBadge mode={p.mode} />
        </Group>
      </Table.Td>
      <Table.Td>
        <Text size="sm" c={checks.isChecked(p.id) ? undefined : "dimmed"}>
          {p.to ?? "—"}
        </Text>
      </Table.Td>
    </Table.Tr>
  ));
}

/** Tableau de la cascade : cultures par campagne, plantations sous leur culture de vigne. */
export function RenamePreviewTable({ preview, checks, showProductions = true }: { preview: RenamePreview; checks: Checks; showProductions?: boolean }) {
  const plantingsOf = (productionId: string | null) => preview.plantings.filter((p) => p.productionId === productionId);
  const loose = showProductions ? plantingsOf(null) : preview.plantings;
  return (
    <Table withRowBorders={false} verticalSpacing={4}>
      <Table.Thead>
        <Table.Tr>
          <Table.Th w={40} />
          <Table.Th>Nom actuel</Table.Th>
          <Table.Th>Nom proposé</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {showProductions &&
          preview.campaigns.map((c) => {
            const ids = [...c.productions.map((p) => p.id), ...c.productions.flatMap((p) => plantingsOf(p.id).map((x) => x.id))];
            const all = ids.every((id) => checks.isChecked(id));
            return [
              <Table.Tr key={`campaign-${c.year}`}>
                <Table.Td>
                  <Checkbox aria-label={`Tout cocher pour ${c.year}`} checked={all} indeterminate={!all && ids.some((id) => checks.isChecked(id))} onChange={() => checks.set(ids, !all)} />
                </Table.Td>
                <Table.Td colSpan={2}>
                  <Text fw={600} size="sm">
                    Campagne {c.year}
                    {c.current ? " (en cours)" : ""}
                  </Text>
                </Table.Td>
              </Table.Tr>,
              ...c.productions.flatMap((p) => [
                <Table.Tr key={p.id}>
                  <Table.Td>
                    <Checkbox aria-label={`Renommer la culture ${p.from}`} checked={checks.isChecked(p.id)} onChange={(e) => checks.set([p.id], e.currentTarget.checked)} />
                  </Table.Td>
                  <Table.Td>
                    <Group gap={6}>
                      <Text size="sm">{p.from}</Text>
                      <ManualBadge mode={p.mode} />
                    </Group>
                  </Table.Td>
                  <Table.Td>
                    <Group gap={6}>
                      <Text size="sm" c={checks.isChecked(p.id) ? undefined : "dimmed"}>
                        {p.to}
                      </Text>
                      {p.duplicate && (
                        <Tooltip label="Deux cultures porteraient ce nom : renseignez la date de semis ou renommez-en une.">
                          <TriangleAlert size={14} color="var(--mantine-color-paille-6)" aria-label="Nom en double" />
                        </Tooltip>
                      )}
                    </Group>
                  </Table.Td>
                </Table.Tr>,
                <PlantingRows key={`${p.id}-plantings`} list={plantingsOf(p.id)} checks={checks} />,
              ]),
            ];
          })}
        {showProductions && loose.length > 0 && (
          <Table.Tr>
            <Table.Td />
            <Table.Td colSpan={2}>
              <Text fw={600} size="sm">
                Plantations
              </Text>
            </Table.Td>
          </Table.Tr>
        )}
        <PlantingRows list={loose} checks={checks} />
      </Table.Tbody>
    </Table>
  );
}

/** Fenêtre « Renommer la parcelle », avec la cascade sur ses cultures et ses plantations. */
export function RenameParcelDialog({ parcelId, name, opened, onClose }: { parcelId: string; name: string; opened: boolean; onClose: () => void }) {
  const farm = useFarm();
  const [value, setValue] = useState(name);
  useEffect(() => {
    if (opened) setValue(name);
  }, [opened, name]);
  const [debounced] = useDebouncedValue(value.trim(), 300);
  const preview = useQuery({
    queryKey: ["rename-preview", "parcel", farm.id, parcelId, debounced],
    queryFn: () => api.get<RenamePreview>(farmPath(farm.id, `/land-parcels/${parcelId}/rename-preview?name=${encodeURIComponent(debounced)}`)),
    enabled: opened && debounced.length > 0,
    placeholderData: (prev) => prev,
  });
  const checks = useChecks(preview.data);
  const done = useRenamed(onClose);
  const rename = useMutation({
    mutationFn: (cascade: boolean) => {
      const p = preview.data;
      const productions = cascade ? (p?.campaigns ?? []).flatMap((c) => c.productions.map((x) => x.id)).filter(checks.isChecked) : [];
      const plantings = cascade ? (p?.plantings ?? []).map((x) => x.id).filter(checks.isChecked) : [];
      return api.post<RenameResult>(farmPath(farm.id, `/land-parcels/${parcelId}/rename`), { name: value.trim(), productions, plantings });
    },
    onSuccess: done,
    onError: (e) => notifications.show({ color: "brique", message: errorMessage(e) }),
  });
  const empty = value.trim().length === 0;
  const hasCascade = !!preview.data && (preview.data.campaigns.length > 0 || preview.data.plantings.length > 0);
  return (
    <Modal opened={opened} onClose={onClose} title="Renommer la parcelle" size="xl">
      <Stack>
        <TextInput label="Nouveau nom" value={value} onChange={(e) => setValue(e.currentTarget.value)} error={empty ? "Le nom ne peut pas être vide." : undefined} data-autofocus />
        {preview.error && <Alert color="brique">{errorMessage(preview.error)}</Alert>}
        {hasCascade && (
          <>
            <Text size="sm" c="dimmed">
              Cochez les cultures et les plantations à renommer d'après le nouveau nom. Les noms saisis à la main ne sont pas cochés.
            </Text>
            <RenamePreviewTable preview={preview.data!} checks={checks} />
          </>
        )}
        <Group justify="flex-end">
          {hasCascade && (
            <Button variant="default" disabled={empty} loading={rename.isPending && rename.variables === false} onClick={() => rename.mutate(false)}>
              Renommer seulement la parcelle
            </Button>
          )}
          <Button disabled={empty} loading={rename.isPending && rename.variables !== false} onClick={() => rename.mutate(true)}>
            Renommer
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** Fenêtre « Renommer la culture » : nom saisi, ou retour au nom par défaut ; cascade sur ses plantations. */
export function RenameProductionDialog({ productionId, name, mode, opened, onClose }: { productionId: string; name: string; mode: NameMode; opened: boolean; onClose: () => void }) {
  const farm = useFarm();
  const [value, setValue] = useState(name);
  const [reset, setReset] = useState(false);
  useEffect(() => {
    if (opened) {
      setValue(name);
      setReset(false);
    }
  }, [opened, name]);
  const [debounced] = useDebouncedValue(value.trim(), 300);
  const query = reset ? "mode=default" : `name=${encodeURIComponent(debounced)}`;
  const preview = useQuery({
    queryKey: ["rename-preview", "production", farm.id, productionId, query],
    queryFn: () => api.get<RenamePreview>(farmPath(farm.id, `/productions/${productionId}/rename-preview?${query}`)),
    enabled: opened && (reset || debounced.length > 0),
    placeholderData: (prev) => prev,
  });
  const checks = useChecks(preview.data);
  const done = useRenamed(onClose);
  const rename = useMutation({
    mutationFn: () =>
      api.post<RenameResult>(farmPath(farm.id, `/productions/${productionId}/rename`), {
        name: reset ? null : value.trim(),
        plantings: (preview.data?.plantings ?? []).map((p) => p.id).filter(checks.isChecked),
      }),
    onSuccess: done,
    onError: (e) => notifications.show({ color: "brique", message: errorMessage(e) }),
  });
  const proposed = preview.data?.campaigns[0]?.productions[0]?.to;
  const empty = !reset && value.trim().length === 0;
  return (
    <Modal opened={opened} onClose={onClose} title="Renommer la culture" size="lg">
      <Stack>
        <TextInput
          label="Nom de la culture"
          value={reset ? (proposed ?? "") : value}
          onChange={(e) => {
            setReset(false);
            setValue(e.currentTarget.value);
          }}
          description={reset ? "Nom par défaut, d'après la parcelle et la convention de la ferme." : mode === "manual" ? "Nom saisi à la main." : undefined}
          error={empty ? "Le nom ne peut pas être vide." : undefined}
          data-autofocus
        />
        {mode === "manual" && !reset && (
          <Button variant="subtle" size="compact-sm" w="fit-content" onClick={() => setReset(true)}>
            Revenir au nom par défaut
          </Button>
        )}
        {preview.error && <Alert color="brique">{errorMessage(preview.error)}</Alert>}
        {!!preview.data?.plantings.length && (
          <>
            <Text size="sm" c="dimmed">
              Plantations de cette culture à renommer d'après son nouveau nom :
            </Text>
            <RenamePreviewTable preview={preview.data} checks={checks} showProductions={false} />
          </>
        )}
        <Group justify="flex-end">
          <Button disabled={empty} loading={rename.isPending} onClick={() => rename.mutate()}>
            Renommer
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}

/** Fenêtre « Renommer la plantation » : nom saisi, ou retour au nom par défaut. */
export function RenamePlantingDialog({ plantingId, name, mode, opened, onClose }: { plantingId: string; name: string; mode: NameMode; opened: boolean; onClose: () => void }) {
  const farm = useFarm();
  const [value, setValue] = useState(name);
  useEffect(() => {
    if (opened) setValue(name);
  }, [opened, name]);
  const done = useRenamed(onClose);
  const rename = useMutation({
    mutationFn: (to: string | null) => api.post<RenameResult>(farmPath(farm.id, `/vine/plantings/${plantingId}/rename`), { name: to }),
    onSuccess: done,
    onError: (e) => notifications.show({ color: "brique", message: errorMessage(e) }),
  });
  const empty = value.trim().length === 0;
  return (
    <Modal opened={opened} onClose={onClose} title="Renommer la plantation">
      <Stack>
        <TextInput label="Nom de la plantation" value={value} onChange={(e) => setValue(e.currentTarget.value)} error={empty ? "Le nom ne peut pas être vide." : undefined} data-autofocus />
        <Group justify="space-between">
          {mode === "manual" ? (
            <Button variant="subtle" loading={rename.isPending && rename.variables === null} onClick={() => rename.mutate(null)}>
              Revenir au nom par défaut
            </Button>
          ) : (
            <span />
          )}
          <Button disabled={empty} loading={rename.isPending && rename.variables !== null} onClick={() => rename.mutate(value.trim())}>
            Renommer
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
