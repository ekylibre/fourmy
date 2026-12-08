import { capCrop, type CapLandCategory } from "@fourmy/certification-refs";

/**
 * Récapitulatif de la déclaration PAC dans l'ordre de telepac (lot PA6,
 * conception_pac.md §9.2) : surfaces par code culture et précision, en
 * blocs terres arables, prairies permanentes, cultures permanentes ; les
 * autres catégories (surfaces non agricoles, selon la culture…) à part.
 */

export type CapSummaryBlock = "TA" | "PP" | "CP" | "other";

export const CAP_SUMMARY_BLOCK_LABELS: Readonly<Record<CapSummaryBlock, string>> = {
  TA: "Terres arables",
  PP: "Prairies permanentes",
  CP: "Cultures permanentes",
  other: "Autres surfaces",
};

const BLOCK_OF: Readonly<Record<CapLandCategory, CapSummaryBlock>> = {
  TA: "TA",
  PP: "PP",
  CP: "CP",
  "CP-TA": "CP",
  NA: "other",
  SB: "other",
  "selon-cultures": "other",
  "selon-parcelle": "other",
};

export interface CapSummaryParcel {
  cropCode: string | null;
  precision: string | null;
  /** Surface retenue : admissible déclarée, sinon graphique (m²). */
  areaM2: number;
  iae?: boolean;
}

export interface CapSummaryRow {
  code: string;
  label: string;
  precision: string | null;
  precisionLabel: string | null;
  parcels: number;
  areaHa: number;
}

export interface CapSummary {
  blocks: { block: CapSummaryBlock; label: string; rows: CapSummaryRow[]; areaHa: number }[];
  /** Parcelles sans code culture (n°610). */
  missing: { parcels: number; areaHa: number };
  totalHa: number;
  /** Jachères déclarées IAE (ha). */
  iaeFallowHa: number;
}

/** Hectares à deux décimales, comme telepac. */
const ha = (m2: number) => Math.round(m2 / 100) / 100;

export function capSummary(parcels: readonly CapSummaryParcel[]): CapSummary {
  const rows = new Map<string, CapSummaryRow & { block: CapSummaryBlock; m2: number }>();
  let missingM2 = 0;
  let missingN = 0;
  let iaeM2 = 0;
  for (const p of parcels) {
    if (!p.cropCode) {
      missingM2 += p.areaM2;
      missingN++;
      continue;
    }
    if (p.cropCode === "JAC" && p.iae) iaeM2 += p.areaM2;
    const crop = capCrop(p.cropCode);
    const key = `${p.cropCode}|${p.precision ?? ""}`;
    const row = rows.get(key) ?? {
      block: crop ? BLOCK_OF[crop.landCategory] : "other",
      code: p.cropCode,
      label: crop?.label ?? "Code inconnu",
      precision: p.precision,
      precisionLabel: (p.precision && crop?.precisions.find((x) => x.code === p.precision)?.label) || null,
      parcels: 0,
      areaHa: 0,
      m2: 0,
    };
    row.parcels++;
    row.m2 += p.areaM2;
    rows.set(key, row);
  }
  const order: CapSummaryBlock[] = ["TA", "PP", "CP", "other"];
  const blocks = order
    .map((block) => {
      const list = [...rows.values()]
        .filter((r) => r.block === block)
        .sort((a, b) => a.code.localeCompare(b.code) || (a.precision ?? "").localeCompare(b.precision ?? ""));
      const m2 = list.reduce((s, r) => s + r.m2, 0);
      return {
        block,
        label: CAP_SUMMARY_BLOCK_LABELS[block],
        rows: list.map(({ block: _b, m2: rm2, ...r }) => ({ ...r, areaHa: ha(rm2) })),
        areaHa: ha(m2),
      };
    })
    .filter((b) => b.rows.length);
  const total = parcels.reduce((s, p) => s + p.areaM2, 0);
  return { blocks, missing: { parcels: missingN, areaHa: ha(missingM2) }, totalHa: ha(total), iaeFallowHa: ha(iaeM2) };
}

const csvCell = (v: string) => (/[";\r\n]/.test(v) ? `"${v.replace(/"/g, '""')}"` : v);

/** CSV (séparateur « ; », décimales à la virgule) du récapitulatif. */
export function capSummaryCsv(summary: CapSummary): string {
  const num = (v: number) => v.toFixed(2).replace(".", ",");
  const line = (cells: (string | number)[]) => cells.map(String).map(csvCell).join(";");
  const lines = [line(["Bloc", "Code", "Culture", "Précision", "Libellé de la précision", "Parcelles", "Surface (ha)"])];
  for (const b of summary.blocks) {
    for (const r of b.rows) lines.push(line([b.label, r.code, r.label, r.precision ?? "", r.precisionLabel ?? "", r.parcels, num(r.areaHa)]));
  }
  if (summary.missing.parcels) lines.push(line(["Sans culture", "", "", "", "", summary.missing.parcels, num(summary.missing.areaHa)]));
  lines.push(line(["Total", "", "", "", "", "", num(summary.totalHa)]));
  return lines.join("\r\n") + "\r\n";
}
