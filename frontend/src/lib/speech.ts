/** Browser audio: Web Audio chime + speechSynthesis voice (ADR-5). */

import type { Speaker } from "./announcementQueue";
import type { ChimeKind } from "./pilon";

let audioContext: AudioContext | null = null;

/** Must run inside a user gesture (the "Activar sonido" tap). */
export async function unlockAudio(): Promise<void> {
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return;
  audioContext ??= new Ctor();
  if (audioContext.state === "suspended") await audioContext.resume();
}

/** Silence the chime and the recorded voice now; the next unlockAudio() resumes. */
export function suspendAudio(): void {
  void audioContext?.suspend().catch(() => undefined);
}

/**
 * The context "Activar sonido" unlocked, or null before the tap. The Chalán's
 * clips play through it, the same path as the chime (SPEC 05 section 6.2).
 */
export function unlockedAudioContext(): AudioContext | null {
  return audioContext;
}

export interface ChimeNote {
  /** Hz. */
  frequency: number;
  /** Seconds after the chime starts. */
  offset: number;
  /** Seconds the note sounds. */
  length: number;
}

/**
 * A payment: two short rising tones. A pilón: three rising notes, longer and
 * louder, so it is recognizable in a noisy market without hearing the words.
 */
export const CHIMES: Record<ChimeKind, { notes: ChimeNote[]; gain: number }> = {
  payment: {
    gain: 0.5,
    notes: [
      { frequency: 880, offset: 0, length: 0.25 },
      { frequency: 1318.5, offset: 0.16, length: 0.25 },
    ],
  },
  reward: {
    gain: 0.7,
    notes: [
      { frequency: 783.99, offset: 0, length: 0.3 }, // G5
      { frequency: 1046.5, offset: 0.22, length: 0.3 }, // C6
      { frequency: 1567.98, offset: 0.44, length: 0.6 }, // G6, held
    ],
  },
};

/** Total duration of a chime in milliseconds (the queue waits for it). */
export function chimeDurationMs(kind: ChimeKind): number {
  const end = Math.max(...CHIMES[kind].notes.map((n) => n.offset + n.length));
  return Math.round((end + 0.07) * 1000);
}

/**
 * The original bell, synthesized with Web Audio (no audio asset). Since ADR-25
 * it rings only when a notification sound cannot play (notificationSounds.ts).
 */
export async function playChime(kind: ChimeKind = "payment"): Promise<void> {
  const ctx = audioContext;
  if (!ctx) return;
  if (ctx.state === "suspended") await ctx.resume().catch(() => undefined);
  const start = ctx.currentTime + 0.02;
  const { notes, gain: peak } = CHIMES[kind];
  for (const { frequency, offset, length } of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = frequency;
    gain.gain.setValueAtTime(0.0001, start + offset);
    gain.gain.exponentialRampToValueAtTime(peak, start + offset + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + length);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start + offset);
    osc.stop(start + offset + length + 0.02);
  }
  await new Promise((resolve) => setTimeout(resolve, chimeDurationMs(kind)));
}

/** First es-MX voice, then any es-* voice, else null (use the default with lang es-MX). */
export function pickSpanishVoice(voices: SpeechSynthesisVoice[]): SpeechSynthesisVoice | null {
  const norm = (lang: string) => lang.replace("_", "-").toLowerCase();
  return (
    voices.find((v) => norm(v.lang) === "es-mx") ??
    voices.find((v) => norm(v.lang).startsWith("es")) ??
    null
  );
}

function makeUtterance(text: string): SpeechSynthesisUtterance {
  const utterance = new SpeechSynthesisUtterance(text);
  const voice = pickSpanishVoice(window.speechSynthesis.getVoices());
  if (voice) {
    utterance.voice = voice;
    utterance.lang = voice.lang;
  } else {
    utterance.lang = "es-MX";
  }
  utterance.rate = 0.95;
  utterance.volume = 1;
  return utterance;
}

export function speechAvailable(): boolean {
  return typeof window !== "undefined" && "speechSynthesis" in window;
}

/**
 * Inside a tap handler, before an announcement that starts after an await:
 * iOS Safari only allows speech that a user gesture started, and a silent
 * utterance from the tap is enough to unlock it.
 */
export function primeSpeech(): void {
  if (!speechAvailable()) return;
  const utterance = new SpeechSynthesisUtterance(" ");
  utterance.volume = 0;
  window.speechSynthesis.speak(utterance);
}

/** Synchronous speak, for use directly inside a tap handler (unlocks speech on iOS Safari). */
export function speakNow(text: string): void {
  if (!speechAvailable()) return;
  window.speechSynthesis.speak(makeUtterance(text));
}

/** Speak and resolve when finished (with a safety timeout: some browsers never fire `end`). */
export function speak(text: string): Promise<void> {
  if (!speechAvailable()) return Promise.resolve();
  return new Promise((resolve) => {
    const utterance = makeUtterance(text);
    const timeout = window.setTimeout(done, Math.max(5000, text.length * 150));
    function done() {
      window.clearTimeout(timeout);
      resolve();
    }
    utterance.onend = done;
    utterance.onerror = done;
    // Chrome can get stuck "paused" after the tab was in the background.
    if (window.speechSynthesis.paused) window.speechSynthesis.resume();
    window.speechSynthesis.speak(utterance);
  });
}

/** Stop whatever is being said now and drop what is queued in the browser. */
export function stopSpeech(): void {
  if (!speechAvailable()) return;
  window.speechSynthesis.cancel();
}

/** Load voices early; on some browsers the list is empty until `voiceschanged`. */
export function warmUpVoices(): void {
  if (!speechAvailable()) return;
  window.speechSynthesis.getVoices();
  window.speechSynthesis.addEventListener?.("voiceschanged", () => window.speechSynthesis.getVoices());
}

export const browserSpeaker: Speaker = { chime: playChime, speak };
