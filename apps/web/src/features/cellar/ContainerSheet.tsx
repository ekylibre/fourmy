import { Link } from "react-router";
import { Badge, Button, Group, Modal, Progress, SegmentedControl, Select, Stack, Table, Text, TextInput, Title } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { LineChart } from "@mantine/charts";
import { useQuery } from "@tanstack/react-query";
import { useState } from "react";
import {
  ageAccountLabel,
  ANALYSIS_INDICATORS,
  type AgeAccountOverride,
  CELLAR_ANALYSIS_KIND_LABELS,
  type AnalysisIndicator,
  type CellarAnalysis,
  type CompositionPart,
  type ContainerComposition,
} from "@fourmy/contracts";
import { lotAgeAccount } from "@fourmy/domain";
import { useAt } from "../../app/at";
import { api, farmPath } from "../../app/api";
import { useContainerContents } from "../../app/queries";
import { formatDate, procedureLabel } from "../../app/labels";
import { ErrorAlert, Loading } from "../../components/states";
import { useAnalyses } from "../vine/harvest";
import { useSetAgeAccount } from "./spirits";

/**
 * Fiche d'un contenant (lot VI10b) : origine du contenu remontée jusqu'aux
 * parcelles vendangées (cépage, cru, millésime, parcelle), relevés
 * d'analyse, courbe de fermentation (densité), et
 * opérations de chai lancées sur ce contenant. Eaux-de-vie (lot VI11b) :
 * chauffes, entonnage, réduction ; compte d'âge des lots d'eau-de-vie, que
 * le responsable peut imposer.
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
  "first_heating",
  "second_heating",
  "spirit_casking",
  "spirit_reduction",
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

const ACCOUNT_OPTIONS = Array.from({ length: 22 }, (_, k) => k - 1).map((a) => ({ value: String(a), label: `Compte ${ageAccountLabel(a)}` }));

/** Lot d'eau-de-vie : millésime, compte d'âge (calculé ou imposé). */
function SpiritLots({ farmId, containerId, at, owner }: { farmId: string; containerId: string; at: string; owner: boolean }) {
  const q = useContainerContents(farmId, containerId, at);
  const set = useSetAgeAccount(farmId);
  // Jour de la frise : la fin de journée envoyée à l'API est locale au navigateur.
  const { day } = useAt();
  const [editing, setEditing] = useState<{ lotId: string; code: string; account: string; asOf: string } | null>(null);
  const lots = (q.data?.composition ?? []).flatMap((p) => {
    const a = (p.attrs ?? {}) as { stage?: string; vintage?: number | string; ageAccountOverride?: AgeAccountOverride | null };
    if (a.stage !== "spirit") return [];
    const vintage = a.vintage !== undefined && /^\d+$/.test(String(a.vintage)) ? Number(a.vintage) : null;
    const override = a.ageAccountOverride ?? null;
    return [{ lotId: p.lotId, code: p.lotCode, share: p.share, vintage, override, account: lotAgeAccount({ vintage, override }, day) }];
  });
  if (!lots.length) return null;
  const save = (override: AgeAccountOverride | null) =>
    editing &&
    set.mutate(
      { lotId: editing.lotId, override },
      {
        onSuccess: () => {
          setEditing(null);
          notifications.show({ color: "lichen", message: override ? "Compte d'âge imposé." : "Compte d'âge recalculé par millésime." });
        },
        onError: (e) => notifications.show({ color: "brique", message: e.message }),
      },
    );
  return (
    <Stack gap="xs" aria-label="Eau-de-vie">
      <Title order={4}>Eau-de-vie</Title>
      <Table>
        <Table.Tbody>
          {lots.map((l) => (
            <Table.Tr key={l.lotId}>
              <Table.Td>{l.code}</Table.Td>
              <Table.Td>{l.vintage !== null ? `Millésime ${l.vintage}` : "Sans millésime"}</Table.Td>
              <Table.Td>
                {l.account !== null ? `Compte ${ageAccountLabel(l.account)}` : "—"}
                {l.override && (
                  <Badge ml={6} size="xs" color="paille">
                    imposé
                  </Badge>
                )}
              </Table.Td>
              <Table.Td className="lv-num">{Math.round(l.share * 100)} %</Table.Td>
              {owner && (
                <Table.Td>
                  <Button
                    size="compact-xs"
                    variant="subtle"
                    onClick={() =>
                      setEditing({ lotId: l.lotId, code: l.code, account: String(l.override?.account ?? l.account ?? -1), asOf: l.override?.asOf ?? day })
                    }
                  >
                    Compte d'âge
                  </Button>
                </Table.Td>
              )}
            </Table.Tr>
          ))}
        </Table.Tbody>
      </Table>
      <Modal opened={!!editing} onClose={() => setEditing(null)} title={`Compte d'âge de ${editing?.code ?? ""}`}>
        {editing && (
          <Stack component="form" aria-label="Compte d'âge" onSubmit={(e) => { e.preventDefault(); save({ account: Number(editing.account), asOf: editing.asOf }); }}>
            <Text size="sm" c="dimmed">
              Le compte imposé vaut à la date indiquée, puis avance chaque 1er avril. Sans compte imposé, il se calcule par le millésime.
            </Text>
            <Select label="Compte" data={ACCOUNT_OPTIONS} value={editing.account} onChange={(v) => v && setEditing({ ...editing, account: v })} allowDeselect={false} />
            <TextInput label="À la date du" type="date" value={editing.asOf} onChange={(e) => setEditing({ ...editing, asOf: e.currentTarget.value })} required />
            <Group justify="space-between">
              <Button variant="subtle" color="brique" onClick={() => save(null)} loading={set.isPending}>
                Calculer par millésime
              </Button>
              <Button type="submit" loading={set.isPending} disabled={!/^\d{4}-\d{2}-\d{2}$/.test(editing.asOf)}>
                Enregistrer
              </Button>
            </Group>
          </Stack>
        )}
      </Modal>
    </Stack>
  );
}

export function ContainerSheet({ farmId, containerId, at, canOperate, owner = false }: { farmId: string; containerId: string; at: string; canOperate: boolean; owner?: boolean }) {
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
      <SpiritLots farmId={farmId} containerId={containerId} at={at} owner={owner} />
      <Origins farmId={farmId} containerId={containerId} at={at} />
      <Analyses farmId={farmId} containerId={containerId} />
    </Stack>
  );
}
