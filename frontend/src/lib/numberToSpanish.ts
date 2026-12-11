/**
 * Counts as spoken Spanish words (es-MX), 0 to 999,999, agreeing with what is
 * counted (SPEC 03 section 4.4):
 *
 *   masculine, before a noun:  "un pago", "veintiún pagos", "ciento un pagos"
 *   masculine, on its own:     "uno regresó", "veintiuno regresaron"
 *   feminine:                  "una hora", "veintiuna compras", "doscientas horas"
 *
 * Outside 0..999,999 (or for a non-integer) the digits are returned.
 */

export type Gender = "masculine" | "feminine";

export interface CountForm {
  gender: Gender;
  /** Masculine only: "un"/"veintiún" before a noun, "uno"/"veintiuno" on its own. */
  beforeNoun?: boolean;
}

const UNITS = [
  "cero", "uno", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve",
  "diez", "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete",
  "dieciocho", "diecinueve", "veinte", "veintiuno", "veintidós", "veintitrés",
  "veinticuatro", "veinticinco", "veintiséis", "veintisiete", "veintiocho", "veintinueve",
];
const TENS = ["", "", "", "treinta", "cuarenta", "cincuenta", "sesenta", "setenta", "ochenta", "noventa"];
const HUNDREDS = [
  "", "ciento", "doscientos", "trescientos", "cuatrocientos", "quinientos",
  "seiscientos", "setecientos", "ochocientos", "novecientos",
];

export const MAX_COUNT_WORDS = 999_999;

type Ending = "full" | "apocope" | "feminine";

/** "uno" at the end of a group, in the form the context needs. */
function endUno(words: string, ending: Ending): string {
  if (ending === "full") return words;
  if (words.endsWith("veintiuno")) {
    return words.slice(0, -"veintiuno".length) + (ending === "feminine" ? "veintiuna" : "veintiún");
  }
  if (words === "uno" || words.endsWith(" uno")) return words.slice(0, -1) + (ending === "feminine" ? "a" : "");
  return words;
}

/** 1..999. Feminine also changes the hundreds: "doscientas". */
function below1000(n: number, ending: Ending): string {
  if (n === 100) return "cien";
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (hundreds) {
    const word = HUNDREDS[hundreds];
    parts.push(ending === "feminine" && hundreds > 1 ? word.replace(/os$/, "as") : word);
  }
  if (rest) {
    if (rest < 30) parts.push(UNITS[rest]);
    else {
      const unit = rest % 10;
      parts.push(unit ? `${TENS[Math.floor(rest / 10)]} y ${UNITS[unit]}` : TENS[Math.floor(rest / 10)]);
    }
  }
  return endUno(parts.join(" "), ending);
}

export function countToSpanish(n: number, form: CountForm): string {
  if (!Number.isInteger(n) || n < 0 || n > MAX_COUNT_WORDS) return String(n);
  if (n === 0) return "cero";
  const ending: Ending = form.gender === "feminine" ? "feminine" : form.beforeNoun ? "apocope" : "full";
  const thousands = Math.floor(n / 1000);
  const units = n % 1000;
  const parts: string[] = [];
  if (thousands) {
    // Before "mil", "uno" is always shortened ("veintiún mil", "treinta y un
    // mil"); hundreds still agree with a feminine noun ("doscientas mil").
    const group = below1000(thousands, ending === "feminine" ? "feminine" : "apocope");
    parts.push(thousands === 1 ? "mil" : `${shortenUna(group)} mil`);
  }
  if (units) parts.push(below1000(units, ending));
  return parts.join(" ");
}

/** "veintiuna" -> "veintiún", "treinta y una" -> "treinta y un" (before "mil"). */
function shortenUna(words: string): string {
  if (words.endsWith("veintiuna")) return words.slice(0, -"veintiuna".length) + "veintiún";
  if (words.endsWith(" una")) return words.slice(0, -1);
  return words;
}

/** "un pago", "dieciocho pagos", "una hora": a count with its noun. */
export function countNoun(n: number, singular: string, plural: string, gender: Gender = "masculine"): string {
  return `${countToSpanish(n, { gender, beforeNoun: true })} ${n === 1 ? singular : plural}`;
}
