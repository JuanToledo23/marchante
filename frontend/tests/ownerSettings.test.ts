import { describe, expect, it } from "vitest";
import { OwnerSettingsSaver, type OwnerSettingsState } from "../src/lib/ownerSettings";
import type { PilonSettings } from "../src/lib/pilon";

const base: PilonSettings = { enabled: true, every: 5, say_progress: true, min_centavos: null };

/** A fake server whose answers the test releases one by one. */
function fakeServer() {
  const calls: Array<{ sent: PilonSettings; resolve: (v: PilonSettings) => void; reject: (e: Error) => void }> = [];
  const save = (sent: PilonSettings) =>
    new Promise<PilonSettings>((resolve, reject) => calls.push({ sent, resolve, reject }));
  const tick = () => new Promise((r) => setTimeout(r, 0));
  return { calls, save, tick };
}

function track() {
  const states: OwnerSettingsState[] = [];
  return { states, listener: (s: OwnerSettingsState) => states.push(s) };
}

describe("owner settings: optimistic change, save, rollback", () => {
  it("shows the change at once, then confirms it as saved", async () => {
    const server = fakeServer();
    const { states, listener } = track();
    const saver = new OwnerSettingsSaver(base, server.save, listener);
    saver.change({ ...base, every: 6 });
    expect(saver.current.shown.every).toBe(6);
    expect(saver.current.status).toBe("saving");
    expect(saver.current.saved.every).toBe(5);

    await server.tick();
    expect(server.calls.map((c) => c.sent.every)).toEqual([6]);
    server.calls[0].resolve({ ...base, every: 6 });
    await saver.whenIdle();
    expect(saver.current).toEqual({ saved: { ...base, every: 6 }, shown: { ...base, every: 6 }, status: "saved", failed: null, error: null });
    expect(states.at(-1)?.status).toBe("saved");
  });

  it("on failure returns to the last saved value and offers a retry", async () => {
    const server = fakeServer();
    const saver = new OwnerSettingsSaver(base, server.save);
    saver.change({ ...base, enabled: false });
    expect(saver.current.shown.enabled).toBe(false);
    await server.tick();
    server.calls[0].reject(new Error("offline"));
    await saver.whenIdle();
    expect(saver.current.shown).toEqual(base);
    expect(saver.current.status).toBe("error");
    expect(saver.current.failed).toEqual({ ...base, enabled: false });
    expect((saver.current.error as Error).message).toBe("offline"); // the page words it by cause

    saver.retry();
    expect(saver.current.shown.enabled).toBe(false);
    expect(saver.current.status).toBe("saving");
    await server.tick();
    server.calls[1].resolve({ ...base, enabled: false });
    await saver.whenIdle();
    expect(saver.current.status).toBe("saved");
    expect(saver.current.saved.enabled).toBe(false);
    expect(saver.current.failed).toBeNull();
    expect(saver.current.error).toBeNull();
  });

  it("sends one save at a time and the latest value wins", async () => {
    const server = fakeServer();
    const saver = new OwnerSettingsSaver(base, server.save);
    saver.change({ ...base, every: 6 });
    saver.change({ ...base, every: 7 });
    saver.change({ ...base, every: 8 });
    await server.tick();
    expect(server.calls).toHaveLength(1); // one in flight
    server.calls[0].resolve({ ...base, every: 6 });
    await server.tick();
    expect(saver.current.shown.every).toBe(8); // a confirmation of 6 does not undo 8
    expect(server.calls.map((c) => c.sent.every)).toEqual([6, 8]); // 7 was superseded
    server.calls[1].resolve({ ...base, every: 8 });
    await saver.whenIdle();
    expect(saver.current.saved.every).toBe(8);
    expect(saver.current.status).toBe("saved");
  });

  it("a failure with a newer change waiting rolls back to the last confirmed value", async () => {
    const server = fakeServer();
    const saver = new OwnerSettingsSaver(base, server.save);
    saver.change({ ...base, every: 6 });
    await server.tick();
    saver.change({ ...base, every: 7 });
    server.calls[0].reject(new Error("500"));
    await saver.whenIdle();
    expect(server.calls).toHaveLength(1);
    expect(saver.current.shown.every).toBe(5);
    expect(saver.current.failed?.every).toBe(7); // retry re-sends the latest intention
  });
});
