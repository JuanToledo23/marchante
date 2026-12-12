import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Device } from "../src/lib/api";
import type { DevicesState } from "../src/lib/devices";
import { NoAccessScreen } from "../src/pages/CajaPage";
import { CelularesView, ConfirmDelete, DeviceQrScreen } from "../src/pages/CelularesSection";

const noop = () => undefined;
const handlers = { onToggle: noop, onShowCode: noop, onDelete: noop, onAdd: noop, onRetry: noop };

const device = (number: number, patch: Partial<Device> = {}): Device => ({
  number,
  active: true,
  connected: false,
  last_seen_at: null,
  caja_path: `/caja/token-${number}`,
  ...patch,
});

const state = (devices: Device[] | null, patch: Partial<DevicesState> = {}): DevicesState => ({
  devices,
  max: 5,
  serverNow: "2026-12-11T21:40:00Z",
  status: devices ? "ready" : "loading",
  offline: false,
  failed: false,
  ...patch,
});

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("Celulares section", () => {
  it("lists each device with its name, status, switch and actions", () => {
    const html = renderToStaticMarkup(
      <CelularesView
        state={state([
          device(1, { connected: true }),
          device(2, { active: false, last_seen_at: "2026-12-11T21:40:00Z" }),
          device(4),
        ])}
        {...handlers}
      />,
    );
    const words = text(html);
    expect(words).toContain("Caja 1 Conectado ahora");
    expect(words).toContain("Caja 2 Última vez: hoy 3:40 p. m.");
    expect(words).toContain("Caja 4 Nunca se conectó");
    expect(html.match(/role="switch" aria-checked="true"/g)).toHaveLength(2);
    expect(html).toContain('role="switch" aria-checked="false"');
    expect(words).toContain("Prendido");
    expect(words).toContain("Apagado");
    expect(html.match(/>Ver código</g)).toHaveLength(3);
    expect(html.match(/>Borrar</g)).toHaveLength(3);
    expect(html).toMatch(/<button type="button" class="primary">Agregar celular<\/button>/);
    expect(words).not.toContain("Máximo 5 celulares");
  });

  it("says so when there are no devices", () => {
    const html = renderToStaticMarkup(<CelularesView state={state([])} {...handlers} />);
    expect(text(html)).toContain("No hay celulares. Agrega uno para cobrar.");
    expect(html).toContain(">Agregar celular<");
  });

  it("disables 'Agregar celular' at the limit and says why", () => {
    const html = renderToStaticMarkup(<CelularesView state={state([1, 2, 3, 4, 5].map((n) => device(n)))} {...handlers} />);
    expect(html).toMatch(/<button type="button" class="primary" disabled="" aria-describedby="device-limit">Agregar celular/);
    expect(text(html)).toContain("Máximo 5 celulares. Borra uno para agregar otro.");
  });

  it("shows 'No se pudo. Intenta de nuevo.' after a failed change", () => {
    const html = renderToStaticMarkup(<CelularesView state={state([device(1)], { failed: true })} {...handlers} />);
    expect(text(html)).toContain("No se pudo. Intenta de nuevo.");
  });

  it("the add screen shows the device's QR, the hint and both buttons", () => {
    const html = renderToStaticMarkup(
      <DeviceQrScreen number={3} link="https://marchante.fly.dev/caja/abc" stallName="Fonda Lupita" onDone={noop} />,
    );
    expect(text(html)).toContain("Caja 3 ");
    expect(html).toContain("<svg"); // drawn here, no third-party request
    expect(html).not.toMatch(/<img|https?:\/\/(?!marchante)/);
    expect(text(html)).toContain("Escanéalo con el celular del trabajador.");
    expect(html).toContain(">Mandar por WhatsApp<");
    expect(html).toContain('class="primary">Listo<');
  });

  it("asks before deleting", () => {
    const html = renderToStaticMarkup(<ConfirmDelete number={2} onDelete={noop} onCancel={noop} />);
    expect(text(html)).toContain("¿Borrar Caja 2? Ese celular ya no podrá entrar.");
    expect(html).toContain(">Borrar<");
    expect(html).toContain(">Cancelar<");
  });
});

describe("Caja without access", () => {
  it("shows one screen with the exact words and one button", () => {
    const html = renderToStaticMarkup(<NoAccessScreen onRetry={noop} />);
    expect(text(html)).toContain("Este celular ya no tiene acceso");
    expect(text(html)).toContain("Pídele al dueño que lo active.");
    expect(html.match(/<button/g)).toHaveLength(1);
    expect(html).toContain(">Intentar de nuevo<");
  });
});
