import { useEffect, useState } from "react";
import { Badge, Button, Divider, Group, NumberInput, Paper, SegmentedControl, SimpleGrid, Text, Title } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useMutation, useQuery, useQueryClient } from "@tanstack/react-query";
import { fieldRate, isSprayer, DEFAULT_SPRAY_EFFICIENCY_PCT } from "@fourmy/domain";
import type { AvatarInfo, EquipmentSheet, EquipmentSpraying } from "@fourmy/contracts";
import { api, farmPath } from "../../app/api";
import { useFarm } from "../../app/farm";
import { errorMessage } from "../../components/RouteError";

type Num = number | "";
type Field = "tankL" | "volumeLPerHa" | "fieldRateHaH" | "speedKmH" | "efficiencyPct" | "rowsPerPass";
type Draft = Record<Field | "widthM", Num>;

/** Bornes de saisie (besoins #223, N3). */
const FIELDS: { key: Field; label: string; min: number; max: number; decimals: number; hint?: string }[] = [
  { key: "tankL", label: "Capacité de la cuve (l)", min: 10, max: 10_000, decimals: 0 },
  { key: "volumeLPerHa", label: "Volume de bouillie habituel (l/ha)", min: 10, max: 2_000, decimals: 0 },
  { key: "speedKmH", label: "Vitesse d'avancement (km/h)", min: 1, max: 30, decimals: 1 },
  { key: "efficiencyPct", label: "Rendement de chantier (%)", min: 30, max: 100, decimals: 0, hint: `${DEFAULT_SPRAY_EFFICIENCY_PCT} % si vide` },
  { key: "fieldRateHaH", label: "Débit de chantier (ha/h)", min: 0.1, max: 50, decimals: 2, hint: "Vide : calculé" },
  { key: "rowsPerPass", label: "Rangs traités par passage (vigne)", min: 1, max: 20, decimals: 0 },
];
const PROVENANCE: Record<string, string> = { input: "saisie", technical: "fiche technique", default: "par défaut" };

const num = (v: Num) => (v === "" ? null : v);
const fmt = (v: number) => v.toLocaleString("fr-FR", { maximumFractionDigits: 2 });
const inRange = (v: Num, min: number, max: number) => v === "" || (v >= min && v <= max);

/**
 * Pulvérisateur : réduction de dérive homologuée (#222, liste officielle des
 * moyens réducteurs), puis caractéristiques de pulvérisation (#223) qui
 * servent à préparer la bouillie à la saisie. La largeur de travail est celle
 * de l'avatar (un seul réglage, partagé avec la 3D et les ITK).
 */
