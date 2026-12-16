import { Badge, Group, NumberInput, Paper, SegmentedControl, Select, Stack, Table, Text, Title } from "@mantine/core";
import { fieldRate, isSprayer, sprayMix, treatedWidthM, weightedRowSpacingM, type MixProduct } from "@fourmy/domain";
import { SPRAY_TANK_SPLIT_LABELS, type EquipmentSummary, type SprayingBlock, type VinePlanting } from "@fourmy/contracts";

/**
 * Préparation de la bouillie (issue #223) : volume de bouillie par hectare,
 * répartition en cuves (pleines ou égales), puis, cuve par cuve, l'eau et la
 * quantité de chaque produit, et la durée estimée du chantier. Le calcul est
 * celui de @fourmy/domain (spray-mix) ; seuls le volume, la répartition et le
 * pulvérisateur s'enregistrent. Sans `onChange` : lecture seule (fiche).
 */

export interface SprayingDraft {
  volumeLPerHa: number | "";
  split: "full" | "equal";
  sprayerId: string | null;
}

export const sprayingDraftOf = (b: SprayingBlock | null | undefined): SprayingDraft => ({
  volumeLPerHa: b?.volumeLPerHa ?? "",
  split: b?.split ?? "full",
  sprayerId: b?.sprayerId ?? null,
});

/** Pulvérisateurs de la saisie, dans l'ordre : reconnus par leur nature ou type, ou porteurs d'une cuve. */
export function sprayersOf(equipmentIds: string[], equipments: EquipmentSummary[]): EquipmentSummary[] {
  const byId = new Map(equipments.map((e) => [e.id, e]));
  return [...new Set(equipmentIds)]
    .map((id) => byId.get(id))
    .filter((e): e is EquipmentSummary => !!e && (isSprayer({ kind: e.kind, avatarTemplate: e.type ?? null }) || !!e.spraying?.tankL));
}

/** Pulvérisateur retenu : celui désigné s'il est dans la saisie, sinon le premier. */
export const chosenSprayer = (sprayers: EquipmentSummary[], sprayerId: string | null) => sprayers.find((e) => e.id === sprayerId) ?? sprayers[0] ?? null;

/** Écartement moyen (m) des plantations travaillées : celles choisies, sinon toutes celles des parcelles. */
export function rowSpacingFor(plantings: VinePlanting[] | undefined, targets: { id: string; plantingIds?: string[] }[]): number | null {
  if (!plantings?.length) return null;
  const used = targets.flatMap((t) =>
    plantings.filter((p) => p.status === "planted" && p.landParcelId === t.id && (!t.plantingIds?.length || t.plantingIds.includes(p.id))),
  );
  return weightedRowSpacingM(used.map((p) => ({ areaM2: p.areaM2, rowSpacingCm: p.rowSpacingCm })));
}

export interface SprayProduct extends MixProduct {
  label: string;
  /** Unité affichée. */
  unitLabel: string;
}

const fmt = (v: number, digits = 2) => v.toLocaleString("fr-FR", { maximumFractionDigits: digits });
export const formatDuration = (min: number) => (min < 60 ? `${min} min` : `${Math.floor(min / 60)} h ${String(min % 60).padStart(2, "0")}`);

