import { Group, Paper, SegmentedControl, Text, Title } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { isSprayer } from "@fourmy/domain";
import type { EquipmentSheet, EquipmentSpraying } from "@fourmy/contracts";
import { api, farmPath } from "../../app/api";
import { useFarm } from "../../app/farm";
import { errorMessage } from "../../components/RouteError";

/**
 * Pulvérisateur (issue #222, F7) : réduction de dérive homologuée du matériel
 * (liste officielle des moyens réducteurs). Avec la charte départementale,
 * elle réduit la ZNT riverains des traitements faits avec ce pulvérisateur.
 */
export function SprayingPanel({ sheet: s }: { sheet: EquipmentSheet }) {
  const farm = useFarm();
  const owner = farm.role === "owner";
  const client = useQueryClient();
  const save = useMutation({
    mutationFn: (body: EquipmentSpraying) => api.put(farmPath(farm.id, `/equipments/${s.id}/spraying`), body),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["equipment-sheet"] });
      notifications.show({ color: "lichen", message: "Réduction de dérive enregistrée." });
    },
    onError: (e) => notifications.show({ color: "brique", message: errorMessage(e) }),
  });
  if (!isSprayer({ kind: s.kind }) && !s.spraying) return null;
  const value = String(s.spraying?.driftReductionPct ?? "none");
  return (
    <Paper withBorder p="md" aria-label="Pulvérisation">
      <Title order={4} mb="xs">
        Réduction de dérive
      </Title>
      <Group gap="sm">
        <SegmentedControl
          size="xs"
          disabled={!owner || save.isPending}
          value={value}
          onChange={(v) => save.mutate({ driftReductionPct: v === "none" ? null : (Number(v) as 66 | 75 | 90) })}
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
    </Paper>
  );
}
