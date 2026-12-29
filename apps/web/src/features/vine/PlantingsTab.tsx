import {
  Alert,
  Group,
  Paper,
  SimpleGrid,
  Stack,
  Table,
  Text,
  Title,
} from "@mantine/core";
import { useAt } from "../../app/at";
import { useFarm } from "../../app/farm";
import { useColumns } from "../../app/columns";
import { useSort } from "../../app/sort";
import { ColumnPicker } from "../../components/ColumnPicker";
import { ErrorAlert, Loading } from "../../components/states";
import { PARCEL_PLANTING_COLUMNS } from "./plantingColumns";
import { FindingList } from "../certification/controls";
import { PlantingsTable, ha } from "./PlantingsTable";
import { useVineParcelSheet, useVinePlantings } from "./queries";

const fmt = (n: number, digits = 0) =>
  n.toLocaleString("fr-FR", {
    minimumFractionDigits: digits,
    maximumFractionDigits: digits,
  });

function Tile({
  label,
  value,
  hint,
}: {
  label: string;
  value: string;
  hint?: string;
}) {
  return (
    <Paper withBorder p="xs">
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text fw={600} className="lv-num">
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

/** Écart relatif à la surface plantée (CVI), en % ; null sans valeur. */
const gap = (a: number | null, ref: number) =>
  a && ref ? Math.round((Math.abs(a - ref) / Math.max(a, ref)) * 100) : null;

/**
 * Onglet « Plantations » de la fiche parcelle (lot VI6, R-PLT-1, R-PLT-4,
 * R-RAP-3) : surface plantée, en production et jeunes vignes, cépage dominant,
 * âge moyen, densité, pieds théoriques ; les trois surfaces et leurs écarts ;
 * le tableau des plantations à la date de la frise.
 */
export function PlantingsTab({ parcelId }: { parcelId: string }) {
  const farm = useFarm();
  const { day } = useAt();
  const columns = useColumns("parcel-plantings", PARCEL_PLANTING_COLUMNS);
  const sort = useSort();
  const sheet = useVineParcelSheet(farm.id, parcelId, day);
  const plantings = useVinePlantings(farm.id, day, parcelId);
  if (sheet.isLoading || plantings.isLoading) return <Loading />;
  if (sheet.error) return <ErrorAlert error={sheet.error} />;
  if (plantings.error) return <ErrorAlert error={plantings.error} />;
  const s = sheet.data!;
  const a = s.areas;
  if (!s.plantingCount)
    return (
      <Alert color="ardoise">
        Aucune plantation de vigne sur cette parcelle à cette date. Elles
        viennent de l'import du CVI.
      </Alert>
    );
  const rows: { label: string; value: number | null; hint?: string }[] = [
    { label: "Plantations du CVI", value: a.cviM2 },
    {
      label: a.pacYear
        ? `Vigne déclarée à la PAC ${a.pacYear}`
        : "Vigne déclarée à la PAC",
      value: a.pacM2,
    },
    {
      label: "Contenances cadastrales",
      value: a.cadastreM2,
      hint: "parcelles cadastrales entières",
    },
    { label: "Parcelle (dessin)", value: a.parcelM2 },
  ];
  return (
    <Stack>
      <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="xs">
        <Tile
          label="Surface plantée"
          value={ha(s.areaM2)}
          hint={`${s.plantingCount} plantation${s.plantingCount > 1 ? "s" : ""}`}
        />
        <Tile
          label={`En production (${s.campaign})`}
          value={ha(s.productiveAreaM2)}
          hint={
            s.youngAreaM2 > 0
              ? `${ha(s.youngAreaM2)} de jeunes vignes`
              : "aucune jeune vigne"
          }
        />
        <Tile
          label="Cépage dominant"
          value={s.dominantVariety?.label ?? "—"}
          hint={
            s.dominantVariety
              ? `${fmt(s.dominantVariety.share * 100)} % de la surface`
              : undefined
          }
        />
        <Tile
          label="Âge moyen"
          value={
            s.meanAgeYears !== null ? `${fmt(s.meanAgeYears, 1)} ans` : "—"
          }
          hint={
            s.meanDensityPerHa
              ? `${fmt(s.meanDensityPerHa)} pieds/ha, ${fmt(s.theoreticalPlants ?? 0)} pieds`
              : undefined
          }
        />
      </SimpleGrid>
      <Paper withBorder p="sm">
        <Title order={5} mb="xs">
          Les surfaces de la parcelle
        </Title>
        <Table fz="sm" aria-label="Surfaces de la parcelle">
          <Table.Tbody>
            {rows.map((r) => {
              const g =
                r.label === "Plantations du CVI" ? null : gap(r.value, a.cviM2);
              return (
                <Table.Tr key={r.label}>
                  <Table.Td>
                    {r.label}
                    {r.hint && (
                      <Text span size="xs" c="dimmed">
                        {" "}
                        ({r.hint})
                      </Text>
                    )}
                  </Table.Td>
                  <Table.Td ta="right" className="lv-num">
                    {r.value !== null ? ha(r.value) : "—"}
                  </Table.Td>
                  <Table.Td ta="right" w={120}>
                    {g !== null && (
                      <Text
                        size="sm"
                        c={g > 10 ? "paille" : "dimmed"}
                        className="lv-num"
                      >
                        {g} % d'écart
                      </Text>
                    )}
                  </Table.Td>
                </Table.Tr>
              );
            })}
          </Table.Tbody>
        </Table>
      </Paper>
      {s.appellation.some((f) => f.level !== "ok") && (
        <Paper withBorder p="sm" aria-label="Appellation des plantations">
          <Title order={5} mb="xs">
            Cahier des charges de l'appellation
          </Title>
          <FindingList findings={s.appellation} />
        </Paper>
      )}
      <Group justify="flex-end">
        <ColumnPicker columns={columns} />
      </Group>
      <PlantingsTable
        farmId={farm.id}
        plantings={plantings.data!}
        day={day}
        editable={farm.role === "owner"}
        columns={columns}
        sort={sort}
      />
    </Stack>
  );
}
