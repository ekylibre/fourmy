import { ActionIcon, Alert, Anchor, Button, Group, NumberInput, Paper, SegmentedControl, Select, SimpleGrid, Stack, Text } from "@mantine/core";
import { Plus, Trash2 } from "lucide-react";
import { DISTILLATION_FRACTION_LABELS, FRACTIONS_BY_HEATING, type ContainerContents, type DistillationFractionKind } from "@fourmy/contracts";
import type { Still } from "../cellar/spirits";
import { useFarm } from "../../app/farm";
import { parsed } from "./ReceptionFields";

/**
 * Chauffe et réduction (lot VI11b) : charge de l'alambic (contenants, volume
 * prélevé, TAV), fractions sorties (nature, volume, TAV, contenant), bilan en
 * alcool pur pendant la saisie ; réduction par volume d'eau ou TAV visé, avec
 * son aperçu ; écart d'inventaire d'un fût (part des anges). Les refus
 * annoncés ici sont ceux de l'API ; les alertes ne bloquent pas (V9).
 */
type Num = number | string;
export interface ChargeRow {
  containerId: string | null;
  volumeL: Num;
  abv?: Num;
}
export interface FractionRow {
  kind: DistillationFractionKind;
  volumeL: Num;
  abv: Num;
  containerId: string | null;
}
export type Contents = Map<string, ContainerContents>;
type Option = { value: string; label: string };

const fr = (x: number, d = 1) => x.toLocaleString("fr-FR", { maximumFractionDigits: d });
const liters = (l: number) => `${fr(l)} l`;
const ap = (volumeL: number, abv: number) => (volumeL * abv) / 100;

/** Fractions proposées par défaut : une ligne par nature admise. */
export const defaultFractions = (procedure: string): FractionRow[] =>
  (FRACTIONS_BY_HEATING[procedure] ?? []).map((kind) => ({ kind, volumeL: "", abv: "", containerId: null }));

/** Fractions complètes (volume et TAV), telles qu'envoyées. */
export const filledFractions = (rows: FractionRow[]) =>
  rows.flatMap((r) => {
    const volumeL = parsed(r.volumeL);
    const abv = parsed(r.abv);
    return volumeL !== undefined && volumeL > 0 && abv !== undefined ? [{ kind: r.kind, volumeL, abv, containerId: r.containerId }] : [];
  });

export interface HeatingPreview {
  chargeL: number;
  /** null tant qu'un contenant chargé n'a ni TAV saisi ni TAV connu. */
  chargePureAlcoholL: number | null;
  outputL: number;
  outputPureAlcoholL: number;
  yield: number | null;
  /** Refus de l'API à l'enregistrement. */
  errors: string[];
  /** Alertes, sans blocage. */
  warnings: string[];
}

/** Bilan d'une chauffe pendant la saisie, avec les refus et alertes de l'API. */
export function heatingPreview(procedure: string, sources: ChargeRow[], fractions: FractionRow[], contents: Contents, stills: Still[]): HeatingPreview {
  const errors: string[] = [];
  const warnings: string[] = [];
  const charge = sources.filter((s): s is ChargeRow & { containerId: string } => !!s.containerId);
  let chargeL = 0;
  let chargeAp: number | null = 0;
  const seen = new Set<string>();
  for (const s of charge) {
    if (seen.has(s.containerId)) errors.push("Un même contenant est choisi deux fois dans la charge.");
    seen.add(s.containerId);
    const c = contents.get(s.containerId);
    const volume = parsed(s.volumeL) ?? c?.volumeL ?? 0;
    const abv = parsed(s.abv ?? "") ?? c?.abv ?? null;
    chargeL += volume;
    chargeAp = chargeAp === null || abv === null || abv === undefined ? null : chargeAp + ap(volume, abv);
  }
  const out = filledFractions(fractions);
  const outputL = out.reduce((a, f) => a + f.volumeL, 0);
  const outputAp = out.reduce((a, f) => a + ap(f.volumeL, f.abv), 0);
  const dest = new Set<string>();
  for (const f of out) {
    if (!f.containerId) continue;
    if (seen.has(f.containerId)) errors.push("Une fraction ne peut pas retourner dans un contenant de la charge.");
    if (dest.has(f.containerId)) errors.push("Deux fractions vont dans le même contenant : un contenant par fraction.");
    dest.add(f.containerId);
  }
  if (chargeL > 0 && outputL > chargeL * 1.005) errors.push(`Les fractions totalisent ${liters(outputL)}, plus que la charge (${liters(chargeL)}).`);
  if (chargeAp !== null && chargeAp > 0 && outputAp > chargeAp * 1.01)
    warnings.push(`Les fractions sortent ${liters(outputAp)} d'alcool pur, plus que la charge (${liters(chargeAp)}) : vérifiez volumes et TAV.`);
  for (const s of stills) {
    if (chargeL > s.chargeHl * 100) warnings.push(`Charge de ${fr(chargeL / 100, 2)} hl : ${s.name} est déclaré pour ${fr(s.chargeHl, 2)} hl.`);
    if (s.firstHeatingOnly && procedure === "second_heating") warnings.push(`${s.name} ne sert qu'à la première chauffe.`);
  }
  return {
    chargeL,
    chargePureAlcoholL: charge.length ? chargeAp : null,
    outputL,
    outputPureAlcoholL: outputAp,
    yield: chargeAp ? outputAp / chargeAp : null,
    errors: [...new Set(errors)],
    warnings,
  };
}

