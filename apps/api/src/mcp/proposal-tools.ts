import { z } from "zod";
import { FRACTIONS_BY_HEATING, PROPOSAL_STATUS_LABELS, distillationFractionKind, isHarvestReception, type CellarOperationWrite, type HarvestReceptionWrite, type Proposal } from "@fourmy/contracts";
import { ToolError, type FarmApi } from "./client.js";
import { day, dayTime, fold, page, pageNote, plural, quantity } from "./format.js";
import { findParcel, type ToolDef } from "./tools.js";

/**
 * Outils MCP du lot 2 (lot AM8, conception_api_mcp.md §8) : l'assistant
 * propose une intervention, que le responsable de la ferme valide dans
 * « À valider ». Rien n'est écrit dans la ferme avant cette validation.
 */

/** Heure de Paris (« 2026-11-27T08:00 ») en ISO 8601 ; une date ou une heure avec décalage passe telle quelle. */
export function parisIso(local: string): string {
  if (/[zZ]|[+-]\d\d:\d\d$/.test(local)) {
    const t = Date.parse(local);
    if (Number.isNaN(t)) throw new ToolError(`Date illisible : « ${local} ».`);
    return new Date(t).toISOString();
  }
  const m = local.match(/^(\d{4}-\d{2}-\d{2})(?:[T ](\d{2}):(\d{2}))?$/);
  if (!m) throw new ToolError(`Date illisible : « ${local} ». Format attendu : AAAA-MM-JJ ou AAAA-MM-JJTHH:MM (heure de Paris).`);
  const asUtc = new Date(`${m[1]}T${m[2] ?? "08"}:${m[3] ?? "00"}:00Z`);
  const paris = new Date(`${asUtc.toLocaleString("sv-SE", { timeZone: "Europe/Paris" }).replace(" ", "T")}Z`);
  return new Date(asUtc.getTime() - (paris.getTime() - asUtc.getTime())).toISOString();
}

type Named = { id: string; name: string };

/** Élément désigné par son identifiant ou son nom (exact, sinon partiel). */
function pick<T extends Named>(all: T[], ref: string, what: string, hint: string): T {
  const byId = all.find((x) => x.id === ref);
  if (byId) return byId;
  const exact = all.filter((x) => fold(x.name) === fold(ref));
  const found = exact.length ? exact : all.filter((x) => fold(x.name).includes(fold(ref)));
  if (found.length === 1) return found[0]!;
  if (!found.length) throw new ToolError(`Aucun ${what} ne correspond à « ${ref} ». ${hint}`);
  throw new ToolError(`Plusieurs ${what}s correspondent à « ${ref} » : ${found.slice(0, 10).map((x) => x.name).join(", ")}. Précisez.`);
}

const STATUS_TEXT = { ...PROPOSAL_STATUS_LABELS } as Record<string, string>;

/** Contenants du chai (module Stocks) : vide si le module est fermé. */
const containersOf = (api: FarmApi) => api.lookupList<{ id: string; name: string }>("stocks", "/containers");

/** Contenant désigné par son nom ou son identifiant ; un identifiant seul si le module Stocks est fermé. */
function pickContainer(all: Named[], ref: string): Named {
  if (all.length) return pick(all, ref, "contenant", "L'outil chai liste les contenants de la ferme.");
  if (/^[0-9a-f-]{36}$/i.test(ref)) return { id: ref, name: "contenant" };
  throw new ToolError("Le module Stocks n'est pas ouvert à cet accès : désignez les contenants par leur identifiant.");
}

/** Contenants cités par une opération de chai ou un ticket de vendange. */
function containerIds(p: Proposal["payload"]): string[] {
  const c = p.cellar;
  return [
    ...new Set([
      ...(c?.sources ?? []).map((x) => x.containerId),
      ...(c?.destinations ?? []).map((x) => x.containerId),
      ...(c?.measured ?? []).map((x) => x.containerId),
      ...(c?.containers ?? []),
      ...(c?.fractions ?? []).flatMap((f) => (f.containerId ? [f.containerId] : [])),
      ...(p.reception?.destinations ?? []).map((d) => d.containerId),
    ]),
  ];
}

