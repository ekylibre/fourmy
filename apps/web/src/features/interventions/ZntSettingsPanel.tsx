import { useEffect, useMemo, useState } from "react";
import { ActionIcon, Button, Checkbox, Group, NumberInput, Paper, SegmentedControl, Select, Stack, Switch, Table, Text, TextInput, Title } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { Trash2 } from "lucide-react";
import { DEFAULT_ZNT_SETTINGS, isHighCrop } from "@fourmy/domain";
import type { FarmZntSettingsDto, FarmZntSettingsResponse } from "@fourmy/contracts";
import { api, ApiError, farmPath } from "../../app/api";
import { useActivities, usePhytoArticles } from "../../app/queries";

/**
 * Réglage de la ZNT riverains et bâtiments (issue #222, F5 à F9) : charte
 * départementale, distances des bâtiments de la ferme et des lieux
 * vulnérables, distances par produit, cultures hautes par activité.
 */

export function useZntSettings(farmId: string, enabled = true) {
  return useQuery({
    queryKey: ["settings-znt", farmId],
    queryFn: () => api.get<FarmZntSettingsResponse>(farmPath(farmId, "/settings/znt")),
    enabled,
    staleTime: 10 * 60_000,
  });
}

const DEFAULTS: FarmZntSettingsDto = { ...DEFAULT_ZNT_SETTINGS, products: {}, highCropActivities: {} } as FarmZntSettingsDto;

function Meters({ label, value, onChange, disabled, help }: { label: string; value: number; onChange: (v: number) => void; disabled: boolean; help?: string }) {
  return (
    <NumberInput label={label} description={help} size="xs" w={200} value={value} min={0} max={200} suffix=" m" disabled={disabled} onChange={(v) => typeof v === "number" && onChange(v)} />
  );
}

