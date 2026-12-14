import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { StallShortcuts, cajaOnePath } from "../src/components/StallShortcuts";
import type { Device } from "../src/lib/api";

const device = (number: number, active: boolean): Device => ({
  number,
  active,
  connected: false,
  last_seen_at: null,
  caja_path: `/caja/token-${number}`,
});
const render = (canCharge: boolean, devices: Device[]) =>
  renderToStaticMarkup(
    <StallShortcuts canCharge={canCharge} cartelPath="/cartel/pub1" cajaPath={cajaOnePath(devices)} />,
  );

describe("owner page: Ver mi cartel / Abrir mi Caja", () => {
  it("shows both buttons when the stall can charge", () => {
    const html = render(true, [device(1, true), device(2, true)]);
    expect(html).toContain('href="/cartel/pub1"');
    expect(html).toContain(">Ver mi cartel</a>");
    expect(html).toContain('href="/caja/token-1"');
    expect(html).toContain(">Abrir mi Caja</a>");
  });

  it("shows nothing while the stall cannot charge", () => {
    expect(render(false, [device(1, true)])).toBe("");
  });

  it("hides Abrir mi Caja when Caja 1 is switched off or deleted", () => {
    for (const devices of [[device(1, false), device(2, true)], [device(2, true)], []]) {
      const html = render(true, devices);
      expect(html).toContain("Ver mi cartel");
      expect(html).not.toContain("Abrir mi Caja");
      expect(html).not.toContain("/caja/");
    }
  });
});
