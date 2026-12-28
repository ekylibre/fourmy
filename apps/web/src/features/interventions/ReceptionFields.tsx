import {
  ActionIcon,
  Button,
  Checkbox,
  Divider,
  Group,
  NumberInput,
  Select,
  SimpleGrid,
  Stack,
  Switch,
  Text,
  TextInput,
  Textarea,
} from "@mantine/core";
import { Plus, Trash2, TriangleAlert } from "lucide-react";
import { formatLiters } from "@fourmy/ui-lyvre";
import {
  HEALTH_STATUS_LABELS,
  isHarvestReception,
  type HarvestReception,
  type InterventionPlanWrite,
  type Intervention,
  type Snapshot,
} from "@fourmy/contracts";

/**
 * Ticket de réception d'une vendange (lot VI9b, R-REC-1 à 6) : poids et/ou
 * volume, cuves de destination, part de chaque parcelle, analyse (TAV
 * probable obligatoire). L'API complète le reste : numéro, grandeur estimée
 * par le taux kg/hl, origines par plantation, lots de vendange.
 */
export interface ReceptionDraft {
  enabled: boolean;
  ticketNo: string;
  /** Date et heure locales (« 2026-10-02T09:30 »). */
  receivedAt: string;
  massKg: number | string;
  volumeHl: number | string;
  destinations: { containerId: string | null; volumeHl: number | string }[];
  /** Parcelle → part en % ; vide partout : parts proposées au prorata des surfaces. */
  shares: Record<string, number | string>;
  potentialAbv: number | string;
  ph: number | string;
  totalAcidity: number | string;
  health: string | null;
  lastLoad: boolean;
  notes: string;
}

const num = (v: number | string | undefined) =>
  typeof v === "number" ? v : "";
/** Saisie d'un NumberInput (nombre, ou texte en cours de frappe comme « 8, ») : nombre, ou undefined si vide. */
export const parsed = (v: number | string): number | undefined => {
  if (typeof v === "number") return v;
  const n = Number(v.replace(/\s/g, "").replace(",", "."));
  return v.trim() === "" || !Number.isFinite(n) ? undefined : n;
};

export function receptionDraft(
  i: Intervention | undefined,
  receivedAt: string,
  enabled = false,
): ReceptionDraft {
  const r = i?.reception;
  return {
    enabled: !!r || enabled,
    ticketNo: r?.ticketNo ?? "",
    receivedAt,
    massKg: r && r.estimated !== "mass" ? (r.massKg ?? "") : "",
    volumeHl: r && r.estimated !== "volume" ? (r.volumeHl ?? "") : "",
    destinations: r?.destinations.length
      ? r.destinations.map((d) => ({
          containerId: d.containerId,
          volumeHl: d.volumeHl,
        }))
      : [{ containerId: null, volumeHl: "" }],
    shares: Object.fromEntries(
      (i?.targets ?? [])
        .filter((t) => t.share !== undefined && r)
        .map((t) => [t.id, Math.round(t.share! * 10_000) / 100]),
    ),
    potentialAbv: num(r?.analysis.potential_abv),
    ph: num(r?.analysis.ph),
    totalAcidity: num(r?.analysis.total_acidity),
    health:
      typeof r?.analysis.health_status === "string"
        ? r.analysis.health_status
        : null,
    lastLoad: r?.lastLoad ?? false,
    notes: r?.notes ?? "",
  };
}

/**
 * Cuves que la réception ferait déborder (retour de recette du 28/12) :
 * contenu actuel + volumes saisis pour cette cuve (une cuve peut figurer sur
 * plusieurs lignes) au-delà de sa capacité. Avertissement seul : l'API
 * enregistre et renvoie le même constat (capacityWarnings).
 */
