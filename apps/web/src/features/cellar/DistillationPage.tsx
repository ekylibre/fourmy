import { useState } from "react";
import { Link, useSearchParams } from "react-router";
import { Alert, Anchor, Badge, Button, Group, Paper, Select, SimpleGrid, Stack, Table, Text, Title } from "@mantine/core";
import { DISTILLATION_FRACTION_LABELS, type DistillationCampaign, type DistillationHeating } from "@fourmy/contracts";
import { distillationVintageOf, parisDay } from "@fourmy/domain";
import { useAt } from "../../app/at";
import { useCanWrite, useFarm } from "../../app/farm";
import { formatDate, procedureLabel } from "../../app/labels";
import { ErrorAlert, Loading } from "../../components/states";
import { useDistillationCampaign } from "./spirits";

const fr = (x: number | null | undefined, d = 1) => (x === null || x === undefined ? "—" : x.toLocaleString("fr-FR", { maximumFractionDigits: d }));
const liters = (l: number) => `${fr(l)} l`;

function Stat({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <Paper withBorder p="sm">
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text fw={600} size="lg" className="lv-num">
        {value}
      </Text>
      {hint && (
        <Text size="xs" c="dimmed">
          {hint}
        </Text>
      )}
    </Paper>
  );
}

const fractions = (h: DistillationHeating) =>
  h.fractions.map((f) => `${DISTILLATION_FRACTION_LABELS[f.kind]} ${liters(f.volumeL)} à ${fr(f.abv)} %`).join(" · ");

/**
 * Chai → Distillation (lot VI11b, R-DIS-1) : campagne d'un millésime, du
 * 1er août au 31 juillet ; bilan (charges, brouillis, cœur, sous-produits,
 * rendement), chauffes par alambic, date limite de l'appellation (CG-12)
 * et chauffes faites après.
 */
export function DistillationPage() {
  const farm = useFarm();
  const { day } = useAt();
  const canWrite = useCanWrite();
  const current = distillationVintageOf(day);
  // Millésime demandé par l'adresse (lien de l'onglet Chai d'un alambic).
  const [params] = useSearchParams();
  const asked = params.get("campaign");
  const [campaign, setCampaign] = useState(asked && /^\d{4}$/.test(asked) ? Number(asked) : current);
  const q = useDistillationCampaign(farm.id, campaign);
  const recent = Array.from({ length: 6 }, (_, k) => String(current - k));
  const years = recent.includes(String(campaign)) ? recent : [...recent, String(campaign)].sort().reverse();
  const to = (procedure: string) => `/f/${farm.id}/interventions/new?${new URLSearchParams({ procedure })}`;

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={1}>Distillation</Title>
        <Group gap="xs">
          <Select aria-label="Millésime" data={years} value={String(campaign)} onChange={(v) => v && setCampaign(Number(v))} allowDeselect={false} w={110} />
          {canWrite && (
            <>
              <Button component={Link} to={to("first_heating")} variant="default">
                Première chauffe
              </Button>
              <Button component={Link} to={to("second_heating")}>
                Bonne chauffe
              </Button>
            </>
          )}
        </Group>
      </Group>
      {q.isLoading && <Loading />}
      {q.error && <ErrorAlert error={q.error} />}
      {q.data && <Campaign c={q.data} today={day} farmId={farm.id} />}
    </Stack>
  );
}