export interface ReductionPreview {
  volumeBefore: number;
  abvBefore: number | null;
  waterL: number | null;
  volumeAfter: number | null;
  abvAfter: number | null;
  error: string | null;
}

/** Aperçu d'une réduction : eau ajoutée et TAV obtenu, ou eau nécessaire pour un TAV visé. */
export function reductionPreview(c: ContainerContents | undefined, mode: "water" | "target", waterL: Num, targetAbv: Num): ReductionPreview | null {
  if (!c) return null;
  const v = c.volumeL;
  const pure = c.pureAlcoholL ?? null;
  const abvBefore = c.abv ?? (pure !== null && v > 0 ? (pure / v) * 100 : null);
  const base = { volumeBefore: v, abvBefore, waterL: null, volumeAfter: null, abvAfter: null, error: null };
  if (v <= 0) return { ...base, error: "Contenant vide à la date de la réduction." };
  if (mode === "water") {
    const w = parsed(waterL);
    if (w === undefined || w <= 0) return base;
    return { ...base, waterL: w, volumeAfter: v + w, abvAfter: pure !== null ? (pure / (v + w)) * 100 : null };
  }
  const t = parsed(targetAbv);
  if (t === undefined || t <= 0) return base;
  if (pure === null || abvBefore === null) return { ...base, error: "TAV du contenu inconnu : indiquez le volume d'eau ajouté." };
  if (t >= abvBefore) return { ...base, error: `Le contenu titre déjà ${fr(abvBefore)} % vol : une réduction ne fait que baisser le TAV.` };
  const w = (pure * 100) / t - v;
  return { ...base, waterL: w, volumeAfter: v + w, abvAfter: t };
}

const numberProps = { decimalSeparator: ",", thousandSeparator: " ", min: 0 } as const;

