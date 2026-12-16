import { useEffect, useMemo, useState } from "react";
import { Alert, Button, Group, Modal, Paper, ScrollArea, SegmentedControl, Stack, Text, TextInput, Title } from "@mantine/core";
import { useDebouncedValue } from "@mantine/hooks";
import { notifications } from "@mantine/notifications";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { NAMING_VARIABLES, namingTemplateError, type NamingKind, type NamingPreview, type NamingSector, type NamingSettings, type RenameResult } from "@fourmy/contracts";
import { api, ApiError, farmPath } from "../../app/api";
import { ErrorAlert, Loading } from "../../components/states";
import { RenamePreviewTable, useChecks } from "../parcels/RenameDialogs";

/**
 * Convention de nommage des cultures et des plantations (issue #221, lot
 * RN6) : un modèle par filière, des variables à insérer, un aperçu en
 * direct. Enregistrer ne renomme rien ; la fenêtre qui suit propose les noms
 * par défaut existants, la campagne en cours et les suivantes cochées.
 */

const SECTOR_LABELS: Record<NamingSector, string> = { fieldCrops: "Grandes cultures", vine: "Vigne" };
const KIND_LABELS: Record<NamingKind, string> = { production: "Nom des cultures", planting: "Nom des plantations" };
const KINDS: Record<NamingSector, NamingKind[]> = { fieldCrops: ["production"], vine: ["production", "planting"] };
const errorMessage = (e: unknown) => (e instanceof ApiError ? e.message : String(e));

export function NamingSettingsPanel({ farmId, canEdit }: { farmId: string; canEdit: boolean }) {
  const settings = useQuery({
    queryKey: ["naming-settings", farmId],
    queryFn: () => api.get<NamingSettings>(farmPath(farmId, "/farm/settings/naming")),
  });
  if (settings.isLoading) return <Loading />;
  if (settings.error) return <ErrorAlert error={settings.error} />;
  return <Editor farmId={farmId} canEdit={canEdit} saved={settings.data!} />;
}

