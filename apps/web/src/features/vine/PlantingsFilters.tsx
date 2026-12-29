import { useState } from "react";
import { MultiSelect, Paper, RangeSlider, SimpleGrid, Stack, Text } from "@mantine/core";
import type { Bounds, PlantingFilters, Range } from "./plantingFilters";

const fr = (n: number) => n.toLocaleString("fr-FR");

/**
 * Filtres cépage, année et densité de Vigne › Plantations (#255, D5).
 * Curseurs : valeur locale pendant le glissement, écrite dans l'adresse au
 * relâchement (et à chaque touche au clavier).
 */
export function PlantingsFilters({
  bounds,
  filters,
  set,
  unknownYears,
  unknownDensity,
}: {
  bounds: Bounds;
  filters: PlantingFilters;
  set: (patch: Partial<PlantingFilters>) => void;
  unknownYears: number;
  unknownDensity: number;
}) {
  return (
    <Paper withBorder p="xs" aria-label="Filtres des plantations">
      <SimpleGrid cols={{ base: 1, sm: 3 }} spacing="lg">
        <MultiSelect
          label="Cépages"
          placeholder={filters.varieties.length ? undefined : "Tous les cépages"}
          data={bounds.varieties.map((v) => ({ value: v.label, label: `${v.label} (${v.count})` }))}
          value={filters.varieties}
          onChange={(varieties) => set({ varieties })}
          searchable
          clearable
          hidePickedOptions
          size="xs"
        />
        <RangeField
          label="Année de plantation"
          bounds={bounds.years}
          value={filters.years}
          step={1}
          text={(r) => (r[0] === r[1] ? String(r[0]) : `de ${r[0]} à ${r[1]}`)}
          excluded={unknownYears ? `${unknownYears} plantation${unknownYears > 1 ? "s" : ""} sans date exclue${unknownYears > 1 ? "s" : ""}` : null}
          onChange={(years) => set({ years })}
        />
        <RangeField
          label="Densité (pieds/ha)"
          bounds={bounds.density}
          value={filters.density}
          step={100}
          text={(r) => (r[0] === r[1] ? `${fr(r[0])} p/ha` : `de ${fr(r[0])} à ${fr(r[1])} p/ha`)}
          excluded={unknownDensity ? `${unknownDensity} plantation${unknownDensity > 1 ? "s" : ""} sans densité exclue${unknownDensity > 1 ? "s" : ""}` : null}
          onChange={(density) => set({ density })}
        />
      </SimpleGrid>
    </Paper>
  );
}

function RangeField({
  label,
  bounds,
  value,
  step,
  text,
  excluded,
  onChange,
}: {
  label: string;
  bounds: Range | null;
  value: Range | null;
  step: number;
  text: (r: Range) => string;
  excluded: string | null;
  onChange: (r: Range | null) => void;
}) {
  const current: Range = value ?? bounds ?? [0, 0];
  // Valeur locale pendant le glissement, recalée quand l'adresse change.
  const [local, setLocal] = useState<Range>(current);
  const [seen, setSeen] = useState(current.join("-"));
  if (seen !== current.join("-")) {
    setSeen(current.join("-"));
    setLocal(current);
  }
  return (
    <Stack gap={4}>
      <Text size="xs" fw={500}>
        {label}
      </Text>
      {!bounds || bounds[0] === bounds[1] ? (
        <Text size="sm" c="dimmed">
          {bounds ? text(bounds) : "Aucune valeur"}
        </Text>
      ) : (
        <>
          <Text size="sm" className="lv-num">
            {text(local)}
          </Text>
          <RangeSlider
            min={bounds[0]}
            max={bounds[1]}
            step={step}
            minRange={0}
            value={local}
            onChange={setLocal}
            onChangeEnd={(r) => onChange(r[0] <= bounds[0] && r[1] >= bounds[1] ? null : r)}
            label={null}
            thumbFromLabel={`${label}, de`}
            thumbToLabel={`${label}, à`}
            size="sm"
          />
        </>
      )}
      {excluded && (
        <Text size="xs" c="dimmed">
          {excluded}
        </Text>
      )}
    </Stack>
  );
}
