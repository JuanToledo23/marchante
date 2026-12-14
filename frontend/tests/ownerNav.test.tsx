import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it, vi } from "vitest";
import { DEFAULT_VIEW, parseOwnerHash } from "../src/lib/ownerHash";
import type { Checklist } from "../src/lib/setup";
import { InicioSection, OwnerNav } from "../src/pages/OwnerPage";
import { AccountErrorScreen, OwnerFooter, ReviewScreen } from "../src/pages/SetupScreens";

// "Ayuda" shows whenever the support number is set (it comes from the API in the app).
vi.mock("../src/lib/setup", async (original) => ({
  ...(await original<typeof import("../src/lib/setup")>()),
  useSupportNumber: () => "525500000000",
}));

const noop = () => undefined;
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

describe("owner page: the section bar (SPEC 11)", () => {
  it("has four items, icon and word, with the current one marked", () => {
    const html = renderToStaticMarkup(<OwnerNav section="pilon" onSection={noop} />);
    const buttons = html.match(/<button[^>]*>.*?<\/button>/g) ?? [];
    expect(buttons.map((b) => text(b).trim())).toEqual(["Inicio", "Ventas", "Pilón", "Celulares"]);
    expect(buttons.every((b) => b.includes("<svg"))).toBe(true);
    const pressed = buttons.filter((b) => b.includes('aria-pressed="true"'));
    expect(pressed).toHaveLength(1);
    expect(pressed[0]).toContain("Pilón");
    expect(pressed[0]).toContain("selected");
  });

  it("opens on Inicio by default, and on whatever the hash says", () => {
    expect(DEFAULT_VIEW.section).toBe("inicio");
    expect(parseOwnerHash("").section).toBe("inicio");
    expect(parseOwnerHash("#otra/cosa").section).toBe("inicio");
    expect(parseOwnerHash("#ventas/week")).toEqual({ section: "ventas", period: "week" });
  });

  it("is not on the screens of a stall that cannot charge yet", () => {
    const review = renderToStaticMarkup(<ReviewScreen stallName="Frutas Lupita" pilon={<p>pilón</p>} />);
    const error = renderToStaticMarkup(<AccountErrorScreen stallName="Frutas Lupita" onRetry={noop} />);
    for (const html of [review, error]) {
      expect(html).not.toContain("owner-nav");
      expect(html).not.toContain(">Ventas<");
      expect(html).not.toContain(">Celulares<");
    }
  });
});

describe("Inicio by status (SPEC 11)", () => {
  const fresh: Checklist = { account: true, first_payment: false, cartel: false, pilon: false, workers: false };
  const inicio = (props: Partial<Parameters<typeof InicioSection>[0]>) =>
    renderToStaticMarkup(
      <InicioSection
        name="Frutas Lupita"
        canCharge
        cartelPath="/cartel/pub1"
        cajaPath="/caja/tok1"
        checklist={null}
        onRow={noop}
        {...props}
      />,
    );

  it("active, self-registered: name, status, cartel and Caja in one card, Para empezar, logout, in that order", () => {
    const html = inicio({ checklist: fresh, onLogout: noop, switchStall: <a href="/entrar">Cambiar de puesto</a> });
    const words = text(html);
    const order = ["Frutas Lupita", "Cambiar de puesto", "Tu puesto puede cobrar.", "Ver mi cartel", "Abrir mi Caja",
      "Para empezar", "Ayuda", "Cerrar sesión en este celular"];
    const at = order.map((s) => words.indexOf(s));
    expect(at.every((i) => i >= 0)).toBe(true);
    expect([...at].sort((a, b) => a - b)).toEqual(at);
    // The shortcuts share one card; the old checklist line is gone (the status card says it once).
    expect(html).toMatch(/<nav class="card stall-shortcuts"[^>]*>.*Ver mi cartel.*Abrir mi Caja.*<\/nav>/);
    expect(words).not.toContain("¡Tu puesto ya puede cobrar!");
    expect(html.match(/class="primary/g)).toHaveLength(1);
  });

  it("legacy: Ayuda too, with the same WhatsApp message; no Para empezar; no logout without a session", () => {
    const html = inicio({});
    const words = text(html);
    expect(words).toContain("Tu puesto puede cobrar.");
    expect(html).toContain(">Ayuda</a>");
    expect(html).toContain(
      `href="https://wa.me/525500000000?text=${encodeURIComponent("Hola, necesito ayuda con Marchante. Estoy en: Mi puesto. Mi puesto: Frutas Lupita.").replace(/'/g, "%27")}"`,
    );
    expect(words).not.toContain("Para empezar");
    expect(words).not.toContain("Cerrar sesión en este celular");
    expect(words).not.toContain("Cambiar de puesto");
  });

  it("cannot charge (no QR): the not-ready text, no cartel or Caja", () => {
    const words = text(inicio({ canCharge: false }));
    expect(words).toContain("Tu puesto todavía no puede cobrar.");
    expect(words).not.toContain("Ver mi cartel");
    expect(words).not.toContain("Abrir mi Caja");
  });

  it("in review and in error: status card, then the pilón, then Ayuda and logout", () => {
    const parts = { pilon: <section>PILON</section>, footer: <section>FOOTER</section> };
    const review = text(renderToStaticMarkup(<ReviewScreen stallName="Frutas Lupita" {...parts} />));
    expect(review.indexOf("Tu cuenta está en revisión.")).toBeLessThan(review.indexOf("PILON"));
    expect(review.indexOf("PILON")).toBeLessThan(review.indexOf("FOOTER"));
    const error = renderToStaticMarkup(<AccountErrorScreen stallName="Frutas Lupita" onRetry={noop} {...parts} />);
    // "Intentar con otra CLABE" sits inside the status card, not between cards.
    expect(error).toMatch(/<section class="card setup-message" role="alert">.*Intentar con otra CLABE<\/button><\/section>/);
    expect(text(error).indexOf("PILON")).toBeLessThan(text(error).indexOf("FOOTER"));
  });

  it("a stall that cannot charge: Ayuda in the bottom card, naming its step", () => {
    const html = renderToStaticMarkup(
      <ReviewScreen stallName="Frutas Lupita" footer={<OwnerFooter step="Cuenta en revisión" stallName="Frutas Lupita" />} />,
    );
    expect(html).toContain(">Ayuda</a>");
    expect(decodeURIComponent(html)).toContain("Estoy en: Cuenta en revisión. Mi puesto: Frutas Lupita.");
  });
});
