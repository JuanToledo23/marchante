/**
 * Counts of purchases ("compras", feminine) as spoken words, 1 to 20:
 * "Lleva una de cinco." Outside that range the digits are returned.
 */
const FEMININE = [
  "", "una", "dos", "tres", "cuatro", "cinco", "seis", "siete", "ocho", "nueve", "diez",
  "once", "doce", "trece", "catorce", "quince", "dieciséis", "diecisiete", "dieciocho",
  "diecinueve", "veinte",
];

export function countToSpanishFeminine(n: number): string {
  return Number.isInteger(n) && n >= 1 && n <= 20 ? FEMININE[n] : String(n);
}
