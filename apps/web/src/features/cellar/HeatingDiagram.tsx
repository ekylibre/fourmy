import { useLayoutEffect, useRef, useState, type ReactNode } from "react";
import { Box, Group, Loader, Paper, SimpleGrid, Stack, Text } from "@mantine/core";
import { TankGauge } from "@fourmy/ui-lyvre";
import { cellarOperationOf, type DistillationFractionKind, type Intervention } from "@fourmy/contracts";
import { formatDateTime } from "../../app/labels";
import { useContentsMany, useStillTools } from "./spirits";
import { beforeHeating, heatingFlow, type ChargeRow, type FractionNode, type FractionRow, type HeatingFlow, type Issue, type TankNode } from "./heatingFlow";

/**
 * Schéma dynamique de la chauffe (claudedocs/conception_schema_distillation.md,
 * D4 à D7) : cuves de charge, alambic, fractions et cuves de sortie, avec
 * TAV, parts du volume et de l'alcool pur, remplissage avant et après. Les
 * cartes sont du texte, dans l'ordre de la chauffe (alternative textuelle) ;
 * les flèches sont un calque SVG décoratif, tracé d'après les cartes.
 */
const fr = (x: number, d = 1) => x.toLocaleString("fr-FR", { maximumFractionDigits: d });
const liters = (l: number) => `${fr(l)} l`;
const pct = (r: number | null) => (r === null ? "—" : `${fr(r * 100)} %`);
const abvText = (a: number | null) => (a === null ? "TAV inconnu" : `${fr(a, 2)} % vol`);

/** Couleurs des fractions (D7), toujours doublées du nom. */
const KIND_COLOR: Record<DistillationFractionKind, string> = {
  brouillis: "var(--mantine-color-paille-6)",
  hearts: "var(--mantine-color-paille-6)",
  heads: "var(--mantine-color-gray-5)",
  tails: "var(--mantine-color-gray-5)",
  seconds: "var(--mantine-color-ardoise-5)",
};

const border = (issues: Issue[]) =>
  issues.some((i) => i.level === "error")
    ? "var(--mantine-color-brique-6)"
    : issues.length
      ? "var(--mantine-color-paille-6)"
      : undefined;

function Issues({ issues }: { issues: Issue[] }) {
  if (!issues.length) return null;
  return (
    <Stack gap={2}>
      {[...new Set(issues.map((i) => `${i.level}|${i.message}`))].map((k) => {
        const [level, message] = k.split("|") as [Issue["level"], string];
        return (
          <Text key={k} size="xs" c={level === "error" ? "brique.7" : "paille.9"}>
            {level === "error" ? "Refusé : " : "Alerte : "}
            {message}
          </Text>
        );
      })}
    </Stack>
  );
}

function Card({ children, issues = [], label, accent, cardRef }: { children: ReactNode; issues?: Issue[]; label: string; accent?: string; cardRef?: (el: HTMLDivElement | null) => void }) {
  const b = border(issues);
  return (
    <Paper
      ref={cardRef}
      withBorder
      p={6}
      aria-label={label}
      style={{
        ...(b ? { borderColor: b, borderWidth: 2 } : {}),
        ...(accent ? { borderLeft: `4px solid ${accent}` } : {}),
      }}
    >
      <Stack gap={2}>
        {children}
        <Issues issues={issues} />
      </Stack>
    </Paper>
  );
}

function TankCard({ tank, kind, cardRef }: { tank: TankNode; kind: "charge" | "sortie"; cardRef?: (el: HTMLDivElement | null) => void }) {
  const cap = tank.capacityL ?? 0;
  const sameAbv = tank.before.abv === tank.after.abv;
  return (
    <Card label={`Cuve ${kind === "charge" ? "de charge" : "de sortie"} ${tank.name}`} issues={tank.issues} cardRef={cardRef}>
      <Text size="xs" fw={600}>
        {tank.name}
      </Text>
      <Group gap={6} wrap="nowrap" align="flex-end">
        {cap > 0 && <TankGauge volumeL={tank.before.volumeL} capacityL={cap} height={34} />}
        {cap > 0 && (
          <Text size="xs" c="dimmed" aria-hidden>
            →
          </Text>
        )}
        {cap > 0 && <TankGauge volumeL={tank.after.volumeL} capacityL={cap} height={34} />}
        <Stack gap={0}>
          <Text size="xs" className="lv-num">
            {liters(tank.before.volumeL)} → {liters(tank.after.volumeL)}
          </Text>
          {tank.before.fill !== null && (
            <Text size="xs" c="dimmed" className="lv-num">
              Remplissage {pct(tank.before.fill)} → {pct(tank.after.fill)}
            </Text>
          )}
          <Text size="xs" c="dimmed" className="lv-num">
            {sameAbv ? abvText(tank.after.abv) : `${tank.before.volumeL > 0 ? abvText(tank.before.abv) : "vide"} → ${abvText(tank.after.abv)}`}
          </Text>
        </Stack>
      </Group>
    </Card>
  );
}