export function SprayingPanel({ sheet: s }: { sheet: EquipmentSheet }) {
  const farm = useFarm();
  const owner = farm.role === "owner";
  const client = useQueryClient();
  const sprayer = isSprayer({ kind: s.kind, avatarTemplate: s.type ?? null });
  const avatar = useQuery({
    queryKey: ["avatar", farm.id, s.id],
    queryFn: () => api.get<AvatarInfo>(farmPath(farm.id, `/equipments/${s.id}/avatar`)),
    enabled: sprayer || !!s.spraying,
  });
  const resolvedWidth = Number(avatar.data?.params.workingWidthM) > 0 ? Number(avatar.data!.params.workingWidthM) : null;
  const initial = (): Draft => ({
    tankL: s.spraying?.tankL ?? "",
    volumeLPerHa: s.spraying?.volumeLPerHa ?? "",
    fieldRateHaH: s.spraying?.fieldRateHaH ?? "",
    speedKmH: s.spraying?.speedKmH ?? "",
    efficiencyPct: s.spraying?.efficiencyPct ?? "",
    rowsPerPass: s.spraying?.rowsPerPass ?? "",
    widthM: resolvedWidth ?? "",
  });
  const [draft, setDraft] = useState<Draft>(initial);
  // Fiche ou avatar rechargés : le brouillon repart des valeurs enregistrées.
  useEffect(() => setDraft(initial()), [JSON.stringify(s.spraying), resolvedWidth]); // eslint-disable-line react-hooks/exhaustive-deps

  const refresh = () => {
    void client.invalidateQueries({ queryKey: ["equipment-sheet"] });
    void client.invalidateQueries({ queryKey: ["equipments"] });
    void client.invalidateQueries({ queryKey: ["avatar", farm.id, s.id] });
  };
  const saveSpraying = (body: EquipmentSpraying) => api.put(farmPath(farm.id, `/equipments/${s.id}/spraying`), body);
  const drift = useMutation({
    mutationFn: (pct: EquipmentSpraying["driftReductionPct"]) => saveSpraying({ ...(s.spraying ?? {}), driftReductionPct: pct }),
    onSuccess: () => {
      refresh();
      notifications.show({ color: "lichen", message: "Réduction de dérive enregistrée." });
    },
    onError: (e) => notifications.show({ color: "brique", message: errorMessage(e) }),
  });
  const save = useMutation({
    mutationFn: async () => {
      await saveSpraying({
        driftReductionPct: s.spraying?.driftReductionPct ?? null,
        tankL: num(draft.tankL),
        volumeLPerHa: num(draft.volumeLPerHa),
        fieldRateHaH: num(draft.fieldRateHaH),
        speedKmH: num(draft.speedKmH),
        efficiencyPct: num(draft.efficiencyPct),
        rowsPerPass: num(draft.rowsPerPass),
      });
      if (draft.widthM !== "" && draft.widthM !== resolvedWidth) {
        await api.put(farmPath(farm.id, `/equipments/${s.id}/avatar`), { ...(avatar.data?.saved ?? {}), workingWidthM: draft.widthM });
      }
    },
    onSuccess: () => {
      refresh();
      notifications.show({ color: "lichen", message: "Caractéristiques de pulvérisation enregistrées." });
    },
    onError: (e) => notifications.show({ color: "brique", message: errorMessage(e) }),
  });

  if (!sprayer && !s.spraying) return null;
  const value = String(s.spraying?.driftReductionPct ?? "none");
  const rate = fieldRate(
    { fieldRateHaH: num(draft.fieldRateHaH), speedKmH: num(draft.speedKmH), efficiencyPct: num(draft.efficiencyPct) },
    num(draft.widthM),
  );
  const valid = FIELDS.every((f) => inRange(draft[f.key], f.min, f.max)) && inRange(draft.widthM, 0.5, 60);
  const widthSource = avatar.data?.provenance.workingWidthM;
  return (
    <Paper withBorder p="md" aria-label="Pulvérisation">
      <Title order={4} mb="xs">
        Réduction de dérive
      </Title>
      <Group gap="sm">
        <SegmentedControl
          size="xs"
          disabled={!owner || drift.isPending}
          value={value}
          onChange={(v) => drift.mutate(v === "none" ? null : (Number(v) as 66 | 75 | 90))}
          data={[
            { value: "none", label: "Aucune" },
            { value: "66", label: "66 %" },
            { value: "75", label: "75 %" },
            { value: "90", label: "90 %" },
          ]}
        />
      </Group>
      <Text size="xs" c="dimmed" mt={4}>
        Matériel inscrit sur la liste officielle des moyens réduisant la dérive. Avec la charte de la ferme, la ZNT riverains passe de 10 à 5 m (3 m à 90 %) et de 5 à 3 m.
      </Text>

      <Divider my="md" />
      <Title order={4} mb="xs">
        Caractéristiques
      </Title>
      <SimpleGrid cols={{ base: 1, sm: 2 }} spacing="sm">
        {FIELDS.map((f) => (
          <NumberInput
            key={f.key}
            label={f.label}
            description={f.hint}
            value={draft[f.key]}
            onChange={(v) => setDraft({ ...draft, [f.key]: v === "" ? "" : Number(v) })}
            min={f.min}
            max={f.max}
            decimalScale={f.decimals}
            decimalSeparator=","
            disabled={!owner}
            error={inRange(draft[f.key], f.min, f.max) ? undefined : `Entre ${fmt(f.min)} et ${fmt(f.max)}`}
          />
        ))}
        <NumberInput
          label="Largeur de travail (m)"
          description={widthSource ? `Avatar, ${PROVENANCE[widthSource] ?? widthSource}` : "Réglage partagé avec l'avatar"}
          value={draft.widthM}
          onChange={(v) => setDraft({ ...draft, widthM: v === "" ? "" : Number(v) })}
          min={0.5}
          max={60}
          decimalScale={2}
          decimalSeparator=","
          disabled={!owner}
          error={inRange(draft.widthM, 0.5, 60) ? undefined : "Entre 0,5 et 60"}
        />
      </SimpleGrid>
      <Group mt="sm" justify="space-between">
        <Text size="sm" aria-label="Débit de chantier">
          Débit de chantier :{" "}
          {rate ? (
            <>
              <b>{fmt(rate.haH)} ha/h</b>{" "}
              <Badge size="sm" variant="light" color={rate.source === "entered" ? "lichen" : "ardoise"}>
                {rate.source === "entered" ? "saisi" : "calculé"}
              </Badge>
              {rate.defaultEfficiency && (
                <Text span size="xs" c="dimmed">
                  {" "}
                  (rendement {DEFAULT_SPRAY_EFFICIENCY_PCT} % par défaut)
                </Text>
              )}
            </>
          ) : (
            <Text span c="dimmed">
              non calculé (largeur et vitesse nécessaires)
            </Text>
          )}
        </Text>
        {owner && (
          <Button size="xs" onClick={() => save.mutate()} loading={save.isPending} disabled={!valid}>
            Enregistrer
          </Button>
        )}
      </Group>
    </Paper>
  );
}
