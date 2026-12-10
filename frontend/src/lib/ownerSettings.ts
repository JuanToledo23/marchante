/**
 * Owner page settings: every change shows at once and is saved immediately
 * (no save button). Saves run one at a time, latest value wins; on failure the
 * controls return to the last saved value and "Reintentar" re-sends the change.
 * Pure: the save function and the listener are injected.
 */

import type { PilonSettings } from "./pilon";

export type SaveStatus = "idle" | "saving" | "saved" | "error";

export interface OwnerSettingsState {
  /** Last value the server confirmed. */
  saved: PilonSettings;
  /** What the controls show. */
  shown: PilonSettings;
  status: SaveStatus;
  /** The change that failed, re-sent by retry(). */
  failed: PilonSettings | null;
  /** Why the last save failed (what the save function threw). */
  error: unknown;
}

export function sameSettings(a: PilonSettings, b: PilonSettings): boolean {
  return (
    a.enabled === b.enabled &&
    a.every === b.every &&
    a.say_progress === b.say_progress &&
    a.min_centavos === b.min_centavos
  );
}

export class OwnerSettingsSaver {
  private state: OwnerSettingsState;
  private inFlight = false;
  /** Value waiting to be sent after the current save finishes. */
  private next: PilonSettings | null = null;
  private idleWaiters: Array<() => void> = [];

  constructor(
    initial: PilonSettings,
    private readonly save: (settings: PilonSettings) => Promise<PilonSettings>,
    private readonly listener: (state: OwnerSettingsState) => void = () => undefined,
  ) {
    this.state = { saved: initial, shown: initial, status: "idle", failed: null, error: null };
  }

  get current(): OwnerSettingsState {
    return this.state;
  }

  /** Optimistic: the controls show `settings` now; the save follows. */
  change(settings: PilonSettings): void {
    this.set({ shown: settings, status: "saving", failed: null, error: null });
    this.next = settings;
    void this.pump();
  }

  retry(): void {
    if (this.state.failed) this.change(this.state.failed);
  }

  /** Resolves when no save is running or waiting (for tests). */
  whenIdle(): Promise<void> {
    if (!this.inFlight && !this.next) return Promise.resolve();
    return new Promise((resolve) => this.idleWaiters.push(resolve));
  }

  private set(patch: Partial<OwnerSettingsState>): void {
    this.state = { ...this.state, ...patch };
    this.listener(this.state);
  }

  private async pump(): Promise<void> {
    if (this.inFlight) return;
    this.inFlight = true;
    try {
      while (this.next) {
        const sending = this.next;
        this.next = null;
        try {
          const confirmed = await this.save(sending);
          if (this.next) {
            this.set({ saved: confirmed });
          } else {
            this.set({ saved: confirmed, shown: confirmed, status: "saved" });
          }
        } catch (error) {
          // Back to the last confirmed value; offer to re-send the latest change.
          const failed = this.next ?? sending;
          this.next = null;
          this.set({ shown: this.state.saved, status: "error", failed, error });
        }
      }
    } finally {
      this.inFlight = false;
      const waiters = this.idleWaiters;
      this.idleWaiters = [];
      waiters.forEach((resolve) => resolve());
    }
  }
}
