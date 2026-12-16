import { useMemo } from "react";
import { Link, useParams, useSearchParams } from "react-router";
import { Alert, Anchor, Button, Group, List, Table, Text, Title } from "@mantine/core";
import type { CapDeclaration, ControlFinding } from "@fourmy/contracts";
import { useFarm } from "../../app/farm";
import { ErrorAlert, Loading } from "../../components/states";
import { PrintHeader } from "../../components/PrintHeader";
import { capChecklist, CapSummaryTable, declarationSummary } from "./CapSummaryPanel";
import { useCapChecks, useCapDeclaration, type CapStatus } from "./queries";

const fmtHa = (m2: number) => (m2 / 10_000).toLocaleString("fr-FR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });

/**
 * Déclaration PAC imprimable (lot PA6b) : récapitulatif dans l'ordre de
 * telepac, vérifications, alertes et parcelles par îlot, à garder avec le
 * dossier ou à reporter dans telepac. « Imprimer », puis « Enregistrer en PDF ».
 */
export function CapPrintPage() {
  const farm = useFarm();
  const year = Number(useParams().year);
  const [params] = useSearchParams();
  const asked = params.get("status");
  const status: CapStatus = asked === "filed" || asked === "archived" ? asked : "draft";
  const d = useCapDeclaration(farm.id, year, status);
  const checks = useCapChecks(farm.id, year, status, !!d.data);
  return (
    <div className="print-page">
      <Group justify="space-between" className="no-print" mb="md">
        <Anchor component={Link} to={`/f/${farm.id}/pac/${year}?status=${status}`}>
          ← Déclaration PAC {year}
        </Anchor>
        <Button onClick={() => window.print()}>Imprimer ou enregistrer en PDF</Button>
      </Group>
      {d.isLoading || checks.isLoading ? (
        <Loading />
      ) : d.error ? (
        <ErrorAlert error={d.error} />
      ) : !d.data ? (
        <Alert color="ardoise">Pas de déclaration PAC {year}.</Alert>
      ) : (
        <CapDoc declaration={d.data} findings={checks.data?.findings ?? []} />
      )}
    </div>
  );
}

function CapDoc({ declaration: d, findings }: { declaration: CapDeclaration; findings: ControlFinding[] }) {
  const summary = useMemo(() => declarationSummary(d), [d]);
  const checklist = useMemo(() => capChecklist(d, findings), [d, findings]);
  const alerts = findings.filter((f) => f.level === "danger" || f.level === "warning");
  return (
    <>
      <PrintHeader
        title={`Déclaration PAC ${d.year}`}
        detail={
          <>
            {" "}
            · PACAGE {d.pacage ?? "non renseigné"} · {d.status === "draft" ? `brouillon, révision ${d.revision}` : d.status === "archived" ? "brouillon archivé" : "déclaration déposée"}
          </>
        }
        legal="Préparée dans Fourmy ; seule la déclaration déposée dans telepac fait foi. Contrôles aux codes des alertes telepac 2026."
      />
      <Title order={4} mt="sm">
        Récapitulatif
      </Title>
      <CapSummaryTable summary={summary} />
      <Title order={4} mt="md">
        Vérifications
      </Title>
      <List size="sm">
        {checklist.map((c) => (
          <List.Item key={c.label}>
            {c.ok ? "✓" : "⚠"} {c.label}
          </List.Item>
        ))}
      </List>
      {alerts.length > 0 && (
        <>
          <Title order={4} mt="md">
            Alertes ({alerts.length})
          </Title>
          <List size="sm">
            {alerts.map((f, i) => (
              <List.Item key={`${f.ruleId}-${i}`}>
                <b>{f.ruleId.replace(/^pac\./, "")}</b> ({f.level === "danger" ? "bloquante" : "informative"}) · {f.message}
              </List.Item>
            ))}
          </List>
        </>
      )}
      <Title order={4} mt="md">
        Parcelles par îlot
      </Title>
      <Table withTableBorder aria-label="Parcelles par îlot">
        <Table.Thead>
          <Table.Tr>
            <Table.Th>Îlot</Table.Th>
            <Table.Th>Parcelle</Table.Th>
            <Table.Th>Culture</Table.Th>
            <Table.Th>Précision</Table.Th>
            <Table.Th>Secondaire</Table.Th>
            <Table.Th>Cases</Table.Th>
            <Table.Th ta="right">Surface (ha)</Table.Th>
          </Table.Tr>
        </Table.Thead>
        <Table.Tbody>
          {d.islets.flatMap((i) =>
            i.parcels.map((p, k) => (
              <Table.Tr key={p.id}>
                <Table.Td>{k === 0 ? `${i.number}${i.reference ? ` (${i.reference})` : i.filiation === "new" ? " (nouveau)" : ""}` : ""}</Table.Td>
                <Table.Td>{p.number}</Table.Td>
                <Table.Td>{p.cropCode ?? <i>à compléter</i>}</Table.Td>
                <Table.Td>{p.precision ?? ""}</Table.Td>
                <Table.Td>{p.secondaryCode ?? ""}</Table.Td>
                <Table.Td>
                  {[p.iae && "IAE", p.noPhyto && "sans phyto", p.seedProduction && "semences", p.attachedNumber && `rattachée à ${p.attachedNumber}`]
                    .filter(Boolean)
                    .join(", ")}
                </Table.Td>
                <Table.Td ta="right">{fmtHa(p.declaredAreaM2 ?? p.areaM2)}</Table.Td>
              </Table.Tr>
            )),
          )}
        </Table.Tbody>
      </Table>
      <Text size="xs" c="dimmed" mt="xs">
        Surfaces : admissible déclarée pour la déclaration déposée, sinon surface graphique calculée en Lambert 93.
      </Text>
    </>
  );
}