export function tankOverflows(
  destinations: ReceptionDraft["destinations"],
  containers: {
    id: string;
    name: string;
    volumeL: number;
    version: { capacityL: number };
  }[],
): Map<number, string> {
  const incomingL = new Map<string, number>();
  const lastRow = new Map<string, number>();
  destinations.forEach((x, i) => {
    const hl = parsed(x.volumeHl);
    if (!x.containerId || hl === undefined) return;
    incomingL.set(
      x.containerId,
      (incomingL.get(x.containerId) ?? 0) + hl * 100,
    );
    lastRow.set(x.containerId, i);
  });
  const out = new Map<number, string>();
  for (const [id, inL] of incomingL) {
    const c = containers.find((k) => k.id === id);
    const cap = c?.version.capacityL ?? 0;
    if (!c || cap <= 0) continue;
    const already = Math.max(c.volumeL, 0);
    if (already + inL > cap * (1 + 1e-6))
      out.set(
        lastRow.get(id)!,
        `${c.name} : ${formatLiters(already + inL)} après la réception, au-delà de sa capacité (${formatLiters(cap)}${already > 0 ? ` ; déjà ${formatLiters(already)}` : ""}).`,
      );
  }
  return out;
}

/** Parts saisies (0 à 1) si toutes les parcelles en ont une, sinon aucune. */
export function receptionShares(
  d: ReceptionDraft,
  parcels: string[],
): Map<string, number> | null {
  if (
    !d.enabled ||
    parcels.length < 2 ||
    !parcels.every((id) => parsed(d.shares[id] ?? "") !== undefined)
  )
    return null;
  return new Map(
    parcels.map((id) => [
      id,
      Math.round(parsed(d.shares[id]!)! * 100) / 10_000,
    ]),
  );
}

/** Partie « reception » du corps envoyé à l'API. */
export function receptionBody(
  code: string | null,
  d: ReceptionDraft,
  toIso: (local: string) => string,
): Pick<InterventionPlanWrite, "reception"> {
  if (!code || !isHarvestReception(code) || !d.enabled) return {};
  const analysis: Record<string, number | string> = {};
  const put = (key: string, v: number | string) => {
    const n = parsed(v);
    if (n !== undefined) analysis[key] = n;
  };
  put("potential_abv", d.potentialAbv);
  put("ph", d.ph);
  put("total_acidity", d.totalAcidity);
  const massKg = parsed(d.massKg);
  const volumeHl = parsed(d.volumeHl);
  if (d.health) analysis.health_status = d.health;
  return {
    reception: {
      ...(d.ticketNo.trim() ? { ticketNo: d.ticketNo.trim() } : {}),
      receivedAt: toIso(d.receivedAt),
      ...(massKg !== undefined ? { massKg } : {}),
      ...(volumeHl !== undefined ? { volumeHl } : {}),
      destinations: d.destinations.flatMap((x) => {
        const v = parsed(x.volumeHl);
        return x.containerId && v !== undefined
          ? [{ containerId: x.containerId, volumeHl: v }]
          : [];
      }),
      analysis,
      ...(d.lastLoad ? { lastLoad: true } : {}),
      ...(d.notes.trim() ? { notes: d.notes.trim() } : {}),
    },
  };
}

