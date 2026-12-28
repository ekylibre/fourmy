import { DISTILLATION_FRACTION_LABELS, type ContainerContents, type DistillationFractionKind } from "@fourmy/contracts";
import { parsed } from "../interventions/ReceptionFields";
import type { Still } from "./spirits";

/**
 * Calcul unique d'une chauffe (claudedocs/conception_schema_distillation.md,
 * D1) : cuves de charge, alambic, fractions et cuves de sortie, avant et après,
 * avec leurs parts ; chaque refus ou alerte de l'API est rattaché à la carte
 * qu'il concerne (D6). Le bilan chiffré (`heatingPreview`) et le schéma de la
 * chauffe en sont deux vues : leurs chiffres ne peuvent pas diverger.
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

/** Fractions complètes (volume et TAV), telles qu'envoyées. */
export const filledFractions = (rows: FractionRow[]) =>
  rows.flatMap((r) => {
    const volumeL = parsed(r.volumeL);
    const abv = parsed(r.abv);
    return volumeL !== undefined && volumeL > 0 && abv !== undefined ? [{ kind: r.kind, volumeL, abv, containerId: r.containerId }] : [];
  });

export interface Issue {
  level: "error" | "warning";
  message: string;
}
export interface TankState {
  volumeL: number;
  abv: number | null;
  /** Volume sur capacité ; null sans capacité connue. */
  fill: number | null;
}
export interface TankNode {
  id: string;
  name: string;
  capacityL: number | null;
  before: TankState;
  after: TankState;
  issues: Issue[];
}
export interface FractionNode {
  /** Ligne de la saisie. */
  row: number;
  kind: DistillationFractionKind;
  label: string;
  volumeL: number | null;
  abv: number | null;
  pureAlcoholL: number | null;
  /** Volume de la fraction sur volume chargé. */
  shareOfCharge: number | null;
  /** Alcool pur de la fraction sur alcool pur chargé. */
  shareOfPureAlcohol: number | null;
  /** null : fraction écartée. */
  tank: TankNode | null;
  issues: Issue[];
}
export interface StillNode {
  names: string[];
  /** Charge déclarée de l'alambic qui porte la chauffe (le premier), en litres. */
  declaredL: number | null;
  chargeL: number;
  /** Charge saisie sur charge déclarée. */
  load: number | null;
  issues: Issue[];
}
export interface HeatingFlow {
  procedure: string;
  charges: TankNode[];
  still: StillNode;
  fractions: FractionNode[];
  balance: {
    chargeL: number;
    /** null tant qu'un contenant chargé n'a ni TAV saisi ni TAV connu. */
    chargePureAlcoholL: number | null;
    outputL: number;
    outputPureAlcoholL: number;
    yield: number | null;
    /** Charge moins fractions saisies (pertes, fractions non saisies). */
    lossL: number;
    issues: Issue[];
  };
}
export interface HeatingFlowInput {
  procedure: string;
  sources: ChargeRow[];
  fractions: FractionRow[];
  /** Contenus juste avant la chauffe (D2). */
  before: Contents;
  /** Noms et capacités (snapshot) ; facultatif : sans lui, ni nom ni débordement. */
  containers?: { id: string; name: string; capacityL: number }[];
  stills: Still[];
}

/**
 * Instant où lire les contenus d'une chauffe (D2) : une seconde avant son
 * début, pour qu'une chauffe déjà réalisée, rouverte, ne compte pas son propre
 * soutirage. `start` : date et heure locales (« 2026-12-02T08:00 ») ou ISO.
 */
export function beforeHeating(start: string): string | null {
  const t = new Date(start).getTime();
  return Number.isFinite(t) ? new Date(t - 1000).toISOString() : null;
}

