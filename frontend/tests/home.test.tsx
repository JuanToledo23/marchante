import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { paymentText } from "../src/lib/pilon";
import { EXAMPLE_ANNOUNCEMENT, HomeView } from "../src/pages/Home";

const DEMO = { caja_path: "/caja/demo-caja-token", qr_path: "/qr/pubDEMO1" };

describe("home page", () => {
  it("renders every section and, without a demo, no 'Pruébalo'", () => {
    const html = renderToStaticMarkup(<HomeView demo={null} />);
    for (const heading of ["Cómo funciona", "Qué gana el comerciante", "Qué gana el cliente", "Cómo está hecho", "Estado actual"]) {
      expect(html).toContain(`>${heading}</h2>`);
    }
    expect(html).not.toContain("Pruébalo");
    expect(html).not.toContain("/caja/");
    expect(html).not.toContain("Abrir la Caja de demostración");
  });

  it("says it charges with CoDi through pey's API and that the demo uses one-centavo test charges", () => {
    const html = renderToStaticMarkup(<HomeView demo={null} />);
    expect(html).toContain("a través de la API de pey");
    expect(html).toContain("<strong>CoDi</strong>");
    expect(html).toContain("cuenta bancaria de pruebas de pey, con cobros de un centavo");
  });

  it("only speaks of 'la demostración' when there is one", () => {
    expect(renderToStaticMarkup(<HomeView demo={null} />)).not.toContain("La demostración cobra");
    expect(renderToStaticMarkup(<HomeView demo={DEMO} />)).toContain(
      "La demostración cobra con la cuenta bancaria de pruebas de pey, con cobros de un centavo.",
    );
  });

  it("makes no claim the code cannot back", () => {
    const html = renderToStaticMarkup(<HomeView demo={DEMO} />);
    // Every QR is created for the account tied to pey's API key (no per-stall bank account yet).
    expect(html).toContain("El pago va directo a la cuenta bancaria ligada al código; Marchante no mueve ni guarda dinero.");
    expect(html).not.toContain("cuenta del puesto. Marchante");
    // Only payments to the stall's Marchante code are announced.
    expect(html).toContain("Cada pago con el código de tu puesto, tu celular te lo dice en voz alta.");
    expect(html).not.toContain("Cada pago que te hacen");
  });

  it("quotes exactly what the Caja would say for the example card", () => {
    expect(EXAMPLE_ANNOUNCEMENT).toBe(
      paymentText(18700, "BBVA", { position: 3, every: 5, reward: false, sayProgress: true }),
    );
    expect(EXAMPLE_ANNOUNCEMENT).toBe("Recibiste ciento ochenta y siete pesos, de BBVA. Lleva tres de cinco.");
    expect(renderToStaticMarkup(<HomeView demo={null} />)).toContain(`<q>${EXAMPLE_ANNOUNCEMENT}</q>`);
  });

  it("with a demo shows the two buttons, the three steps and the warning", () => {
    const html = renderToStaticMarkup(<HomeView demo={DEMO} />);
    expect(html).toContain(">Pruébalo</h2>");
    expect(html).toContain('href="/caja/demo-caja-token"');
    expect(html).toContain('href="/qr/pubDEMO1"');
    expect(html).toContain("Abrir la Caja de demostración");
    expect(html).toContain("Ver el código para pagar");
    expect(html).toContain("Es un cobro real.</strong> Va a la cuenta de pruebas de pey y no se devuelve. Paga solo un centavo.");
    expect(html).toContain("Abre la Caja en un celular y toca <strong>Activar sonido</strong>.");
    // The demo owner link is never on the public page.
    expect(html).not.toContain("/dueno/");
  });

  it("links leaving the site carry noopener and noreferrer", () => {
    const html = renderToStaticMarkup(<HomeView demo={DEMO} />);
    const external = [...html.matchAll(/<a [^>]*href="https?:[^"]*"[^>]*>/g)].map((m) => m[0]);
    expect(external.length).toBeGreaterThan(0);
    for (const tag of external) expect(tag).toMatch(/rel="noopener noreferrer"/);
  });

  it("has no third-party script, font or tracker", () => {
    const html = renderToStaticMarkup(<HomeView demo={DEMO} />);
    expect(html).not.toMatch(/<script|<link|<iframe/);
    // The only picture is Marchante's own wordmark (SPEC 07), served from this site.
    const images = html.match(/<img[^>]*>/g) ?? [];
    expect(images).toHaveLength(1);
    expect(images[0]).toMatch(/alt="Marchante"/);
    expect(images[0]).toMatch(/src="\/[^/"][^"]*wordmark[^"]*\.webp"/);
  });
});