function FractionCard({ f, cardRef }: { f: FractionNode; cardRef?: (el: HTMLDivElement | null) => void }) {
  return (
    <Card label={`Fraction ${f.label}`} issues={f.issues} accent={KIND_COLOR[f.kind]} cardRef={cardRef}>
      <Text size="xs" fw={600}>
        {f.label}
      </Text>
      <Text size="xs" className="lv-num">
        {f.volumeL !== null ? liters(f.volumeL) : "— l"} à {f.abv !== null ? `${fr(f.abv, 2)} % vol` : "— % vol"}
      </Text>
      <Text size="xs" c="dimmed" className="lv-num">
        {pct(f.shareOfCharge)} du volume chargé
      </Text>
      <Text size="xs" c="dimmed" className="lv-num">
        Alcool pur {f.pureAlcoholL !== null ? liters(f.pureAlcoholL) : "—"}, {pct(f.shareOfPureAlcohol)} de l'alcool pur chargé
      </Text>
      {f.tank ? (
        <TankCard tank={f.tank} kind="sortie" />
      ) : (
        <Text size="xs" c="dimmed" fs="italic">
          Écartée
        </Text>
      )}
    </Card>
  );
}

type Line = { d: string; color: string };

/** Flèches : des cuves de charge vers l'alambic, de l'alambic vers chaque fraction. */
function useArrows(deps: unknown) {
  const wrap = useRef<HTMLDivElement | null>(null);
  const charges = useRef(new Map<number, HTMLDivElement>());
  const still = useRef<HTMLDivElement | null>(null);
  const outs = useRef(new Map<number, { el: HTMLDivElement; color: string }>());
  const [lines, setLines] = useState<Line[]>([]);
  useLayoutEffect(() => {
    const root = wrap.current;
    if (!root || typeof ResizeObserver === "undefined") return;
    const draw = () => {
      const o = root.getBoundingClientRect();
      const s = still.current?.getBoundingClientRect();
      if (!s || o.width === 0) return setLines([]);
      const next: Line[] = [];
      const curve = (x1: number, y1: number, x2: number, y2: number) => {
        const dx = Math.max((x2 - x1) / 2, 8);
        return `M ${x1} ${y1} C ${x1 + dx} ${y1}, ${x2 - dx} ${y2}, ${x2} ${y2}`;
      };
      for (const el of charges.current.values()) {
        const r = el.getBoundingClientRect();
        if (r.right > s.left) return setLines([]); // colonnes empilées : pas de flèches
        next.push({ d: curve(r.right - o.left, r.top + r.height / 2 - o.top, s.left - o.left, s.top + s.height / 2 - o.top), color: "var(--mantine-color-gray-5)" });
      }
      for (const { el, color } of outs.current.values()) {
        const r = el.getBoundingClientRect();
        if (r.left < s.right) return setLines([]);
        next.push({ d: curve(s.right - o.left, s.top + s.height / 2 - o.top, r.left - o.left, r.top + Math.min(r.height / 2, 24) - o.top), color });
      }
      setLines(next);
    };
    draw();
    const ro = new ResizeObserver(draw);
    ro.observe(root);
    return () => ro.disconnect();
  }, [deps]);
  return { wrap, charges, still, outs, lines };
}