function Editor({ farmId, canEdit, saved }: { farmId: string; canEdit: boolean; saved: NamingSettings }) {
  const queryClient = useQueryClient();
  const [sector, setSector] = useState<NamingSector>("fieldCrops");
  const [draft, setDraft] = useState<NamingSettings>(saved);
  const [applying, setApplying] = useState<NamingSector | null>(null);
  useEffect(() => setDraft(saved), [saved]);

  const value = (kind: NamingKind) => (kind === "planting" ? draft.vine.planting : draft[sector].production);
  const setValue = (kind: NamingKind, v: string) =>
    setDraft((d) => (kind === "planting" ? { ...d, vine: { ...d.vine, planting: v } } : { ...d, [sector]: { ...d[sector], production: v } }));
  const errors = Object.fromEntries(KINDS[sector].map((k) => [k, namingTemplateError(value(k), k)])) as Record<NamingKind, string | null>;
  const valid = KINDS[sector].every((k) => !errors[k]);
  const changed = JSON.stringify(draft) !== JSON.stringify(saved);

  const [production] = useDebouncedValue(value("production"), 300);
  const [planting] = useDebouncedValue(sector === "vine" ? value("planting") : "", 300);
  const preview = useQuery({
    queryKey: ["naming-preview", farmId, sector, production, planting],
    queryFn: () =>
      api.get<NamingPreview>(
        farmPath(farmId, `/farm/settings/naming/preview?sector=${sector}&production=${encodeURIComponent(production)}${planting ? `&planting=${encodeURIComponent(planting)}` : ""}`),
      ),
    enabled: valid,
    placeholderData: (prev) => prev,
  });

  const save = useMutation({
    mutationFn: () => api.put<NamingSettings>(farmPath(farmId, "/farm/settings/naming"), draft),
    onSuccess: (next) => {
      queryClient.setQueryData(["naming-settings", farmId], next);
      void queryClient.invalidateQueries({ queryKey: ["naming-preview", farmId] });
      setApplying(sector);
    },
    onError: (e) => notifications.show({ color: "brique", message: errorMessage(e) }),
  });

  return (
    <Paper withBorder p="md">
      <Stack>
        <Text size="sm" c="dimmed">
          Les nouvelles cultures et plantations sont nommées d'après ces modèles. Un nom saisi à la main n'est jamais changé.
        </Text>
        <SegmentedControl w="fit-content" value={sector} onChange={(v) => setSector(v as NamingSector)} data={Object.entries(SECTOR_LABELS).map(([value, label]) => ({ value, label }))} />
        {KINDS[sector].map((kind) => (
          <Stack key={kind} gap={4}>
            <TextInput label={KIND_LABELS[kind]} value={value(kind)} onChange={(e) => setValue(kind, e.currentTarget.value)} error={errors[kind]} readOnly={!canEdit} />
            {canEdit && (
              <Group gap={4}>
                {Object.entries(NAMING_VARIABLES[kind]).map(([key, label]) => (
                  <Button key={key} size="compact-xs" variant="light" color="gray" onClick={() => setValue(kind, `${value(kind)}{${key}}`)}>
                    {label}
                  </Button>
                ))}
              </Group>
            )}
          </Stack>
        ))}
        {preview.data && preview.data.examples.length > 0 && (
          <Stack gap={2} aria-label="Exemples">
            <Text size="sm" fw={600}>
              Exemples
            </Text>
            {preview.data.examples.map((e, i) => (
              <Text key={i} size="sm">
                {e.to}
                {e.from && e.from !== e.to && (
                  <Text span size="xs" c="dimmed">
                    {" "}
                    (aujourd'hui : {e.from})
                  </Text>
                )}
              </Text>
            ))}
          </Stack>
        )}
        {canEdit && (
          <Group justify="flex-end">
            <Button variant="default" disabled={!changed} onClick={() => setDraft(saved)}>
              Annuler
            </Button>
            <Button disabled={!changed || !valid} loading={save.isPending} onClick={() => save.mutate()}>
              Enregistrer
            </Button>
          </Group>
        )}
      </Stack>
      {applying && <ApplyDialog farmId={farmId} sector={applying} onClose={() => setApplying(null)} />}
    </Paper>
  );
}

/** Après l'enregistrement : noms par défaut existants à renommer d'après la nouvelle convention (F32). */
function ApplyDialog({ farmId, sector, onClose }: { farmId: string; sector: NamingSector; onClose: () => void }) {
  const queryClient = useQueryClient();
  const preview = useQuery({
    queryKey: ["naming-preview", farmId, sector, "saved"],
    queryFn: () => api.get<NamingPreview>(farmPath(farmId, `/farm/settings/naming/preview?sector=${sector}`)),
  });
  const flat = useMemo(
    () => (preview.data ? { campaigns: preview.data.parcels.flatMap((p) => p.campaigns), plantings: preview.data.parcels.flatMap((p) => p.plantings) } : undefined),
    [preview.data],
  );
  const checks = useChecks(flat);
  const apply = useMutation({
    mutationFn: () =>
      api.post<RenameResult>(farmPath(farmId, "/farm/settings/naming/apply"), {
        productions: (flat?.campaigns ?? []).flatMap((c) => c.productions.map((p) => p.id)).filter(checks.isChecked),
        plantings: (flat?.plantings ?? []).map((p) => p.id).filter(checks.isChecked),
      }),
    onSuccess: (r) => {
      notifications.show({ color: "lichen", message: `${r.renamed} nom${r.renamed > 1 ? "s" : ""} changé${r.renamed > 1 ? "s" : ""}.` });
      void queryClient.invalidateQueries();
      onClose();
    },
    onError: (e) => notifications.show({ color: "brique", message: errorMessage(e) }),
  });
  const total = preview.data?.total ?? 0;
  return (
    <Modal opened onClose={onClose} title="Renommer les noms existants ?" size="xl">
      <Stack>
        {preview.isLoading && <Loading />}
        {preview.error && <Alert color="brique">{errorMessage(preview.error)}</Alert>}
        {preview.data && total === 0 && <Text size="sm">Convention enregistrée. Aucun nom existant ne change.</Text>}
        {preview.data && total > 0 && (
          <>
            <Text size="sm" c="dimmed">
              Convention enregistrée. {total} nom{total > 1 ? "s" : ""} par défaut suivrai{total > 1 ? "ent" : "t"} la nouvelle convention. Les campagnes passées ne sont pas cochées.
            </Text>
            <ScrollArea.Autosize mah={480}>
              <Stack gap="md">
                {preview.data.parcels.map((p) => (
                  <div key={p.id}>
                    <Title order={5}>{p.name}</Title>
                    <RenamePreviewTable preview={{ parcel: null, campaigns: p.campaigns, plantings: p.plantings }} checks={checks} />
                  </div>
                ))}
              </Stack>
            </ScrollArea.Autosize>
          </>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Ne rien renommer
          </Button>
          {total > 0 && (
            <Button loading={apply.isPending} onClick={() => apply.mutate()}>
              Renommer les noms cochés
            </Button>
          )}
        </Group>
      </Stack>
    </Modal>
  );
}
