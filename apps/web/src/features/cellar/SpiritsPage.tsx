import { useState } from "react";
import { Link } from "react-router";
import { Button, Group, SegmentedControl, Stack, Table, Text, Title } from "@mantine/core";
import { ageAccountLabel, type SpiritStockGroupBy } from "@fourmy/contracts";
import { useAt } from "../../app/at";
import { useCanWrite, useFarm } from "../../app/farm";
import { formatDate } from "../../app/labels";
import { ErrorAlert, Loading } from "../../components/states";
import { useSpiritStock } from "./spirits";

const fr = (x: number | null, d = 1) => (x === null ? "—" : x.toLocaleString("fr-FR", { maximumFractionDigits: d }));

const GROUPS: { value: SpiritStockGroupBy; label: string; column: string }[] = [
  { value: "age_account", label: "Compte d'âge", column: "Compte" },
  { value: "container", label: "Contenant", column: "Contenant" },
  { value: "place", label: "Emplacement", column: "Emplacement" },
];

/**
 * Chai → Eaux-de-vie (lot VI11b, R-DIS-3, R-DIS-4) : stock d'eau-de-vie à
 * la date de la frise, en hectolitres d'alcool pur, par compte d'âge,
 * contenant ou emplacement. Le compte d'âge d'un lot s'impose depuis la
 * fiche du contenant.
 */
export function SpiritsPage() {
  const farm = useFarm();
  const { at, day } = useAt();
  const canWrite = useCanWrite();
  const [groupBy, setGroupBy] = useState<SpiritStockGroupBy>("age_account");
  const q = useSpiritStock(farm.id, at, groupBy);
  const to = (procedure: string) => `/f/${farm.id}/interventions/new?${new URLSearchParams({ procedure })}`;
  const column = GROUPS.find((g) => g.value === groupBy)!.column;

  return (
    <Stack>
      <Group justify="space-between">
        <Title order={1}>Eaux-de-vie</Title>
        {canWrite && (
          <Group gap="xs">
            <Button component={Link} to={to("spirit_casking")} variant="default">
              Entonnage
            </Button>
            <Button component={Link} to={to("spirit_reduction")} variant="default">
              Réduction
            </Button>
            <Button component={Link} to={to("cellar_inventory")} variant="default">
              Inventaire des fûts
            </Button>
          </Group>
        )}
      </Group>
      <Group justify="space-between">
        <Text c="dimmed" size="sm">
          Stock au {formatDate(day)}, en alcool pur. Le compte d'âge change le 1er avril.
        </Text>
        <SegmentedControl aria-label="Regrouper par" value={groupBy} onChange={(v) => setGroupBy(v as SpiritStockGroupBy)} data={GROUPS.map(({ value, label }) => ({ value, label }))} />
      </Group>
      {q.isLoading && <Loading />}
      {q.error && <ErrorAlert error={q.error} />}
      {q.data &&
        (q.data.rows.length === 0 ? (
          <Text c="dimmed">Aucune eau-de-vie en stock à cette date.</Text>
        ) : (
          <Table aria-label="Stock d'eau-de-vie">
            <Table.Thead>
              <Table.Tr>
                <Table.Th>{column}</Table.Th>
                {groupBy !== "age_account" && <Table.Th>Compte</Table.Th>}
                <Table.Th ta="right">Contenants</Table.Th>
                <Table.Th ta="right">Volume (l)</Table.Th>
                <Table.Th ta="right">TAV (% vol)</Table.Th>
                <Table.Th ta="right">Alcool pur (l)</Table.Th>
                <Table.Th ta="right">hl AP</Table.Th>
              </Table.Tr>
            </Table.Thead>
            <Table.Tbody>
              {q.data.rows.map((r) => (
                <Table.Tr key={r.key}>
                  <Table.Td>{r.label}</Table.Td>
                  {groupBy !== "age_account" && <Table.Td>{r.ageAccount !== null ? ageAccountLabel(r.ageAccount) : "—"}</Table.Td>}
                  <Table.Td ta="right" className="lv-num">
                    {r.containers}
                  </Table.Td>
                  <Table.Td ta="right" className="lv-num">
                    {fr(r.volumeL)}
                  </Table.Td>
                  <Table.Td ta="right" className="lv-num">
                    {fr(r.abv, 2)}
                  </Table.Td>
                  <Table.Td ta="right" className="lv-num">
                    {fr(r.pureAlcoholL)}
                  </Table.Td>
                  <Table.Td ta="right" className="lv-num">
                    {fr(r.hlPureAlcohol, 2)}
                  </Table.Td>
                </Table.Tr>
              ))}
            </Table.Tbody>
            <Table.Tfoot>
              <Table.Tr>
                <Table.Th>Total</Table.Th>
                {groupBy !== "age_account" && <Table.Th />}
                <Table.Th />
                <Table.Th ta="right" className="lv-num">
                  {fr(q.data.totals.volumeL)}
                </Table.Th>
                <Table.Th />
                <Table.Th ta="right" className="lv-num">
                  {fr(q.data.totals.pureAlcoholL)}
                </Table.Th>
                <Table.Th ta="right" className="lv-num">
                  {fr(q.data.totals.hlPureAlcohol, 2)}
                </Table.Th>
              </Table.Tr>
            </Table.Tfoot>
          </Table>
        ))}
      {q.data && q.data.unknownAlcoholL > 0 && (
        <Text size="sm" c="brique">
          {fr(q.data.unknownAlcoholL)} l d'eau-de-vie sans TAV connu ne sont pas comptés en alcool pur : faites un inventaire avec le TAV.
        </Text>
      )}
    </Stack>
  );
}