export function HeatingDiagram({ flow, loading = false, at }: { flow: HeatingFlow; loading?: boolean; at?: string | null }) {
  const key = JSON.stringify(flow);
  const { wrap, charges, still, outs, lines } = useArrows(key);
  const second = flow.procedure === "second_heating";
  const b = flow.balance;
  return (
    <Paper withBorder p="sm" role="figure" aria-label="Schéma de la chauffe">
      <Group justify="space-between" mb={6}>
        <Text size="sm" fw={600}>
          Schéma de la chauffe
        </Text>
        <Group gap={6}>
          {loading && <Loader size="xs" aria-label="Lecture des cuves" />}
          {at && (
            <Text size="xs" c="dimmed">
              Contenus au {formatDateTime(at)}
            </Text>
          )}
        </Group>
      </Group>
      <Box ref={wrap} pos="relative">
        <svg aria-hidden width="100%" height="100%" style={{ position: "absolute", inset: 0, pointerEvents: "none", overflow: "visible" }}>
          <defs>
            <marker id="heating-arrow" viewBox="0 0 8 8" refX="7" refY="4" markerWidth="6" markerHeight="6" orient="auto">
              <path d="M0,0 L8,4 L0,8 z" fill="var(--mantine-color-gray-6)" />
            </marker>
          </defs>
          {lines.map((l, k) => (
            <path key={k} d={l.d} fill="none" stroke={l.color} strokeWidth={2} markerEnd="url(#heating-arrow)" />
          ))}
        </svg>
        <SimpleGrid type="container" cols={{ base: 1, "36rem": 3 }} spacing="lg" verticalSpacing="xs">
          <Stack gap="xs" justify="center" aria-label="Charge">
            <Text size="xs" c="dimmed" tt="uppercase">
              Charge
            </Text>
            {flow.charges.length ? (
              flow.charges.map((t, k) => (
                <TankCard
                  key={t.id}
                  tank={t}
                  kind="charge"
                  cardRef={(el) => {
                    if (el) charges.current.set(k, el);
                    else charges.current.delete(k);
                  }}
                />
              ))
            ) : (
              <Text size="xs" c="dimmed">
                Choisissez la cuve de charge.
              </Text>
            )}
          </Stack>
          <Stack gap="xs" justify="center">
            <Text size="xs" c="dimmed" tt="uppercase">
              Alambic
            </Text>
            <Card label="Alambic" issues={flow.still.issues} cardRef={(el) => (still.current = el)}>
              <Text size="xs" fw={600}>
                {flow.still.names.join(", ") || "Alambic non choisi"}
              </Text>
              <Text size="xs" c="dimmed">
                {second ? "Bonne chauffe : brouillis → eau-de-vie" : "Première chauffe : vin → brouillis"}
              </Text>
              <Text size="xs" className="lv-num">
                Charge {fr(flow.still.chargeL / 100, 2)} hl
                {flow.still.declaredL !== null ? ` sur ${fr(flow.still.declaredL / 100, 2)} hl (${pct(flow.still.load)})` : ""}
              </Text>
              <Text size="xs" c="dimmed" className="lv-num">
                Alcool pur chargé {b.chargePureAlcoholL !== null ? liters(b.chargePureAlcoholL) : "TAV à saisir"}
              </Text>
            </Card>
          </Stack>
          <Stack gap="xs" aria-label="Fractions">
            <Text size="xs" c="dimmed" tt="uppercase">
              Fractions
            </Text>
            {flow.fractions.map((f) => (
              <FractionCard
                key={f.row}
                f={f}
                cardRef={(el) => {
                  if (el) outs.current.set(f.row, { el, color: KIND_COLOR[f.kind] });
                  else outs.current.delete(f.row);
                }}
              />
            ))}
          </Stack>
        </SimpleGrid>
      </Box>
      <Card label="Bilan du schéma" issues={b.issues}>
        <Text size="xs" className="lv-num">
          Rendement en alcool pur : {pct(b.yield)} · Sorti {liters(b.outputPureAlcoholL)}
        </Text>
        <Text size="xs" c="dimmed" className="lv-num">
          Charge {liters(b.chargeL)}, fractions {liters(b.outputL)}, écart {liters(b.lossL)}
        </Text>
      </Card>
    </Paper>
  );
}

/**
 * Lit ce que le schéma montre : contenus des cuves de charge et de sortie juste
 * avant la chauffe (mêmes requêtes que la saisie), alambics des matériels.
 */
export function useHeatingFlow(
  farmId: string,
  procedure: string,
  draft: { sources: ChargeRow[]; fractions: FractionRow[] },
  containers: { id: string; name: string; version: { capacityL: number } }[],
  toolIds: string[],
  beforeAt: string,
): { flow: HeatingFlow; loading: boolean } {
  const ids = [...draft.sources.map((s) => s.containerId), ...draft.fractions.map((f) => f.containerId)].filter((x): x is string => !!x);
  const before = useContentsMany(farmId, ids, beforeAt);
  const tools = useStillTools(farmId, toolIds);
  const flow = heatingFlow({
    procedure,
    sources: draft.sources,
    fractions: draft.fractions,
    before,
    containers: containers.map((c) => ({ id: c.id, name: c.name, capacityL: c.version.capacityL })),
    stills: tools.stills,
  });
  return { flow, loading: tools.loading || ids.some((id) => !before.has(id)) };
}

/**
 * Schéma d'une chauffe enregistrée, sur sa fiche (conception, D8) : volumes
 * enregistrés, contenus lus juste avant la chauffe, alambics de ses matériels.
 */
export function SavedHeatingDiagram({
  farmId,
  intervention: i,
  containers,
}: {
  farmId: string;
  intervention: Intervention;
  containers: { id: string; name: string; version: { capacityL: number } }[];
}) {
  const c = i.cellar;
  const beforeAt = beforeHeating(c?.at ?? i.startedAt ?? i.periods[0]?.startedAt ?? "") ?? "";
  const toolIds = [...i.tools.map((t) => t.equipmentId), ...i.crews.flatMap((k) => k.tools.map((t) => t.equipmentId))];
  const draft = {
    sources: (c?.sources ?? []).map((s) => ({ containerId: s.containerId, volumeL: s.volumeL ?? "", abv: s.abv ?? "" })),
    fractions: (c?.fractions ?? []).map((f) => ({ kind: f.kind, volumeL: f.volumeL, abv: f.abv, containerId: f.containerId ?? null })),
  };
  const { flow, loading } = useHeatingFlow(farmId, i.procedure, draft, containers, toolIds, beforeAt);
  if (!c || cellarOperationOf(i.procedure) !== "distill") return null;
  return <HeatingDiagram flow={flow} loading={loading} at={beforeAt || null} />;
}
