import { useMemo, useState } from "react";
import {
  Alert,
  Anchor,
  Group,
  Paper,
  SegmentedControl,
  SimpleGrid,
  Stack,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { Link } from "react-router";
import { Search } from "lucide-react";
import { vineCampaignOf } from "@fourmy/domain";
import { useAt } from "../../app/at";
import { useFarm } from "../../app/farm";
import { formatDate } from "../../app/labels";
import { useParcelNames } from "../../app/queries";
import { useColumns } from "../../app/columns";
import { useSort } from "../../app/sort";
import { ColumnPicker } from "../../components/ColumnPicker";
import { ErrorAlert, Loading } from "../../components/states";
import { PLANTING_COLUMNS } from "./plantingColumns";
import {
  PlantingsTable,
  cadastralLabel,
  ha,
  productShort,
} from "./PlantingsTable";
import { dayEnd, useVinePlantings } from "./queries";

type Filter = "all" | "young" | "detached";

/**
 * Vigne → Plantations (lot VI6) : toutes les plantations de la ferme à la
 * date de la frise, surfaces en production et de jeunes vignes, recherche
 * (cépage, produit, cadastre, parcelle) et filtres (jeunes vignes,
 * plantations sans parcelle).
 */
export function PlantingsPage() {
  const farm = useFarm();
  const { day } = useAt();
  const plantings = useVinePlantings(farm.id, day);
  const names = useParcelNames(farm.id);
  const [search, setSearch] = useState("");
  const [filter, setFilter] = useState<Filter>("all");
  const columns = useColumns("vine-plantings", PLANTING_COLUMNS);
  const sort = useSort();
  const campaign = vineCampaignOf(dayEnd(day));
  const all = useMemo(
    () => (plantings.data ?? []).filter((p) => p.status === "planted"),
    [plantings.data],
  );
  const young = (p: (typeof all)[number]) =>
    p.firstProductionCampaign !== null && p.firstProductionCampaign > campaign;
  const shown = useMemo(() => {
    const q = search.trim().toLowerCase();
    return all.filter((p) => {
      if (filter === "young" && !young(p)) return false;
      if (filter === "detached" && p.landParcelId) return false;
      if (!q) return true;
      const parcel = p.landParcelId
        ? (names.data?.get(p.landParcelId) ?? "")
        : "";
      return [
        p.varietyLabel,
        p.rootstockLabel ?? "",
        productShort(p.productLabel),
        cadastralLabel(p.cadastralRef),
        parcel,
      ].some((x) => x.toLowerCase().includes(q));
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps -- `young` dépend de la campagne seule
  }, [all, search, filter, names.data, campaign]);

  if (plantings.isLoading) return <Loading />;
  if (plantings.error) return <ErrorAlert error={plantings.error} />;
  const area = all.reduce((s, p) => s + p.areaM2, 0);
  const youngArea = all.filter(young).reduce((s, p) => s + p.areaM2, 0);
  const detached = all.filter((p) => !p.landParcelId);
  const unknownDates = all.filter(
    (p) => p.firstProductionCampaign === null,
  ).length;

  return (
    <Stack>
      <Title order={1}>Plantations au {formatDate(day)}</Title>
      {all.length === 0 ? (
        <Alert color="ardoise">
          Aucune plantation de vigne. Importez le CVI (fiche de compte des
          Douanes) depuis la page{" "}
          <Anchor component={Link} to={`/f/${farm.id}/imports`}>
            Imports
          </Anchor>
          .
        </Alert>
      ) : (
        <>
          <SimpleGrid cols={{ base: 2, sm: 4 }} spacing="xs">
            {[
              {
                label: "Surface plantée",
                value: ha(area),
                hint: `${all.length} plantations`,
              },
              {
                label: `En production (${campaign})`,
                value: ha(area - youngArea),
              },
              {
                label: "Jeunes vignes",
                value: ha(youngArea),
                hint: "pas encore vendangées",
              },
              {
                label: "Sans parcelle",
                value: String(detached.length),
                hint: detached.length
                  ? ha(detached.reduce((s, p) => s + p.areaM2, 0))
                  : undefined,
              },
            ].map((t) => (
              <Paper key={t.label} withBorder p="xs">
                <Text size="xs" c="dimmed">
                  {t.label}
                </Text>
                <Text fw={600} className="lv-num">
                  {t.value}
                </Text>
                {t.hint && (
                  <Text size="xs" c="dimmed">
                    {t.hint}
                  </Text>
                )}
              </Paper>
            ))}
          </SimpleGrid>
          {unknownDates > 0 && (
            <Alert color="paille">
              {unknownDates} plantation(s) sans date de plantation au CVI :
              comptées en production. Corrigez la date si vous la connaissez.
            </Alert>
          )}
          <Group justify="space-between">
            <TextInput
              leftSection={<Search size={14} />}
              placeholder="Cépage, produit, cadastre, parcelle"
              aria-label="Rechercher une plantation"
              value={search}
              onChange={(e) => setSearch(e.currentTarget.value)}
              w={320}
            />
            <Group gap="xs">
              <SegmentedControl
                size="xs"
                value={filter}
                onChange={(v) => setFilter(v as Filter)}
                data={[
                  { value: "all", label: "Toutes" },
                  { value: "young", label: "Jeunes vignes" },
                  { value: "detached", label: "Sans parcelle" },
                ]}
              />
              <ColumnPicker columns={columns} />
            </Group>
          </Group>
          <PlantingsTable
            farmId={farm.id}
            plantings={shown}
            day={day}
            editable={farm.role === "owner"}
            columns={columns}
            sort={sort}
            showParcel
          />
        </>
      )}
    </Stack>
  );
}
