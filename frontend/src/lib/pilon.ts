/** Pilón: the words the Caja says and the owner page shows (SPEC 02 sections 5.3 and 5.6). */

import { amountToSpanish } from "./amountToSpanish";
import { countToSpanishFeminine } from "./countToSpanish";
import type { PaymentEvent } from "./types";

/** What the Caja needs to know about a payment's place in the pilón cycle. */
export interface PilonInfo {
  /** 1..N, or null when the payment was not counted. */
  position: number | null;
  every: number | null;
  reward: boolean;
  /** The stall's "Decir cuántas lleva" setting. */
  sayProgress: boolean;
}

export type ChimeKind = "payment" | "reward";

export const REWARD_SENTENCE = "Le toca su pilón.";

export function pilonFromEvent(event: PaymentEvent): PilonInfo {
  return {
    position: event.pilon_position ?? null,
    every: event.pilon_every ?? null,
    reward: Boolean(event.pilon_reward),
    sayProgress: Boolean(event.say_progress),
  };
}

export function isCounted(pilon: PilonInfo | undefined): pilon is PilonInfo & { position: number; every: number } {
  return Boolean(pilon && pilon.position !== null && pilon.every !== null);
}

/** The second sentence of an announcement, or null when there is none. */
export function pilonSentence(pilon: PilonInfo | undefined): string | null {
  if (!isCounted(pilon)) return null;
  if (pilon.reward) return REWARD_SENTENCE;
  if (!pilon.sayProgress) return null;
  return `Lleva ${countToSpanishFeminine(pilon.position)} de ${countToSpanishFeminine(pilon.every)}.`;
}

/**
 * "Recibiste {amount}, de {bank}" plus the pilón sentence when there is one:
 * "Recibiste ciento ochenta y siete pesos, de BBVA. Lleva tres de cinco."
 * Without a second sentence the text is exactly stage 1's.
 */
export function paymentText(amountCentavos: number, bankName: string | null, pilon?: PilonInfo): string {
  const base = `Recibiste ${amountToSpanish(amountCentavos)}`;
  const first = bankName ? `${base}, de ${bankName}` : base;
  const second = pilonSentence(pilon);
  return second ? `${first}. ${second}` : first;
}

export function chimeFor(pilon: PilonInfo | undefined): ChimeKind {
  return isCounted(pilon) && pilon.reward ? "reward" : "payment";
}

// --- Owner settings --------------------------------------------------------------

export interface PilonSettings {
  enabled: boolean;
  every: number;
  say_progress: boolean;
  /** Null: every purchase counts. */
  min_centavos: number | null;
}

export const EVERY_MIN = 2;
export const EVERY_MAX = 20;
export const MIN_PESOS_MIN = 10;
export const MIN_PESOS_MAX = 1000;
export const MIN_PESOS_STEP = 10;
export const MIN_PESOS_START = 50;

const pesos = (centavos: number) => `${(centavos / 100).toLocaleString("es-MX")} pesos`;

/** The rule in plain words, always matching the current settings. */
export function ruleSentence(settings: PilonSettings): string {
  if (!settings.enabled) return "El pilón está apagado: la caja no cuenta compras.";
  const purchases =
    settings.min_centavos === null
      ? `Cada ${settings.every} compras`
      : `Cada ${settings.every} compras de ${pesos(settings.min_centavos)} o más`;
  return `${purchases}, tu cliente gana su pilón.`;
}

export const SAMPLE_AMOUNT_CENTAVOS = 18700;

export interface SampleAnnouncement {
  text: string;
  chime: ChimeKind;
}

/**
 * What the Caja would say for a 187-peso payment at position N-1 and then for
 * the reward, with these settings. When such a payment would not be counted
 * (pilón off, or below the minimum) the Caja says only the amount.
 */
export function sampleAnnouncements(settings: PilonSettings): SampleAnnouncement[] {
  const counted =
    settings.enabled && (settings.min_centavos === null || SAMPLE_AMOUNT_CENTAVOS >= settings.min_centavos);
  if (!counted) return [{ text: paymentText(SAMPLE_AMOUNT_CENTAVOS, null), chime: "payment" }];
  const at = (position: number): PilonInfo => ({
    position,
    every: settings.every,
    reward: position >= settings.every,
    sayProgress: settings.say_progress,
  });
  return [settings.every - 1, settings.every].map((position) => ({
    text: paymentText(SAMPLE_AMOUNT_CENTAVOS, null, at(position)),
    chime: chimeFor(at(position)),
  }));
}
