import { Chip, Group, MultiSelect, NumberInput, Stack, Text } from "@mantine/core";
import { isPruning, type Intervention, type ProcedureCatalogueItem } from "@fourmy/contracts";
import { useVinePlantings } from "../vine/queries";
import { cadastralLabel } from "../vine/PlantingsTable";

/**
 * Champs vigne du formulaire d'intervention (lot VI7) : options métier de la
 * procédure (mode de taille, zone désherbée…), yeux francs par pied à la
 * taille (CG-4), plantations travaillées par parcelle (R-INT-3 : la surface
 * travaillée devient leur somme).
 */
export interface VineDraft {
  options: string[];
  budsPerPlant: number | "";
  /** Parcelle → plantations choisies (vide : toute la parcelle) et leur surface. */
  plantings: Record<string, { ids: string[]; areaM2: number }>;
}

export function vineDraft(i: Intervention | undefined): VineDraft {
  return {
    options: i?.options ?? [],
    budsPerPlant: i?.vine?.budsPerPlant ?? "",
    plantings: Object.fromEntries(
      (i?.targets ?? []).filter((t) => t.plantingIds?.length).map((t) => [t.id, { ids: t.plantingIds!, areaM2: t.workedAreaM2 ?? 0 }]),
    ),
  };
}

/** Options proposées pour la procédure et les motifs saisis. */
export function visibleOptions(procedure: ProcedureCatalogueItem | undefined, purposes: string[]) {
  if (!procedure?.options.length) return [];
  if (procedure.optionsWhenPurpose && !purposes.includes(procedure.optionsWhenPurpose)) return [];
  return procedure.options;
}

/** Partie vigne du corps envoyé à l'API. */
export function vineBody(procedure: ProcedureCatalogueItem | undefined, purposes: string[], v: VineDraft) {
  const allowed = new Set(visibleOptions(procedure, purposes).map((o) => o.value));
  return {
    options: v.options.filter((o) => allowed.has(o)),
    ...(procedure && isPruning(procedure.code) && v.budsPerPlant !== "" ? { vine: { budsPerPlant: v.budsPerPlant } } : {}),
  };
}

export function VineFields({
  farmId,
  day,
  procedure,
  purposes,
  parcels,
  parcelName,
  value,
  onChange,
}: {
  farmId: string;
  day: string;
  procedure: ProcedureCatalogueItem;
  purposes: string[];
  parcels: string[];
  parcelName: (id: string) => string;
  value: VineDraft;
  onChange: (v: VineDraft) => void;
}) {
  const options = visibleOptions(procedure, purposes);
  const vine = procedure.category === "vine";
  const plantings = useVinePlantings(farmId, day);
  const planted = (plantings.data ?? []).filter((p) => p.status === "planted" && p.landParcelId && parcels.includes(p.landParcelId));
  const byParcel = parcels.map((id) => ({ id, list: planted.filter((p) => p.landParcelId === id) })).filter((x) => x.list.length > 0);
  if (!options.length && !isPruning(procedure.code) && !(vine && byParcel.length)) return null;
  const choose = (parcelId: string, ids: string[]) => {
    const next = { ...value.plantings };
    if (ids.length) {
      next[parcelId] = { ids, areaM2: planted.filter((p) => ids.includes(p.id)).reduce((s, p) => s + p.areaM2, 0) };
    } else delete next[parcelId];
    onChange({ ...value, plantings: next });
  };
  return (
    <Stack gap="xs" aria-label="Champs vigne">
      {options.length > 0 && (
        <div>
          <Text size="sm" fw={500} mb={4}>
            {procedure.optionsLabel}
          </Text>
          <Chip.Group multiple value={value.options} onChange={(v) => onChange({ ...value, options: v })}>
            <Group gap="xs">
              {options.map((o) => (
                <Chip key={o.value} value={o.value} size="sm">
                  {o.label}
                </Chip>
              ))}
            </Group>
          </Chip.Group>
        </div>
      )}
      {isPruning(procedure.code) && (
        <NumberInput
          label="Yeux francs laissés par pied (facultatif)"
          description="Cognac : au plus 80 000 yeux par hectare."
          value={value.budsPerPlant}
          onChange={(v) => onChange({ ...value, budsPerPlant: v === "" ? "" : Number(v) })}
          min={1}
          max={100}
          allowDecimal={false}
          w={260}
        />
      )}
      {vine &&
        byParcel.map(({ id, list }) => (
          <MultiSelect
            key={id}
            label={`Plantations travaillées : ${parcelName(id)}`}
            description={
              value.plantings[id]?.ids.length
                ? `Surface travaillée : ${(value.plantings[id]!.areaM2 / 10_000).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} ha`
                : "Toute la parcelle si rien n'est choisi."
            }
            placeholder={value.plantings[id]?.ids.length ? undefined : "Toutes les plantations"}
            data={list.map((p) => ({ value: p.id, label: `${p.varietyLabel} · ${cadastralLabel(p.cadastralRef)} n° ${Number(p.orderNo)} · ${(p.areaM2 / 10_000).toLocaleString("fr-FR", { maximumFractionDigits: 2 })} ha` }))}
            value={value.plantings[id]?.ids ?? []}
            onChange={(ids) => choose(id, ids)}
            clearable
            searchable
          />
        ))}
    </Stack>
  );
}
