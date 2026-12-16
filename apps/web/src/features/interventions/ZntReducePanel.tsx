import { useState } from "react";
import { Alert, Button, Group, Paper, Stack, Table, Text } from "@mantine/core";
import { useMutation } from "@tanstack/react-query";
import { Scissors } from "lucide-react";
import type { ComplianceResult, ZntReduceResult } from "@fourmy/contracts";
import { api, farmPath } from "../../app/api";
import { errorMessage } from "../../components/RouteError";

export type ReceptorWidth = { category: "dwelling" | "farm_dwelling" | "vulnerable" | "livestock" | "other"; distanceM: number };

/** Marque d'une zone travaillée réduite de la ZNT (#222), gardée sur la cible. */
export interface ZntReductionMark {
  at: string;
  waterM: number | null;
  receptorZnt: ReceptorWidth[];
  fromM2: number;
}

/** ZNT bâtiments la plus exigeante des produits contrôlés, par catégorie. */
export function strictestReceptorZnt(result: ComplianceResult | null): ReceptorWidth[] {
  const by = new Map<ReceptorWidth["category"], number>();
  for (const c of result?.checks ?? [])
    for (const r of (c.receptorZnt ?? []) as ReceptorWidth[]) by.set(r.category, Math.max(by.get(r.category) ?? 0, r.distanceM));
  return [...by].filter(([, d]) => d > 0).map(([category, distanceM]) => ({ category, distanceM }));
}

/** Une ZNT (eau ou bâtiments) est en cause : le bouton de réduction a un sens. */
export function zntAtStake(result: ComplianceResult | null): boolean {
  return (result?.checks ?? []).some((c) => c.indicators.some((i) => (i.code === "znt_buildings" || i.code === "znt") && (i.level === "warning" || i.level === "danger")));
}

const ha = (m2: number) => `${(m2 / 10_000).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 })} ha`;
const m2 = (n: number) => `${Math.round(n).toLocaleString("fr-FR")} m²`;

/**
 * Réduire la zone travaillée (issue #222, F14 à F16) : retire des parcelles
 * les bandes de ZNT (eau hors fossés, bâtiments) et montre, par parcelle, la
 * surface avant et après. L'exploitant applique, ou garde la parcelle entière
 * (l'alerte reste).
 */
export function ZntReducePanel({
  farmId,
  result,
  targets,
  at,
  names,
  onApply,
}: {
  farmId: string;
  result: ComplianceResult | null;
  targets: { kind: string; id: string; workingZone?: unknown }[];
  at: string | undefined;
  names: Map<string, string>;
  onApply: (zones: { parcelId: string; zone: unknown; areaM2: number; mark: ZntReductionMark }[]) => void;
}) {
  const [preview, setPreview] = useState<ZntReduceResult | null>(null);
  const waterM = Math.max(0, ...(result?.checks ?? []).map((c) => c.zntM ?? 0)) || null;
  const receptorZnt = strictestReceptorZnt(result);
  const parcels = targets.filter((t) => t.kind === "land_parcel");
  const reduce = useMutation({
    mutationFn: () => api.post<ZntReduceResult>(farmPath(farmId, "/phyto/znt/reduce"), { at, targets: parcels, zntWaterM: waterM, receptorZnt }),
    onSuccess: (r) => setPreview(r ?? null),
  });
  if (!zntAtStake(result) || !parcels.length || !at) return null;
  const changed = (preview?.targets ?? []).filter((t) => t.zone && t.removedM2 > 0);

  return (
    <Paper withBorder p="sm" aria-label="Réduction de la zone travaillée">
      {!preview ? (
        <Stack gap={6}>
          <Text size="sm">Une ZNT n'est pas respectée : la zone travaillée peut être réduite pour la tenir.</Text>
          <Group>
            <Button size="xs" variant="default" leftSection={<Scissors size={14} aria-hidden />} loading={reduce.isPending} onClick={() => reduce.mutate()}>
              Réduire la zone travaillée
            </Button>
          </Group>
          {reduce.error && <Alert color="brique">{errorMessage(reduce.error)}</Alert>}
        </Stack>
      ) : (
        <Stack gap={6}>
          {changed.length === 0 ? (
            <Text size="sm">Rien à retirer : la zone travaillée tient déjà les ZNT.</Text>
          ) : (
            <Table fz="sm" aria-label="Aperçu de la réduction">
              <Table.Thead>
                <Table.Tr>
                  <Table.Th>Parcelle</Table.Th>
                  <Table.Th ta="right">Avant</Table.Th>
                  <Table.Th ta="right">Après</Table.Th>
                  <Table.Th ta="right">Retiré</Table.Th>
                </Table.Tr>
              </Table.Thead>
              <Table.Tbody>
                {changed.map((t) => (
                  <Table.Tr key={t.parcelId}>
                    <Table.Td>{names.get(t.parcelId) ?? "Parcelle"}</Table.Td>
                    <Table.Td ta="right">{ha(t.fromM2)}</Table.Td>
                    <Table.Td ta="right">{ha(t.areaM2)}</Table.Td>
                    <Table.Td ta="right">{m2(t.removedM2)}</Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
          )}
          <Group gap="xs">
            {changed.length > 0 && (
              <Button
                size="xs"
                onClick={() => {
                  onApply(changed.map((t) => ({ parcelId: t.parcelId, zone: t.zone, areaM2: t.areaM2, mark: { at: at!, waterM, receptorZnt, fromM2: t.fromM2 } })));
                  setPreview(null);
                }}
              >
                Appliquer
              </Button>
            )}
            <Button size="xs" variant="subtle" onClick={() => setPreview(null)}>
              {changed.length ? "Garder la parcelle entière" : "Fermer"}
            </Button>
          </Group>
        </Stack>
      )}
    </Paper>
  );
}
