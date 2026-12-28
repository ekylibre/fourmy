import { ActionIcon, Button, Divider, Group, MultiSelect, NumberInput, Select, SimpleGrid, Stack, Text } from "@mantine/core";
import { Plus, Trash2 } from "lucide-react";
import {
  ANALYSIS_INDICATORS,
  cellarOperationOf,
  DISTILLATION_FRACTION_LABELS,
  type AnalysisIndicator,
  type CellarOperation,
  type CellarOperationKind,
  type Intervention,
  type InterventionCompleteWrite,
  type InterventionTarget,
  type Snapshot,
} from "@fourmy/contracts";
import { useAt } from "../../app/at";
import { useFarm } from "../../app/farm";
import { useContentsMany, useStillTools } from "../cellar/spirits";
import { defaultFractions, filledFractions, HeatingFields, InventoryGap, ReductionFields, type FractionRow } from "./DistillationFields";
import { parsed } from "./ReceptionFields";

/**
 * Opération de chai (lot VI10b) : saisie du bloc `cellar` selon l'opération
 * de la procédure. Transfert (débourbage, soutirage, assemblage) et
 * pressurage : contenants sources (volume prélevé, ou tout le contenu) et
 * destinations ; livraison : contenants livrés ; inventaire : volume (et TAV)
 * mesurés ; fermentation et ajout : contenants traités. Pertes et relevé
 * d'analyse facultatifs. L'API joue l'opération à la réalisation.
 * Eaux-de-vie (lot VI11b) : chauffe (charge avec TAV, fractions, bilan),
 * réduction (eau ou TAV visé), écart d'inventaire d'un fût.
 */
type Num = number | string;
interface VolumeRow {
  containerId: string | null;
  volumeL: Num;
  /** Chauffe : TAV du contenant chargé. */
  abv?: Num;
}
export interface CellarDraft {
  sources: VolumeRow[];
  destinations: VolumeRow[];
  lossL: Num;
  pomaceKg: Num;
  measured: (VolumeRow & { abv: Num })[];
  containers: string[];
  analysis: Partial<Record<AnalysisIndicator, Num>>;
  fractions: FractionRow[];
  reduceMode: "water" | "target";
  waterL: Num;
  targetAbv: Num;
}

/** Indicateurs proposés au relevé, par opération. */
const ANALYSIS_BY_OPERATION: Record<CellarOperationKind, AnalysisIndicator[]> = {
  press: ["density", "potential_abv", "total_acidity"],
  transfer: ["abv", "so2_free", "so2_total"],
  ferment: ["density", "temperature_c"],
  addition: ["so2_free", "so2_total"],
  inventory: [],
  delivery: ["abv"],
  // Eaux-de-vie (lot VI11b) : le TAV mesuré après réduction ; les fractions portent le leur.
  reduce: ["abv"],
  distill: [],
};

/** Bloc `cellar` tel que le formulaire l'envoie (tableaux présents). */
type CellarWrite = NonNullable<InterventionCompleteWrite["cellar"]>;

const empty = (): VolumeRow => ({ containerId: null, volumeL: "" });