/** Chauffe : alambic, charge, fractions et bilan. */
export function HeatingFields({
  procedure,
  sources,
  fractions,
  onChange,
  data,
  contents,
  stills,
  others,
  toolsLoading,
}: {
  procedure: string;
  sources: ChargeRow[];
  fractions: FractionRow[];
  onChange: (patch: { sources?: ChargeRow[]; fractions?: FractionRow[] }) => void;
  data: Option[];
  contents: Contents;
  stills: Still[];
  /** Matériels choisis qui ne sont pas des alambics : un lien vers leur onglet Chai. */
  others: { id: string; name: string }[];
  toolsLoading: boolean;
}) {
  const farm = useFarm();
  const kinds = FRACTIONS_BY_HEATING[procedure] ?? [];
  const p = heatingPreview(procedure, sources, fractions, contents, stills);
  const setSource = (k: number, patch: Partial<ChargeRow>) => onChange({ sources: sources.map((r, j) => (j === k ? { ...r, ...patch } : r)) });
  const setFraction = (k: number, patch: Partial<FractionRow>) => onChange({ fractions: fractions.map((r, j) => (j === k ? { ...r, ...patch } : r)) });
  return (
    <Stack gap="sm">
      <Text size="sm" c="dimmed" aria-label="Alambic">
        {stills.length
          ? stills.map((s) => `${s.name} : chaudière de ${fr(s.boilerHl, 2)} hl, charge de ${fr(s.chargeHl, 2)} hl${s.firstHeatingOnly ? ", première chauffe seulement" : ""}.`).join(" ")
          : toolsLoading
            ? null
            : others.length
              ? (
                  <>
                    Aucun des matériels choisis n'est déclaré comme alambic. Déclarez-le dans l'onglet Chai de sa fiche :{" "}
                    {others.map((o, k) => (
                      <span key={o.id}>
                        {k > 0 && ", "}
                        <Anchor href={`/f/${farm.id}/equipments/${o.id}?tab=cellar`} target="_blank" rel="noreferrer" size="sm">
                          {o.name} (nouvel onglet)
                        </Anchor>
                      </span>
                    ))}
                    .
                  </>
                )
              : "Choisissez l'alambic dans « Matériels » : sa capacité sert aux contrôles."}
      </Text>
      <Stack gap={6} aria-label="Charge">
        <Text size="sm" fw={500}>
          Charge
        </Text>
        {sources.map((r, k) => {
          const c = r.containerId ? contents.get(r.containerId) : undefined;
          return (
            <Stack key={k} gap={2}>
              <Group gap="xs" align="flex-end" wrap="nowrap">
                <Select aria-label={`Charge ${k + 1}`} placeholder="Contenant" data={data} value={r.containerId} onChange={(v) => setSource(k, { containerId: v })} searchable style={{ flex: 1 }} />
                <NumberInput aria-label={`Volume chargé ${k + 1}`} placeholder="Tout" suffix=" l" value={r.volumeL} onChange={(v) => setSource(k, { volumeL: v })} decimalScale={1} w={130} {...numberProps} />
                <NumberInput
                  aria-label={`TAV chargé ${k + 1}`}
                  placeholder={c?.abv != null ? fr(c.abv, 2) : "TAV"}
                  suffix=" % vol"
                  value={r.abv ?? ""}
                  onChange={(v) => setSource(k, { abv: v })}
                  max={100}
                  decimalScale={2}
                  w={120}
                  {...numberProps}
                />
                <ActionIcon variant="subtle" color="brique" aria-label="Retirer" disabled={sources.length === 1} onClick={() => onChange({ sources: sources.filter((_, j) => j !== k) })}>
                  <Trash2 size={16} />
                </ActionIcon>
              </Group>
              {c && (
                <Text size="xs" c="dimmed">
                  Contenu : {liters(c.volumeL)}
                  {c.abv != null ? ` à ${fr(c.abv, 2)} % vol` : ", TAV inconnu : saisissez-le"}
                </Text>
              )}
            </Stack>
          );
        })}
        <Button variant="subtle" size="xs" leftSection={<Plus size={14} />} onClick={() => onChange({ sources: [...sources, { containerId: null, volumeL: "", abv: "" }] })} w="fit-content">
          Ajouter un contenant
        </Button>
      </Stack>
      <Stack gap={6} aria-label="Fractions">
        <Text size="sm" fw={500}>
          Fractions
        </Text>
        {fractions.map((f, k) => (
          <Group key={k} gap="xs" align="flex-end" wrap="nowrap">
            <Select
              aria-label={`Fraction ${k + 1}`}
              data={kinds.map((x) => ({ value: x, label: DISTILLATION_FRACTION_LABELS[x] }))}
              value={f.kind}
              onChange={(v) => v && setFraction(k, { kind: v as DistillationFractionKind })}
              allowDeselect={false}
              w={170}
            />
            <NumberInput aria-label={`Volume de la fraction ${k + 1}`} placeholder="Volume" suffix=" l" value={f.volumeL} onChange={(v) => setFraction(k, { volumeL: v })} decimalScale={1} w={120} {...numberProps} />
            <NumberInput aria-label={`TAV de la fraction ${k + 1}`} placeholder="TAV" suffix=" % vol" value={f.abv} onChange={(v) => setFraction(k, { abv: v })} max={100} decimalScale={2} w={120} {...numberProps} />
            <Select
              aria-label={`Contenant de la fraction ${k + 1}`}
              placeholder="Écartée"
              data={data}
              value={f.containerId}
              onChange={(v) => setFraction(k, { containerId: v })}
              searchable
              clearable
              style={{ flex: 1 }}
            />
            <ActionIcon variant="subtle" color="brique" aria-label="Retirer" disabled={fractions.length === 1} onClick={() => onChange({ fractions: fractions.filter((_, j) => j !== k) })}>
              <Trash2 size={16} />
            </ActionIcon>
          </Group>
        ))}
        <Button
          variant="subtle"
          size="xs"
          leftSection={<Plus size={14} />}
          onClick={() => onChange({ fractions: [...fractions, { kind: kinds[0] ?? "heads", volumeL: "", abv: "", containerId: null }] })}
          w="fit-content"
        >
          Ajouter une fraction
        </Button>
        <Text size="xs" c="dimmed">
          Une fraction sans contenant est écartée ; gardée en contenant (brouillis, cœur, secondes à recycler), elle y devient un lot.
        </Text>
      </Stack>
      <Paper withBorder p="xs" aria-label="Bilan de la chauffe">
        <SimpleGrid cols={{ base: 2, sm: 4 }}>
          <Stat label="Charge" value={p.chargeL > 0 ? liters(p.chargeL) : "—"} />
          <Stat label="Alcool pur chargé" value={p.chargePureAlcoholL !== null ? liters(p.chargePureAlcoholL) : "TAV à saisir"} />
          <Stat label="Alcool pur sorti" value={liters(p.outputPureAlcoholL)} />
          <Stat label="Rendement" value={p.yield !== null ? `${fr(p.yield * 100)} %` : "—"} />
        </SimpleGrid>
      </Paper>
      {p.errors.map((e) => (
        <Alert key={e} color="brique" variant="light" title="Refusé à l'enregistrement">
          {e}
        </Alert>
      ))}
      {p.warnings.map((w) => (
        <Alert key={w} color="yellow" variant="light">
          {w}
        </Alert>
      ))}
    </Stack>
  );
}

