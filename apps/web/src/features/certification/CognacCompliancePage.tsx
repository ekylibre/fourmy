import { useState } from "react";
import { Link } from "react-router";
import { Anchor, Group, List, Paper, Select, Stack, Table, Text, Title } from "@mantine/core";
import { useQuery } from "@tanstack/react-query";
import { APPELLATION_RULE_STATE_LABELS, type AppellationCompliance, type AppellationComplianceRule, type AppellationRuleState } from "@fourmy/contracts";
import { vineCampaignOf, type Light } from "@fourmy/domain";
import { api, farmPath } from "../../app/api";
import { useAt } from "../../app/at";
import { useFarm } from "../../app/farm";
import { ErrorAlert, Loading } from "../../components/states";
import { TrafficLight } from "../../components/TrafficLight";
import { dayEnd } from "../vine/queries";

/**
 * Réglementaire → Conformité Cognac (lot VI12) : l'état de chaque règle du
 * cahier des charges sur une campagne viticole, avec les parcelles et les
 * interventions en cause, et les échéances déclaratives. Les règles
 * avertissent sans jamais bloquer une saisie (V9).
 */

export function useVineCompliance(farmId: string, campaign: number) {
  return useQuery({
    queryKey: ["vine-compliance", farmId, campaign],
    queryFn: () => api.get<AppellationCompliance>(farmPath(farmId, `/vine/compliance?campaign=${campaign}`)),
  });
}

const STATE_LIGHTS: Record<AppellationRuleState, Light> = { ok: "ok", warning: "warning", unknown: "unknown" };

function RuleState({ state }: { state: AppellationRuleState }) {
  return <TrafficLight level={STATE_LIGHTS[state]} label={APPELLATION_RULE_STATE_LABELS[state]} />;
}

/** Avertissements d'une règle, avec un lien vers chaque parcelle et chaque saisie en cause. */
function RuleDetail({ rule, labels }: { rule: AppellationComplianceRule; labels: Record<string, string> }) {
  const farm = useFarm();
  const alerts = rule.findings.filter((f) => f.level === "warning" || f.level === "danger");
  if (!alerts.length)
    return (
      <Text size="sm" c="dimmed">
        {rule.note ?? "—"}
      </Text>
    );
  return (
    <List spacing={4} size="sm" listStyleType="none" p={0}>
      {alerts.map((f, k) => {
        const links = [
          ...(f.refs.interventionIds ?? []).map((id) => ({ id, to: `/f/${farm.id}/interventions/${id}`, fallback: "Intervention" })),
          ...(f.refs.parcelIds ?? []).map((id) => ({ id, to: `/f/${farm.id}/land-parcels/${id}`, fallback: "Parcelle" })),
        ];
        return (
          <List.Item key={`${rule.code}-${k}`}>
            <Text size="sm">{f.message}</Text>
            {links.length > 0 && (
              <Group gap="xs">
                {links.map((l) => (
                  <Anchor key={l.id} component={Link} to={l.to} size="xs">
                    {labels[l.id] ?? l.fallback}
                  </Anchor>
                ))}
              </Group>
            )}
          </List.Item>
        );
      })}
    </List>
  );
}

const inDays = (n: number) => (n < 0 ? "passée" : n === 0 ? "aujourd'hui" : n === 1 ? "demain" : `dans ${n} jours`);

export function CognacCompliancePage() {
  const farm = useFarm();
  const { day } = useAt();
  const current = vineCampaignOf(dayEnd(day));
  const [campaign, setCampaign] = useState(current);
  const q = useVineCompliance(farm.id, campaign);
  const counts = (state: AppellationRuleState) => q.data?.rules.filter((r) => r.state === state).length ?? 0;

  return (
    <Stack>
      <Group justify="space-between" align="flex-end">
        <Title order={1}>Conformité Cognac</Title>
        <Select
          aria-label="Campagne viticole"
          w={120}
          data={[current + 1, current, current - 1, current - 2, current - 3].map((y) => ({ value: String(y), label: String(y) }))}
          value={String(campaign)}
          onChange={(v) => v && setCampaign(Number(v))}
          allowDeselect={false}
        />
      </Group>
      <Text c="dimmed">
        Campagne viticole du 1er novembre {campaign - 1} au 31 octobre {campaign}. Les règles du cahier des charges avertissent sans bloquer aucune saisie ; celles qui se constatent à la saisie
        reprennent les avertissements enregistrés avec chaque intervention.
      </Text>
      {q.isLoading && <Loading />}
      {q.error && <ErrorAlert error={q.error} />}
      {q.data && !q.data.appellation && <Text c="dimmed">Aucune plantation destinée au Cognac pendant cette campagne.</Text>}
      {q.data?.appellation && (
        <>
          <Paper withBorder p="md" aria-label="Bilan des règles">
            <Group gap="lg">
              <Text fw={700}>{q.data.rules.length} règles</Text>
              <TrafficLight level="warning" label={`${counts("warning")} en avertissement`} />
              <TrafficLight level="ok" label={`${counts("ok")} respectées`} />
              <TrafficLight level="unknown" label={`${counts("unknown")} non évaluables`} />
            </Group>
          </Paper>
          <Paper withBorder p="md" aria-label="Échéances">
            <Text fw={700} mb="xs">
              Échéances
            </Text>
            <Table>
              <Table.Tbody>
                {q.data.deadlines.map((d) => (
                  <Table.Tr key={d.id}>
                    <Table.Td w={120} className="lv-num">
                      {d.due.split("-").reverse().join("/")}
                    </Table.Td>
                    <Table.Td>{d.label}</Table.Td>
                    <Table.Td w={140}>
                      <Text size="sm" c={d.daysLeft < 0 ? "dimmed" : d.daysLeft <= 30 ? "paille" : undefined}>
                        {inDays(d.daysLeft)}
                      </Text>
                    </Table.Td>
                  </Table.Tr>
                ))}
              </Table.Tbody>
            </Table>
            <Text size="xs" c="dimmed" mt="xs">
              Rappel seulement : les déclarations se font auprès de l'interprofession et des Douanes, Fourmy ne les produit pas.
            </Text>
          </Paper>
          <Table aria-label="Règles du cahier des charges" verticalSpacing="sm">
            <Table.Thead>
              <Table.Tr>
                <Table.Th w={70}>Règle</Table.Th>
                <Table.Th>Exigence</Table.Th>
                <Table.Th w={160}>État</Table.Th>
                <Table.Th>Détail</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {q.data.rules.map((r) => (
                <Table.Tr key={r.code} data-state={r.state}>
                  <Table.Td fw={700}>{r.code}</Table.Td>
                  <Table.Td>
                    <Text size="sm">{r.label}</Text>
                    <Text size="xs" c="dimmed">
                      {r.where}
                    </Text>
                  </Table.Td>
                  <Table.Td>
                    <RuleState state={r.state} />
                  </Table.Td>
                  <Table.Td>
                    <RuleDetail rule={r} labels={q.data.labels} />
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
          </Table>
          <Text size="xs" c="dimmed">
            Source : {q.data.rules[0]?.source.split(",")[0]}. Calculé le {new Date(q.data.computedAt).toLocaleString("fr-FR", { dateStyle: "short", timeStyle: "short" })}.
          </Text>
        </>
      )}
    </Stack>
  );
}