/** Brouillon depuis l'intervention planifiée, ou pré-rempli depuis la fiche d'un contenant. */
export function cellarDraft(i: Intervention | undefined, procedure?: string, containerId?: string): CellarDraft {
  const c = i?.cellar;
  if (c) {
    return {
      sources: c.sources.length ? c.sources.map((s) => ({ containerId: s.containerId, volumeL: s.volumeL ?? "", abv: s.abv ?? "" })) : [empty()],
      destinations: c.destinations.length ? c.destinations.map((d) => ({ containerId: d.containerId, volumeL: d.volumeL })) : [empty()],
      lossL: c.lossL ?? "",
      pomaceKg: c.pomaceKg ?? "",
      measured: c.measured.length ? c.measured.map((m) => ({ containerId: m.containerId, volumeL: m.volumeL, abv: m.abv ?? "" })) : [{ ...empty(), abv: "" }],
      containers: c.containers,
      analysis: Object.fromEntries(Object.entries(c.analysis ?? {}).filter(([, v]) => typeof v === "number")) as CellarDraft["analysis"],
      fractions: c.fractions?.length
        ? c.fractions.map((f) => ({ kind: f.kind, volumeL: f.volumeL, abv: f.abv, containerId: f.containerId ?? null }))
        : defaultFractions(i?.procedure ?? procedure ?? ""),
      reduceMode: c.targetAbv != null && c.waterL == null ? "target" : "water",
      waterL: c.waterL ?? "",
      targetAbv: c.targetAbv ?? "",
    };
  }
  const op = procedure ? cellarOperationOf(procedure) : null;
  const one = containerId ? { containerId, volumeL: "" } : empty();
  return {
    sources: [op === "transfer" || op === "press" || op === "delivery" || op === "distill" ? one : empty()],
    destinations: [empty()],
    lossL: "",
    pomaceKg: "",
    measured: [{ ...(op === "inventory" ? one : empty()), abv: "" }],
    containers: containerId && (op === "ferment" || op === "addition" || op === "reduce") ? [containerId] : [],
    analysis: {},
    fractions: op === "distill" && procedure ? defaultFractions(procedure) : [],
    reduceMode: "water",
    waterL: "",
    targetAbv: "",
  };
}

const rowsOf = (rows: VolumeRow[]) => rows.filter((r): r is VolumeRow & { containerId: string } => !!r.containerId);

/** Bloc `cellar` envoyé à l'API, selon l'opération de la procédure. */
export function cellarBody(code: string | null, d: CellarDraft): { cellar?: CellarWrite } {
  const op = code ? cellarOperationOf(code) : null;
  if (!op) return {};
  const vol = (r: VolumeRow) => parsed(r.volumeL);
  const analysis = Object.fromEntries(
    ANALYSIS_BY_OPERATION[op].map((k) => [k, parsed(d.analysis[k] ?? "")] as const).filter((e): e is [AnalysisIndicator, number] => e[1] !== undefined),
  );
  const moves = op === "transfer" || op === "press" || op === "delivery";
  const loss = parsed(d.lossL);
  const pomace = parsed(d.pomaceKg);
  const water = parsed(d.waterL);
  const target = parsed(d.targetAbv);
  return {
    cellar: {
      sources:
        moves || op === "distill"
          ? rowsOf(d.sources).map((r) => {
              const abv = op === "distill" ? parsed(r.abv ?? "") : undefined;
              return {
                containerId: r.containerId,
                ...(code !== "complete_wine_transfer" && vol(r) !== undefined ? { volumeL: vol(r) } : {}),
                ...(abv !== undefined ? { abv } : {}),
              };
            })
          : [],
      destinations: op === "transfer" || op === "press" ? rowsOf(d.destinations).map((r) => ({ containerId: r.containerId, volumeL: vol(r) ?? 0 })) : [],
      ...(moves && loss !== undefined ? { lossL: loss } : {}),
      ...(op === "press" && pomace !== undefined ? { pomaceKg: pomace } : {}),
      measured:
        op === "inventory"
          ? d.measured
              .filter((m) => m.containerId && parsed(m.volumeL) !== undefined)
              .map((m) => ({ containerId: m.containerId!, volumeL: parsed(m.volumeL)!, ...(parsed(m.abv) !== undefined ? { abv: parsed(m.abv) } : {}) }))
          : [],
      containers: op === "ferment" || op === "addition" ? d.containers : op === "reduce" ? d.containers.slice(0, 1) : [],
      fractions: op === "distill" ? filledFractions(d.fractions).map(({ containerId, ...f }) => ({ ...f, ...(containerId ? { containerId } : {}) })) : [],
      ...(op === "reduce" && d.reduceMode === "water" && water !== undefined ? { waterL: water } : {}),
      ...(op === "reduce" && d.reduceMode === "target" && target !== undefined ? { targetAbv: target } : {}),
      ...(Object.keys(analysis).length ? { analysis } : {}),
    },
  };
}

/** Contenants de l'opération, en cibles de l'intervention (l'API les ajoute aussi). */
export function cellarTargets(c: CellarWrite | undefined): InterventionTarget[] {
  if (!c) return [];
  const ids = new Set(
    [...c.sources, ...c.destinations, ...c.measured]
      .map((x) => x.containerId)
      .concat(c.containers)
      .concat((c.fractions ?? []).flatMap((f) => (f.containerId ? [f.containerId] : []))),
  );
  return [...ids].map((id) => ({ kind: "container", id }));
}