export function ReceptionFields({
  value: d,
  onChange,
  containers,
  parcels,
  parcelName,
}: {
  value: ReceptionDraft;
  onChange: (d: ReceptionDraft) => void;
  containers: Snapshot["containers"];
  parcels: string[];
  parcelName: (id: string) => string;
}) {
  const set = (patch: Partial<ReceptionDraft>) => onChange({ ...d, ...patch });
  const tanks = containers
    .filter((c) => c.version.kind === "tank" || c.version.kind === "vat")
    .map((c) => ({ value: c.id, label: c.name }));
  const overflows = tankOverflows(d.destinations, containers);
  const inTanks = d.destinations.reduce(
    (s, x) => s + (parsed(x.volumeHl) ?? 0),
    0,
  );
  const typed = parcels.filter(
    (id) => parsed(d.shares[id] ?? "") !== undefined,
  );
  const shareSum = typed.reduce((s, id) => s + parsed(d.shares[id]!)!, 0);
  const setDest = (
    i: number,
    patch: Partial<ReceptionDraft["destinations"][number]>,
  ) =>
    set({
      destinations: d.destinations.map((x, j) =>
        j === i ? { ...x, ...patch } : x,
      ),
    });

  return (
    <Stack gap="xs" aria-label="Réception de vendange">
      <Divider label="Réception au chai" labelPosition="left" />
      <Switch
        label="Ticket de réception"
        checked={d.enabled}
        onChange={(e) => set({ enabled: e.currentTarget.checked })}
      />
      {d.enabled && (
        <>
          <SimpleGrid cols={{ base: 1, sm: 4 }}>
            <TextInput
              label="N° de ticket"
              placeholder="automatique"
              value={d.ticketNo}
              onChange={(e) => set({ ticketNo: e.currentTarget.value })}
            />
            <TextInput
              label="Reçu le"
              type="datetime-local"
              value={d.receivedAt}
              onChange={(e) => set({ receivedAt: e.currentTarget.value })}
              required
            />
            <NumberInput
              label="Poids (kg)"
              min={0}
              decimalSeparator=","
              thousandSeparator=" "
              value={d.massKg}
              onChange={(v) => set({ massKg: v })}
            />
            <NumberInput
              label="Volume (hl)"
              min={0}
              decimalScale={2}
              decimalSeparator=","
              value={d.volumeHl}
              placeholder={
                inTanks ? String(inTanks).replace(".", ",") : undefined
              }
              description={
                inTanks ? "par défaut : la somme des cuves" : undefined
              }
              onChange={(v) => set({ volumeHl: v })}
            />
          </SimpleGrid>
          <Text size="xs" c="dimmed">
            Poids ou volume suffit : l'autre est estimé par le taux kg/hl
            (réglages vigne) et marqué comme estimé.
          </Text>

          <Text size="sm" fw={500}>
            Cuves
          </Text>
          {d.destinations.map((x, i) => (
            <Stack key={i} gap={2}>
              <Group gap="xs" align="flex-end">
                <Select
                  label={i === 0 ? "Cuve" : undefined}
                  aria-label={`Cuve ${i + 1}`}
                  placeholder={
                    tanks.length ? "Choisir une cuve" : "Aucune cuve au chai"
                  }
                  data={tanks}
                  value={x.containerId}
                  onChange={(v) => setDest(i, { containerId: v })}
                  searchable
                  w={220}
                />
                <NumberInput
                  label={i === 0 ? "Volume (hl)" : undefined}
                  aria-label={`Volume en cuve ${i + 1}`}
                  min={0}
                  decimalScale={2}
                  decimalSeparator=","
                  value={x.volumeHl}
                  onChange={(v) => setDest(i, { volumeHl: v })}
                  w={130}
                />
                {d.destinations.length > 1 && (
                  <ActionIcon
                    variant="subtle"
                    color="brique"
                    aria-label={`Retirer la cuve ${i + 1}`}
                    onClick={() =>
                      set({
                        destinations: d.destinations.filter((_, j) => j !== i),
                      })
                    }
                  >
                    <Trash2 size={16} />
                  </ActionIcon>
                )}
              </Group>
              {overflows.has(i) && (
                <Group
                  gap={4}
                  wrap="nowrap"
                  role="status"
                  aria-label={`Capacité de la cuve ${i + 1}`}
                >
                  <TriangleAlert
                    size={14}
                    color="var(--mantine-color-paille-7)"
                    aria-hidden
                  />
                  <Text size="xs" c="paille.8">
                    {overflows.get(i)}
                  </Text>
                </Group>
              )}
            </Stack>
          ))}
          <Button
            size="compact-sm"
            variant="subtle"
            leftSection={<Plus size={14} />}
            w="fit-content"
            onClick={() =>
              set({
                destinations: [
                  ...d.destinations,
                  { containerId: null, volumeHl: "" },
                ],
              })
            }
          >
            Ajouter une cuve
          </Button>
          <Text size="xs" c="dimmed">
            Sans cuve, le ticket est enregistré sans entrer au chai (pesée
            seule).
          </Text>

          {parcels.length > 1 && (
            <>
              <Text size="sm" fw={500}>
                Part de chaque parcelle (%)
              </Text>
              <Group gap="xs">
                {parcels.map((id) => (
                  <NumberInput
                    key={id}
                    label={parcelName(id)}
                    min={0}
                    max={100}
                    decimalScale={2}
                    decimalSeparator=","
                    placeholder="auto"
                    value={d.shares[id] ?? ""}
                    onChange={(v) => set({ shares: { ...d.shares, [id]: v } })}
                    w={150}
                  />
                ))}
              </Group>
              <Text
                size="xs"
                c={
                  typed.length &&
                  (typed.length < parcels.length ||
                    Math.abs(shareSum - 100) > 0.1)
                    ? "brique"
                    : "dimmed"
                }
              >
                {typed.length === 0
                  ? "Vides : parts proposées au prorata des surfaces."
                  : typed.length < parcels.length
                    ? "Renseignez la part de chaque parcelle, ou aucune."
                    : `Total : ${shareSum.toLocaleString("fr-FR")} % (100 % attendu).`}
              </Text>
            </>
          )}

          <Text size="sm" fw={500}>
            Analyse
          </Text>
          <SimpleGrid cols={{ base: 2, sm: 4 }}>
            <NumberInput
              label="TAV probable (% vol)"
              required
              min={0}
              decimalScale={2}
              decimalSeparator=","
              value={d.potentialAbv}
              onChange={(v) => set({ potentialAbv: v })}
            />
            <NumberInput
              label="pH"
              min={0}
              decimalScale={2}
              decimalSeparator=","
              value={d.ph}
              onChange={(v) => set({ ph: v })}
            />
            <NumberInput
              label="Acidité totale (g H₂SO₄/l)"
              min={0}
              decimalScale={2}
              decimalSeparator=","
              value={d.totalAcidity}
              onChange={(v) => set({ totalAcidity: v })}
            />
            <Select
              label="État sanitaire"
              clearable
              data={Object.entries(HEALTH_STATUS_LABELS).map(
                ([value, label]) => ({ value, label }),
              )}
              value={d.health}
              onChange={(v) => set({ health: v })}
            />
          </SimpleGrid>
          <Checkbox
            label="Dernier chargement de la journée"
            checked={d.lastLoad}
            onChange={(e) => set({ lastLoad: e.currentTarget.checked })}
          />
          <Textarea
            label="Notes du ticket"
            autosize
            minRows={1}
            value={d.notes}
            onChange={(e) => set({ notes: e.currentTarget.value })}
          />
        </>
      )}
    </Stack>
  );
}