/** Proposition mise en forme, avec les noms des parcelles, des intrants et des contenants. */
async function describe(api: FarmApi, list: Proposal[]) {
  const [parcels, articles, procedures, containers] = await Promise.all([api.parcelNames(), api.articleNames(), api.procedureLabels(), containersOf(api)]);
  const containerName = new Map(containers.items.map((c) => [c.id, c.name]));
  return list.map((p) => ({
    id: p.id,
    etat: p.status === "accepted" && p.corrected ? "acceptée après correction" : (STATUS_TEXT[p.status] ?? p.status).toLowerCase(),
    deposee_le: dayTime(p.createdAt),
    type: procedures.get(p.payload.procedure) ?? p.payload.procedure,
    date: dayTime(p.payload.periods[0]?.startedAt ?? p.payload.plannedAt ?? null),
    parcelles: p.payload.targets.filter((t) => t.kind === "land_parcel").map((t) => parcels.get(t.id) ?? "parcelle"),
    intrants: p.payload.inputs.map((i) => ({ article: articles.get(i.articleId) ?? "article", quantite: quantity(i.quantity, i.unit ?? null, i.per) })),
    ...(containerIds(p.payload).length ? { contenants: containerIds(p.payload).map((id) => containerName.get(id) ?? "contenant") } : {}),
    ...(p.payload.reception
      ? { vendange: { poids_kg: p.payload.reception.massKg ?? null, volume_hl: p.payload.reception.volumeHl ?? null, tav_probable: p.payload.reception.analysis.potential_abv ?? null } }
      : {}),
    ...(p.payload.options?.length ? { options: p.payload.options } : {}),
    controles: p.checks ? { niveau: p.checks.level, alertes: p.checks.messages.map((m) => m.message) } : null,
    message: p.message,
    decision: p.decidedAt ? { le: day(p.decidedAt), note: p.decisionNote } : null,
    intervention: p.resultId,
  }));
}

const LEVEL_TEXT: Record<string, string> = {
  ok: "aucune alerte",
  info: "aucune alerte",
  warning: "points à vérifier",
  danger: "feu rouge réglementaire",
};