const liters = (l: number) => `${l.toLocaleString("fr-FR", { maximumFractionDigits: 1 })} l`;

export function CellarFields({
  procedure,
  value,
  onChange,
  containers,
  toolIds = [],
  beforeAt = null,
}: {
  procedure: string;
  value: CellarDraft;
  onChange: (v: CellarDraft) => void;
  containers: Snapshot["containers"];
  /** Matériels choisis : un alambic y donne sa capacité (chauffe). */
  toolIds?: string[];
  /** Chauffe : contenus lus juste avant son début (conception du schéma, D2). */
  beforeAt?: string | null;
}) {
  const op = cellarOperationOf(procedure);
  const farm = useFarm();
  const { at } = useAt();
  // Contenus lus pour la charge, la réduction et l'inventaire : TAV connu, écart.
  const watched =
    op === "distill"
      ? [...value.sources.map((s) => s.containerId), ...value.fractions.map((f) => f.containerId)]
      : op === "reduce"
        ? value.containers.slice(0, 1)
        : op === "inventory"
          ? value.measured.map((m) => m.containerId)
          : [];
  const contents = useContentsMany(
    farm.id,
    watched.filter((x): x is string => !!x),
    op === "distill" && beforeAt ? beforeAt : at,
  );
  const tools = useStillTools(farm.id, op === "distill" ? toolIds : []);
  if (!op) return null;
  const data = containers.map((c) => ({ value: c.id, label: `${c.name} · ${liters(c.volumeL)}` }));
  const set = (patch: Partial<CellarDraft>) => onChange({ ...value, ...patch });
  const complete = procedure === "complete_wine_transfer";

  const volumeRows = (key: "sources" | "destinations", label: string, volumeLabel: string, volumeOptional: boolean) => {
    const rows = value[key];
    const update = (k: number, patch: Partial<VolumeRow>) => set({ [key]: rows.map((r, j) => (j === k ? { ...r, ...patch } : r)) });
    return (
      <Stack gap={6} aria-label={label}>
        <Text size="sm" fw={500}>
          {label}
        </Text>
        {rows.map((r, k) => (
          <Group key={k} gap="xs" align="flex-end" wrap="nowrap">
            <Select
              aria-label={`${label} ${k + 1}`}
              placeholder="Contenant"
              data={data}
              value={r.containerId}
              onChange={(v) => update(k, { containerId: v })}
              searchable
              style={{ flex: 1 }}
            />
            {!(key === "sources" && complete) && (
              <NumberInput
                aria-label={`${volumeLabel} ${k + 1}`}
                placeholder={volumeOptional ? "Tout" : "Volume"}
                suffix=" l"
                value={r.volumeL}
                onChange={(v) => update(k, { volumeL: v })}
                min={0}
                decimalScale={1}
                decimalSeparator=","
                thousandSeparator=" "
                w={140}
              />
            )}
            <ActionIcon variant="subtle" color="brique" aria-label="Retirer" disabled={rows.length === 1} onClick={() => set({ [key]: rows.filter((_, j) => j !== k) })}>
              <Trash2 size={16} />
            </ActionIcon>
          </Group>
        ))}
        <Button variant="subtle" size="xs" leftSection={<Plus size={14} />} onClick={() => set({ [key]: [...rows, empty()] })} w="fit-content">
          Ajouter un contenant
        </Button>
      </Stack>
    );
  };

  const indicators = ANALYSIS_BY_OPERATION[op];
  return (
    <Stack gap="sm" aria-label="Opération de chai">
      {(op === "transfer" || op === "press" || op === "delivery") &&
        volumeRows("sources", op === "press" ? "Vendange pressée" : op === "delivery" ? "Contenants livrés" : "Contenants sources", "Volume prélevé", !complete)}
      {complete && (
        <Text size="xs" c="dimmed">
          Soutirage complet : chaque cuve source est vidée.
        </Text>
      )}
      {(op === "transfer" || op === "press") && volumeRows("destinations", op === "press" ? "Cuves de moût" : "Contenants de destination", "Volume reçu", false)}
      {(op === "transfer" || op === "press" || op === "delivery") && (
        <Group grow>
          <NumberInput
            label="Pertes (facultatif)"
            description="Lies, bourbes ; par défaut, le prélevé moins les destinations."
            suffix=" l"
            value={value.lossL}
            onChange={(v) => set({ lossL: v })}
            min={0}
            decimalScale={1}
            decimalSeparator=","
            thousandSeparator=" "
          />
          {op === "press" && (
            <NumberInput
              label="Marc (facultatif)"
              suffix=" kg"
              value={value.pomaceKg}
              onChange={(v) => set({ pomaceKg: v })}
              min={0}
              decimalScale={0}
              thousandSeparator=" "
            />
          )}
        </Group>
      )}
      {op === "inventory" && (
        <Stack gap={6} aria-label="Volumes mesurés">
          <Text size="sm" fw={500}>
            Volumes mesurés
          </Text>
          {value.measured.map((m, k) => {
            const update = (patch: Partial<CellarDraft["measured"][number]>) => set({ measured: value.measured.map((r, j) => (j === k ? { ...r, ...patch } : r)) });
            return (
              <Stack key={k} gap={2}>
              <Group gap="xs" align="flex-end" wrap="nowrap">
                <Select aria-label={`Contenant mesuré ${k + 1}`} placeholder="Contenant" data={data} value={m.containerId} onChange={(v) => update({ containerId: v })} searchable style={{ flex: 1 }} />
                <NumberInput aria-label={`Volume mesuré ${k + 1}`} placeholder="Volume" suffix=" l" value={m.volumeL} onChange={(v) => update({ volumeL: v })} min={0} decimalScale={1} decimalSeparator="," thousandSeparator=" " w={140} />
                <NumberInput aria-label={`TAV mesuré ${k + 1}`} placeholder="TAV" suffix=" % vol" value={m.abv} onChange={(v) => update({ abv: v })} min={0} max={100} decimalScale={2} decimalSeparator="," w={120} />
                <ActionIcon variant="subtle" color="brique" aria-label="Retirer" disabled={value.measured.length === 1} onClick={() => set({ measured: value.measured.filter((_, j) => j !== k) })}>
                  <Trash2 size={16} />
                </ActionIcon>
              </Group>
              {m.containerId && <InventoryGap content={contents.get(m.containerId)} volumeL={m.volumeL} abv={m.abv} />}
              </Stack>
            );
          })}
          <Button variant="subtle" size="xs" leftSection={<Plus size={14} />} onClick={() => set({ measured: [...value.measured, { ...empty(), abv: "" }] })} w="fit-content">
            Ajouter un contenant
          </Button>
        </Stack>
      )}
      {op === "distill" && (
        <HeatingFields
          procedure={procedure}
          sources={value.sources}
          fractions={value.fractions.length ? value.fractions : defaultFractions(procedure)}
          onChange={set}
          data={data}
          contents={contents}
          stills={tools.stills}
          others={tools.others}
          toolsLoading={tools.loading}
        />
      )}
      {op === "reduce" && (
        <ReductionFields
          containerId={value.containers[0] ?? null}
          mode={value.reduceMode}
          waterL={value.waterL}
          targetAbv={value.targetAbv}
          onChange={set}
          data={data}
          contents={contents}
        />
      )}
      {(op === "ferment" || op === "addition") && (
        <MultiSelect label="Contenants traités" data={data} value={value.containers} onChange={(v) => set({ containers: v })} searchable />
      )}
      {indicators.length > 0 && (
        <>
          <Divider label="Relevé (facultatif)" labelPosition="left" />
          <SimpleGrid cols={{ base: 2, sm: 3 }}>
            {indicators.map((k) => {
              const def = ANALYSIS_INDICATORS[k];
              return (
                <NumberInput
                  key={k}
                  label={def.unit ? `${def.label} (${def.unit})` : def.label}
                  value={value.analysis[k] ?? ""}
                  onChange={(v) => set({ analysis: { ...value.analysis, [k]: v } })}
                  decimalScale={k === "density" ? 4 : 2}
                  decimalSeparator=","
                />
              );
            })}
          </SimpleGrid>
        </>
      )}
    </Stack>
  );
}

