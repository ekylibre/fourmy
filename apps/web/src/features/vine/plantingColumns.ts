import type { VinePlanting } from "@fourmy/contracts";
import type { ColumnDef } from "../../app/columns";
import type { SortDef } from "../../app/sort";

/**
 * Colonnes du tableau des plantations (#255, conception D2) : clé gardée sur
 * le poste (ne pas renommer), libellé, colonne obligatoire, valeur de tri.
 */
export const PLANTING_COLUMNS: ColumnDef[] = [
  { key: "cadastre", label: "Cadastre", required: true },
  { key: "parcelle", label: "Parcelle" },
  { key: "cepage", label: "Cépage", required: true },
  { key: "portegreffe", label: "Porte-greffe" },
  { key: "annee", label: "Année" },
  { key: "age", label: "Âge" },
  { key: "ecartements", label: "Écartements" },
  { key: "densite", label: "Densité" },
  { key: "surface", label: "Surface" },
  { key: "produit", label: "Produit" },
  { key: "production", label: "Production" },
];

/** Colonnes de l'onglet Plantations d'une fiche parcelle : sans la parcelle. */
export const PARCEL_PLANTING_COLUMNS = PLANTING_COLUMNS.filter((c) => c.key !== "parcelle");

export const plantingYear = (p: VinePlanting) => (p.plantedOn ? Number(p.plantedOn.slice(0, 4)) : null);

/** « 17999-000-0A-0001 » + n° d'ordre → [préfixe, section, numéro, ordre] pour l'ordre naturel. */
const cadastralKey = (p: VinePlanting) => {
  const [, prefix, section, number] = p.cadastralRef.split("-");
  return [prefix && prefix !== "000" ? prefix : "", (section ?? "").replace(/^0/, ""), Number(number), Number(p.orderNo)];
};

const stripProduct = (label: string | null) => (label ? label.replace(/^Vin destiné à l'élaboration (de |d')/i, "") : null);

export function plantingSortDefs(ctx: { campaign: number; parcelName: (id: string) => string | null }): SortDef<VinePlanting>[] {
  return [
    { key: "cadastre", value: cadastralKey },
    { key: "parcelle", value: (p) => (p.landParcelId ? ctx.parcelName(p.landParcelId) : null) },
    { key: "cepage", value: (p) => p.varietyLabel },
    { key: "portegreffe", value: (p) => p.rootstockLabel },
    { key: "annee", value: plantingYear },
    { key: "age", value: (p) => { const y = plantingYear(p); return y === null ? null : ctx.campaign - y; } },
    { key: "ecartements", value: (p) => (p.rowSpacingCm && p.plantSpacingCm ? p.rowSpacingCm * p.plantSpacingCm : null) },
    { key: "densite", value: (p) => p.densityPerHa },
    { key: "surface", value: (p) => p.areaM2 },
    { key: "produit", value: (p) => stripProduct(p.productLabel) },
    { key: "production", value: (p) => p.firstProductionCampaign },
  ];
}
