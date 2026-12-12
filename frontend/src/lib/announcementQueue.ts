import { chimeFor, paymentText, type ChimeKind, type PilonInfo } from "./pilon";

export { paymentText };

/**
 * What an announcement says, for a speaker that has its own recorded voice
 * (SPEC 05, the Chalán): the payment's facts, or the id of a fixed clip.
 */
export type VoiceRequest =
  | { kind: "payment"; amountCentavos: number; bankName: string | null; pilon?: PilonInfo }
  | { kind: "clip"; clip: string };

export interface Announcement {
  /** Payment id for payment announcements; undefined for status messages. */
  paymentId?: number;
  /** What the phone's voice says. */
  text: string;
  /** Chime played first (payments only): a longer one for a pilón. */
  chime: ChimeKind | null;
  voice: VoiceRequest | null;
}

export interface Speaker {
  chime(kind: ChimeKind): Promise<void>;
  speak(text: string, voice?: VoiceRequest | null): Promise<void>;
  /** Called when an announcement is queued, so its audio can load while earlier ones play. */
  prepare?(voice: VoiceRequest): void;
}

function paymentAnnouncement(
  paymentId: number,
  amountCentavos: number,
  bankName: string | null,
  pilon?: PilonInfo,
): Announcement {
  return {
    paymentId,
    text: paymentText(amountCentavos, bankName, pilon),
    chime: chimeFor(pilon),
    voice: { kind: "payment", amountCentavos, bankName, pilon },
  };
}

/**
 * FIFO of spoken announcements: one at a time, in arrival order, never merged,
 * never dropped. A payment id is announced at most once per page load, except
 * through `repeat` (the "Repetir último" button).
 */
export class AnnouncementQueue {
  private readonly items: Announcement[] = [];
  private readonly seen = new Set<number>();
  private running = false;
  private idleWaiters: Array<() => void> = [];

  constructor(private readonly speaker: Speaker) {}

  /** Ids that must never be announced (e.g. already listed when the page loaded). */
  markSeen(paymentId: number): void {
    this.seen.add(paymentId);
  }

  hasSeen(paymentId: number): boolean {
    return this.seen.has(paymentId);
  }

  /** Queue a payment announcement. Returns false if this id was already announced/seen. */
  enqueuePayment(paymentId: number, amountCentavos: number, bankName: string | null, pilon?: PilonInfo): boolean {
    if (this.seen.has(paymentId)) return false;
    this.seen.add(paymentId);
    this.push(paymentAnnouncement(paymentId, amountCentavos, bankName, pilon));
    return true;
  }

  /** Re-queue a payment's full announcement on request, bypassing the at-most-once rule. */
  repeat(paymentId: number, amountCentavos: number, bankName: string | null, pilon?: PilonInfo): void {
    this.seen.add(paymentId);
    this.push(paymentAnnouncement(paymentId, amountCentavos, bankName, pilon));
  }

  /**
   * Status messages ("Sin conexión", "Conexión recuperada"), queued in order
   * with payments. `clip` is what the recorded voice says instead of `text`.
   */
  enqueueMessage(text: string, clip?: string): void {
    this.push({ text, chime: null, voice: clip ? { kind: "clip", clip } : null });
  }

  /** Drop everything not yet started (the device lost access: nothing more is said). */
  clear(): void {
    this.items.length = 0;
  }

  get pending(): number {
    return this.items.length + (this.running ? 1 : 0);
  }

  /** Resolves when everything queued so far has been spoken. */
  whenIdle(): Promise<void> {
    if (!this.running && this.items.length === 0) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  private push(item: Announcement): void {
    if (item.voice) {
      try {
        this.speaker.prepare?.(item.voice);
      } catch {
        // Preparing is an optimization: speak() still works without it.
      }
    }
    this.items.push(item);
    void this.drain();
  }

  private async drain(): Promise<void> {
    if (this.running) return;
    this.running = true;
    try {
      while (this.items.length > 0) {
        const item = this.items.shift()!;
        try {
          if (item.chime) await this.speaker.chime(item.chime);
          await this.speaker.speak(item.text, item.voice);
        } catch {
          // A failed utterance must not block the ones behind it.
        }
      }
    } finally {
      this.running = false;
      const waiters = this.idleWaiters;
      this.idleWaiters = [];
      waiters.forEach((resolve) => resolve());
    }
  }
}