export const PROPOSAL_TOOLS: ToolDef[] = [
  {
    name: "proposer_intervention",
    title: "Proposer une intervention",
    module: "interventions",
    level: "write",
    description:
      "Propose une intervention (traitement, semis, apport, travail du sol, travaux de la vigne, vendange, opération de chai, chauffe…) à la ferme. " +
      "Elle est contrôlée tout de suite (phytosanitaire, ZNT, nitrates, HVE, AB, cahier des charges de l'appellation) mais n'est PAS enregistrée : " +
      "le responsable de la ferme l'accepte, la corrige ou la refuse dans Fourmy. " +
      "Donnez le type (son libellé, « Pulvérisation », « Vendange manuelle », « Soutirage »…), les parcelles, la date et, s'il y en a, les produits avec leur dose. " +
      "Une vendange peut porter son ticket de réception (vendange) ; une opération de chai ou une chauffe porte ses contenants et volumes (chai), sans parcelle. " +
      "Relisez la proposition avec l'utilisateur avant de l'envoyer.",
    input: {
      type: z.string().describe("Type d'intervention : son code ou son libellé (« Pulvérisation », « Semis »…)."),
      parcelles: z.array(z.string()).max(100).optional().describe("Parcelles visées : noms ou identifiants. Obligatoires, sauf pour une opération de chai ou une chauffe."),
      debut: z.string().describe("Début, heure de Paris : AAAA-MM-JJ ou AAAA-MM-JJTHH:MM (8 h par défaut)."),
      fin: z.string().optional().describe("Fin, même format ; une heure après le début par défaut."),
      realisee: z.boolean().optional().describe("true : déjà faite ; false : à prévoir. Par défaut, faite si le début est passé."),
      intrants: z
        .array(
          z.object({
            produit: z.string().describe("Produit, semence ou engrais de la ferme : nom ou identifiant."),
            quantite: z.number().positive().describe("Dose ou quantité."),
            par: z.enum(["hectare", "total"]).optional().describe("hectare (dose, par défaut) ou total."),
            unite: z.string().optional().describe("Unité, si elle diffère de celle du produit (« l », « kg »)."),
          }),
        )
        .max(30)
        .optional(),
      options: z
        .array(z.string())
        .max(20)
        .optional()
        .describe("Options du type, code ou libellé : mode de taille (« Guyot double »), zone désherbée (« Rang »)… Le type d'intervention les liste."),
      yeux_par_pied: z.number().int().min(1).max(100).optional().describe("Taille : yeux francs laissés par pied."),
      volume_bouillie_l_ha: z
        .number()
        .min(10)
        .max(2000)
        .optional()
        .describe("Pulvérisation : volume de bouillie par hectare (l/ha) ; par défaut, celui du pulvérisateur à l'acceptation."),
      vendange: z
        .object({
          poids_kg: z.number().positive().optional().describe("Poids de raisin reçu (kg)."),
          volume_hl: z.number().positive().optional().describe("Volume reçu (hl) ; l'un manquant est estimé par le taux kg/hl de la ferme."),
          tav_probable: z.number().min(0).max(30).describe("TAV probable (% vol), obligatoire."),
          ph: z.number().min(0).max(14).optional(),
          acidite_totale: z.number().min(0).optional().describe("Acidité totale (g/l H₂SO₄)."),
          cuves: z
            .array(z.object({ cuve: z.string().describe("Cuve : nom ou identifiant."), volume_hl: z.number().positive() }))
            .max(20)
            .optional()
            .describe("Cuves de destination et volume mis dans chacune."),
          ticket: z.string().max(30).optional().describe("Numéro du ticket ; par défaut, le suivant de la campagne."),
          recue_le: z.string().optional().describe("Réception, heure de Paris ; par défaut la fin de la vendange."),
          dernier_chargement: z.boolean().optional().describe("true : dernier chargement de la parcelle."),
        })
        .optional()
        .describe("Vendange : ticket de réception au chai. Les lots de vendange naissent à l'acceptation."),
      chai: z
        .object({
          sources: z
            .array(z.object({ contenant: z.string(), volume_l: z.number().positive().optional(), tav: z.number().min(0).max(100).optional() }))
            .max(20)
            .optional()
            .describe("Contenants prélevés (soutirage, assemblage, pressurage, livraison, chauffe) ; sans volume : tout le contenu."),
          destinations: z
            .array(z.object({ contenant: z.string(), volume_l: z.number().positive() }))
            .max(20)
            .optional()
            .describe("Contenants remplis et volume reçu (litres)."),
          contenants: z.array(z.string()).max(50).optional().describe("Contenants traités sans mouvement de volume (fermentation, ajout, réduction)."),
          mesures: z
            .array(z.object({ contenant: z.string(), volume_l: z.number().min(0), tav: z.number().min(0).max(100).optional() }))
            .max(50)
            .optional()
            .describe("Inventaire : volume mesuré par contenant."),
          fractions: z
            .array(
              z.object({
                nature: distillationFractionKind.describe("brouillis, heads (têtes), hearts (cœur), seconds (secondes), tails (queues)."),
                volume_l: z.number().positive(),
                tav: z.number().min(0).max(100),
                contenant: z.string().optional().describe("Contenant où la fraction est gardée ; sans contenant, elle est écartée."),
              }),
            )
            .max(20)
            .optional()
            .describe("Chauffe : fractions sorties de l'alambic."),
          pertes_l: z.number().min(0).optional().describe("Pertes (lies, bourbes), en litres."),
          marc_kg: z.number().min(0).optional().describe("Pressurage : marc (kg)."),
          eau_l: z.number().positive().optional().describe("Réduction : eau ajoutée (l)."),
          tav_vise: z.number().positive().max(100).optional().describe("Réduction : TAV visé (l'eau s'en déduit)."),
        })
        .optional()
        .describe("Opération de chai ou chauffe : contenants désignés par leur nom ou leur identifiant, volumes en litres."),
      notes: z.string().max(2000).optional().describe("Observations reprises sur l'intervention."),
      message: z.string().max(2000).optional().describe("Mot pour le responsable (« dicté au bord du champ le 27/11 »)."),
      reduire_znt: z
        .boolean()
        .optional()
        .describe(
          "Traitement : true pour retirer des parcelles les bandes de ZNT (cours d'eau, habitations, lieux vulnérables) que le contrôle signale. " +
            "La zone travaillée et sa surface sont alors réduites dans la proposition ; le responsable le voit avant d'accepter.",
        ),
    },
    async run(api, a) {
      type Procedure = { code: string; label: string; shape: string; options?: { value: string; label: string }[] };
      const { items: procedures } = await api.lookupList<Procedure>("interventions", "/procedures");
      const kinds = procedures.map((p) => ({ id: p.code, name: p.label, def: p }));
      const proc = pick(kinds, String(a.type), "type d'intervention", `Types possibles : ${kinds.map((k) => k.name).sort((x, y) => x.localeCompare(y, "fr")).join(", ")}.`);
      const atCellar = proc.def.shape === "cellar" || proc.def.shape === "distillation";
      if (a.chai && !atCellar) throw new ToolError(`« ${proc.name} » n'est pas une opération de chai : retirez « chai ».`);
      if (atCellar && !a.chai) throw new ToolError(`« ${proc.name} » est une opération de chai : décrivez-la dans « chai » (contenants et volumes).`);
      if (a.vendange && !isHarvestReception(proc.id)) throw new ToolError(`« ${proc.name} » n'est pas une vendange : retirez « vendange ».`);
      const parcelRefs = (a.parcelles as string[] | undefined) ?? [];
      if (!atCellar && !parcelRefs.length) throw new ToolError("Indiquez au moins une parcelle.");
      const parcels = [];
      for (const ref of atCellar ? [] : parcelRefs) parcels.push(await findParcel(api, ref));
      const options = ((a.options as string[] | undefined) ?? []).map(
        (o) => pick((proc.def.options ?? []).map((x) => ({ id: x.value, name: x.label })), o, "option", `Options de « ${proc.name} » : ${(proc.def.options ?? []).map((x) => x.label).join(", ") || "aucune"}.`).id,
      );
      const startedAt = parisIso(String(a.debut));
      const stoppedAt = a.fin ? parisIso(String(a.fin)) : new Date(Date.parse(startedAt) + 3_600_000).toISOString();
      if (Date.parse(stoppedAt) <= Date.parse(startedAt)) throw new ToolError("La fin doit suivre le début.");
      const done = (a.realisee as boolean | undefined) ?? Date.parse(startedAt) <= Date.now();
      type Input = { produit: string; quantite: number; par?: "hectare" | "total"; unite?: string };
      const wanted = (a.intrants as Input[] | undefined) ?? [];
      const { items: articles } = wanted.length ? await api.lookupList<{ id: string; name: string; unit: string }>("stocks", "/articles") : { items: [] };
      const inputs = wanted.map((i) => {
        const art = articles.length
          ? pick(articles, i.produit, "produit", "L'outil stock liste les produits de la ferme.")
          : /^[0-9a-f-]{36}$/i.test(i.produit)
            ? { id: i.produit, name: "produit", unit: "" }
            : (() => {
                throw new ToolError("Le module Stocks n'est pas ouvert à cet accès : désignez les produits par leur identifiant.");
              })();
        return { articleId: art.id, quantity: i.quantite, per: i.par ?? "hectare", ...(i.unite ? { unit: i.unite } : {}) };
      });
      const containers = a.vendange || a.chai ? (await containersOf(api)).items : [];
      const cid = (ref: string) => pickContainer(containers, ref).id;
      type Vendange = { poids_kg?: number; volume_hl?: number; tav_probable: number; ph?: number; acidite_totale?: number; cuves?: { cuve: string; volume_hl: number }[]; ticket?: string; recue_le?: string; dernier_chargement?: boolean };
      const v = a.vendange as Vendange | undefined;
      const reception: HarvestReceptionWrite | undefined = v
        ? {
            receivedAt: v.recue_le ? parisIso(v.recue_le) : stoppedAt,
            ...(v.poids_kg ? { massKg: v.poids_kg } : {}),
            ...(v.volume_hl ? { volumeHl: v.volume_hl } : {}),
            ...(v.ticket ? { ticketNo: v.ticket } : {}),
            ...(v.dernier_chargement !== undefined ? { lastLoad: v.dernier_chargement } : {}),
            destinations: (v.cuves ?? []).map((c) => ({ containerId: cid(c.cuve), volumeHl: c.volume_hl })),
            analysis: { potential_abv: v.tav_probable, ...(v.ph !== undefined ? { ph: v.ph } : {}), ...(v.acidite_totale !== undefined ? { total_acidity: v.acidite_totale } : {}) },
          }
        : undefined;
      type Chai = {
        sources?: { contenant: string; volume_l?: number; tav?: number }[];
        destinations?: { contenant: string; volume_l: number }[];
        contenants?: string[];
        mesures?: { contenant: string; volume_l: number; tav?: number }[];
        fractions?: { nature: (typeof distillationFractionKind.options)[number]; volume_l: number; tav: number; contenant?: string }[];
        pertes_l?: number;
        marc_kg?: number;
        eau_l?: number;
        tav_vise?: number;
      };
      const c = a.chai as Chai | undefined;
      const allowed = FRACTIONS_BY_HEATING[proc.id];
      const odd = c?.fractions?.find((f) => allowed && !allowed.includes(f.nature));
      if (odd) throw new ToolError(`Fraction « ${odd.nature} » impossible pour « ${proc.name} » : ${allowed!.join(", ")}.`);
      const cellar: CellarOperationWrite | undefined = c
        ? {
            sources: (c.sources ?? []).map((x) => ({ containerId: cid(x.contenant), ...(x.volume_l ? { volumeL: x.volume_l } : {}), ...(x.tav !== undefined ? { abv: x.tav } : {}) })),
            destinations: (c.destinations ?? []).map((x) => ({ containerId: cid(x.contenant), volumeL: x.volume_l })),
            containers: (c.contenants ?? []).map(cid),
            measured: (c.mesures ?? []).map((x) => ({ containerId: cid(x.contenant), volumeL: x.volume_l, ...(x.tav !== undefined ? { abv: x.tav } : {}) })),
            fractions: (c.fractions ?? []).map((f) => ({ kind: f.nature, volumeL: f.volume_l, abv: f.tav, containerId: f.contenant ? cid(f.contenant) : null })),
            ...(c.pertes_l !== undefined ? { lossL: c.pertes_l } : {}),
            ...(c.marc_kg !== undefined ? { pomaceKg: c.marc_kg } : {}),
            ...(c.eau_l !== undefined ? { waterL: c.eau_l } : {}),
            ...(c.tav_vise !== undefined ? { targetAbv: c.tav_vise } : {}),
          }
        : undefined;
      const payload = {
        procedure: proc.id,
        targets: parcels.map((p) => ({ kind: "land_parcel" as const, id: p.id })),
        inputs,
        periods: done ? [{ startedAt, stoppedAt }] : [],
        ...(done ? {} : { plannedAt: startedAt }),
        ...(options.length ? { options } : {}),
        ...(a.yeux_par_pied ? { vine: { budsPerPlant: Number(a.yeux_par_pied) } } : {}),
        ...(a.volume_bouillie_l_ha ? { spraying: { volumeLPerHa: Number(a.volume_bouillie_l_ha), split: "full" as const } } : {}),
        ...(reception ? { reception } : {}),
        ...(cellar ? { cellar } : {}),
        ...(a.notes ? { notes: String(a.notes) } : {}),
      };
      const p = await api.post<Proposal>("/proposals", {
        kind: "intervention",
        payload,
        ...(a.message ? { message: String(a.message) } : {}),
        ...(a.reduire_znt ? { reduceZnt: true } : {}),
      });
      const [d] = await describe(api, [p]);
      const alerts = p.checks?.messages ?? [];
      return {
        summary:
          `Proposition déposée : ${proc.name} ${done ? "réalisée" : "prévue"} le ${dayTime(startedAt)} ` +
          (atCellar
            ? `sur ${plural(d!.contenants?.length ?? 0, "contenant")} (${(d!.contenants ?? []).join(", ")}).`
            : `sur ${plural(parcels.length, "parcelle")} (${parcels.map((x) => x.name).join(", ")})${reception ? `, avec le ticket de réception (${plural(reception.destinations?.length ?? 0, "cuve")})` : ""}.`) +
          " Elle attend la validation du responsable de la ferme ; rien n'est encore enregistré." +
          ` Contrôles : ${LEVEL_TEXT[p.checks?.level ?? "ok"]}${alerts.length ? ` — ${alerts.map((m) => m.message).join(" ; ")}` : ""}.` +
          " L'outil etat_propositions en donne la suite.",
        data: { proposition: d },
      };
    },
  },
  {
    name: "etat_propositions",
    title: "État des propositions",
    module: "interventions",
    description: "Propositions déposées avec cet accès et leur suite : en attente, acceptée (avec ou sans correction), refusée ou expirée (90 jours sans suite).",
    input: {
      etat: z.enum(["pending", "accepted", "rejected", "expired"]).optional().describe("Filtre : pending (en attente), accepted, rejected, expired."),
      curseur: z.string().optional().describe("Curseur de la page suivante, donné par la réponse précédente."),
    },
    async run(api, a) {
      const { items, pending } = await api.get<{ items: Proposal[]; pending: number }>(`/proposals${a.etat ? `?status=${String(a.etat)}` : ""}`);
      const rows = await describe(api, items);
      const pg = page(rows, a.curseur as string | undefined);
      return {
        summary: `${plural(rows.length, "proposition")}${a.etat ? "" : `, dont ${pending} en attente de validation`}.${pageNote(pg)}`,
        data: { propositions: pg.items, total: pg.total, curseur_suivant: pg.nextCursor },
      };
    },
  },
];
