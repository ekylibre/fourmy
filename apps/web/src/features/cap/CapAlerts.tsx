import { Button, Group, Paper, Stack, Text, Title } from "@mantine/core";
import { Crosshair, Wrench } from "lucide-react";
import type { CapFixRequest, ControlFinding } from "@fourmy/contracts";
import { rpgAlert } from "@fourmy/certification-refs";
import { ControlLight } from "../certification/controls";

/** Correction proposée pour un constat, ou null (IP15 rogner, IP04 créer une parcelle, IP14 retirer la partie commune). */
export function fixFor(f: ControlFinding): { label: string; request: CapFixRequest } | null {
  const ids = f.refs.capIds ?? [];
  switch (f.ruleId) {
    case "pac.IP15":
      return ids[0] ? { label: "Rogner la parcelle à son îlot", request: { rule: "IP15", parcelId: ids[0] } } : null;
    case "pac.IP04":
      return ids[0] ? { label: "Créer une parcelle sur la partie libre", request: { rule: "IP04", isletId: ids[0] } } : null;
    case "pac.IP14":
      return ids.length === 2 ? { label: "Retirer la partie commune de la seconde", request: { rule: "IP14", keepId: ids[0]!, trimId: ids[1]! } } : null;
    default:
      return null;
  }
}

/** Numéro d'alerte telepac tiré de la source (« alerte 654 »). */
const alertNumber = (f: ControlFinding) => Number(/alerte (\d+)/.exec(f.source)?.[1] ?? NaN);

function FindingRow({
  f,
  canEdit,
  busy,
  onFocus,
  onFix,
}: {
  f: ControlFinding;
  canEdit: boolean;
  busy: boolean;
  onFocus: (bbox: [number, number, number, number]) => void;
  onFix: (request: CapFixRequest) => void;
}) {
  const fix = canEdit ? fixFor(f) : null;
  const alert = Number.isFinite(alertNumber(f)) ? rpgAlert(alertNumber(f)) : undefined;
  return (
    <Paper withBorder p="xs" role="listitem" aria-label={`Alerte ${f.ruleId.replace(/^pac\./, "")}`}>
      <Group justify="space-between" wrap="nowrap" align="flex-start">
        <Group gap="xs" wrap="nowrap" align="flex-start">
          <ControlLight level={f.level} variant="inline" />
          <div>
            <Text size="sm">
              <b>{f.ruleId.replace(/^pac\./, "")}</b> · {f.message}
            </Text>
            {alert?.fix && (
              <Text size="xs" c="dimmed">
                Que faire : {alert.fix}
              </Text>
            )}
            <Text size="xs" c="dimmed">
              {f.source}
            </Text>
          </div>
        </Group>
        <Group gap={4} wrap="nowrap">
          {f.location && (
            <Button size="compact-xs" variant="subtle" leftSection={<Crosshair size={12} />} onClick={() => onFocus(f.location!.bbox)}>
              Centrer
            </Button>
          )}
          {fix && (
            <Button size="compact-xs" variant="light" leftSection={<Wrench size={12} />} disabled={busy} title={fix.label} onClick={() => onFix(fix.request)}>
              Corriger
            </Button>
          )}
        </Group>
      </Group>
    </Paper>
  );
}

/**
 * Onglet Alertes (lot PA6a) : bloquantes puis informatives, centrage sur la
 * zone, correction proposée quand Fourmy en a une.
 */
export function CapAlerts({
  findings,
  canEdit,
  busy,
  onFocus,
  onFix,
}: {
  findings: readonly ControlFinding[];
  canEdit: boolean;
  busy: boolean;
  onFocus: (bbox: [number, number, number, number]) => void;
  onFix: (request: CapFixRequest) => void;
}) {
  const blocking = findings.filter((f) => f.level === "danger");
  const info = findings.filter((f) => f.level !== "danger");
  if (!findings.length) {
    return (
      <Text size="sm" c="lichen.8">
        Aucune alerte : la déclaration passe tous les contrôles de Fourmy.
      </Text>
    );
  }
  const section = (title: string, list: ControlFinding[], label: string) =>
    list.length > 0 && (
      <Stack gap={6}>
        <Title order={5}>
          {title} ({list.length})
        </Title>
        <Stack gap={6} role="list" aria-label={label}>
          {list.map((f, i) => (
            <FindingRow key={`${f.ruleId}-${i}`} f={f} canEdit={canEdit} busy={busy} onFocus={onFocus} onFix={onFix} />
          ))}
        </Stack>
      </Stack>
    );
  return (
    <Stack gap="md">
      {section("Bloquantes", blocking, "Alertes bloquantes")}
      {section("Informatives", info, "Alertes informatives")}
    </Stack>
  );
}