/** Résumé de l'opération enregistrée (fiche de l'intervention). */
export function CellarSummary({ cellar: c, containerName }: { cellar: CellarOperation; containerName: (id: string) => string }) {
  const list = (rows: { containerId: string; volumeL?: number | null }[]) =>
    rows.map((r) => (r.volumeL != null ? `${containerName(r.containerId)} (${liters(r.volumeL)})` : containerName(r.containerId))).join(", ");
  const analysis = Object.entries(c.analysis ?? {})
    .filter(([k]) => k in ANALYSIS_INDICATORS)
    .map(([k, v]) => {
      const def = ANALYSIS_INDICATORS[k as AnalysisIndicator];
      return `${def.label} ${typeof v === "number" ? v.toLocaleString("fr-FR") : v}${def.unit ? ` ${def.unit}` : ""}`;
    });
  return (
    <Stack gap={2} aria-label="Opération de chai">
      {c.sources.length > 0 && (
        <Text size="sm">
          <strong>Sources :</strong> {list(c.sources)}
        </Text>
      )}
      {c.destinations.length > 0 && (
        <Text size="sm">
          <strong>Destinations :</strong> {list(c.destinations)}
        </Text>
      )}
      {c.measured.length > 0 && (
        <Text size="sm">
          <strong>Mesuré :</strong>{" "}
          {c.measured.map((m) => `${containerName(m.containerId)} ${liters(m.volumeL)}${m.abv != null ? ` à ${m.abv.toLocaleString("fr-FR")} % vol` : ""}`).join(", ")}
        </Text>
      )}
      {c.containers.length > 0 && (
        <Text size="sm">
          <strong>Contenants :</strong> {c.containers.map(containerName).join(", ")}
        </Text>
      )}
      {(c.lossL != null && c.lossL > 0) || c.pomaceKg != null ? (
        <Text size="sm">
          {c.lossL != null && c.lossL > 0 && (
            <>
              <strong>Pertes :</strong> {liters(c.lossL)}
            </>
          )}
          {c.lossL != null && c.lossL > 0 && c.pomaceKg != null && " · "}
          {c.pomaceKg != null && (
            <>
              <strong>Marc :</strong> {c.pomaceKg.toLocaleString("fr-FR")} kg
            </>
          )}
        </Text>
      ) : null}
      {!!c.fermentedLotIds?.length && <Text size="sm">{c.fermentedLotIds.length} lot(s) passé(s) au stade vin.</Text>}
      {!!c.fractions?.length && (
        <Text size="sm">
          <strong>Fractions :</strong>{" "}
          {c.fractions
            .map(
              (f) =>
                `${DISTILLATION_FRACTION_LABELS[f.kind]} ${liters(f.volumeL)} à ${f.abv.toLocaleString("fr-FR")} % vol${f.containerId ? ` → ${containerName(f.containerId)}` : " (écartée)"}`,
            )
            .join(", ")}
        </Text>
      )}
      {c.balance && (
        <Text size="sm">
          <strong>Bilan :</strong> charge {liters(c.balance.chargeL)}, alcool pur chargé {liters(c.balance.chargePureAlcoholL)}, sorti {liters(c.balance.outputPureAlcoholL)}
          {c.balance.chargePureAlcoholL > 0 && ` (${((c.balance.outputPureAlcoholL / c.balance.chargePureAlcoholL) * 100).toLocaleString("fr-FR", { maximumFractionDigits: 1 })} %)`}
        </Text>
      )}
      {(c.waterL != null || c.targetAbv != null) && (
        <Text size="sm">
          <strong>Réduction :</strong> {c.waterL != null ? `eau ${liters(c.waterL)}` : ""}
          {c.waterL != null && c.targetAbv != null ? ", " : ""}
          {c.targetAbv != null ? `TAV visé ${c.targetAbv.toLocaleString("fr-FR")} % vol` : ""}
        </Text>
      )}
      {analysis.length > 0 && (
        <Text size="sm">
          <strong>Relevé :</strong> {analysis.join(" · ")}
        </Text>
      )}
    </Stack>
  );
}