const fr = (x: number, d = 1) => x.toLocaleString("fr-FR", { maximumFractionDigits: d });
const liters = (l: number) => `${fr(l)} l`;
const ap = (volumeL: number, abv: number) => (volumeL * abv) / 100;
/** Ordre d'écoulement au bec de l'alambic. */
const RANK: Record<DistillationFractionKind, number> = { heads: 0, brouillis: 1, hearts: 1, seconds: 2, tails: 3 };

const error = (message: string): Issue => ({ level: "error", message });
const warning = (message: string): Issue => ({ level: "warning", message });

function abvOf(c: ContainerContents | undefined): number | null {
  if (!c) return null;
  if (c.abv != null) return c.abv;
  return c.pureAlcoholL != null && c.volumeL > 0 ? (c.pureAlcoholL / c.volumeL) * 100 : null;
}

export function heatingFlow({ procedure, sources, fractions, before, containers = [], stills }: HeatingFlowInput): HeatingFlow {
  const info = (id: string) => containers.find((c) => c.id === id);
  const state = (volumeL: number, abv: number | null, capacityL: number | null): TankState => ({
    volumeL,
    abv,
    fill: capacityL && capacityL > 0 ? volumeL / capacityL : null,
  });
  const tankNode = (id: string, afterVolumeL: (beforeL: number) => number, afterAbv: (beforeL: number, beforeAbv: number | null) => number | null): TankNode => {
    const c = before.get(id);
    const capacityL = info(id)?.capacityL ?? null;
    const beforeL = Math.max(c?.volumeL ?? 0, 0);
    const beforeAbv = abvOf(c);
    return {
      id,
      name: info(id)?.name ?? "contenant",
      capacityL,
      before: state(beforeL, beforeAbv, capacityL),
      after: state(afterVolumeL(beforeL), afterAbv(beforeL, beforeAbv), capacityL),
      issues: [],
    };
  };

  // Charge.
  const charges: TankNode[] = [];
  let chargeL = 0;
  let chargeAp: number | null = 0;
  const seen = new Set<string>();
  for (const s of sources) {
    if (!s.containerId) continue;
    const id = s.containerId;
    const twice = seen.has(id);
    seen.add(id);
    const c = before.get(id);
    const volume = parsed(s.volumeL) ?? c?.volumeL ?? 0;
    const abv = parsed(s.abv ?? "") ?? c?.abv ?? null;
    chargeL += volume;
    chargeAp = chargeAp === null || abv === null || abv === undefined ? null : chargeAp + ap(volume, abv);
    if (twice) {
      charges.find((t) => t.id === id)?.issues.push(error("Un même contenant est choisi deux fois dans la charge."));
      continue;
    }
    // TAV saisi sur la ligne de charge quand le contenu ne le donne pas.
    const node = tankNode(id, (b) => b - volume, (_b, a) => a ?? abv ?? null);
    if (node.before.abv === null && abv != null) node.before.abv = abv;
    charges.push(node);
  }

  // Fractions, dans l'ordre d'écoulement.
  const nodes: FractionNode[] = fractions
    .map((f, row) => ({ f, row }))
    .sort((a, b) => RANK[a.f.kind] - RANK[b.f.kind] || a.row - b.row)
    .map(({ f, row }) => {
      const volumeL = parsed(f.volumeL) ?? null;
      const abv = parsed(f.abv) ?? null;
      const pure = volumeL !== null && abv !== null ? ap(volumeL, abv) : null;
      return {
        row,
        kind: f.kind,
        label: DISTILLATION_FRACTION_LABELS[f.kind],
        volumeL,
        abv,
        pureAlcoholL: pure,
        shareOfCharge: volumeL !== null && chargeL > 0 ? volumeL / chargeL : null,
        shareOfPureAlcohol: pure !== null && chargeAp ? pure / chargeAp : null,
        tank: f.containerId
          ? tankNode(
              f.containerId,
              (b) => b + (volumeL ?? 0),
              (b, a) => {
                if (volumeL === null || abv === null) return a;
                if (b <= 0) return abv;
                return a === null ? null : (ap(b, a) + ap(volumeL, abv)) / ((b + volumeL) / 100);
              },
            )
          : null,
        issues: [],
      };
    });

  // Refus et alertes, rattachés (D6) ; mêmes messages que l'API.
  const out = filledFractions(fractions);
  const outputL = out.reduce((a, f) => a + f.volumeL, 0);
  const outputAp = out.reduce((a, f) => a + ap(f.volumeL, f.abv), 0);
  const filled = nodes.filter((n) => n.volumeL !== null && n.volumeL > 0 && n.abv !== null);
  const byDest = new Map<string, FractionNode[]>();
  for (const n of filled) {
    if (!n.tank) continue;
    if (seen.has(n.tank.id)) {
      const e = error("Une fraction ne peut pas retourner dans un contenant de la charge.");
      n.issues.push(e);
      charges.find((t) => t.id === n.tank!.id)?.issues.push(e);
    }
    byDest.set(n.tank.id, [...(byDest.get(n.tank.id) ?? []), n]);
  }
  for (const same of byDest.values())
    if (same.length > 1) for (const n of same) n.issues.push(error("Deux fractions vont dans le même contenant : un contenant par fraction."));
  for (const n of nodes) {
    const t = n.tank;
    if (t && t.capacityL && t.capacityL > 0 && t.after.volumeL > t.capacityL * (1 + 1e-6))
      t.issues.push(warning(`${t.name} : ${liters(t.after.volumeL)} après la chauffe, au-delà de sa capacité (${liters(t.capacityL)}).`));
  }

  const balanceIssues: Issue[] = [];
  if (chargeL > 0 && outputL > chargeL * 1.005) balanceIssues.push(error(`Les fractions totalisent ${liters(outputL)}, plus que la charge (${liters(chargeL)}).`));
  if (chargeAp !== null && chargeAp > 0 && outputAp > chargeAp * 1.01)
    balanceIssues.push(warning(`Les fractions sortent ${liters(outputAp)} d'alcool pur, plus que la charge (${liters(chargeAp)}) : vérifiez volumes et TAV.`));

  const stillIssues: Issue[] = [];
  for (const s of stills) {
    if (chargeL > s.chargeHl * 100) stillIssues.push(warning(`Charge de ${fr(chargeL / 100, 2)} hl : ${s.name} est déclaré pour ${fr(s.chargeHl, 2)} hl.`));
    if (s.firstHeatingOnly && procedure === "second_heating") stillIssues.push(warning(`${s.name} ne sert qu'à la première chauffe.`));
  }
  const declaredL = stills[0] ? stills[0].chargeHl * 100 : null;

  const hasCharge = charges.length > 0;
  return {
    procedure,
    charges,
    still: { names: stills.map((s) => s.name), declaredL, chargeL, load: declaredL && chargeL > 0 ? chargeL / declaredL : null, issues: stillIssues },
    fractions: nodes,
    balance: {
      chargeL,
      chargePureAlcoholL: hasCharge ? chargeAp : null,
      outputL,
      outputPureAlcoholL: outputAp,
      yield: chargeAp ? outputAp / chargeAp : null,
      lossL: chargeL - outputL,
      issues: balanceIssues,
    },
  };
}

/** Tous les refus et alertes d'une chauffe, sans doublon, dans l'ordre : charge, fractions, bilan, alambic. */
export function flowIssues(flow: HeatingFlow): { errors: string[]; warnings: string[] } {
  const all = [
    ...flow.charges.flatMap((t) => t.issues),
    ...flow.fractions.flatMap((f) => [...f.issues, ...(f.tank?.issues ?? [])]),
    ...flow.balance.issues,
    ...flow.still.issues,
  ];
  return {
    errors: [...new Set(all.filter((i) => i.level === "error").map((i) => i.message))],
    warnings: [...new Set(all.filter((i) => i.level === "warning").map((i) => i.message))],
  };
}
