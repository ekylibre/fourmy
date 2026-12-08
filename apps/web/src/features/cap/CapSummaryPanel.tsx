import { useMemo, useState } from "react";
import { Link } from "react-router";
import { Alert, Button, Group, List, Stack, Table, Text, ThemeIcon, Title, Tooltip } from "@mantine/core";
import { Check, Download, FileText, Printer, TriangleAlert } from "lucide-react";
import type { CapDeclaration, ControlFinding } from "@fourmy/contracts";
import { capSummary, capSummaryCsv, type CapSummary } from "@fourmy/domain";
import { ApiError } from "../../app/api";
import { downloadTelepac, saveFile, type CapStatus } from "./queries";

const fmtHa = (v: number) => v.toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/** Récapitulatif de la déclaration (parcelles : surface admissible déclarée, sinon graphique). */
export function declarationSummary(d: CapDeclaration): CapSummary {
  return capSummary(
    d.islets.flatMap((i) => i.parcels.map((p) => ({ cropCode: p.cropCode, precision: p.precision, areaM2: p.declaredAreaM2 ?? p.areaM2, iae: p.iae }))),
  );
}

/** Tableau du récapitulatif, en blocs TA, PP, CP (aussi sur la page d'impression). */
export function CapSummaryTable({ summary }: { summary: CapSummary }) {
  return (
    <Table striped withTableBorder aria-label="Récapitulatif par culture">
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Code</Table.Th>
          <Table.Th>Culture</Table.Th>
          <Table.Th>Précision</Table.Th>
          <Table.Th ta="right">Parcelles</Table.Th>
          <Table.Th ta="right">Surface (ha)</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {summary.blocks.map((b) => [
          <Table.Tr key={b.block}>
            <Table.Td colSpan={4}>
              <b>{b.label}</b>
            </Table.Td>
            <Table.Td ta="right">
              <b>{fmtHa(b.areaHa)}</b>
            </Table.Td>
          </Table.Tr>,
          ...b.rows.map((r) => (
            <Table.Tr key={`${b.block}-${r.code}-${r.precision ?? ""}`}>
              <Table.Td>{r.code}</Table.Td>
              <Table.Td>{r.label}</Table.Td>
              <Table.Td>{r.precision ? `${r.precision}${r.precisionLabel ? ` — ${r.precisionLabel}` : ""}` : ""}</Table.Td>
              <Table.Td ta="right">{r.parcels}</Table.Td>
              <Table.Td ta="right">{fmtHa(r.areaHa)}</Table.Td>
            </Table.Tr>
          )),
        ])}
        {summary.missing.parcels > 0 && (
          <Table.Tr>
            <Table.Td colSpan={3}>
              <Text c="brique.7" size="sm">
                Sans culture (n°610)
              </Text>
            </Table.Td>
            <Table.Td ta="right">{summary.missing.parcels}</Table.Td>
            <Table.Td ta="right">{fmtHa(summary.missing.areaHa)}</Table.Td>
          </Table.Tr>
        )}
        <Table.Tr>
          <Table.Td colSpan={4}>
            <b>Total</b>
          </Table.Td>
          <Table.Td ta="right">
            <b>{fmtHa(summary.totalHa)}</b>
          </Table.Td>
        </Table.Tr>
      </Table.Tbody>
    </Table>
  );
}

export interface CapCheckItem {
  ok: boolean;
  label: string;
}

/** Liste de vérifications avant de reporter la déclaration dans telepac. */
export function capChecklist(d: CapDeclaration, findings: readonly ControlFinding[]): CapCheckItem[] {
  const parcels = d.islets.flatMap((i) => i.parcels);
  const blocking = findings.filter((f) => f.level === "danger").length;
  const toCheck = parcels.reduce((n, p) => n + p.toCheck.length, 0) + d.islets.reduce((n, i) => n + i.toCheck.length, 0);
  const noReason = d.islets.filter((i) => i.filiation === "modified" && !i.changeReason).length;
  const fresh = d.islets.filter((i) => i.filiation === "new").length;
  const items: CapCheckItem[] = [
    { ok: blocking === 0, label: blocking ? `${blocking} alerte(s) bloquante(s) à corriger` : "Aucune alerte bloquante" },
    { ok: toCheck === 0, label: toCheck ? `${toCheck} point(s) laissé(s) à vérifier par la préparation` : "Points de la préparation vérifiés" },
    { ok: noReason === 0, label: noReason ? `${noReason} îlot(s) au contour modifié sans motif` : "Motif donné pour chaque contour modifié" },
  ];
  if (fresh) items.push({ ok: false, label: `${fresh} nouvel(s) îlot(s) : à dessiner aussi dans telepac, qui en attribue la référence` });
  if (d.status === "draft") {
    items.push({ ok: false, label: "Demandeur, effectifs et demandes d'aides repris de la déclaration de départ : à revoir dans telepac" });
  }
  return items;
}

