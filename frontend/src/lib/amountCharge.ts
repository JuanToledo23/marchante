/**
 * "Cobrar con monto" (SPEC 12 Part A): the Caja's on-screen keypad and the
 * life of one amount code. Pure, so the rules are unit-tested; CajaPage only
 * carries them out.
 */

export const AMOUNT_MIN_CENTAVOS = 100;
export const AMOUNT_MAX_CENTAVOS = 9_999_999;
/** The "Cobrado" screen goes back to the Caja by itself after this long. */
export const PAID_RETURN_MS = 8000;

export const CHARGE_TEXT = {
  open: "Cobrar con monto",
  keypadTitle: "¿Cuánto vas a cobrar?",
  show: "Mostrar código",
  amountError: "Escribe un monto entre $1 y $99,999.99.",
  /** Prefix of the code screen's title: "Cobro de $85.00". */
  codeTitle: "Cobro de",
  scan: "Que tu cliente escanee este código.",
  /** Prefix of the countdown: "Vence en 9:41". */
  expiresIn: "Vence en",
  cancel: "Cancelar",
  /** Prefix of the paid screen: "Cobrado: $85.00". */
  paid: "Cobrado:",
  again: "Nuevo cobro",
  expired: "El código venció.",
  repeat: "Este código se pagó dos veces. Revísalo con tu cliente.",
  repeatDismiss: "Entendido",
  creating: "Creando código…",
  back: "Volver",
  deleteKey: "Borrar",
  failed: "No pudimos crear el código. Intenta otra vez.",
} as const;

export type KeypadKey = "0" | "1" | "2" | "3" | "4" | "5" | "6" | "7" | "8" | "9" | "." | "del";

export const KEYPAD_KEYS: KeypadKey[] = ["1", "2", "3", "4", "5", "6", "7", "8", "9", ".", "0", "del"];

/** Five whole digits ($99,999) and two decimals at most. */
const MAX_WHOLE_DIGITS = 5;
const MAX_DECIMALS = 2;

/**
 * The typed text after one key. Keys that would break a rule are ignored: a
 * second point, a third decimal, a sixth whole digit, a leading zero.
 */
export function pressKey(typed: string, key: KeypadKey): string {
  if (key === "del") return typed.slice(0, -1);
  const [whole, decimals] = typed.split(".");
  if (key === ".") {
    if (typed.includes(".")) return typed;
    return (whole || "0") + ".";
  }
  if (decimals !== undefined) {
    return decimals.length >= MAX_DECIMALS ? typed : typed + key;
  }
  if (whole === "0") return key; // no "05": the zero is replaced
  if (whole.length >= MAX_WHOLE_DIGITS) return typed;
  return typed + key;
}

/** Whole centavos of the typed text, or null when nothing usable is typed. */
export function typedCentavos(typed: string): number | null {
  if (!/^\d+(\.\d{0,2})?$/.test(typed)) return null;
  const [whole, decimals = ""] = typed.split(".");
  return Number(whole) * 100 + Number((decimals + "00").slice(0, 2));
}

/** Allowed: $1.00 to $99,999.99. */
export function amountError(typed: string): string | null {
  const centavos = typedCentavos(typed);
  if (centavos === null || centavos < AMOUNT_MIN_CENTAVOS || centavos > AMOUNT_MAX_CENTAVOS) {
    return CHARGE_TEXT.amountError;
  }
  return null;
}

/** The amount as it is typed, big: "$1,234.5" (keeps what was typed, adds commas). */
export function typedDisplay(typed: string): string {
  if (!typed) return "$0";
  const [whole, decimals] = typed.split(".");
  const grouped = Number(whole || "0").toLocaleString("en-US");
  return `$${grouped}${decimals !== undefined ? "." + decimals : ""}`;
}

/** "9:41" for the countdown; never negative. */
export function countdownText(remainingMs: number): string {
  const total = Math.max(0, Math.ceil(remainingMs / 1000));
  const minutes = Math.floor(total / 60);
  const seconds = total % 60;
  return `${minutes}:${String(seconds).padStart(2, "0")}`;
}

/**
 * The phone's clock can be off: the code's end is measured on the server's
 * clock, then moved to the phone's by the difference seen when it was created.
 */
export function localExpiry(expiresAtIso: string, serverNowIso: string, phoneNow: number): number {
  const expires = Date.parse(expiresAtIso);
  const serverNow = Date.parse(serverNowIso);
  if (Number.isNaN(expires) || Number.isNaN(serverNow)) return phoneNow;
  return phoneNow + (expires - serverNow);
}

/** Which of the charge screens the Caja shows, if any. */
export type ChargeScreen =
  | { screen: "keypad"; typed: string; error: string | null; busy: boolean }
  | { screen: "code"; id: number; amountCentavos: number; qrString: string; expiresAt: number }
  | { screen: "paid"; amountCentavos: number }
  | { screen: "expired" };

export const KEYPAD_START: ChargeScreen = { screen: "keypad", typed: "", error: null, busy: false };

/** A payment for the code on screen turns it into "Cobrado". */
export function afterPayment(
  current: ChargeScreen | null,
  payment: { amount_charge_id?: number | null; amount_centavos: number },
): ChargeScreen | null {
  if (current?.screen === "code" && payment.amount_charge_id != null && payment.amount_charge_id === current.id) {
    return { screen: "paid", amountCentavos: current.amountCentavos };
  }
  return current;
}

/** The countdown reached zero on the code screen. */
export function afterTick(current: ChargeScreen | null, now: number): ChargeScreen | null {
  if (current?.screen === "code" && now >= current.expiresAt) return { screen: "expired" };
  return current;
}
