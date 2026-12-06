import { Link } from "react-router";
import { Button, Group, Progress, SegmentedControl, Stack, Table, Text, Title } from "@mantine/core";
import { LineChart } from "@mantine/charts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  ANALYSIS_INDICATORS,
  CELLAR_ANALYSIS_KIND_LABELS,
  type AnalysisIndicator,
  type CellarAnalysis,
  type CompositionPart,
  type ContainerComposition,
} from "@fourmy/contracts";
import { api, farmPath } from "../../app/api";
import { formatDate, procedureLabel } from "../../app/labels";
import { ErrorAlert, Loading } from "../../components/states";
import { useAnalyses } from "../vine/harvest";

/**
 * Fiche d'un contenant (lot VI10b) : origine du contenu remontée jusqu'aux
 * parcelles vendangées (cépage, cru, millésime, parcelle), relevés
 * d'analyse, courbe de fermentation (densité), et
 * opérations de chai lancées sur ce contenant.
 */

export function useComposition(farmId: string, containerId: string, at: string) {
  return useQuery({
    queryKey: ["container-composition", farmId, containerId, at],
    queryFn: () => api.get<ContainerComposition>(farmPath(farmId, `/containers/${containerId}/composition?at=${encodeURIComponent(at)}`)),
  });
}

/** Opérations proposées depuis la fiche, avec ce contenant pré-rempli. */
const OPERATIONS = [
  "grape_pressing",
  "must_settling",
  "fermentation",
  "enological_addition",
  "partial_wine_transfer",
  "complete_wine_transfer",
  "wine_blending",
  "cellar_inventory",
  "bulk_delivery",
] as const;

type Axis = "byVariety" | "byCru" | "byVintage" | "byParcel";
const AXES: { value: Axis; label: string }[] = [
  { value: "byVariety", label: "Cépage" },
  { value: "byCru", label: "Cru" },
  { value: "byVintage", label: "Millésime" },
  { value: "byParcel", label: "Parcelle" },
];

const pct = (x: number) => `${Math.round(x * 1000) / 10} %`.replace(".", ",");

function Origins({ farmId, containerId, at }: { farmId: string; containerId: string; at: string }) {
  const q = useComposition(farmId, containerId, at);
  const [axis, setAxis] = useState<Axis>("byVariety");
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorAlert error={q.error} />;
  const c = q.data!;
  if (c.volumeL <= 0) return null;
  const parts: CompositionPart[] = c[axis];
  return (
    <Stack gap="xs" aria-label="Origine du contenu">
      <Title order={4}>Origine du contenu</Title>
      <SegmentedControl size="xs" value={axis} onChange={(v) => setAxis(v as Axis)} data={AXES} aria-label="Origine par" />
      {parts.map((p) => (
        <Stack key={p.key || "unknown"} gap={2}>
          <Group justify="space-between">
            <Text size="sm">{p.label}</Text>
            <Text size="sm" className="lv-num">
              {pct(p.share)}
            </Text>
          </Group>
          <Progress value={p.share * 100} size="sm" />
        </Stack>
      ))}
      {c.unknownShare > 0 && (
        <Text size="xs" c="dimmed">
          {pct(c.unknownShare)} du contenu sans origine connue (achat, reprise, lot sans parcelle).
        </Text>
      )}
    </Stack>
  );
}

const value = (a: CellarAnalysis, k: AnalysisIndicator) => {
  const v = a.values[k];
  return typeof v === "number" ? v : null;
};

/** Courbe de fermentation : densité des relevés de fermentation, dans l'ordre du temps. */
function FermentationCurve({ analyses }: { analyses: CellarAnalysis[] }) {
  const rows = analyses
    .filter((a) => a.kind === "fermentation" && value(a, "density") !== null)
    .sort((a, b) => a.sampledAt.localeCompare(b.sampledAt))
    .map((a) => ({ date: formatDate(a.sampledAt), density: value(a, "density") }));
  if (rows.length < 2) return null;
  return (
    <Stack gap={4} aria-label="Courbe de fermentation">
      <Title order={5}>Courbe de fermentation</Title>
      <LineChart
        h={180}
        data={rows}
        dataKey="date"
        series={[{ name: "density", label: "Densité", color: "lichen.6" }]}
        yAxisProps={{ domain: ["auto", "auto"] }}
        valueFormatter={(v) => v.toLocaleString("fr-FR", { maximumFractionDigits: 4 })}
        withDots
      />
    </Stack>
  );
}

function Analyses({ farmId, containerId }: { farmId: string; containerId: string }) {
  const q = useAnalyses(farmId, { containerId });
  if (q.isLoading) return <Loading />;
  if (q.error) return <ErrorAlert error={q.error} />;
  const items = q.data ?? [];
  if (!items.length) return null;
  const shown = (a: CellarAnalysis) =>
    Object.entries(a.values)
      .filter(([k]) => k in ANALYSIS_INDICATORS)
      .map(([k, v]) => {
        const def = ANALYSIS_INDICATORS[k as AnalysisIndicator];
        return `${def.label} ${typeof v === "number" ? v.toLocaleString("fr-FR") : v}${def.unit ? ` ${def.unit}` : ""}`;
      })
      .join(" · ");
  return (
    <Stack gap="xs" aria-label="Relevés d'analyse">
      <Title order={4}>Relevés</Title>
      <FermentationCurve analyses={items} />
      <Table>
        <Table.Tbody>
          {items.slice(0, 10).map((a) => (
            <Table.Tr key={a.id}>
              <Table.Td className="lv-num">{formatDate(a.sampledAt)}</Table.Td>
              <Table.Td>{CELLAR_ANALYSIS_KIND_LABELS[a.kind]}</Table.Td>
              <Table.Td>{shown(a)}</Table.Td>
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
    </Stack>
  );
}

export function ContainerSheet({ farmId, containerId, at, canOperate }: { farmId: string; containerId: string; at: string; canOperate: boolean }) {
  const to = (procedure: string) => `/f/${farmId}/interventions/new?${new URLSearchParams({ procedure, container: containerId })}`;
  return (
    <Stack>
      {canOperate && (
        <Stack gap="xs" aria-label="Opérations de chai">
          <Title order={4}>Opérations</Title>
          <Group gap={6}>
            {OPERATIONS.map((p) => (
              <Button key={p} component={Link} to={to(p)} size="compact-xs" variant="default">
                {procedureLabel(p)}
              </Button>
            ))}
          </Group>
        </Stack>
      )}
      <Origins farmId={farmId} containerId={containerId} at={at} />
      <Analyses farmId={farmId} containerId={containerId} />
    </Stack>
  );
}