const frn = (v: number | null, digits = 2) =>
  v === null
    ? "—"
    : v.toLocaleString("fr-FR", { maximumFractionDigits: digits });

/** Ticket sur la fiche de l'intervention. */
export function ReceptionSummary({
  reception: r,
  shares,
  containerName,
}: {
  reception: HarvestReception;
  shares: string[];
  containerName: (id: string) => string;
}) {
  const tav = r.analysis.potential_abv;
  return (
    <Stack gap={2} aria-label="Ticket de réception">
      <Text size="sm">
        <strong>Ticket {r.ticketNo} :</strong> {frn(r.massKg, 0)} kg
        {r.estimated === "mass" && " (estimé)"} · {frn(r.volumeHl)} hl
        {r.estimated === "volume" && " (estimé)"}
        {r.rateKgPerHl !== null && ` · ${frn(r.rateKgPerHl)} kg/hl`}
        {typeof tav === "number" && ` · TAV probable ${frn(tav)} % vol`}
        {r.lastLoad && " · dernier chargement"}
      </Text>
      {shares.length > 0 && (
        <Text size="sm">
          <strong>Parts :</strong> {shares.join(", ")}
        </Text>
      )}
      <Text size="sm">
        <strong>Cuves :</strong>{" "}
        {r.destinations.length
          ? r.destinations
              .map(
                (d) =>
                  `${containerName(d.containerId)} (${frn(d.volumeHl)} hl)`,
              )
              .join(", ")
          : "pas encore en cuve"}
      </Text>
    </Stack>
  );
}
