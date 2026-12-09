/** Browser audio: Web Audio chime + speechSynthesis voice (ADR-5). */

import type { Speaker } from "./announcementQueue";

let audioContext: AudioContext | null = null;

/** Must run inside a user gesture (the "Activar sonido" tap). */
export async function unlockAudio(): Promise<void> {
  const Ctor = window.AudioContext ?? (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) return;
  audioContext ??= new Ctor();
  if (audioContext.state === "suspended") await audioContext.resume();
}

/** Two short rising tones, generated (no audio asset). */
export async function playChime(): Promise<void> {
  const ctx = audioContext;
  if (!ctx) return;
  if (ctx.state === "suspended") await ctx.resume().catch(() => undefined);
  const start = ctx.currentTime + 0.02;
  const notes: Array<[number, number]> = [
    [880, 0],
    [1318.5, 0.16],
  ];
  for (const [freq, offset] of notes) {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    gain.gain.setValueAtTime(0.0001, start + offset);
    gain.gain.exponentialRampToValueAtTime(0.5, start + offset + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + offset + 0.25);
    osc.connect(gain).connect(ctx.destination);
    osc.start(start + offset);
    osc.stop(start + offset + 0.27);
  }
  await new Promise((resolve) => setTimeout(resolve, 480));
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

/** Load voices early; on some browsers the list is empty until `voiceschanged`. */
export function warmUpVoices(): void {
  if (!speechAvailable()) return;
  window.speechSynthesis.getVoices();
  window.speechSynthesis.addEventListener?.("voiceschanged", () => window.speechSynthesis.getVoices());
}

export const browserSpeaker: Speaker = { chime: playChime, speak };
