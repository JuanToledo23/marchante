import { describe, expect, it } from "vitest";
import {
  STALE_AFTER_MS,
  TICK_MS,
  connectionReducer,
  initialConnection,
  type ConnectionEffect,
  type ConnectionInput,
  type ConnectionState,
} from "../src/lib/connection";

function run(inputs: ConnectionInput[], start: ConnectionState = initialConnection) {
  let state = start;
  const effects: ConnectionEffect[] = [];
  for (const input of inputs) {
    const out = connectionReducer(state, input);
    state = out.state;
    effects.push(...out.effects);
  }
  return { state, effects };
}

describe("connection state machine", () => {
  it("detects loss within 15 seconds, including the tick interval", () => {
    expect(STALE_AFTER_MS + TICK_MS).toBeLessThanOrEqual(15_000);
    expect(STALE_AFTER_MS).toBeGreaterThan(5_000); // heartbeat interval
  });

  it("connects without announcing anything", () => {
    const { state, effects } = run([
      { type: "connect", now: 0 },
      { type: "open", now: 100 },
    ]);
    expect(state.status).toBe("connected");
    expect(effects).toEqual([]);
  });

  it("stays connected while heartbeats arrive", () => {
    const inputs: ConnectionInput[] = [{ type: "connect", now: 0 }, { type: "open", now: 0 }];
    for (let t = 1000; t <= 60_000; t += 1000) {
      if (t % 5000 === 0) inputs.push({ type: "activity", now: t });
      inputs.push({ type: "tick", now: t });
    }
    const { state, effects } = run(inputs);
    expect(state.status).toBe("connected");
    expect(effects).toEqual([]);
  });

  it("goes 'Sin conexión' once when heartbeats stop, and keeps reconnecting", () => {
    const inputs: ConnectionInput[] = [{ type: "connect", now: 0 }, { type: "open", now: 0 }];
    let lostAt: number | null = null;
    let state: ConnectionState = initialConnection;
    const effects: ConnectionEffect[] = [];
    for (const i of inputs) ({ state } = { state: connectionReducer(state, i).state });
    for (let t = TICK_MS; t <= 60_000; t += TICK_MS) {
      const out = connectionReducer(state, { type: "tick", now: t });
      state = out.state;
      effects.push(...out.effects);
      if (lostAt === null && state.status === "disconnected") lostAt = t;
    }
    expect(lostAt).not.toBeNull();
    expect(lostAt!).toBeLessThanOrEqual(15_000);
    expect(effects.filter((e) => e === "announceLost")).toHaveLength(1);
    expect(effects.filter((e) => e === "reconnect").length).toBeGreaterThan(1);
  });

  it("an EventSource error disconnects immediately, announced once", () => {
    const { state, effects } = run([
      { type: "connect", now: 0 },
      { type: "open", now: 0 },
      { type: "error", now: 1000 },
      { type: "connect", now: 4000 },
      { type: "error", now: 4100 },
    ]);
    expect(state.status).toBe("disconnected");
    expect(effects).toEqual(["announceLost", "reconnect", "reconnect"]);
  });

  it("says 'Conexión recuperada' once on reconnect after a loss", () => {
    const { state, effects } = run([
      { type: "connect", now: 0 },
      { type: "open", now: 0 },
      { type: "error", now: 1000 },
      { type: "connect", now: 4000 },
      { type: "open", now: 4200 },
      { type: "activity", now: 4300 },
      { type: "activity", now: 9300 },
    ]);
    expect(state.status).toBe("connected");
    expect(effects).toEqual(["announceLost", "reconnect", "announceRecovered"]);
  });

  it("a connection that never opens counts as lost", () => {
    const { state, effects } = run([
      { type: "connect", now: 0 },
      { type: "tick", now: STALE_AFTER_MS },
    ]);
    expect(state.status).toBe("disconnected");
    expect(effects).toEqual(["announceLost", "reconnect"]);
  });

  it("ignores everything before activation", () => {
    const { state, effects } = run([
      { type: "tick", now: 100_000 },
      { type: "error", now: 100_001 },
      { type: "activity", now: 100_002 },
    ]);
    expect(state).toEqual(initialConnection);
    expect(effects).toEqual([]);
  });
});
