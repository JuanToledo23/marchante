/**
 * The owner's login (SPEC 09): pure helpers for /entrar, so the page's rules
 * are unit-tested. The server checks everything again.
 */

import type { OwnedStall } from "./api";

/** Exact copy (SPEC 09). The server sends the same texts as `detail`. */
export const ENTRAR_ERRORS = {
  number: "Escribe tu número de 10 dígitos.",
  code: "Ese código no es. Revísalo e intenta otra vez.",
  expired: "El código ya venció. Pide uno nuevo.",
  tooMany: "Muchos intentos. Espera unos minutos e intenta otra vez.",
  // Asking for a code: one text per limit (ADR-54).
  resendGap: "Acabamos de mandarte un código. Espera un minuto para pedir otro.",
  phoneShort: "Pediste varios códigos seguidos. Espera 15 minutos e intenta otra vez.",
  phoneDay: "Ya pediste muchos códigos hoy. Intenta mañana o toca Ayuda.",
  ipHour: "Muchos intentos desde esta conexión. Espera una hora o toca Ayuda.",
  service: "No pudimos mandar el mensaje. Intenta otra vez en un momento.",
} as const;

export const RESEND_SECONDS = 60;
export const CODE_LENGTH = 6;

/**
 * The 10 digits of a Mexican cell number, or null. Spaces, dashes, dots and
 * parentheses are ignored; a leading +52 or 52 is accepted (same rule as the
 * server's `normalize_mx_phone`).
 */
export function phoneDigits(raw: string): string | null {
  let text = raw.replace(/[\s\-.()]/g, "");
  if (text.startsWith("+52")) text = text.slice(3);
  else if (text.startsWith("52") && text.length === 12) text = text.slice(2);
  return /^[0-9]{10}$/.test(text) ? text : null;
}

/** Only digits, at most six: what the code box keeps of what is typed or pasted. */
export function codeDigits(raw: string): string {
  return raw.replace(/\D/g, "").slice(0, CODE_LENGTH);
}

/** Whole seconds left before another code can be asked for (0: now). */
export function resendWait(sentAtMs: number, nowMs: number): number {
  return Math.max(0, Math.ceil((sentAtMs + RESEND_SECONDS * 1000 - nowMs) / 1000));
}

export function resendCountdown(seconds: number): string {
  return `Puedes pedir otro en ${seconds} s`;
}

export function codeSentText(digits: string): string {
  return `Escribe el código que te llegó por mensaje al número que termina en ${digits.slice(-4)}.`;
}

/** First time on /entrar: the same number creates the stall (SPEC 10). */
export const FIRST_TIME_LINE = "¿Es tu primera vez? Con tu número creas tu puesto.";

/** Where to go after logging in: "Crea tu puesto", straight to the only stall, or a list to pick from. */
export type AfterLogin = { kind: "open"; path: string } | { kind: "pick"; stalls: OwnedStall[] } | { kind: "create" };

export function afterLogin(stalls: OwnedStall[]): AfterLogin {
  if (stalls.length === 1) return { kind: "open", path: ownerPagePath(stalls[0].public_id) };
  if (stalls.length > 1) return { kind: "pick", stalls };
  return { kind: "create" };
}

export function ownerPagePath(publicId: string): string {
  return `/mi-puesto/${encodeURIComponent(publicId)}`;
}

/** SPEC 12 Part C: an owner may have this many stalls (the server's limit too). */
export const STALLS_MAX = 3;
export const ADD_STALL_TEXT = "Agregar otro puesto";
/** "Agregar otro puesto" opens "Crea tu puesto" on /entrar. */
export const ADD_STALL_HASH = "#nuevo";
export const ADD_STALL_PATH = `/entrar${ADD_STALL_HASH}`;

/** Show "Agregar otro puesto" only below the limit (and only once the count is known). */
export function canAddStall(count: number | null): boolean {
  return count !== null && count < STALLS_MAX;
}

/** After login, or on opening /entrar logged in: "Agregar otro puesto" goes to "Crea tu puesto". */
export function entrarNext(stalls: OwnedStall[], hash: string): AfterLogin {
  if (hash === ADD_STALL_HASH && canAddStall(stalls.length)) return { kind: "create" };
  return afterLogin(stalls);
}
