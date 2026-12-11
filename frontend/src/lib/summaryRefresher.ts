/**
 * Keeps the Ventas numbers fresh (SPEC 03 section 4.7). The page calls
 * `refresh()` every 30 seconds and when it becomes visible again. A refresh
 * replaces the numbers in place; a failed refresh keeps the last numbers and
 * marks them `offline` until the next success. Only a period with nothing to
 * show yet goes through "loading" and, on failure, "error" with "Reintentar".
 *
 * Pure: the fetch function and the listener are injected.
 */

import type { Period, Summary } from "./summary";

export const REFRESH_INTERVAL_MS = 30_000;

export interface SummaryState {
  period: Period;
  /** The last numbers received for this period, or null before the first. */
  data: Summary | null;
  status: "loading" | "ready" | "error";
  /** The last refresh failed; `data` is from an earlier one. */
  offline: boolean;
  error: unknown;
}

export class SummaryRefresher {
  private state: SummaryState;
  private readonly cache = new Map<Period, Summary>();
  private request = 0;

  constructor(
    period: Period,
    private readonly fetchSummary: (period: Period) => Promise<Summary>,
    private readonly listener: (state: SummaryState) => void,
  ) {
    this.state = { period, data: null, status: "loading", offline: false, error: null };
  }

  get current(): SummaryState {
    return this.state;
  }

  /** Switch period: show what is known about it at once, then refresh. */
  show(period: Period): Promise<void> {
    const data = this.cache.get(period) ?? null;
    this.set({ period, data, status: data ? "ready" : "loading", offline: false, error: null });
    return this.refresh();
  }

  /** Fetch the current period. Only the latest request may change the state. */
  async refresh(): Promise<void> {
    const id = ++this.request;
    const period = this.state.period;
    if (!this.state.data && this.state.status === "error") this.set({ ...this.state, status: "loading" });
    try {
      const data = await this.fetchSummary(period);
      if (id !== this.request) return;
      this.cache.set(period, data);
      this.set({ period, data, status: "ready", offline: false, error: null });
    } catch (error) {
      if (id !== this.request) return;
      if (this.state.data) this.set({ ...this.state, offline: true, error });
      else this.set({ ...this.state, status: "error", offline: true, error });
    }
  }

  private set(state: SummaryState): void {
    this.state = state;
    this.listener(state);
  }
}
