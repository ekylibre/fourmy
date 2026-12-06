import { useState } from "react";
import {
  Alert,
  Anchor,
  Badge,
  Button,
  Group,
  Modal,
  NumberInput,
  Paper,
  Select,
  SimpleGrid,
  Stack,
  Table,
  Text,
  TextInput,
  Title,
} from "@mantine/core";
import { notifications } from "@mantine/notifications";
import { Download, Plus, Printer } from "lucide-react";
import { Link } from "react-router";
import {
  ANALYSIS_INDICATORS,
  HEALTH_STATUS_LABELS,
  type CellarAnalysis,
  type HarvestReceptionRow,
  type HarvestSummary,
} from "@fourmy/contracts";
import { vineCampaignOf } from "@fourmy/domain";
import { api, farmPath } from "../../app/api";
import { useAt } from "../../app/at";
import { useFarm } from "../../app/farm";
import { formatDate, formatDateTime } from "../../app/labels";
import { useParcelNames } from "../../app/queries";
import { ErrorAlert, Loading } from "../../components/states";
import {
  campaignRange,
  useAnalyses,
  useCreateAnalysis,
  useHarvestReceptions,
  useHarvestSummary,
} from "./harvest";
import { dayEnd } from "./queries";
import { parsed } from "../interventions/ReceptionFields";

const fr = (v: number | null | undefined, digits = 2) =>
  v === null || v === undefined
    ? "—"
    : v.toLocaleString("fr-FR", { maximumFractionDigits: digits });
const pct = (share: number) => `${fr(share * 100, 1)} %`;

/**
 * Vigne → Vendanges (lot VI9b) : tickets de réception de la campagne
 * viticole, récapitulatif par cru avec le rendement (CG-8), contrôles de
 * maturité au vignoble (R-INT-6). Un ticket se saisit sur une vendange
 * (formulaire d'intervention, bloc « Réception au chai »).
 */
export function HarvestPage() {
  const farm = useFarm();
  const { day } = useAt();
  const current = vineCampaignOf(dayEnd(day));
  const [campaign, setCampaign] = useState(current);
  const receptions = useHarvestReceptions(farm.id, campaign);
  const summary = useHarvestSummary(farm.id, campaign);
  const canWrite = farm.role !== "reader";

  const download = async () => {
    try {
      const blob = await api.download(
        farmPath(
          farm.id,
          `/harvest-receptions?campaign=${campaign}&format=csv`,
        ),
      );
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `registre-reception-${campaign}.csv`;
      a.click();
      URL.revokeObjectURL(url);
    } catch (e) {
      notifications.show({
        color: "brique",
        title: "Export impossible",
        message: String(e),
      });
    }
  };
  const newTicket = (procedure: string) =>
    `/f/${farm.id}/interventions/new?procedure=${procedure}&reception=1`;

  return (
    <Stack>
      <Group justify="space-between" align="flex-end">
        <Title order={1}>Vendanges {campaign}</Title>
        <Group gap="xs">
          <Select
            aria-label="Campagne viticole"
            w={120}
            data={[
              current + 1,
              current,
              current - 1,
              current - 2,
              current - 3,
            ].map((y) => ({ value: String(y), label: String(y) }))}
            value={String(campaign)}
            onChange={(v) => v && setCampaign(Number(v))}
            allowDeselect={false}
          />
          <Button
            variant="default"
            leftSection={<Download size={16} />}
            onClick={download}
          >
            CSV
          </Button>
          <Button
            variant="default"
            leftSection={<Printer size={16} />}
            component={Link}
            to={`/f/${farm.id}/print/vine/harvest-receptions?campaign=${campaign}`}
          >
            PDF
          </Button>
          {canWrite && (
            <>
              <Button
                leftSection={<Plus size={16} />}
                component={Link}
                to={newTicket("manual_vine_harvest")}
              >
                Ticket (manuelle)
              </Button>
              <Button
                variant="light"
                leftSection={<Plus size={16} />}
                component={Link}
                to={newTicket("mecanical_vine_harvest")}
              >
                Ticket (machine)
              </Button>
            </>
          )}
        </Group>
      </Group>
      <Text size="sm" c="dimmed">
        Campagne viticole du 1er novembre {campaign - 1} au 31 octobre{" "}
        {campaign}.
      </Text>

      {summary.error ? (
        <ErrorAlert error={summary.error} />
      ) : summary.data ? (
        <SummaryBlock s={summary.data} />
      ) : (
        <Loading />
      )}

      <Title order={2}>Registre de réception</Title>
      {receptions.error ? (
        <ErrorAlert error={receptions.error} />
      ) : receptions.data ? (
        <ReceptionTable farmId={farm.id} rows={receptions.data} />
      ) : (
        <Loading />
      )}

      <MaturityBlock farmId={farm.id} campaign={campaign} canWrite={canWrite} />
    </Stack>
  );
}