export function ZntSettingsPanel({ farmId, canEdit }: { farmId: string; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const settings = useZntSettings(farmId);
  const articles = usePhytoArticles(farmId);
  const activities = useActivities(farmId, new Date().getFullYear());
  const [form, setForm] = useState<FarmZntSettingsDto>(DEFAULTS);
  const [newAmm, setNewAmm] = useState<string | null>(null);
  useEffect(() => {
    if (settings.data) setForm(settings.data.settings);
  }, [settings.data]);
  const done = (message: string) => (data: FarmZntSettingsResponse) => {
    queryClient.setQueryData(["settings-znt", farmId], data);
    notifications.show({ color: "lichen", message });
  };
  const onError = (e: unknown) => notifications.show({ color: "brique", message: e instanceof ApiError ? e.message : String(e) });
  const save = useMutation({ mutationFn: () => api.put<FarmZntSettingsResponse>(farmPath(farmId, "/settings/znt"), form), onSuccess: done("Réglage de la ZNT enregistré."), onError });
  const reset = useMutation({
    mutationFn: async () => (await api.delete<FarmZntSettingsResponse>(farmPath(farmId, "/settings/znt")))!,
    onSuccess: done("Règles nationales rétablies."),
    onError,
  });
  const off = !canEdit;
  const changed = JSON.stringify(form) !== JSON.stringify(settings.data?.settings);
  const set = (part: Partial<FarmZntSettingsDto>) => setForm((f) => ({ ...f, ...part }));

  // Produits de la ferme avec un n° AMM, pour les distances par produit.
  const byAmm = useMemo(() => {
    const m = new Map<string, string>();
    for (const a of articles.data?.items ?? []) if (a.amm && !m.has(a.amm)) m.set(a.amm, a.product?.name ?? a.name);
    return m;
  }, [articles.data]);
  const productRows = Object.entries(form.products);
  const setProduct = (amm: string, part: Partial<FarmZntSettingsDto["products"][string]>) =>
    set({ products: { ...form.products, [amm]: { ...form.products[amm], ...part } } });
  const removeProduct = (amm: string) => {
    const rest = { ...form.products };
    delete rest[amm];
    set({ products: rest });
  };
  const choices = [...byAmm].filter(([amm]) => !form.products[amm]).map(([amm, name]) => ({ value: amm, label: `${name} (${amm})` }));

  return (
    <Paper withBorder p="md" aria-label="ZNT riverains et bâtiments">
      <Title order={4} mb={4}>
        ZNT riverains et bâtiments
      </Title>
      <Text size="sm" c="dimmed" mb="md">
        Distances à tenir entre la zone traitée et les bâtiments habités, les lieux accueillant des personnes vulnérables et les bâtiments de la ferme. Règles appliquées : {settings.data?.rulesVersion ?? "…"}.
      </Text>
      <Stack gap="md">
        <Switch
          label="Charte d'engagements départementale approuvée"
          description="Avec un pulvérisateur anti-dérive, la charte permet de réduire la distance riverains (10 m → 5 m, 5 m → 3 m). Jamais pour les produits les plus dangereux ni les lieux vulnérables."
          checked={!!form.charter}
          disabled={off}
          onChange={(e) => set({ charter: e.currentTarget.checked ? { department: "", approvedOn: null } : null })}
        />
        {form.charter && (
          <Group gap="sm">
            <TextInput label="Département" size="xs" w={200} value={form.charter.department} disabled={off} onChange={(e) => set({ charter: { ...form.charter!, department: e.currentTarget.value } })} />
            <TextInput label="Approuvée le" type="date" size="xs" w={160} value={form.charter.approvedOn ?? ""} disabled={off} onChange={(e) => set({ charter: { ...form.charter!, approvedOn: e.currentTarget.value || null } })} />
          </Group>
        )}
        <Stack gap={4}>
          <Text size="sm" fw={500}>
            Habitations de la ferme
          </Text>
          <Group gap="sm" align="flex-end">
            <SegmentedControl
              size="xs"
              disabled={off}
              value={form.farmDwelling === "rule" ? "rule" : "fixed"}
              onChange={(v) => set({ farmDwelling: v === "rule" ? "rule" : 0 })}
              data={[
                { value: "rule", label: "Règle riverains" },
                { value: "fixed", label: "Distance fixe" },
              ]}
            />
            {form.farmDwelling !== "rule" && <Meters label="Distance" value={form.farmDwelling} disabled={off} onChange={(v) => set({ farmDwelling: v })} />}
          </Group>
        </Stack>
        <Group gap="md" align="flex-start">
          <Meters label="Lieux vulnérables" help="Arrêté préfectoral ; jamais moins que la règle riverains." value={form.vulnerableM} disabled={off} onChange={(v) => set({ vulnerableM: v })} />
          <Meters label="Bâtiments d'élevage" help="0 : pas de distance." value={form.livestockM} disabled={off} onChange={(v) => set({ livestockM: v })} />
          <Meters label="Autres bâtiments" help="0 : pas de distance." value={form.otherM} disabled={off} onChange={(v) => set({ otherM: v })} />
        </Group>

        <Stack gap={4}>
          <Text size="sm" fw={500}>
            Distances par produit
          </Text>
          <Text size="xs" c="dimmed">
            Distance fixée par l'autorisation (AMM, jamais réduite), perturbateur endocrinien (20 m), ou distance plus grande choisie par la ferme.
          </Text>
          {productRows.length > 0 && (
            <Table withTableBorder fz="sm" aria-label="Distances par produit">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Produit</Table.Th>
                  <Table.Th>Distance AMM</Table.Th>
                  <Table.Th>Perturbateur endocrinien</Table.Th>
                  <Table.Th>Distance de la ferme</Table.Th>
                  <Table.Th />
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {productRows.map(([amm, p]) => (
                  <Table.Tr key={amm}>
                    <Table.Td>{byAmm.get(amm) ?? amm}</Table.Td>
                    <Table.Td>
                      <NumberInput aria-label={`Distance AMM de ${amm}`} size="xs" w={100} min={0} max={200} suffix=" m" value={p.authorizationM ?? ""} disabled={off} onChange={(v) => setProduct(amm, { authorizationM: typeof v === "number" ? v : null })} />
                    </Table.Td>
                    <Table.Td>
                      <Checkbox aria-label={`Perturbateur endocrinien : ${amm}`} checked={!!p.endocrine} disabled={off} onChange={(e) => setProduct(amm, { endocrine: e.currentTarget.checked })} />
                    </Table.Td>
                    <Table.Td>
                      <NumberInput aria-label={`Distance de la ferme pour ${amm}`} size="xs" w={100} min={0} max={200} suffix=" m" value={p.extraM ?? ""} disabled={off} onChange={(v) => setProduct(amm, { extraM: typeof v === "number" ? v : null })} />
                    </Table.Td>
                    <Table.Td>
                      {canEdit && (
                        <ActionIcon variant="subtle" color="gray" aria-label={`Retirer ${amm}`} onClick={() => removeProduct(amm)}>
                          <Trash2 size={14} />
                        </ActionIcon>
                      )}
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          )}
          {canEdit && (
            <Group gap="xs" align="flex-end">
              <Select size="xs" w={320} placeholder="Produit de la ferme" aria-label="Produit à régler" searchable data={choices} value={newAmm} onChange={setNewAmm} nothingFoundMessage="Aucun produit" />
              <Button
                size="xs"
                variant="default"
                disabled={!newAmm}
                onClick={() => {
                  set({ products: { ...form.products, [newAmm!]: {} } });
                  setNewAmm(null);
                }}
              >
                Ajouter
              </Button>
            </Group>
          )}
        </Stack>

        <Stack gap={4}>
          <Text size="sm" fw={500}>
            Cultures hautes
          </Text>
          <Text size="xs" c="dimmed">
            Vigne, arboriculture et petits fruits : 10 m au lieu de 5 m. Reconnues d'après la culture ; corrigez une activité si besoin.
          </Text>
          <Group gap="md">
            {(activities.data?.items ?? [])
              .filter((a) => !a.suspended)
              .map((a) => {
                const auto = isHighCrop(a.cultivation ? [a.cultivation] : null);
                const value = form.highCropActivities[a.id] ?? auto;
                return (
                  <Checkbox
                    key={a.id}
                    label={a.name}
                    checked={value}
                    disabled={off}
                    onChange={(e) => {
                      const rest = { ...form.highCropActivities };
                      delete rest[a.id];
                      const v = e.currentTarget.checked;
                      set({ highCropActivities: v === auto ? rest : { ...rest, [a.id]: v } });
                    }}
                  />
                );
              })}
          </Group>
        </Stack>
      </Stack>
      {canEdit && (
        <Group mt="md" gap="xs">
          <Button variant="default" disabled={!changed || (!!form.charter && !form.charter.department.trim())} loading={save.isPending} onClick={() => save.mutate()}>
            Enregistrer
          </Button>
          <Button variant="subtle" disabled={settings.data?.isDefault !== false} loading={reset.isPending} onClick={() => reset.mutate()}>
            Revenir aux règles nationales
          </Button>
        </Group>
      )}
    </Paper>
  );
}
