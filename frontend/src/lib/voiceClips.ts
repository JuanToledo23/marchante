/**
 * Which of the Chalán's clips say an announcement (SPEC 05 section 4).
 *
 * The same rules as `scripts/voice_catalog.py` (the catalog of ids and texts);
 * both sides are checked against `scripts/voice/composition_cases.json`. This
 * file never turns numbers into words: it only picks clip ids. `null` means
 * no clip fits and the phone's voice says the whole announcement.
 */

import { isCounted, type PilonInfo } from "./pilon";

export const MAX_PESOS_IN_CLIPS = 99_999;
const PILON_EVERY_MIN = 2;
const PILON_EVERY_MAX = 20;

/** The fixed phrases the Caja says on its own. The greeting takes the place of "Sonido activado". */
export const MESSAGE_CLIPS = {
  greeting: "saludo",
  lost: "sin-conexion",
  recovered: "conexion-recuperada",
  reward: "pilon",
} as const;

const pad = (n: number, width: number) => String(n).padStart(width, "0");

/** "Recibiste …" as 1 to 3 clips, or null (zero, negative, not finite, 100,000 pesos or more). */
export function amountClips(amountCentavos: number): string[] | null {
  if (typeof amountCentavos !== "number" || !Number.isFinite(amountCentavos) || amountCentavos <= 0) return null;
  // The same rounding as amountToSpanish (what the phone's voice would say).
  const total = Math.round(amountCentavos);
  const pesos = Math.floor(total / 100);
  const cents = total % 100;
  if (total <= 0 || pesos > MAX_PESOS_IN_CLIPS) return null;
  if (pesos === 0) return [`rec-c-${pad(cents, 2)}`];
  const ids: string[] = [];
  if (pesos <= 999) ids.push(`rec-p-${pad(pesos, 3)}`);
  else {
    const thousands = Math.floor(pesos / 1000);
    const rest = pesos % 1000;
    if (rest === 0) ids.push(`rec-mil-pesos-${pad(thousands, 2)}`);
    else ids.push(`rec-mil-${pad(thousands, 2)}`, `p-${pad(rest, 3)}`);
  }
  if (cents) ids.push(`con-c-${pad(cents, 2)}`);
  return ids;
}

/** The pilón sentence: [] when nothing is said (as pilonSentence), null when no clip fits. */
export function pilonClips(pilon: PilonInfo | undefined): string[] | null {
  if (!isCounted(pilon)) return [];
  if (pilon.reward) return [MESSAGE_CLIPS.reward];
  if (!pilon.sayProgress) return [];
  const { position, every } = pilon;
  if (every >= PILON_EVERY_MIN && every <= PILON_EVERY_MAX && position >= 1 && position < every) {
    return [`lleva-${position}-de-${every}`];
  }
  return null;
}

/**
 * A payment announcement, in the order the Caja says it today: amount, bank,
 * then progress or pilón. A payment without a bank name says no bank (as
 * today); a named bank without a clip cannot be said in clips, so the phone's
 * voice says everything rather than drop the bank.
 */
export function paymentClips(
  amountCentavos: number,
  bankName: string | null,
  pilon: PilonInfo | undefined,
  bankClip: (name: string) => string | null,
): string[] | null {
  const amount = amountClips(amountCentavos);
  const second = pilonClips(pilon);
  if (!amount || !second) return null;
  if (!bankName) return [...amount, ...second];
  const bank = bankClip(bankName);
  return bank ? [...amount, bank, ...second] : null;
}
