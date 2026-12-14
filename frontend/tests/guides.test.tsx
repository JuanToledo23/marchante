// SPEC 12 Part B: picture guides. The test environment is node (no DOM, no
// Testing Library), so like the other tests this renders static markup: the
// opened CLABE guide (what the expander shows) and the QR page's how-to-pay.
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { AmountDrawing, ApproveDrawing, ScanDrawing } from "../src/components/Drawings";
import { WHERE_IS_MY_CLABE_STATEMENT, WHERE_IS_MY_CLABE_STEPS } from "../src/lib/clabe";
import { QR_CODI_NOTE, QR_PAY_SENTENCE, QrPayGuide } from "../src/pages/QrPage";
import { BankForm, WhereIsMyClabe } from "../src/pages/SetupScreens";

const noop = () => undefined;
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
/** The accessible names of every role="img" svg, in document order. */
const imgLabels = (html: string) =>
  [...html.matchAll(/<svg[^>]*role="img"[^>]*aria-label="([^"]+)"/g)].map((m) => m[1]);
/** The text of each <li>, in order. */
const items = (html: string) => [...html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((m) => text(m[1]).trim());

describe("¿Dónde encuentro mi CLABE?", () => {
  it("keeps the expander button pointing at the guide, closed at first", () => {
    const html = renderToStaticMarkup(
      <BankForm
        stallName="Frutas Lupita"
        values={{ holder: "", clabe: "", consent: false }}
        banks={{}}
        error={null}
        busy={false}
        onChange={noop}
        onSubmit={noop}
      />,
    );
    expect(html).toMatch(/<button[^>]*aria-expanded="false"[^>]*aria-controls="where-clabe"[^>]*>¿Dónde encuentro mi CLABE\?<\/button>/);
    expect(html).not.toContain('id="where-clabe"');
  });

  it("shows three illustrated steps in order, then the statement line", () => {
    const html = renderToStaticMarkup(<WhereIsMyClabe />);
    expect(html).toContain('id="where-clabe"');
    expect(WHERE_IS_MY_CLABE_STEPS).toEqual([
      "Abre la app de tu banco.",
      "Entra a tu cuenta.",
      "Busca «CLABE» o «Datos de la cuenta». Son 18 números.",
    ]);
    expect(WHERE_IS_MY_CLABE_STATEMENT).toBe("También viene en tu estado de cuenta.");
    expect(html).toMatch(/<ol[^>]*>/);
    expect(items(html)).toEqual([...WHERE_IS_MY_CLABE_STEPS]);
    // the statement comes after the list
    expect(html.indexOf(WHERE_IS_MY_CLABE_STATEMENT)).toBeGreaterThan(html.indexOf("</ol>"));
  });

  it("gives every step an illustration with an accessible name", () => {
    const html = renderToStaticMarkup(<WhereIsMyClabe />);
    const lis = [...html.matchAll(/<li[^>]*>([\s\S]*?)<\/li>/g)].map((m) => m[1]);
    expect(lis).toHaveLength(3);
    for (const li of lis) expect(imgLabels(li)).toHaveLength(1);
    const labels = imgLabels(html);
    expect(labels).toHaveLength(4); // three steps and the statement
    for (const label of labels) expect(label.length).toBeGreaterThan(10);
    expect(html).not.toContain('aria-hidden="true"');
  });
});

describe("QR page: how to pay", () => {
  it("keeps the full sentence, one captioned drawing per step and the CoDi line", () => {
    const html = renderToStaticMarkup(<QrPayGuide />);
    expect(QR_PAY_SENTENCE).toBe("Escanea desde la app de tu banco, escribe el monto y aprueba");
    expect(html).toContain(`>${QR_PAY_SENTENCE}</p>`);
    expect(items(html)).toEqual(["Escanea desde la app de tu banco", "Escribe el monto", "Aprueba"]);
    expect(imgLabels(html)).toEqual([
      "Dibujo: un celular escanea el código QR",
      "Dibujo: un celular con el monto escrito",
      "Dibujo: un celular con una palomita de pago aprobado",
    ]);
    expect(QR_CODI_NOTE).toBe("La primera vez, tu banco puede pedirte activar CoDi. Solo se hace una vez.");
    expect(text(html)).toContain(QR_CODI_NOTE);
    expect(html.indexOf(QR_CODI_NOTE)).toBeGreaterThan(html.indexOf("</ol>"));
  });

  it("leaves the drawings decorative when no label is given (home and cartel)", () => {
    for (const Picture of [ScanDrawing, AmountDrawing, ApproveDrawing]) {
      const html = renderToStaticMarkup(<Picture />);
      expect(html).toContain('aria-hidden="true"');
      expect(html).not.toContain("role=");
      expect(html).not.toContain("aria-label");
    }
  });
});