function Stat({ label, value }: { label: string; value: string }) {
  return (
    <Stack gap={0}>
      <Text size="xs" c="dimmed">
        {label}
      </Text>
      <Text size="sm" fw={600} className="lv-num">
        {value}
      </Text>
    </Stack>
  );
}

/** Réduction : un contenant, eau ajoutée ou TAV visé, aperçu du résultat. */
export function ReductionFields({
  containerId,
  mode,
  waterL,
  targetAbv,
  onChange,
  data,
  contents,
}: {
  containerId: string | null;
  mode: "water" | "target";
  waterL: Num;
  targetAbv: Num;
  onChange: (patch: { containers?: string[]; reduceMode?: "water" | "target"; waterL?: Num; targetAbv?: Num }) => void;
  data: Option[];
  contents: Contents;
}) {
  const p = reductionPreview(containerId ? contents.get(containerId) : undefined, mode, waterL, targetAbv);
  return (
    <Stack gap="sm" aria-label="Réduction">
      <Select label="Contenant réduit" data={data} value={containerId} onChange={(v) => onChange({ containers: v ? [v] : [] })} searchable />
      <SegmentedControl
        aria-label="Réduire par"
        value={mode}
        onChange={(v) => onChange({ reduceMode: v as "water" | "target" })}
        data={[
          { value: "water", label: "Eau ajoutée" },
          { value: "target", label: "TAV visé" },
        ]}
        w="fit-content"
      />
      {mode === "water" ? (
        <NumberInput label="Eau ajoutée" suffix=" l" value={waterL} onChange={(v) => onChange({ waterL: v })} decimalScale={1} {...numberProps} />
      ) : (
        <NumberInput label="TAV visé" suffix=" % vol" value={targetAbv} onChange={(v) => onChange({ targetAbv: v })} max={100} decimalScale={2} {...numberProps} />
      )}
      {p && (
        <Text size="sm" aria-label="Aperçu de la réduction">
          Avant : {liters(p.volumeBefore)}
          {p.abvBefore !== null ? ` à ${fr(p.abvBefore, 2)} % vol` : ", TAV inconnu"}
          {p.waterL !== null && p.volumeAfter !== null && (
            <>
              {" "}
              · eau : {liters(p.waterL)} · après : {liters(p.volumeAfter)}
              {p.abvAfter !== null ? ` à ${fr(p.abvAfter, 2)} % vol` : ""}
            </>
          )}
        </Text>
      )}
      {p?.error && (
        <Alert color="brique" variant="light" title="Refusé à l'enregistrement">
          {p.error}
        </Alert>
      )}
    </Stack>
  );
}

/** Inventaire : contenu attendu et écart mesuré (part des anges pour un fût d'eau-de-vie). */
export function InventoryGap({ content, volumeL, abv }: { content: ContainerContents | undefined; volumeL: Num; abv: Num }) {
  if (!content) return null;
  const v = parsed(volumeL);
  const a = parsed(abv);
  const gap = v !== undefined ? v - content.volumeL : null;
  const pure = content.pureAlcoholL ?? null;
  const pureGap = v !== undefined && a !== undefined && pure !== null ? ap(v, a) - pure : null;
  return (
    <Text size="xs" c="dimmed">
      Attendu : {liters(content.volumeL)}
      {content.abv != null ? ` à ${fr(content.abv, 2)} % vol` : ""}
      {gap !== null && Math.abs(gap) > 1e-6 && ` · écart ${gap > 0 ? "+" : ""}${liters(gap)}`}
      {pureGap !== null && Math.abs(pureGap) > 1e-6 && ` (${pureGap > 0 ? "+" : ""}${liters(pureGap)} d'alcool pur)`}
      {gap !== null && gap < 0 && " : enregistré en perte"}
    </Text>
  );
}
