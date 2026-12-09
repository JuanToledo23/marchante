import { amountToSpanish } from "./amountToSpanish";

export interface Announcement {
  /** Payment id for payment announcements; undefined for status messages. */
  paymentId?: number;
  text: string;
  /** Play the chime first (payments only). */
  chime: boolean;
}

export interface Speaker {
  chime(): Promise<void>;
  speak(text: string): Promise<void>;
}

export function paymentText(amountCentavos: number, bankName: string | null): string {
  const base = `Recibiste ${amountToSpanish(amountCentavos)}`;
  return bankName ? `${base}, de ${bankName}` : base;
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
  enqueuePayment(paymentId: number, amountCentavos: number, bankName: string | null): boolean {
    if (this.seen.has(paymentId)) return false;
    this.seen.add(paymentId);
    this.push({ paymentId, text: paymentText(amountCentavos, bankName), chime: true });
    return true;
  }

  /** Re-queue a payment's announcement on request, bypassing the at-most-once rule. */
  repeat(paymentId: number, amountCentavos: number, bankName: string | null): void {
    this.seen.add(paymentId);
    this.push({ paymentId, text: paymentText(amountCentavos, bankName), chime: true });
  }

  /** Status messages ("Sin conexión", "Conexión recuperada"), queued in order with payments. */
  enqueueMessage(text: string): void {
    this.push({ text, chime: false });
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
          if (item.chime) await this.speaker.chime();
          await this.speaker.speak(item.text);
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
