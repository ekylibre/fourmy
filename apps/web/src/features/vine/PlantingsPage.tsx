import { useMemo } from "react";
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
import { PlantingsFilters } from "./PlantingsFilters";
import { PlantingsTable, ha } from "./PlantingsTable";
import {
  filterPlantings,
  filtersActive,
  plantingBounds,
  usePlantingFilters,
  type PlantingView,
} from "./plantingFilters";
import { dayEnd, useVinePlantings } from "./queries";

/**
 * Vigne → Plantations (lot VI6) : toutes les plantations de la ferme à la
 * date de la frise, surfaces en production et de jeunes vignes, recherche
 * (cépage, produit, cadastre, parcelle) et filtres (jeunes vignes,
 * plantations sans parcelle). #255 : filtres cépage, année et densité, dans
 * l'adresse ; tuiles calculées sur les plantations filtrées ; colonnes et tri.
 */
export function PlantingsPage() {
  const farm = useFarm();
  const { day } = useAt();
  const plantings = useVinePlantings(farm.id, day);
  const names = useParcelNames(farm.id);
  const columns = useColumns("vine-plantings", PLANTING_COLUMNS);
  const sort = useSort();
  const campaign = vineCampaignOf(dayEnd(day));
  const all = useMemo(
    () => (plantings.data ?? []).filter((p) => p.status === "planted"),
    [plantings.data],
  );
  const bounds = useMemo(() => plantingBounds(all), [all]);
  const { filters, set, clear } = usePlantingFilters(bounds);
  const ctx = useMemo(
    () => ({
      campaign,
      parcelName: (id: string) => names.data?.get(id) ?? null,
    }),
    [campaign, names.data],
  );
  const result = useMemo(
    () => filterPlantings(all, filters, ctx),
    [all, filters, ctx],
  );
  // Tuiles : les filtres sans la vue, qui désigne elle-même une tuile (F5).
  const base = useMemo(
    () => filterPlantings(all, filters, ctx, { ignoreView: true }).rows,
    [all, filters, ctx],
  );
  const young = (p: (typeof all)[number]) =>
    p.firstProductionCampaign !== null && p.firstProductionCampaign > campaign;
  const active = filtersActive(filters);

  if (plantings.isLoading) return <Loading />;
  if (plantings.error) return <ErrorAlert error={plantings.error} />;
  const area = base.reduce((s, p) => s + p.areaM2, 0);
  const youngArea = base.filter(young).reduce((s, p) => s + p.areaM2, 0);
  const detached = base.filter((p) => !p.landParcelId);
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
                hint: `${base.length} plantations`,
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
          {(active || filters.view !== "all") && (
            <Text size="sm" role="status">
              {active
                ? `Filtres actifs : ${base.length} plantation${base.length > 1 ? "s" : ""} sur ${all.length}. `
                : ""}
              <Anchor
                component="button"
                type="button"
                size="sm"
                onClick={clear}
              >
                Tout afficher
              </Anchor>
            </Text>
          )}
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
              value={filters.q}
              onChange={(e) => set({ q: e.currentTarget.value })}
              w={320}
            />
            <Group gap="xs">
              <SegmentedControl
                size="xs"
                value={filters.view}
                onChange={(v) => set({ view: v as PlantingView })}
                data={[
                  { value: "all", label: "Toutes" },
                  { value: "young", label: "Jeunes vignes" },
                  { value: "detached", label: "Sans parcelle" },
                ]}
              />
              <ColumnPicker columns={columns} />
            </Group>
          </Group>
          <PlantingsFilters
            bounds={bounds}
            filters={filters}
            set={set}
            unknownYears={result.unknownYears}
            unknownDensity={result.unknownDensity}
          />
          <PlantingsTable
            farmId={farm.id}
            plantings={result.rows}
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
