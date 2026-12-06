import { parisDay } from "../meter.js";

/**
 * Compte d'âge d'une eau-de-vie (lot VI11, R-DIS-3, V7). Règle du Cognac,
 * prise dans `certification-refs` (à valider avec la ferme, Q2) :
 * - compte 00 (noté -1) jusqu'à la veille du 1ᵉʳ avril de l'année qui suit
 *   la vendange ;
 * - compte 0 à partir de ce 1ᵉʳ avril, puis un compte de plus chaque
 *   1ᵉʳ avril ;
 * - un compte imposé à un lot (`override`) vaut à sa date, puis avance de
 *   même ;
 * - un contenu prend le compte **le plus jeune** de ses lots.
 * Dates en heure de Paris.
 */

export interface AgeAccountRule {
  /** Jour du changement de compte (« MM-JJ »). */
  changeOn: string;
}

export const COGNAC_AGE_ACCOUNT: AgeAccountRule = { changeOn: "04-01" };

/** Année « de compte » d'un instant : l'année civile si le changement est passé, sinon la précédente. */
function accountYear(at: string, rule: AgeAccountRule): number {
  const day = at.length === 10 ? at : parisDay(at);
  const year = Number(day.slice(0, 4));
  return day.slice(5) >= rule.changeOn ? year : year - 1;
}

/** Compte d'âge d'un millésime à un instant (-1 pour le compte 00). */
export function ageAccount(
  vintage: number,
  at: string,
  rule: AgeAccountRule = COGNAC_AGE_ACCOUNT,
): number {
  return Math.max(-1, accountYear(at, rule) - vintage - 1);
}

/** Compte d'âge d'un lot : imposé (puis vieilli), sinon celui de son millésime, sinon null. */
export function lotAgeAccount(
  lot: {
    vintage: number | null;
    override?: { account: number; asOf: string } | null;
  },
  at: string,
  rule: AgeAccountRule = COGNAC_AGE_ACCOUNT,
): number | null {
  if (lot.override)
    return Math.max(
      -1,
      lot.override.account +
        accountYear(at, rule) -
        accountYear(lot.override.asOf, rule),
    );
  return lot.vintage === null ? null : ageAccount(lot.vintage, at, rule);
}

/** Compte d'un contenu : le plus jeune de ses lots présents (null si aucun n'est connu). */
export function contentAgeAccount(
  lots: { volumeL: number; account: number | null }[],
): number | null {
  const known = lots
    .filter((l) => l.volumeL > 0 && l.account !== null)
    .map((l) => l.account!);
  return known.length ? Math.min(...known) : null;
}

/**
 * Campagne de distillation d'un millésime N : du 1ᵉʳ août N au 31 juillet
 * N+1, avec sa date limite (CG-12, « MM-JJ » de N+1).
 */
export function distillationCampaign(
  vintage: number,
  deadlineMonthDay: string | null,
): { from: string; to: string; deadline: string | null } {
  return {
    from: `${vintage}-08-01`,
    to: `${vintage + 1}-07-31`,
    deadline: deadlineMonthDay ? `${vintage + 1}-${deadlineMonthDay}` : null,
  };
}

/** Millésime dont relève une chauffe à une date : la vendange de l'été qui précède. */
export function distillationVintageOf(at: string): number {
  const day = at.length === 10 ? at : parisDay(at);
  const year = Number(day.slice(0, 4));
  return day.slice(5) >= "08-01" ? year : year - 1;
}