export function SprayMixPanel({
  areaM2,
  sprayers,
  rowSpacingM,
  products,
  value,
  onChange,
}: {
  areaM2: number;
  sprayers: EquipmentSummary[];
  rowSpacingM: number | null;
  products: SprayProduct[];
  value: SprayingDraft;
  onChange?: (v: SprayingDraft) => void;
}) {
  const sprayer = chosenSprayer(sprayers, value.sprayerId);
  const spec = { ...(sprayer?.spraying ?? {}), workingWidthM: sprayer?.workingWidthM ?? null };
  const width = treatedWidthM(spec, rowSpacingM);
  const rate = fieldRate(spec, width?.widthM);
  const areaHa = areaM2 / 10_000;
  const volume = value.volumeLPerHa === "" ? null : value.volumeLPerHa;
  const mix = volume && areaHa > 0 ? sprayMix({ areaHa, volumeLPerHa: volume, tankL: spec.tankL, split: value.split, products, rateHaH: rate?.haH }) : null;
  const editable = !!onChange;
  if (!editable && volume === null) return null;

  return (
    <Paper withBorder p="md" aria-label="Préparation de la bouillie">
      <Title order={4} mb="xs">
        Préparation de la bouillie
      </Title>
      <Stack gap="sm">
        {editable ? (
          <Group align="flex-end" gap="sm">
            <NumberInput
              label="Volume de bouillie (l/ha)"
              value={value.volumeLPerHa}
              onChange={(v) => onChange({ ...value, volumeLPerHa: v === "" ? "" : Number(v) })}
              min={10}
              max={2000}
              decimalScale={0}
              w={200}
              description={sprayer?.spraying?.volumeLPerHa ? `Habituel : ${fmt(sprayer.spraying.volumeLPerHa)} l/ha` : undefined}
            />
            <SegmentedControl
              aria-label="Répartition"
              value={value.split}
              onChange={(v) => onChange({ ...value, split: v as SprayingDraft["split"] })}
              data={[
                { value: "full", label: SPRAY_TANK_SPLIT_LABELS.full },
                { value: "equal", label: SPRAY_TANK_SPLIT_LABELS.equal },
              ]}
            />
            {sprayers.length > 1 && (
              <Select
                label="Pulvérisateur"
                value={sprayer?.id ?? null}
                onChange={(id) => onChange({ ...value, sprayerId: id })}
                data={sprayers.map((e) => ({ value: e.id, label: e.name }))}
                allowDeselect={false}
                w={220}
              />
            )}
          </Group>
        ) : (
          <Text size="sm">
            <strong>Volume de bouillie :</strong> {fmt(volume!, 0)} l/ha{mix && mix.totalL > 0 ? `, ${fmt(mix.totalL, 0)} l` : ""} · {SPRAY_TANK_SPLIT_LABELS[value.split].toLowerCase()}
            {sprayer ? ` · ${sprayer.name}` : ""}
          </Text>
        )}

        {!volume ? (
          <Text size="sm" c="dimmed">
            Saisissez le volume de bouillie pour préparer les cuves.
          </Text>
        ) : !mix ? (
          <Text size="sm" c="dimmed">
            Choisissez les parcelles pour calculer le volume total.
          </Text>
        ) : (
          <>
            {editable && (
              <Text size="sm">
                Total : <strong>{fmt(mix.totalL, 0)} l</strong> sur {fmt(areaHa)} ha
              </Text>
            )}
            {mix.tanks === null ? (
              <Text size="sm" c="dimmed">
                Capacité de la cuve inconnue{sprayer ? ` (${sprayer.name})` : " : ajoutez un pulvérisateur dont la cuve est renseignée"}.
              </Text>
            ) : (
              <Table withTableBorder striped aria-label="Préparation cuve par cuve" captionSide="top">
                <Table.Caption>
                  {mix.tanks.length} cuve{mix.tanks.length > 1 ? "s" : ""} de {fmt(spec.tankL!, 0)} l au plus
                </Table.Caption>
                <Table.Thead>
                  <Table.Tr>
                    <Table.Th>Cuve</Table.Th>
                    <Table.Th>Eau (l)</Table.Th>
                    {products.map((p) => (
                      <Table.Th key={p.key}>
                        {p.label} ({p.unitLabel})
                      </Table.Th>
                    ))}
                  </Table.Tr>
                </Table.Thead>
                <Table.Tbody>
                  {mix.tanks.map((t, k) => (
                    <Table.Tr key={k}>
                      <Table.Td>Cuve {k + 1}</Table.Td>
                      <Table.Td className="lv-num">{fmt(t.waterL, 0)}</Table.Td>
                      {t.products.map((p) => (
                        <Table.Td key={p.key} className="lv-num">
                          {fmt(p.quantity)}
                        </Table.Td>
                      ))}
                    </Table.Tr>
                  ))}
                </Table.Tbody>
                <Table.Tfoot>
                  <Table.Tr>
                    <Table.Th>Total</Table.Th>
                    <Table.Th className="lv-num">{fmt(mix.totalL, 0)}</Table.Th>
                    {products.map((p, j) => (
                      <Table.Th key={p.key} className="lv-num">
                        {fmt(mix.tanks!.reduce((sum, t) => sum + t.products[j]!.quantity, 0))}
                      </Table.Th>
                    ))}
                  </Table.Tr>
                </Table.Tfoot>
              </Table>
            )}
            <Text size="sm" c="dimmed" aria-label="Durée du chantier">
              {mix.durationMin !== null && rate ? (
                <>
                  Durée estimée : <strong>{formatDuration(mix.durationMin)}</strong> à {fmt(rate.haH)} ha/h{" "}
                  <Badge size="xs" variant="light" color={rate.source === "entered" ? "lichen" : "ardoise"}>
                    {rate.source === "entered" ? "saisi" : "calculé"}
                  </Badge>
                </>
              ) : (
                "Durée non estimée : débit de chantier inconnu."
              )}
              {width?.source === "rows" && rowSpacingM && ` · largeur : ${spec.rowsPerPass} rangs × ${fmt(rowSpacingM)} m (écartement moyen)`}
            </Text>
          </>
        )}
      </Stack>
    </Paper>
  );
}
