import { z } from "zod";
import type { HarvestReceptionRow, SpiritStock, VinePlanting } from "@fourmy/contracts";
import { vineCampaignOf } from "@fourmy/domain";
import { dayTime, fold, ha, haText, matches, num, page, pageNote, plural } from "./format.js";
import type { ToolDef } from "./tools.js";

/**
 * Outils MCP de la vigne et du chai (lot VI13), en lecture : plantations du
 * CVI (module Parcellaire), réceptions de vendange et contenu du chai (module
 * Stocks). Comme les autres outils, ils appellent `/api/v1` avec les droits
 * de l'appelant : un accès limité à certaines activités ne voit que les
 * plantations de ses parcelles, et aucun contenant.
 */

const curseur = z.string().optional().describe("Curseur de la page suivante, donné par la réponse précédente.");
const campagneViticole = z
  .number()
  .int()
  .min(2000)
  .max(2100)
  .optional()
  .describe("Campagne viticole (du 1er novembre de l'année précédente au 31 octobre), par défaut la campagne en cours.");
const currentCampaign = () => vineCampaignOf(new Date().toISOString());

/** Hectolitres, à la française. */
const hl = (v: number | null | undefined) => (v === null || v === undefined ? null : `${num(v, 2)} hl`);

const CONTAINER_KINDS: Record<string, string> = { tank: "cuve", vat: "cuve ouverte", cask: "fût", barrel: "tonneau", silo: "silo" };

