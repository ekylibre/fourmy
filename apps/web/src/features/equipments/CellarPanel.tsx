import { useState } from "react";
import { Alert, Button, Checkbox, Group, NumberInput, Paper, SegmentedControl, Select, Stack, Text, Title } from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { useMutation, useQueryClient } from "@tanstack/react-query";
import { PRESS_KIND_LABELS, PUMP_KIND_LABELS, type EquipmentCellar, type EquipmentSheet } from "@fourmy/contracts";
import { api, farmPath } from "../../app/api";
import { useFarm } from "../../app/farm";
import { errorMessage } from "../../components/RouteError";
import { useHasVine } from "../vine/queries";

/**
 * Chai (lot VI8) : un matériel peut être un alambic (chaudière et charge en
 * hl), un pressoir ou une pompe (lot VI10b). Il est ensuite choisi comme
 * outil des interventions de chai ; le type du pressoir et de la pompe sert à
 * la règle CG-9. Son entretien et ses compteurs restent ceux d'un matériel.
 */
type Role = "none" | "still" | "press" | "pump";
const PRESS_KINDS = Object.entries(PRESS_KIND_LABELS).map(([value, label]) => ({ value, label }));
const PUMP_KINDS = Object.entries(PUMP_KIND_LABELS).map(([value, label]) => ({ value, label }));

export function CellarPanel({ sheet: s }: { sheet: EquipmentSheet }) {
  const farm = useFarm();
  const hasVine = useHasVine(farm.id, new Date().getFullYear());
  const owner = farm.role === "owner";
  const client = useQueryClient();
  const cellar = s.cellar ?? null;
  const [editing, setEditing] = useState(false);
  const [role, setRole] = useState<Role>(cellar?.still ? "still" : cellar?.press ? "press" : cellar?.pump ? "pump" : "none");
  const [still, setStill] = useState({ boilerHl: cellar?.still?.boilerHl ?? ("" as number | ""), chargeHl: cellar?.still?.chargeHl ?? ("" as number | ""), firstHeatingOnly: cellar?.still?.firstHeatingOnly ?? false });
  const [press, setPress] = useState(cellar?.press?.kind ?? "pneumatic");
  const [pump, setPump] = useState(cellar?.pump?.kind ?? "impeller");
  const save = useMutation({
    mutationFn: (body: EquipmentCellar) => api.put<{ cellar: EquipmentCellar | null }>(farmPath(farm.id, `/equipments/${s.id}/cellar`), body),
    onSuccess: () => {
      void client.invalidateQueries({ queryKey: ["equipment-sheet"] });
      notifications.show({ color: "lichen", message: "Matériel de chai enregistré." });
      setEditing(false);
    },
  });
  if (!cellar && !hasVine) return null;

  const summary = cellar?.still
    ? `Alambic : chaudière de ${cellar.still.boilerHl.toLocaleString("fr-FR")} hl, charge de ${cellar.still.chargeHl.toLocaleString("fr-FR")} hl${cellar.still.firstHeatingOnly ? ", première chauffe seulement" : ""}.`
    : cellar?.press
      ? `Pressoir ${PRESS_KIND_LABELS[cellar.press.kind].toLowerCase()}.`
      : cellar?.pump
        ? `Pompe ${PUMP_KIND_LABELS[cellar.pump.kind].toLowerCase()}.`
        : "Ni alambic, ni pressoir, ni pompe.";
  const body = (): EquipmentCellar =>
    role === "still"
      ? { still: { boilerHl: Number(still.boilerHl), chargeHl: Number(still.chargeHl), firstHeatingOnly: still.firstHeatingOnly } }
      : role === "press"
        ? { press: { kind: press as keyof typeof PRESS_KIND_LABELS } }
        : role === "pump"
          ? { pump: { kind: pump as keyof typeof PUMP_KIND_LABELS } }
          : {};

  return (
    <Paper withBorder p="md" aria-label="Chai">
      <Group justify="space-between" mb="xs">
        <Title order={4}>Chai</Title>
        {owner && !editing && (
          <Button size="xs" variant="default" onClick={() => setEditing(true)}>
            Modifier
          </Button>
        )}
      </Group>
      {!editing ? (
        <Text size="sm">{summary}</Text>
      ) : (
        <Stack gap="sm">
          <SegmentedControl
            value={role}
            onChange={(v) => setRole(v as Role)}
            data={[
              { value: "none", label: "Aucun" },
              { value: "still", label: "Alambic" },
              { value: "press", label: "Pressoir" },
              { value: "pump", label: "Pompe" },
            ]}
          />
          {role === "still" && (
            <>
              <Group grow>
                <NumberInput label="Chaudière (hl)" value={still.boilerHl} onChange={(v) => setStill({ ...still, boilerHl: v === "" ? "" : Number(v) })} min={0.1} decimalScale={2} />
                <NumberInput label="Charge (hl)" value={still.chargeHl} onChange={(v) => setStill({ ...still, chargeHl: v === "" ? "" : Number(v) })} min={0.1} decimalScale={2} />
              </Group>
              <Checkbox label="Première chauffe seulement (brouillis)" checked={still.firstHeatingOnly} onChange={(e) => setStill({ ...still, firstHeatingOnly: e.currentTarget.checked })} />
            </>
          )}
          {role === "press" && <Select label="Type de pressoir" data={PRESS_KINDS} value={press} onChange={(v) => v && setPress(v as typeof press)} allowDeselect={false} />}
          {role === "pump" && <Select label="Type de pompe" data={PUMP_KINDS} value={pump} onChange={(v) => v && setPump(v as typeof pump)} allowDeselect={false} />}
          {save.error && <Alert color="brique">{errorMessage(save.error)}</Alert>}
          <Group justify="flex-end">
            <Button variant="default" size="xs" onClick={() => setEditing(false)}>
              Annuler
            </Button>
            <Button size="xs" loading={save.isPending} disabled={role === "still" && (!still.boilerHl || !still.chargeHl)} onClick={() => save.mutate(body())}>
              Enregistrer
            </Button>
          </Group>
        </Stack>
      )}
    </Paper>
  );
}
