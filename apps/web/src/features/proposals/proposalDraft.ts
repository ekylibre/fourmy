import type { Intervention, ProposalPayload } from "@fourmy/contracts";

/**
 * Proposition vue comme une saisie déjà commencée (lot VI13) : les brouillons
 * des blocs de vigne (options, yeux par pied, plantations), de réception de
 * vendange et de chai la lisent comme une intervention enregistrée. Seuls ces
 * blocs sont repris ici ; le reste du formulaire lit la proposition directement.
 */
export function proposalAsIntervention(p: ProposalPayload): Intervention {
  const r = p.reception;
  const c = p.cellar;
  return {
    procedure: p.procedure,
    targets: p.targets ?? [],
    options: p.options ?? [],
    vine: p.vine ?? null,
    spraying: p.spraying ?? null,
    reception: r
      ? {
          ...r,
          estimated: null,
          lastLoad: r.lastLoad ?? false,
          notes: r.notes ?? null,
          analysis: r.analysis ?? {},
          destinations: (r.destinations ?? []).map((d) => ({ ...d, lotId: null })),
        }
      : null,
    cellar: c
      ? {
          ...c,
          sources: c.sources ?? [],
          destinations: c.destinations ?? [],
          measured: c.measured ?? [],
          containers: c.containers ?? [],
          fractions: c.fractions ?? [],
          lossL: c.lossL ?? null,
        }
      : null,
  } as unknown as Intervention;
}