/**
 * Onglet « Ma déclaration » (lot PA6b) : récapitulatif dans l'ordre de
 * telepac, liste de vérifications, exports XML (brouillon sans alerte
 * bloquante, ou déclaration déposée), CSV et PDF (page d'impression).
 */
export function CapSummaryPanel({
  farmId,
  declaration,
  findings,
  status,
}: {
  farmId: string;
  declaration: CapDeclaration;
  findings: readonly ControlFinding[];
  status: CapStatus;
}) {
  const summary = useMemo(() => declarationSummary(declaration), [declaration]);
  const checklist = useMemo(() => capChecklist(declaration, findings), [declaration, findings]);
  const blocking = findings.filter((f) => f.level === "danger").length;
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const xmlDisabled = status === "draft" && blocking > 0;

  const exportXml = async () => {
    setBusy(true);
    setError(null);
    try {
      const { blob, fileName } = await downloadTelepac(farmId, declaration.year, status);
      saveFile(blob, fileName);
    } catch (err) {
      const list = err instanceof ApiError ? (err.body?.findings as ControlFinding[] | undefined) : undefined;
      setError(list?.length ? `${err instanceof Error ? err.message : ""} (${list.map((f) => f.ruleId.replace(/^pac\./, "")).join(", ")})` : err instanceof Error ? err.message : String(err));
    } finally {
      setBusy(false);
    }
  };
  const exportCsv = () =>
    saveFile(new Blob(["﻿" + capSummaryCsv(summary)], { type: "text/csv;charset=utf-8" }), `pac-${declaration.year}-${status === "draft" ? "brouillon" : status === "archived" ? "brouillon-archive" : "deposee"}.csv`);

  return (
    <Stack gap="md">
      <Group gap="xs">
        {status !== "archived" && (
          <Tooltip label="Corrigez d'abord les alertes bloquantes" disabled={!xmlDisabled}>
            <span>
              <Button leftSection={<Download size={16} />} disabled={xmlDisabled} loading={busy} onClick={() => void exportXml()}>
                Dossier telepac (XML)
              </Button>
            </span>
          </Tooltip>
        )}
        <Button variant="light" leftSection={<FileText size={16} />} onClick={exportCsv}>
          Récapitulatif (CSV)
        </Button>
        <Button
          variant="light"
          leftSection={<Printer size={16} />}
          component={Link}
          to={`/f/${farmId}/print/pac/${declaration.year}?status=${status}`}
          target="_blank"
        >
          Imprimer (PDF)
        </Button>
      </Group>
      {error && (
        <Alert color="brique" title="Export refusé" withCloseButton onClose={() => setError(null)}>
          {error}
        </Alert>
      )}
      <Stack gap={4}>
        <Title order={5}>Vérifications</Title>
        <List spacing={4} aria-label="Vérifications avant dépôt" listStyleType="none" p={0}>
          {checklist.map((c) => (
            <List.Item
              key={c.label}
              icon={
                <ThemeIcon size={18} radius="xl" color={c.ok ? "lichen" : "paille"}>
                  {c.ok ? <Check size={12} /> : <TriangleAlert size={12} />}
                </ThemeIcon>
              }
            >
              <Text size="sm">{c.label}</Text>
            </List.Item>
          ))}
        </List>
      </Stack>
      <Stack gap={4}>
        <Title order={5}>Récapitulatif</Title>
        <CapSummaryTable summary={summary} />
        {summary.iaeFallowHa > 0 && (
          <Text size="xs" c="dimmed">
            Dont jachères comptées en IAE : {fmtHa(summary.iaeFallowHa)} ha.
          </Text>
        )}
      </Stack>
    </Stack>
  );
}