export const VINE_TOOLS: ToolDef[] = [
  {
    name: "plantations",
    title: "Plantations de vigne",
    module: "parcels",
    description:
      "Plantations de vigne de la ferme (issues du CVI) : parcelle, cépage, surface, année de plantation, densité, produit et cru, " +
      "jeune vigne ou en production. Totaux par cépage. Recherche par parcelle, cépage ou produit.",
    input: {
      recherche: z.string().optional().describe("Texte cherché dans la parcelle, le cépage, le produit ou le cru."),
      parcelle: z.string().optional().describe("Parcelle : nom ou identifiant."),
      curseur,
    },
    async run(api, a) {
      const [{ items }, parcels] = await Promise.all([api.get<{ items: VinePlanting[] }>("/vine/plantings"), api.parcelNames()]);
      const campaign = currentCampaign();
      const wantedParcel = a.parcelle ? fold(String(a.parcelle)) : null;
      const rows = items
        .filter((p) => p.status === "planted")
        .map((p) => {
          const parcel = p.landParcelId ? (parcels.get(p.landParcelId) ?? "parcelle") : null;
          const young = p.firstProductionCampaign !== null && p.firstProductionCampaign > campaign;
          return {
            id: p.id,
            parcelle: parcel,
            parcelle_id: p.landParcelId,
            nom: p.name,
            cepage: p.varietyLabel,
            couleur: p.color,
            surface_ha: ha(p.areaM2),
            plantee_le: p.plantedOn,
            densite_pieds_ha: p.densityPerHa === null ? null : Math.round(p.densityPerHa),
            produit: p.productLabel,
            cru: p.cru,
            premiere_recolte: p.firstProductionCampaign,
            jeune_vigne: young,
          };
        })
        .filter(
          (r) =>
            matches(a.recherche as string | undefined, r.nom, r.parcelle, r.cepage, r.produit, r.cru) &&
            (!wantedParcel || r.parcelle_id === a.parcelle || fold(r.parcelle).includes(wantedParcel)),
        );
      const area = (list: typeof rows) => list.reduce((s, r) => s + (r.surface_ha ?? 0) * 10_000, 0);
      const byVariety = new Map<string, number>();
      for (const r of rows) byVariety.set(r.cepage, (byVariety.get(r.cepage) ?? 0) + (r.surface_ha ?? 0) * 10_000);
      const varieties = [...byVariety]
        .sort((x, y) => y[1] - x[1])
        .map(([cepage, m2]) => ({ cepage, surface_ha: ha(m2) }));
      const young = rows.filter((r) => r.jeune_vigne);
      const unattached = rows.filter((r) => !r.parcelle_id).length;
      const pg = page(rows, a.curseur as string | undefined);
      return {
        summary:
          `${plural(rows.length, "plantation")} en place, ${haText(area(rows))} au total` +
          `${young.length ? `, dont ${haText(area(young))} de jeunes vignes (pas encore en production en ${campaign})` : ""}.` +
          (varieties.length ? ` Cépages : ${varieties.slice(0, 5).map((v) => `${v.cepage} ${num(v.surface_ha)} ha`).join(", ")}${varieties.length > 5 ? "…" : ""}.` : "") +
          (unattached ? ` ${plural(unattached, "plantation n'est rattachée", "plantations ne sont rattachées")} à aucune parcelle.` : "") +
          pageNote(pg),
        data: { campagne: campaign, cepages: varieties, plantations: pg.items, total: pg.total, curseur_suivant: pg.nextCursor },
      };
    },
  },
  {
    name: "receptions",
    title: "Réceptions de vendange",
    module: "stocks",
    description:
      "Registre de réception de vendange d'une campagne viticole : ticket, date, parcelles et cépages, poids et volume, " +
      "TAV probable, cuves de destination. Totaux de la campagne.",
    input: {
      campagne: campagneViticole,
      recherche: z.string().optional().describe("Texte cherché dans le ticket, les parcelles, les cépages ou les cuves."),
      curseur,
    },
    async run(api, a) {
      const campaign = (a.campagne as number | undefined) ?? currentCampaign();
      const { items } = await api.get<{ campaign: number; items: HarvestReceptionRow[] }>(`/harvest-receptions?campaign=${campaign}`);
      const rows = items
        .map((r) => ({
          intervention: r.interventionId,
          ticket: r.ticketNo,
          recue_le: dayTime(r.receivedAt),
          parcelles: r.parcels.map((p) => p.name),
          cepages: r.varieties,
          poids_kg: r.massKg,
          volume_hl: r.volumeHl,
          estime: r.estimated === "mass" ? "poids estimé par le taux kg/hl" : r.estimated === "volume" ? "volume estimé par le taux kg/hl" : null,
          tav_probable: typeof r.analysis.potential_abv === "number" ? r.analysis.potential_abv : null,
          cuves: r.containers.map((c) => ({ cuve: c.name, volume_hl: c.volumeHl })),
          mode: r.harvestMode === "mechanical" ? "machine" : "manuelle",
        }))
        .filter((r) => matches(a.recherche as string | undefined, r.ticket, ...r.parcelles, ...r.cepages, ...r.cuves.map((c) => c.cuve)));
      const kg = rows.reduce((s, r) => s + (r.poids_kg ?? 0), 0);
      const vol = rows.reduce((s, r) => s + (r.volume_hl ?? 0), 0);
      const pg = page(rows, a.curseur as string | undefined);
      return {
        summary:
          `Campagne ${campaign} : ${plural(rows.length, "réception")}` +
          (rows.length ? `, ${num(kg / 1000, 2)} t de raisin et ${hl(vol)} au total.` : ".") +
          pageNote(pg),
        data: { campagne: campaign, total_kg: Math.round(kg), total_hl: Math.round(vol * 100) / 100, receptions: pg.items, total: pg.total, curseur_suivant: pg.nextCursor },
      };
    },
  },
  {
    name: "chai",
    title: "Chai",
    module: "stocks",
    description:
      "Contenants du chai (cuves, fûts) avec leur capacité et leur volume à ce jour, puis le stock d'eau-de-vie en alcool pur " +
      "par compte d'âge. Recherche par nom de contenant.",
    input: {
      recherche: z.string().optional().describe("Texte cherché dans le nom du contenant."),
      vides: z.boolean().optional().describe("true : inclure les contenants vides (par défaut, seulement ceux qui contiennent quelque chose)."),
      curseur,
    },
    async run(api, a) {
      type C = { id: string; name: string; volumeL: number; version: { kind: string; capacityL: number } };
      const [{ items }, spirits] = await Promise.all([
        api.get<{ items: C[] }>("/containers"),
        api.lookup("stocks", "/cellar/stock?groupBy=age_account", (d: SpiritStock) => d, null as SpiritStock | null),
      ]);
      const all = items.filter((c) => matches(a.recherche as string | undefined, c.name));
      const rows = all
        .filter((c) => a.vides || c.volumeL > 0)
        .sort((x, y) => x.name.localeCompare(y.name, "fr", { numeric: true }))
        .map((c) => ({
          id: c.id,
          contenant: c.name,
          nature: CONTAINER_KINDS[c.version.kind] ?? c.version.kind,
          capacite_hl: Math.round(c.version.capacityL) / 100,
          volume_hl: Math.round(c.volumeL) / 100,
          remplissage: c.version.capacityL > 0 ? `${Math.round((c.volumeL / c.version.capacityL) * 100)} %` : null,
        }));
      const filled = all.filter((c) => c.volumeL > 0);
      const totalL = filled.reduce((s, c) => s + c.volumeL, 0);
      const ages = (spirits?.rows ?? []).map((r) => ({ compte: r.label, volume_l: Math.round(r.volumeL), alcool_pur_hl: Math.round(r.hlPureAlcohol * 100) / 100, tav: r.abv, contenants: r.containers }));
      const pg = page(rows, a.curseur as string | undefined);
      return {
        summary:
          `${plural(all.length, "contenant")}, dont ${filled.length} non vide${filled.length > 1 ? "s" : ""} : ${hl(totalL / 100)} en tout.` +
          (spirits && spirits.totals.pureAlcoholL > 0
            ? ` Eau-de-vie : ${num(spirits.totals.hlPureAlcohol, 2)} hl d'alcool pur (${ages.map((x) => `${x.compte} ${num(x.alcool_pur_hl, 2)} hl AP`).join(", ")}).`
            : "") +
          pageNote(pg),
        data: { contenants: pg.items, total: pg.total, curseur_suivant: pg.nextCursor, eaux_de_vie: spirits ? { alcool_pur_hl: spirits.totals.hlPureAlcohol, comptes: ages } : null },
      };
    },
  },
];
