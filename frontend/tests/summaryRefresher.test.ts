import { describe, expect, it } from "vitest";
import type { Period, Summary } from "../src/lib/summary";
import { SummaryRefresher, type SummaryState } from "../src/lib/summaryRefresher";

const numbers = (period: Period, amount: number) => ({ period, amount_centavos: amount }) as unknown as Summary;

/** A fake API whose answers the test releases one by one. */
function fakeApi() {
  const calls: Array<{ period: Period; resolve: (s: Summary) => void; reject: (e: Error) => void }> = [];
  const fetch = (period: Period) => new Promise<Summary>((resolve, reject) => calls.push({ period, resolve, reject }));
  return { calls, fetch };
}

function setup(period: Period = "today") {
  const api = fakeApi();
  const states: SummaryState[] = [];
  const refresher = new SummaryRefresher(period, api.fetch, (s) => states.push(s));
  return { api, states, refresher };
}

describe("summary refresher", () => {
  it("loads, then replaces the numbers in place on every refresh", async () => {
    const { api, states, refresher } = setup();
    const first = refresher.show("today");
    expect(refresher.current.status).toBe("loading");
    api.calls[0].resolve(numbers("today", 100));
    await first;
    expect(refresher.current).toMatchObject({ status: "ready", offline: false, data: { amount_centavos: 100 } });

    const again = refresher.refresh();
    // No loading flash while refreshing: the old numbers stay on screen.
    expect(states.at(-1)).toMatchObject({ status: "ready", data: { amount_centavos: 100 } });
    api.calls[1].resolve(numbers("today", 250));
    await again;
    expect(refresher.current).toMatchObject({ status: "ready", data: { amount_centavos: 250 } });
    expect(states.map((s) => s.status)).not.toContain("error");
    expect(states.filter((s) => s.status === "loading")).toHaveLength(1);
  });

  it("a failed refresh keeps the last numbers and marks them offline until the next success", async () => {
    const { api, refresher } = setup();
    const load = refresher.show("today");
    api.calls[0].resolve(numbers("today", 100));
    await load;

    const failed = refresher.refresh();
    api.calls[1].reject(new Error("network"));
    await failed;
    expect(refresher.current).toMatchObject({ status: "ready", offline: true, data: { amount_centavos: 100 } });

    const failedAgain = refresher.refresh();
    api.calls[2].reject(new Error("network"));
    await failedAgain;
    expect(refresher.current).toMatchObject({ status: "ready", offline: true, data: { amount_centavos: 100 } });

    const back = refresher.refresh();
    api.calls[3].resolve(numbers("today", 300));
    await back;
    expect(refresher.current).toMatchObject({ status: "ready", offline: false, data: { amount_centavos: 300 } });
  });

  it("a first load that fails is an error with retry, which loads again", async () => {
    const { api, refresher } = setup();
    const load = refresher.show("week");
    api.calls[0].reject(new Error("network"));
    await load;
    expect(refresher.current).toMatchObject({ status: "error", data: null });

    const retry = refresher.refresh();
    expect(refresher.current.status).toBe("loading");
    api.calls[1].resolve(numbers("week", 5));
    await retry;
    expect(refresher.current).toMatchObject({ status: "ready", period: "week", data: { amount_centavos: 5 } });
  });

  it("switching period shows that period's last numbers at once, and a late answer for the old period is ignored", async () => {
    const { api, refresher } = setup();
    const today = refresher.show("today");
    api.calls[0].resolve(numbers("today", 100));
    await today;

    const week = refresher.show("week");
    expect(refresher.current).toMatchObject({ period: "week", status: "loading", data: null });
    api.calls[1].resolve(numbers("week", 700));
    await week;

    const slowToday = refresher.show("today");
    expect(refresher.current).toMatchObject({ period: "today", status: "ready", data: { amount_centavos: 100 } });
    const year = refresher.show("year");
    api.calls[2].resolve(numbers("today", 999)); // late answer for a period no longer shown
    await slowToday;
    expect(refresher.current).toMatchObject({ period: "year", status: "loading", data: null });
    api.calls[3].resolve(numbers("year", 9));
    await year;
    expect(refresher.current).toMatchObject({ period: "year", data: { amount_centavos: 9 } });
  });
});
