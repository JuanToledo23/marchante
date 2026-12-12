/**
 * The owner's "Celulares" (SPEC 06 section 2.3): every word of the section, and
 * the list's state with its optimistic on/off switch. Pure: the API calls and
 * the listener are injected.
 */

import type { Device, DeviceList } from "./api";

export const EMPTY_TEXT = "No hay celulares. Agrega uno para cobrar.";
export const FAILED_TEXT = "No se pudo. Intenta de nuevo.";
export const QR_HINT = "Escanéalo con el celular del trabajador.";

export const deviceName = (number: number) => `Caja ${number}`;

export function limitText(max: number): string {
  return `Máximo ${max} celulares. Borra uno para agregar otro.`;
}

export function deleteQuestion(number: number): string {
  return `¿Borrar ${deviceName(number)}? Ese celular ya no podrá entrar.`;
}

/** What "Mandar por WhatsApp" sends. Unlike the sales report, it carries a link on purpose. */
export function cajaShareText(stallName: string, link: string): string {
  return `Abre tu Caja de ${stallName}: ${link}`;
}

// --- "Conectado ahora" / "Última vez: …" ------------------------------------------

const TIME_ZONE = "America/Mexico_City";
const MONTHS = [
  "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

const partsFormat = new Intl.DateTimeFormat("en-US", {
  timeZone: TIME_ZONE,
  year: "numeric",
  month: "numeric",
  day: "numeric",
  hour: "numeric",
  minute: "numeric",
  hourCycle: "h23",
});

interface LocalParts {
  year: number;
  month: number;
  day: number;
  hour: number;
  minute: number;
}

/** Wall-clock date and time in Mexico City. */
export function mexicoCity(date: Date): LocalParts {
  const parts: Record<string, number> = {};
  for (const p of partsFormat.formatToParts(date)) {
    if (p.type !== "literal") parts[p.type] = Number(p.value);
  }
  return { year: parts.year, month: parts.month, day: parts.day, hour: parts.hour % 24, minute: parts.minute };
}

/** "3:40 p. m.", "12:05 a. m.": the way it is said in Mexico, the same on every phone. */
export function clockText(hour: number, minute: number): string {
  const h12 = hour % 12 === 0 ? 12 : hour % 12;
  return `${h12}:${String(minute).padStart(2, "0")} ${hour < 12 ? "a. m." : "p. m."}`;
}

function dayNumber(p: LocalParts): number {
  return Date.UTC(p.year, p.month - 1, p.day) / 86_400_000;
}

/**
 * The status line under "Caja N", in Mexico City time: "Conectado ahora" while
 * its stream is open; otherwise when it was last connected; "Nunca se conectó".
 */
export function deviceStatusText(device: Pick<Device, "connected" | "last_seen_at">, now: Date): string {
  if (device.connected) return "Conectado ahora";
  if (!device.last_seen_at) return "Nunca se conectó";
  const seen = new Date(device.last_seen_at);
  if (Number.isNaN(seen.getTime())) return "Nunca se conectó";
  const at = mexicoCity(seen);
  const today = mexicoCity(now);
  const daysAgo = dayNumber(today) - dayNumber(at);
  if (daysAgo <= 0) return `Última vez: hoy ${clockText(at.hour, at.minute)}`;
  if (daysAgo === 1) return "Última vez: ayer";
  const date = `${at.day} de ${MONTHS[at.month - 1]}`;
  return `Última vez: ${at.year === today.year ? date : `${date} de ${at.year}`}`;
}

// --- The list's state -----------------------------------------------------------

export interface DevicesState {
  /** Null until the first answer arrives. */
  devices: Device[] | null;
  max: number;
  /** The server clock of the last answer, for "hoy" and "ayer". */
  serverNow: string | null;
  status: "loading" | "ready" | "error";
  /** The last refresh failed; `devices` is from an earlier one. */
  offline: boolean;
  /** A switch, add or delete that just failed: "No se pudo. Intenta de nuevo." */
  failed: boolean;
}

export interface DevicesApi {
  list(): Promise<DeviceList>;
  add(): Promise<Device>;
  setActive(number: number, active: boolean): Promise<Device>;
  remove(number: number): Promise<unknown>;
}

export const DEFAULT_MAX = 5;

export class DevicesModel {
  private state: DevicesState = {
    devices: null,
    max: DEFAULT_MAX,
    serverNow: null,
    status: "loading",
    offline: false,
    failed: false,
  };
  /** Switches sent and not answered yet: number -> the position shown. */
  private readonly switching = new Map<number, boolean>();
  private request = 0;

  constructor(
    private readonly api: DevicesApi,
    private readonly listener: (state: DevicesState) => void,
  ) {}

  get current(): DevicesState {
    return this.state;
  }

  get atLimit(): boolean {
    return (this.state.devices?.length ?? 0) >= this.state.max;
  }

  async refresh(): Promise<void> {
    const id = ++this.request;
    if (!this.state.devices && this.state.status === "error") this.set({ status: "loading" });
    try {
      const list = await this.api.list();
      if (id !== this.request) return;
      // A switch still on its way keeps the position the owner chose.
      const devices = list.devices.map((d) =>
        this.switching.has(d.number) ? { ...d, active: this.switching.get(d.number)! } : d,
      );
      this.set({ devices, max: list.max, serverNow: list.server_now, status: "ready", offline: false });
    } catch {
      if (id !== this.request) return;
      this.set(this.state.devices ? { offline: true } : { status: "error", offline: true });
    }
  }

  /**
   * Flip the switch at once; if the server says no, put it back where it was
   * and say "No se pudo. Intenta de nuevo.".
   */
  async toggle(number: number): Promise<void> {
    const device = this.state.devices?.find((d) => d.number === number);
    if (!device || this.switching.has(number)) return;
    const previous = device.active;
    const wanted = !previous;
    this.switching.set(number, wanted);
    this.request++; // an older list must not undo this
    this.replace(number, { active: wanted });
    this.set({ failed: false });
    try {
      const saved = await this.api.setActive(number, wanted);
      this.switching.delete(number);
      this.replace(number, saved);
    } catch {
      this.switching.delete(number);
      this.replace(number, { active: previous });
      this.set({ failed: true });
    }
  }

  /** Add a device; resolves with it (for its QR), or null when it could not be added. */
  async add(): Promise<Device | null> {
    this.set({ failed: false });
    try {
      const device = await this.api.add();
      this.request++;
      const devices = [...(this.state.devices ?? []).filter((d) => d.number !== device.number), device];
      this.set({ devices: devices.sort((a, b) => a.number - b.number) });
      return device;
    } catch {
      this.set({ failed: true });
      void this.refresh(); // the limit may have been reached from another phone
      return null;
    }
  }

  async remove(number: number): Promise<boolean> {
    this.set({ failed: false });
    try {
      await this.api.remove(number);
      this.request++;
      this.set({ devices: (this.state.devices ?? []).filter((d) => d.number !== number) });
      return true;
    } catch {
      this.set({ failed: true });
      return false;
    }
  }

  private replace(number: number, patch: Partial<Device>): void {
    if (!this.state.devices) return;
    this.set({ devices: this.state.devices.map((d) => (d.number === number ? { ...d, ...patch } : d)) });
  }

  private set(patch: Partial<DevicesState>): void {
    this.state = { ...this.state, ...patch };
    this.listener(this.state);
  }
}
