/**
 * The home page's example of use (the animated Caja card): the same payment,
 * the same sentence and the same clips the Caja would use. It is an example
 * only: nothing here reads or sends live data.
 */

import type { VoiceRequest } from "./announcementQueue";
import { paymentText, type PilonInfo } from "./pilon";
import { VoiceBank, webAudioOutput, type ClipOutput } from "./voiceBank";

export const EXAMPLE_AMOUNT_CENTAVOS = 18700;
export const EXAMPLE_BANK = "BBVA";
export const EXAMPLE_TIME = "13:42";
export const EXAMPLE_EVERY = 5;

export const EXAMPLE_PILON: PilonInfo = { position: 3, every: EXAMPLE_EVERY, reward: false, sayProgress: true };
export const EXAMPLE_REWARD: PilonInfo = { position: EXAMPLE_EVERY, every: EXAMPLE_EVERY, reward: true, sayProgress: true };

/** Exactly what the Caja says for the example card (same function as the Caja). */
export const EXAMPLE_ANNOUNCEMENT = paymentText(EXAMPLE_AMOUNT_CENTAVOS, EXAMPLE_BANK, EXAMPLE_PILON);
/** What it says when that payment earns the pilón (shown every few loops). */
export const EXAMPLE_REWARD_ANNOUNCEMENT = paymentText(EXAMPLE_AMOUNT_CENTAVOS, EXAMPLE_BANK, EXAMPLE_REWARD);

/** "Recibiste …, de BBVA. Lleva …" -> ["Recibiste …,", "de BBVA.", "Lleva …."]: the caption's phrases. */
export function phrases(sentence: string): string[] {
  return (sentence.match(/[^,.]+[,.]?/g) ?? []).map((p) => p.trim()).filter(Boolean);
}

// --- The story's beats ------------------------------------------------------------

export type Beat = "scan" | "pay" | "caja";
/** a. the customer scans the code; b. types the amount and approves; c. the Caja says it. About 10 s a loop. */
export const BEATS: { beat: Beat; ms: number }[] = [
  { beat: "scan", ms: 2800 },
  { beat: "pay", ms: 2800 },
  { beat: "caja", ms: 4400 },
];
/** Every third loop shows the pilón moment instead of "Lleva tres de cinco". */
export const PILON_EVERY_LOOPS = 3;

export const isPilonLoop = (loop: number) => loop % PILON_EVERY_LOOPS === PILON_EVERY_LOOPS - 1;

export interface StoryStep {
  /** Index into BEATS. */
  beat: number;
  loop: number;
}

/** The final, static state: the Caja card with the example payment (reduced motion, no script, paused). */
export const FINAL_STEP: StoryStep = { beat: BEATS.length - 1, loop: 0 };

export function nextStep({ beat, loop }: StoryStep): StoryStep {
  return beat + 1 < BEATS.length ? { beat: beat + 1, loop } : { beat: 0, loop: loop + 1 };
}

/** The Caja beat of the nearest loop that says "Lleva tres de cinco" (what "Escuchar el ejemplo" plays). */
export function listenStep({ loop }: StoryStep): StoryStep {
  return { beat: BEATS.length - 1, loop: isPilonLoop(loop) ? loop + 1 : loop };
}

// --- "Escuchar el ejemplo" ------------------------------------------------------

/** The example as the Caja's voice request: amount, bank, progress. */
export const EXAMPLE_VOICE: VoiceRequest = {
  kind: "payment",
  amountCentavos: EXAMPLE_AMOUNT_CENTAVOS,
  bankName: EXAMPLE_BANK,
  pilon: EXAMPLE_PILON,
};

/** Clips may take longer to arrive on a first visit than on a Caja that preloaded them. */
export const EXAMPLE_CLIP_TIMEOUT_MS = 10_000;

/**
 * Plays the example sentence with the Chalán's real clips, through the same
 * player as the Caja. `available()` says whether the button may be shown;
 * `play()` resolves false when the clips could not load or play (the button
 * then hides: there is no other voice for the example).
 */
export class ExampleVoice<B = AudioBuffer> {
  private readonly bank: VoiceBank<B>;

  constructor(output: ClipOutput<B>, fetchFn?: (url: string, init?: RequestInit) => Promise<Response>) {
    this.bank = new VoiceBank(output, fetchFn, EXAMPLE_CLIP_TIMEOUT_MS);
  }

  /** Loads the voice manifest; true only when every clip of the example is listed. */
  async available(): Promise<boolean> {
    return (await this.bank.load()) && this.bank.clipsFor(EXAMPLE_VOICE) !== null;
  }

  async play(): Promise<boolean> {
    if (!(await this.available())) return false;
    const ids = this.bank.clipsFor(EXAMPLE_VOICE);
    const clips = ids && (await this.bank.prepare(ids));
    if (!clips) return false;
    try {
      await this.bank.play(clips);
      return true;
    } catch {
      return false;
    }
  }
}

export function exampleVoice(): ExampleVoice<AudioBuffer> {
  return new ExampleVoice(webAudioOutput());
}