function Campaign({ c, today, farmId }: { c: DistillationCampaign; today: string; farmId: string }) {
  const b = c.balance;
  const late = c.heatings.filter((h) => h.late);
  return (
    <Stack>
      <Text c="dimmed" size="sm">
        Campagne du millésime {c.campaign} : du {formatDate(c.from)} au {formatDate(c.to)}.
        {c.deadline ? ` Distillation à terminer le ${formatDate(c.deadline)}.` : " Aucune appellation : pas de date limite."}
      </Text>
      {c.deadline && today <= c.deadline && today >= c.from && (
        <Alert color="paille" variant="light" aria-label="Date limite">
          Distillation du millésime {c.campaign} à terminer le {formatDate(c.deadline)}.
        </Alert>
      )}
      {late.length > 0 && (
        <Alert color="brique" variant="light" title="Chauffes après la date limite (CG-12)">
          {late.length} chauffe(s) après le {formatDate(c.deadline)}.
        </Alert>
      )}
      <SimpleGrid cols={{ base: 2, md: 5 }} aria-label="Bilan de la campagne">
        <Stat label="Premières chauffes" value={String(b.firstHeating.heatings)} hint={`${liters(b.firstHeating.chargeL)} chargés, ${liters(b.firstHeating.chargePureAlcoholL)} d'AP`} />
        <Stat label="Brouillis" value={liters(b.firstHeating.brouillisL)} hint={`${liters(b.firstHeating.brouillisPureAlcoholL)} d'alcool pur`} />
        <Stat label="Bonnes chauffes" value={String(b.secondHeating.heatings)} hint={`${liters(b.secondHeating.chargeL)} chargés`} />
        <Stat label="Eau-de-vie (cœur)" value={liters(b.secondHeating.heartsL)} hint={`${liters(b.secondHeating.heartsPureAlcoholL)} d'alcool pur`} />
        <Stat label="Rendement" value={b.yield !== null ? `${fr(b.yield * 100)} %` : "—"} hint={`Sous-produits : ${liters(b.byproductPureAlcoholL)} d'AP`} />
      </SimpleGrid>
      {c.byStill.length > 0 && (
        <Table aria-label="Par alambic">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Alambic</Table.Th>
              <Table.Th ta="right">Chauffes</Table.Th>
              <Table.Th ta="right">Charge</Table.Th>
              <Table.Th ta="right">Alcool pur sorti</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {c.byStill.map((s) => (
              <Table.Tr key={s.stillId ?? "none"}>
                <Table.Td>{s.name}</Table.Td>
                <Table.Td ta="right" className="lv-num">
                  {s.heatings}
                </Table.Td>
                <Table.Td ta="right" className="lv-num">
                  {liters(s.chargeL)}
                </Table.Td>
                <Table.Td ta="right" className="lv-num">
                  {liters(s.outputPureAlcoholL)}
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
      <Title order={3}>Chauffes</Title>
      {c.heatings.length === 0 ? (
        <Text c="dimmed">Aucune chauffe réalisée pour ce millésime.</Text>
      ) : (
        <Table aria-label="Chauffes">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Date</Table.Th>
              <Table.Th>Chauffe</Table.Th>
              <Table.Th>Alambic</Table.Th>
              <Table.Th ta="right">Charge</Table.Th>
              <Table.Th ta="right">AP chargé</Table.Th>
              <Table.Th ta="right">AP sorti</Table.Th>
              <Table.Th>Fractions</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {c.heatings.map((h) => (
              <Table.Tr key={h.interventionId}>
                <Table.Td className="lv-num">
                  <Anchor component={Link} to={`/f/${farmId}/interventions/${h.interventionId}`}>
                    {formatDate(parisDay(h.at))}
                  </Anchor>
                  {h.late && (
                    <Badge ml={6} size="xs" color="brique">
                      hors délai
                    </Badge>
                  )}
                </Table.Td>
                <Table.Td>{procedureLabel(h.procedure)}</Table.Td>
                <Table.Td>{h.stillNames.join(", ") || "—"}</Table.Td>
                <Table.Td ta="right" className="lv-num">
                  {liters(h.chargeL)}
                </Table.Td>
                <Table.Td ta="right" className="lv-num">
                  {liters(h.chargePureAlcoholL)}
                </Table.Td>
                <Table.Td ta="right" className="lv-num">
                  {liters(h.outputPureAlcoholL)}
                </Table.Td>
                <Table.Td>
                  <Text size="xs">{fractions(h)}</Text>
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
    </Stack>
  );
}
