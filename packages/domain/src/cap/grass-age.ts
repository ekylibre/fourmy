import { capCrop } from "@fourmy/certification-refs";

/**
 * Âge de l'herbe (lot PA4, conception_pac.md §5 point 7) : nombre d'années
 * consécutives en herbe (prairie temporaire, permanente, jachère) jusqu'à la
 * campagne N comprise. Sert aux contrôles ZC (PA5) et à l'écorégime.
 */

/** Code en herbe : prairies et jachères des terres arables (PTR, GRA, JAC) ou prairie permanente (PPH, SPH…). */
export function isGrassCapCode(code: string | null | undefined): boolean {
  if (!code) return false;
  const crop = capCrop(code);
  return !!crop && (crop.ecoCategory === "prairies-jacheres" || crop.landCategory === "PP");
}

/**
 * Années consécutives en herbe jusqu'à `year`, d'après le code de la campagne
 * et l'historique (code par année). `null` si la culture de la campagne n'est
 * pas en herbe. Une année inconnue arrête le compte.
 */
export function grassAge(year: number, current: string | null, history: Readonly<Record<number, string | null>>): number | null {
  if (!isGrassCapCode(current)) return null;
  let age = 1;
  for (let y = year - 1; isGrassCapCode(history[y]); y--) age++;
  return age;
}
