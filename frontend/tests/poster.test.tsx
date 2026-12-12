import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { PublicStall } from "../src/lib/api";
import { posterPilonLine, privacyLine } from "../src/lib/site";
import { PosterView } from "../src/pages/PosterPage";

const stall = (over: Partial<PublicStall> = {}): PublicStall => ({
  name: "Pollería Doña Mari",
  qr_string: '{"TYP":20}',
  account_holder_name: "María López",
  pilon_enabled: true,
  pilon_every: 5,
  pilon_min_centavos: null,
  ...over,
});

describe("poster pilón line", () => {
  it("is shown with the stall's N when the pilón is on", () => {
    expect(posterPilonLine(stall())).toBe("Cada 5 compras, tu pilón.");
    expect(posterPilonLine(stall({ pilon_every: 2 }))).toBe("Cada 2 compras, tu pilón.");
    expect(posterPilonLine(stall({ pilon_every: 20 }))).toBe("Cada 20 compras, tu pilón.");
  });

  it("names the minimum purchase when the owner set one", () => {
    expect(posterPilonLine(stall({ pilon_min_centavos: 5000 }))).toBe("Cada 5 compras de $50 o más, tu pilón.");
    expect(posterPilonLine(stall({ pilon_every: 3, pilon_min_centavos: 100000 }))).toBe(
      "Cada 3 compras de $1,000 o más, tu pilón.",
    );
    expect(posterPilonLine(stall({ pilon_enabled: false, pilon_min_centavos: 5000 }))).toBeNull();
  });

  it("does not exist when the pilón is off", () => {
    expect(posterPilonLine(stall({ pilon_enabled: false }))).toBeNull();
    const html = renderToStaticMarkup(<PosterView stall={stall({ pilon_enabled: false })} host="marchante.fly.dev" />);
    expect(html).not.toContain("pilón");
  });

  it("appears on the poster when on", () => {
    const html = renderToStaticMarkup(<PosterView stall={stall({ pilon_every: 8 })} host="marchante.fly.dev" />);
    expect(html).toContain("Cada 8 compras, tu pilón.");
  });
});

describe("poster content", () => {
  it("has the name, the pay line, the three steps, the holder and the privacy footer", () => {
    const html = renderToStaticMarkup(<PosterView stall={stall()} host="marchante.fly.dev" />);
    expect(html).toContain("Pollería Doña Mari</h1>");
    expect(html).toContain("Paga aquí con CoDi");
    expect(html).toContain("Abre la app de tu banco y escanea");
    expect(html).toContain("Escribe el monto");
    expect(html).toContain("Aprueba");
    expect(html).toContain("El pago aparecerá a nombre de María López");
    expect(html).toContain("Marchante · ");
    expect(html).toContain('href="/privacidad"');
    expect(html).toContain("Aviso de privacidad: marchante.fly.dev/privacidad");
    expect(html).toContain("<svg"); // the QR itself
    expect(html).not.toMatch(/<script/);
    // No bank or CoDi logos: the only picture is Marchante's own wordmark (SPEC 07), from this
    // site: the colour one for the screen and the one-colour one for paper.
    const images = html.match(/<img[^>]*>/g) ?? [];
    expect(images).toHaveLength(2);
    for (const image of images) {
      expect(image).toMatch(/alt="Marchante"/);
      expect(image).toMatch(/src="\/[^/"][^"]*wordmark[^"]*\.webp"/);
    }
    expect(images[0]).toMatch(/screen-only/);
    expect(images[1]).toMatch(/print-only/);
    expect(images[1]).toMatch(/wordmark-black/);
  });

  it("omits the holder line when there is none", () => {
    const html = renderToStaticMarkup(<PosterView stall={stall({ account_holder_name: null })} host="h" />);
    expect(html).not.toContain("a nombre de");
  });

  it("formats the privacy line from the host", () => {
    expect(privacyLine("marchante.fly.dev")).toBe("Aviso de privacidad: marchante.fly.dev/privacidad");
  });
});
