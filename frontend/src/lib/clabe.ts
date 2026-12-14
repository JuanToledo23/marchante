/**
 * "Tu cuenta para recibir" (SPEC 10 section 3): the CLABE rules, the same as the
 * server's `app/clabe.py`. The server checks everything again.
 */

export const CLABE_LENGTH = 18;

/** Exact copy (SPEC 10). */
export const CLABE_ERRORS = {
  length: "Escribe los 18 números de tu CLABE.",
  invalid: "Esa CLABE no es correcta. Revísala con calma.",
} as const;

const WEIGHTS = [3, 7, 1];

/** What was typed, without spaces (the only thing ignored). */
export function clabeDigits(raw: string): string {
  return raw.replace(/\s+/g, "");
}

/** Weights 3, 7, 1 repeating; each product mod 10; (10 - sum mod 10) mod 10. */
export function clabeCheckDigit(first17: string): number {
  let sum = 0;
  for (let i = 0; i < first17.length; i++) sum += (Number(first17[i]) * WEIGHTS[i % 3]) % 10;
  return (10 - (sum % 10)) % 10;
}

/** null when valid, else the exact error to show. */
export function clabeError(raw: string): string | null {
  const digits = clabeDigits(raw);
  if (!/^[0-9]{18}$/.test(digits)) return CLABE_ERRORS.length;
  if (clabeCheckDigit(digits.slice(0, 17)) !== Number(digits[17])) return CLABE_ERRORS.invalid;
  return null;
}

/** The bank of a valid CLABE from the bank table (first 3 digits), or null: shown, never blocking. */
export function clabeBank(raw: string, banks: Record<string, string>): string | null {
  const digits = clabeDigits(raw);
  if (clabeError(digits) !== null) return null;
  return banks[digits.slice(0, 3)] ?? null;
}

/** The authorization the owner ticks (the server stores its version). */
export const CONSENT_TEXT =
  "Autorizo a Marchante a registrar esta cuenta para recibir cobros con CoDi. El dinero llega directo a mi cuenta; Marchante no lo toca.";

export const WHERE_IS_MY_CLABE =
  "Abre la app de tu banco. Entra a tu cuenta. Busca «CLABE» o «Datos de la cuenta». Son 18 números.";

export const HOLDER_ERROR = "Escribe el nombre del titular, como aparece en tu banco.";
export const CONSENT_ERROR = "Para registrar tu cuenta, marca la casilla de autorización.";
