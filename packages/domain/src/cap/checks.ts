import type { ControlFinding } from "@fourmy/contracts";
import { CAP_BORDER_CODES, capCrop, cite, isCapPrecisionAllowed, rpgAlert, rpgAt, type RpgAlert } from "@fourmy/certification-refs";
import { isGrassCapCode } from "./grass-age.js";

/**
 * Contrôles d'attributs de la déclaration PAC (lot PA5, conception_pac.md
 * §6) : fonction pure, utilisable dans l'API et dans le navigateur. Les
 * contrôles géométriques (IP03, IP14…) sont dans l'API (PostGIS).
 *
 * Une alerte telepac garde son code : `ruleId` = « pac.<code> » (P5) ; les
 * contrôles propres à Fourmy, que telepac fait à l'enregistrement, ont un
 * nom (« pac.precision »).
 */

export interface CapCheckParcel {
  id: string;
  isletNumber: number;
  number: number;
  cropCode: string | null;
  precision: string | null;
  iae: boolean;
  noPhyto: boolean;
  attachedNumber: number | null;
  /** Codes PAC des années passées (parcelle Fourmy reliée), année → code. */
  history: Readonly<Record<number, string | null>>;
  /** Jachère déclarée IAE l'an passé (déclaration déposée N-1). */
  previousIae: boolean;
  /** Prairie permanente à réimplanter ou de compensation l'an passé (fichier N-1). */
  reimplant: boolean;
}

const BORDERS = new Set(CAP_BORDER_CODES);
/** Prairie temporaire ou jachère (terre arable en herbe). */
const TEMPORARY_GRASS = new Set(["PTR", "GRA", "JAC"]);
const isPermanentGrass = (code: string | null | undefined) => !!code && capCrop(code)?.landCategory === "PP";

/** Constat d'une alerte telepac, par son numéro. */
export function rpgFinding(number: number, message: string, capIds: string[], extra: Partial<ControlFinding> = {}): ControlFinding {
  const alert = rpgAlert(number) as RpgAlert;
  return {
    ruleId: `pac.${alert.code}`,
    level: alert.level === "blocking" ? "danger" : "warning",
    message,
    refs: { capIds },
    source: cite(rpgAt(`p. ${alert.page} (alerte ${alert.number})`)),
    ...extra,
  };
}

/** Constat propre à Fourmy (refus d'enregistrement dans telepac, notice des cultures). */
function fourmyFinding(ruleId: string, message: string, capIds: string[], at: string): ControlFinding {
  return {
    ruleId: `pac.${ruleId}`,
    level: "danger",
    message,
    refs: { capIds },
    source: `Dossier PAC 2026, notice telepac « Liste des cultures », ${at}`,
  };
}

/** Années consécutives en herbe avant N, et si l'année qui précède la série est connue (hors herbe). */
export function grassStreakBefore(year: number, history: Readonly<Record<number, string | null>>): { years: number; knownStart: boolean } {
  let years = 0;
  let y = year - 1;
  while (isGrassCapCode(history[y])) {
    years++;
    y--;
  }
  return { years, knownStart: y in history && history[y] !== null };
}

export function capAttributeFindings(year: number, parcels: readonly CapCheckParcel[]): ControlFinding[] {
  const out: ControlFinding[] = [];
  const name = (p: CapCheckParcel) => `Parcelle ${p.isletNumber}.${p.number}`;
  for (const p of parcels) {
    const code = p.cropCode;
    if (!code) {
      out.push(rpgFinding(610, `${name(p)} : le code culture doit être renseigné.`, [p.id]));
      continue;
    }
    const crop = capCrop(code);
    if (!crop) {
      out.push(fourmyFinding("crop-unknown", `${name(p)} : code culture ${code} absent de la liste ${year}.`, [p.id], "listes 1.1 à 1.12"));
      continue;
    }
    if (BORDERS.has(code)) {
      if (p.attachedNumber === null) out.push(fourmyFinding("border-attached", `${name(p)} : bordure sans numéro de parcelle de rattachement.`, [p.id], `p. ${crop.page}`));
    } else if (!isCapPrecisionAllowed(code, p.precision)) {
      const message = p.precision
        ? `${name(p)} : précision ${p.precision} non autorisée pour ${code}.`
        : `${name(p)} : précision à renseigner pour ${code}.`;
      out.push(fourmyFinding("precision", message, [p.id], `p. ${crop.page}`));
    }
    if (code === "JAC" && p.iae && !p.noPhyto) {
      out.push(
        fourmyFinding("jac-iae-phyto", `${name(p)} : jachère déclarée IAE sans l'engagement de non-utilisation de produits phytosanitaires (refusé par telepac).`, [p.id], `p. ${crop.page}`),
      );
    }

    // Couverts herbacés (ZC) : âge de l'herbe tiré de l'historique de la parcelle.
    const streak = grassStreakBefore(year, p.history);
    const last = p.history[year - 1] ?? null;
    const temporary = TEMPORARY_GRASS.has(code);
    if ((code === "PTR" || code === "GRA" || (code === "JAC" && !p.iae)) && streak.years >= 5) {
      out.push(rpgFinding(804, `${name(p)} : en herbe depuis ${streak.years} ans, déclarée en ${code}${code === "JAC" ? " non IAE" : ""}.`, [p.id], { value: streak.years, threshold: 5, unit: "ans" }));
    }
    if (temporary && isPermanentGrass(last)) out.push(rpgFinding(805, `${name(p)} : ${code} sur une prairie permanente (${last} en ${year - 1}).`, [p.id]));
    if (temporary && p.reimplant) out.push(rpgFinding(806, `${name(p)} : ${code} sur une prairie permanente à réimplanter ou de compensation.`, [p.id]));
    if ((code === "PTR" || code === "GRA") && last === "JAC" && p.previousIae && streak.years > 5) {
      out.push(rpgFinding(807, `${name(p)} : ${code} sur une jachère IAE de ${year - 1}, en herbe depuis ${streak.years} ans.`, [p.id], { value: streak.years, threshold: 5, unit: "ans" }));
    }
    if (isPermanentGrass(code) && streak.knownStart && streak.years < 5) {
      out.push(rpgFinding(808, `${name(p)} : ${code} sur une surface en herbe depuis ${streak.years} an(s) seulement.`, [p.id], { value: streak.years, threshold: 5, unit: "ans" }));
    }
  }
  return out;
}
