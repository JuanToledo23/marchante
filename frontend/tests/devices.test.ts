import { describe, expect, it } from "vitest";
import type { Device, DeviceList } from "../src/lib/api";
import {
  DevicesModel,
  cajaShareText,
  clockText,
  deleteQuestion,
  deviceStatusText,
  limitText,
  type DevicesApi,
  type DevicesState,
} from "../src/lib/devices";

// 2026-12-11 15:40 in Mexico City (UTC-6) is 21:40 UTC.
const NOW = new Date("2026-12-11T21:40:00Z");

const device = (number: number, patch: Partial<Device> = {}): Device => ({
  number,
  active: true,
  connected: false,
  last_seen_at: null,
  caja_path: `/caja/token-${number}`,
  ...patch,
});

describe("Celulares status line, in Mexico City time", () => {
  it("says 'Conectado ahora' while its stream is open", () => {
    expect(deviceStatusText({ connected: true, last_seen_at: "2026-12-01T00:00:00Z" }, NOW)).toBe("Conectado ahora");
  });

  it("says when it was last seen: today with the time, yesterday, or the date", () => {
    expect(deviceStatusText({ connected: false, last_seen_at: "2026-12-11T21:40:00Z" }, NOW)).toBe(
      "Última vez: hoy 3:40 p. m.",
    );
    expect(deviceStatusText({ connected: false, last_seen_at: "2026-12-11T06:05:00Z" }, NOW)).toBe(
      "Última vez: hoy 12:05 a. m.",
    );
    // 05:59 UTC on the 11th is still the 10th in Mexico City: yesterday.
    expect(deviceStatusText({ connected: false, last_seen_at: "2026-12-11T05:59:00Z" }, NOW)).toBe("Última vez: ayer");
    expect(deviceStatusText({ connected: false, last_seen_at: "2026-12-09T18:00:00Z" }, NOW)).toBe(
      "Última vez: 9 de diciembre",
    );
    expect(deviceStatusText({ connected: false, last_seen_at: "2025-12-09T18:00:00Z" }, NOW)).toBe(
      "Última vez: 9 de diciembre de 2025",
    );
  });

  it("says 'Nunca se conectó' when it never connected", () => {
    expect(deviceStatusText({ connected: false, last_seen_at: null }, NOW)).toBe("Nunca se conectó");
  });

  it("writes the time the way it is said in Mexico", () => {
    expect(clockText(0, 0)).toBe("12:00 a. m.");
    expect(clockText(12, 30)).toBe("12:30 p. m.");
    expect(clockText(23, 9)).toBe("11:09 p. m.");
  });
});

describe("Celulares copy", () => {
  it("is the exact text of the spec", () => {
    expect(limitText(5)).toBe("Máximo 5 celulares. Borra uno para agregar otro.");
    expect(deleteQuestion(2)).toBe("¿Borrar Caja 2? Ese celular ya no podrá entrar.");
    expect(cajaShareText("Pollería Doña Mari", "https://marchante.fly.dev/caja/abc")).toBe(
      "Abre tu Caja de Pollería Doña Mari: https://marchante.fly.dev/caja/abc",
    );
  });
});

/** A fake API whose answers the test releases. */
function fakeApi(initial: Device[]) {
  const pending: Array<{ kind: string; resolve: (v: unknown) => void; reject: (e: Error) => void }> = [];
  const wait = <T>(kind: string) =>
    new Promise<T>((resolve, reject) => pending.push({ kind, resolve: resolve as (v: unknown) => void, reject }));
  const api: DevicesApi = {
    list: () => wait<DeviceList>("list"),
    add: () => wait<Device>("add"),
    setActive: () => wait<Device>("switch"),
    remove: () => wait<unknown>("remove"),
  };
  const list = (devices = initial): DeviceList => ({ devices, max: 5, server_now: NOW.toISOString() });
  return { api, pending, list, tick: () => new Promise((r) => setTimeout(r, 0)) };
}

async function loaded(devices: Device[]) {
  const fake = fakeApi(devices);
  const states: DevicesState[] = [];
  const model = new DevicesModel(fake.api, (s) => states.push(s));
  const refreshing = model.refresh();
  fake.pending.shift()!.resolve(fake.list());
  await refreshing;
  return { ...fake, model, states };
}

describe("Celulares list state", () => {
  it("loads the list", async () => {
    const { model } = await loaded([device(1), device(2)]);
    expect(model.current.status).toBe("ready");
    expect(model.current.devices?.map((d) => d.number)).toEqual([1, 2]);
    expect(model.atLimit).toBe(false);
  });

  it("flips the switch at once and keeps it when the server agrees", async () => {
    const { model, pending } = await loaded([device(1)]);
    const toggling = model.toggle(1);
    expect(model.current.devices?.[0].active).toBe(false);
    pending.shift()!.resolve(device(1, { active: false }));
    await toggling;
    expect(model.current.devices?.[0].active).toBe(false);
    expect(model.current.failed).toBe(false);
  });

  it("puts a failed switch back where it was and says it could not", async () => {
    const { model, pending } = await loaded([device(1, { active: false })]);
    const toggling = model.toggle(1);
    expect(model.current.devices?.[0].active).toBe(true);
    pending.shift()!.reject(new Error("offline"));
    await toggling;
    expect(model.current.devices?.[0].active).toBe(false);
    expect(model.current.failed).toBe(true);
  });

  it("a refresh answered while a switch is on its way keeps the owner's choice", async () => {
    const { model, pending, list } = await loaded([device(1)]);
    const toggling = model.toggle(1);
    const refreshing = model.refresh();
    const [sw, ls] = [pending.shift()!, pending.shift()!];
    ls.resolve(list([device(1, { active: true })]));
    await refreshing;
    expect(model.current.devices?.[0].active).toBe(false);
    sw.resolve(device(1, { active: false }));
    await toggling;
    expect(model.current.devices?.[0].active).toBe(false);
  });

  it("adds a device and returns it for its QR; the limit is reached at 5", async () => {
    const { model, pending } = await loaded([1, 2, 3, 4].map((n) => device(n)));
    const adding = model.add();
    pending.shift()!.resolve(device(7));
    expect((await adding)?.number).toBe(7);
    expect(model.current.devices?.map((d) => d.number)).toEqual([1, 2, 3, 4, 7]);
    expect(model.atLimit).toBe(true);
  });

  it("a refused add says it could not and reloads the list", async () => {
    const { model, pending } = await loaded([device(1)]);
    const adding = model.add();
    pending.shift()!.reject(new Error("409"));
    expect(await adding).toBeNull();
    expect(model.current.failed).toBe(true);
    expect(pending.map((p) => p.kind)).toEqual(["list"]);
  });

  it("removes a deleted device from the list", async () => {
    const { model, pending } = await loaded([device(1), device(2)]);
    const removing = model.remove(1);
    pending.shift()!.resolve({ deleted: 1 });
    expect(await removing).toBe(true);
    expect(model.current.devices?.map((d) => d.number)).toEqual([2]);
  });

  it("keeps the last list and marks it offline when a refresh fails", async () => {
    const { model, pending } = await loaded([device(1)]);
    const refreshing = model.refresh();
    pending.shift()!.reject(new Error("offline"));
    await refreshing;
    expect(model.current.devices?.length).toBe(1);
    expect(model.current.offline).toBe(true);
  });
});
