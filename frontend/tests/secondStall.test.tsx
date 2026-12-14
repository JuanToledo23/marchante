import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { ADD_STALL_PATH, STALLS_MAX, afterLogin, canAddStall, entrarNext } from "../src/lib/entrar";
import { StallPicker } from "../src/pages/EntrarPage";
import { InicioSection } from "../src/pages/OwnerPage";
import { BankForm, OwnerFooter } from "../src/pages/SetupScreens";

vi.mock("../src/lib/setup", async (original) => ({
  ...(await original<typeof import("../src/lib/setup")>()),
  useSupportNumber: () => "525500000000",
}));

const noop = () => undefined;
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
const stalls = (n: number) => Array.from({ length: n }, (_, i) => ({ public_id: `pub${i}`, name: `Puesto ${i}` }));

describe("SPEC 12 Part C: a second stall", () => {
  it("is offered below the limit of 3 stalls, never at it, nor before the count is known", () => {
    expect(STALLS_MAX).toBe(3);
    expect([0, 1, 2].map(canAddStall)).toEqual([true, true, true]);
    expect(canAddStall(3)).toBe(false);
    expect(canAddStall(null)).toBe(false);
  });

  it("/entrar#nuevo opens \"Crea tu puesto\" for a logged-in owner below the limit", () => {
    expect(entrarNext(stalls(1), "#nuevo")).toEqual({ kind: "create" });
    expect(entrarNext(stalls(2), "#nuevo")).toEqual({ kind: "create" });
    // At the limit, and without the hash, the usual place.
    expect(entrarNext(stalls(3), "#nuevo")).toEqual(afterLogin(stalls(3)));
    expect(entrarNext(stalls(1), "")).toEqual(afterLogin(stalls(1)));
  });

  it("\"Tus puestos\" shows an outline \"Agregar otro puesto\" below the limit, hidden at 3", () => {
    const two = renderToStaticMarkup(<StallPicker stalls={stalls(2)} onAdd={noop} />);
    expect(two).toMatch(/<button type="button" class="secondary">Agregar otro puesto<\/button>/);
    expect(two).not.toContain('class="primary"');
    const three = renderToStaticMarkup(<StallPicker stalls={stalls(3)} onAdd={noop} />);
    expect(text(three)).not.toContain("Agregar otro puesto");
  });

  it("Inicio's bottom card has the link above \"Cerrar sesión en este celular\"", () => {
    const html = renderToStaticMarkup(<OwnerFooter step="Mi puesto" stallName="Frutas" onLogout={noop} addStall />);
    expect(html).toContain(`<a class="link-button" href="${ADD_STALL_PATH}">Agregar otro puesto</a>`);
    const flat = text(html);
    expect(flat.indexOf("Agregar otro puesto")).toBeLessThan(flat.indexOf("Cerrar sesión en este celular"));
    expect(flat.indexOf("Ayuda")).toBeLessThan(flat.indexOf("Agregar otro puesto"));
    const hidden = renderToStaticMarkup(<OwnerFooter step="Mi puesto" stallName="Frutas" onLogout={noop} />);
    expect(text(hidden)).not.toContain("Agregar otro puesto");
  });

  it("Inicio passes it through only when asked", () => {
    const base = { name: "Frutas", canCharge: true, cartelPath: "/cartel/p", cajaPath: "/caja/t", checklist: null, onRow: noop, onLogout: noop };
    expect(text(renderToStaticMarkup(<InicioSection {...base} addStall />))).toContain("Agregar otro puesto");
    expect(text(renderToStaticMarkup(<InicioSection {...base} addStall={false} />))).not.toContain("Agregar otro puesto");
  });

  it("the new stall's bank form has \"Cambiar de puesto\" to go back", () => {
    const html = renderToStaticMarkup(
      <BankForm
        stallName="Puesto nuevo"
        values={{ holder: "", clabe: "", consent: false }}
        banks={{}}
        error={null}
        busy={false}
        onChange={noop}
        onSubmit={noop}
        switchStall={<a href="/entrar">Cambiar de puesto</a>}
      />,
    );
    expect(text(html)).toContain("Cambiar de puesto");
    expect(text(html)).toContain("Tu cuenta para recibir");
  });
});
