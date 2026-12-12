/**
 * The Caja's two notification sounds (ADR-25): one before a payment's voice,
 * another before a pilón's. Built by scripts/build_notification_sounds.py and
 * bundled by Vite with a content hash in the file name.
 *
 * "Activar sonido" loads and decodes both through the AudioContext it unlocked
 * (the voice clips' path), so they play instantly and offline afterwards. The
 * voice starts SOUND_TO_VOICE_GAP_MS after the sound really ends. A sound that
 * failed to load or decode, or cannot play, is replaced by the synthesized
 * bell of before: the Caja is never silent because of a sound file.
 */

import pagoUrl from "../sounds/pago.mp3";
import pilonUrl from "../sounds/pilon.mp3";
import type { ChimeKind } from "./pilon";
import { playChime } from "./speech";
import type { ClipOutput } from "./voiceBank";

export const SOUND_URLS: Record<ChimeKind, string> = { payment: pagoUrl, reward: pilonUrl };
/** Silence between the end of the sound and the start of the voice. */
export const SOUND_TO_VOICE_GAP_MS = 150;
/** How long a payment waits for a sound still decoding after the tap before ringing the bell instead. */
export const SOUND_READY_TIMEOUT_MS = 1000;

type Fetch = (url: string) => Promise<Response>;
type Fallback = (kind: ChimeKind) => Promise<void>;

export class NotificationSounds<B = AudioBuffer> {
  private readonly decoded = new Map<ChimeKind, Promise<B>>();

  constructor(
    private readonly output: ClipOutput<B>,
    private readonly fetchFn: Fetch = (url) => fetch(url),
    private readonly fallback: Fallback = playChime,
    private readonly urls: Record<ChimeKind, string> = SOUND_URLS,
    private readonly timeoutMs = SOUND_READY_TIMEOUT_MS,
  ) {}

  /** Call on "Activar sonido", after the audio is unlocked: decode both sounds. */
  load(): void {
    for (const kind of Object.keys(this.urls) as ChimeKind[]) void this.sound(kind).catch(() => undefined);
  }

  /**
   * The sound for this kind, then the gap; or the old bell when the sound is
   * not available. Resolves when the voice may start.
   */
  async chime(kind: ChimeKind): Promise<void> {
    const buffer = await this.ready(kind);
    if (buffer !== null) {
      try {
        await this.output.play([buffer], 0);
        await new Promise((resolve) => setTimeout(resolve, SOUND_TO_VOICE_GAP_MS));
        return;
      } catch {
        // Nothing was heard: ring the bell instead.
      }
    }
    await this.fallback(kind);
  }

  private async ready(kind: ChimeKind): Promise<B | null> {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const timeout = new Promise<null>((resolve) => {
      timer = setTimeout(() => resolve(null), this.timeoutMs);
    });
    try {
      return await Promise.race([this.sound(kind), timeout]);
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  }

  private sound(kind: ChimeKind): Promise<B> {
    const cached = this.decoded.get(kind);
    if (cached) return cached;
    const loading = this.fetchFn(this.urls[kind])
      .then((response) => {
        if (!response.ok) throw new Error(`sound ${kind}: HTTP ${response.status}`);
        return response.arrayBuffer();
      })
      .then((bytes) => this.output.decode(bytes));
    // A failure is not kept: the next payment rings the bell and tries again.
    loading.catch(() => {
      if (this.decoded.get(kind) === loading) this.decoded.delete(kind);
    });
    this.decoded.set(kind, loading);
    return loading;
  }
}