function SummaryBlock({ s }: { s: HarvestSummary }) {
  const t = s.totals;
  return (
    <>
      <SimpleGrid cols={{ base: 2, sm: 5 }}>
        {[
          ["Tickets", fr(t.receptions, 0)],
          ["Poids", `${fr(t.massKg, 0)} kg`],
          ["Volume", `${fr(t.volumeHl)} hl`],
          ["À 10 % vol", `${fr(t.hl10)} hl`],
          ["Alcool pur", `${fr(t.hlPureAlcohol)} hl AP`],
        ].map(([label, value]) => (
          <Paper key={label} p="sm" withBorder>
            <Text size="xs" c="dimmed">
              {label}
            </Text>
            <Text fw={600} className="lv-num">
              {value}
            </Text>
          </Paper>
        ))}
      </SimpleGrid>
      {s.byCru.map((c) =>
        c.level === "warning" ? (
          <Alert
            key={c.cru ?? "?"}
            color="paille"
            title={`Rendement ${c.cru ?? "sans cru"}`}
          >
            {c.message}
          </Alert>
        ) : null,
      )}
      {s.byCru.length > 0 && (
        <Table withTableBorder fz="sm" aria-label="Rendement par cru">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Cru</Table.Th>
              <Table.Th ta="right">Surface en production</Table.Th>
              <Table.Th ta="right">hl à 10 % vol</Table.Th>
              <Table.Th ta="right">Rendement</Table.Th>
              <Table.Th ta="right">Maximum de la campagne</Table.Th>
              <Table.Th />
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {s.byCru.map((c) => (
              <Table.Tr key={c.cru ?? "?"}>
                <Table.Td>{c.cru ?? "Sans cru"}</Table.Td>
                <Table.Td ta="right" className="lv-num">
                  {fr(c.areaHa, 4)} ha
                </Table.Td>
                <Table.Td ta="right" className="lv-num">
                  {fr(c.hl10)}
                </Table.Td>
                <Table.Td ta="right" className="lv-num">
                  {c.yieldHl10PerHa === null
                    ? "—"
                    : `${fr(c.yieldHl10PerHa, 1)} hl/ha`}
                </Table.Td>
                <Table.Td ta="right" className="lv-num">
                  {c.maxHlPerHa === null
                    ? "non renseigné"
                    : `${fr(c.maxHlPerHa, 1)} hl/ha`}
                </Table.Td>
                <Table.Td>
                  {c.level === "warning" ? (
                    <Badge color="paille">Dépassement</Badge>
                  ) : (
                    <Badge color="prairie" variant="light">
                      Conforme
                    </Badge>
                  )}
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
      {s.rows.length > 0 && (
        <Table
          withTableBorder
          fz="xs"
          aria-label="Récapitulatif par parcelle et cépage"
        >
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Parcelle</Table.Th>
              <Table.Th>Cépage</Table.Th>
              <Table.Th>Cru</Table.Th>
              <Table.Th ta="right">Poids (kg)</Table.Th>
              <Table.Th ta="right">Volume (hl)</Table.Th>
              <Table.Th ta="right">hl à 10 % vol</Table.Th>
              <Table.Th ta="right">hl/ha</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {s.rows.map((r, i) => (
              <Table.Tr key={i}>
                <Table.Td>{r.parcelName}</Table.Td>
                <Table.Td>{r.variety ?? "—"}</Table.Td>
                <Table.Td>{r.cru ?? "—"}</Table.Td>
                <Table.Td ta="right" className="lv-num">
                  {fr(r.massKg, 0)}
                  {r.massEstimatedKg > 0 && " (estimé)"}
                </Table.Td>
                <Table.Td ta="right" className="lv-num">
                  {fr(r.volumeHl)}
                  {r.volumeEstimatedHl > 0 && " (estimé)"}
                </Table.Td>
                <Table.Td ta="right" className="lv-num">
                  {fr(r.hl10)}
                </Table.Td>
                <Table.Td ta="right" className="lv-num">
                  {fr(r.yieldHl10PerHa, 1)}
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
    </>
  );
}

/** Tableau des tickets, partagé avec l'édition imprimable. */
export function ReceptionTable({
  farmId,
  rows,
  print = false,
}: {
  farmId: string;
  rows: HarvestReceptionRow[];
  print?: boolean;
}) {
  if (rows.length === 0)
    return (
      <Text c="dimmed">Aucun ticket de réception sur cette campagne.</Text>
    );
  return (
    <Table
      withTableBorder
      withColumnBorders={print}
      fz="xs"
      className={print ? "print-table" : undefined}
      aria-label="Tickets de réception"
    >
      <Table.Thead>
        <Table.Tr>
          <Table.Th>Ticket</Table.Th>
          <Table.Th>Reçu le</Table.Th>
          <Table.Th>Mode</Table.Th>
          <Table.Th>Parcelles</Table.Th>
          <Table.Th>Cépages</Table.Th>
          <Table.Th ta="right">Poids (kg)</Table.Th>
          <Table.Th ta="right">Volume (hl)</Table.Th>
          <Table.Th ta="right">TAV probable</Table.Th>
          <Table.Th>Cuves</Table.Th>
        </Table.Tr>
      </Table.Thead>
      <Table.Tbody>
        {rows.map((r) => (
          <Table.Tr key={r.interventionId + r.ticketNo}>
            <Table.Td className="lv-num">
              {print ? (
                r.ticketNo
              ) : (
                <Anchor
                  component={Link}
                  to={`/f/${farmId}/interventions/${r.interventionId}`}
                >
                  {r.ticketNo}
                </Anchor>
              )}
              {r.status === "planned" && !print && (
                <Badge ml={4} size="xs" variant="light">
                  prévu
                </Badge>
              )}
            </Table.Td>
            <Table.Td className="lv-num">
              {formatDateTime(r.receivedAt)}
            </Table.Td>
            <Table.Td>
              {r.harvestMode === "mechanical" ? "Machine" : "Manuelle"}
            </Table.Td>
            <Table.Td>
              {r.parcels.map((p) => `${p.name} (${pct(p.share)})`).join(", ")}
            </Table.Td>
            <Table.Td>{r.varieties.join(", ") || "—"}</Table.Td>
            <Table.Td ta="right" className="lv-num">
              {fr(r.massKg, 0)}
              {r.estimated === "mass" && " (estimé)"}
            </Table.Td>
            <Table.Td ta="right" className="lv-num">
              {fr(r.volumeHl)}
              {r.estimated === "volume" && " (estimé)"}
            </Table.Td>
            <Table.Td ta="right" className="lv-num">
              {typeof r.analysis.potential_abv === "number"
                ? `${fr(r.analysis.potential_abv)} % vol`
                : "—"}
            </Table.Td>
            <Table.Td>
              {r.containers
                .map((c) => `${c.name} (${fr(c.volumeHl)} hl)`)
                .join(", ") || "—"}
            </Table.Td>
          </Table.Tr>
        ))}
      </Table.Tbody>
    </Table>
  );
}

const MATURITY_FIELDS = [
  "potential_abv",
  "total_acidity",
  "ph",
  "berry_weight",
  "missing_plants",
] as const;

/** Contrôles de maturité au vignoble (R-INT-6) : un prélèvement par parcelle et par date. */
function MaturityBlock({
  farmId,
  campaign,
  canWrite,
}: {
  farmId: string;
  campaign: number;
  canWrite: boolean;
}) {
  const analyses = useAnalyses(farmId, {
    kind: "maturity",
    ...campaignRange(campaign),
  });
  const names = useParcelNames(farmId);
  const [open, setOpen] = useState(false);
  const show = (a: CellarAnalysis, key: string) => {
    const v = a.values[key];
    return typeof v === "number" ? fr(v) : "—";
  };
  return (
    <>
      <Group justify="space-between">
        <Title order={2}>Contrôles de maturité</Title>
        {canWrite && (
          <Button
            size="compact-sm"
            variant="light"
            leftSection={<Plus size={14} />}
            onClick={() => setOpen(true)}
          >
            Nouveau contrôle
          </Button>
        )}
      </Group>
      {analyses.error ? (
        <ErrorAlert error={analyses.error} />
      ) : !analyses.data ? (
        <Loading />
      ) : analyses.data.length === 0 ? (
        <Text c="dimmed">Aucun contrôle de maturité sur cette campagne.</Text>
      ) : (
        <Table withTableBorder fz="xs" aria-label="Contrôles de maturité">
          <Table.Thead>
            <Table.Tr>
              <Table.Th>Date</Table.Th>
              <Table.Th>Parcelle</Table.Th>
              {MATURITY_FIELDS.map((k) => (
                <Table.Th key={k} ta="right">
                  {ANALYSIS_INDICATORS[k].label}
                  {ANALYSIS_INDICATORS[k].unit
                    ? ` (${ANALYSIS_INDICATORS[k].unit})`
                    : ""}
                </Table.Th>
              ))}
              <Table.Th>État sanitaire</Table.Th>
            </Table.Tr>
          </Table.Thead>
          <Table.Tbody>
            {analyses.data.map((a) => (
              <Table.Tr key={a.id}>
                <Table.Td className="lv-num">
                  {formatDate(a.sampledAt)}
                </Table.Td>
                <Table.Td>
                  {(a.landParcelId && names.data?.get(a.landParcelId)) ?? "—"}
                </Table.Td>
                {MATURITY_FIELDS.map((k) => (
                  <Table.Td key={k} ta="right" className="lv-num">
                    {show(a, k)}
                  </Table.Td>
                ))}
                <Table.Td>
                  {HEALTH_STATUS_LABELS[
                    a.values.health_status as keyof typeof HEALTH_STATUS_LABELS
                  ] ?? "—"}
                </Table.Td>
              </Table.Tr>
            ))}
          </Table.Tbody>
        </Table>
      )}
      {open && (
        <MaturityModal
          farmId={farmId}
          parcels={[...(names.data ?? new Map<string, string>())]}
          onClose={() => setOpen(false)}
        />
      )}
    </>
  );
}

function MaturityModal({
  farmId,
  parcels,
  onClose,
}: {
  farmId: string;
  parcels: [string, string][];
  onClose: () => void;
}) {
  const create = useCreateAnalysis(farmId);
  const [parcel, setParcel] = useState<string | null>(null);
  const [date, setDate] = useState(new Date().toISOString().slice(0, 10));
  const [values, setValues] = useState<Record<string, number | string>>({});
  const [health, setHealth] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);
  const submit = async () => {
    const v: Record<string, number | string> = {};
    for (const [k, raw] of Object.entries(values)) {
      const n = parsed(raw);
      if (n !== undefined) v[k] = n;
    }
    if (health) v.health_status = health;
    if (!parcel) return setError("Choisissez la parcelle prélevée.");
    if (!Object.keys(v).length)
      return setError("Saisissez au moins une valeur.");
    try {
      const r = await create.mutateAsync({
        kind: "maturity",
        landParcelId: parcel,
        sampledAt: new Date(`${date}T10:00:00`).toISOString(),
        values: v,
      });
      for (const w of r.warnings)
        notifications.show({
          color: "paille",
          title: "À vérifier",
          message: w,
          autoClose: 10_000,
        });
      onClose();
    } catch (e) {
      setError(e instanceof Error ? e.message : String(e));
    }
  };
  return (
    <Modal opened onClose={onClose} title="Contrôle de maturité">
      <Stack>
        <Select
          label="Parcelle"
          required
          searchable
          data={parcels
            .map(([value, label]) => ({ value, label }))
            .sort((a, b) => a.label.localeCompare(b.label))}
          value={parcel}
          onChange={setParcel}
        />
        <TextInput
          label="Date du prélèvement"
          type="date"
          required
          value={date}
          onChange={(e) => setDate(e.currentTarget.value)}
        />
        <SimpleGrid cols={2}>
          {MATURITY_FIELDS.map((k) => (
            <NumberInput
              key={k}
              label={`${ANALYSIS_INDICATORS[k].label}${ANALYSIS_INDICATORS[k].unit ? ` (${ANALYSIS_INDICATORS[k].unit})` : ""}`}
              min={0}
              decimalScale={2}
              decimalSeparator=","
              value={values[k] ?? ""}
              onChange={(v) => setValues({ ...values, [k]: v })}
            />
          ))}
        </SimpleGrid>
        <Select
          label="État sanitaire"
          clearable
          data={Object.entries(HEALTH_STATUS_LABELS).map(([value, label]) => ({
            value,
            label,
          }))}
          value={health}
          onChange={setHealth}
        />
        {error && (
          <Text c="brique" size="sm">
            {error}
          </Text>
        )}
        <Group justify="flex-end">
          <Button variant="default" onClick={onClose}>
            Annuler
          </Button>
          <Button onClick={submit} loading={create.isPending}>
            Enregistrer
          </Button>
        </Group>
      </Stack>
    </Modal>
  );
}
