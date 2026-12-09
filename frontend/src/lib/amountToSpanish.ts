/**
 * Spoken Spanish (es-MX) for an amount in centavos, e.g. 18750 ->
 * "ciento ochenta y siete pesos con cincuenta centavos".
 */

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

const MAX_PESOS = 999_999_999;

/** 0..999 as words (masculine full form: "uno", "veintiuno"). */
function below1000(n: number): string {
  if (n === 100) return "cien";
  const hundreds = Math.floor(n / 100);
  const rest = n % 100;
  const parts: string[] = [];
  if (hundreds) parts.push(HUNDREDS[hundreds]);
  if (rest) {
    if (rest < 30) parts.push(UNITS[rest]);
    else {
      const unit = rest % 10;
      parts.push(unit ? `${TENS[Math.floor(rest / 10)]} y ${UNITS[unit]}` : TENS[Math.floor(rest / 10)]);
    }
  }
  return parts.join(" ");
}

/** Shortened form used before a noun or "mil"/"millones": "uno" -> "un", "veintiuno" -> "veintiún". */
function apocope(words: string): string {
  if (words.endsWith("veintiuno")) return words.slice(0, -"veintiuno".length) + "veintiún";
  if (words === "uno" || words.endsWith(" uno")) return words.slice(0, -1);
  return words;
}

/** 1..999,999,999 as words, apocopated (it always precedes "pesos"/"centavos"). */
function integerWords(n: number): string {
  const millions = Math.floor(n / 1_000_000);
  const thousands = Math.floor((n % 1_000_000) / 1000);
  const units = n % 1000;
  const parts: string[] = [];
  if (millions) parts.push(millions === 1 ? "un millón" : `${apocope(below1000(millions))} millones`);
  if (thousands) parts.push(thousands === 1 ? "mil" : `${apocope(below1000(thousands))} mil`);
  if (units) parts.push(apocope(below1000(units)));
  return parts.join(" ");
}

function pesosWords(pesos: number): string {
  if (pesos === 1) return "un peso";
  const words = integerWords(pesos);
  // "un millón de pesos", "dos millones de pesos", but "un millón cien mil pesos".
  const exactMillions = pesos % 1_000_000 === 0;
  return exactMillions ? `${words} de pesos` : `${words} pesos`;
}

function centavosWords(centavos: number): string {
  return centavos === 1 ? "un centavo" : `${integerWords(centavos)} centavos`;
}

export function amountToSpanish(centavos: number): string {
  if (!Number.isFinite(centavos) || centavos < 0) return "";
  const total = Math.round(centavos);
  const pesos = Math.floor(total / 100);
  const cents = total % 100;

  if (pesos > MAX_PESOS) {
    const digits = pesos.toLocaleString("es-MX");
    return cents ? `${digits} pesos con ${cents} centavos` : `${digits} pesos`;
  }
  if (pesos === 0 && cents === 0) return "cero pesos";
  if (pesos === 0) return centavosWords(cents);
  if (cents === 0) return pesosWords(pesos);
  return `${pesosWords(pesos)} con ${centavosWords(cents)}`;
}
