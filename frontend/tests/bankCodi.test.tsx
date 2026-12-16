import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { ApiError } from "../src/lib/api";
import { codiBankNames, noCodiWarning, type BankTable } from "../src/lib/clabe";
import { sendBankForm } from "../src/pages/OwnerPage";
import { BankForm, CodiBanks, type BankFormValues } from "../src/pages/SetupScreens";

const noop = () => undefined;
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
// Synthetic CLABEs: a real bank prefix, zeros and a valid check digit.
const BANORTE_CLABE = "072000000000000009"; // 072: in Banxico's CoDi table
const REVOLUT_CLABE = "170000000000000008"; // 170: not in it
const BANKS: BankTable = {
  "072": { name: "Banorte", codi: true },
  "012": { name: "BBVA", codi: true },
  "722": { name: "Mercado Pago", codi: false },
  "170": { name: "Revolut", codi: false },
  "138": { name: "Ualá", codi: true },
  "002": { name: "Banamex", codi: true },
};

const form = (values: Partial<BankFormValues> = {}, opts: { error?: string | null; busy?: boolean } = {}) =>
  renderToStaticMarkup(
    <BankForm
      stallName="Frutas Lupita"
      values={{ holder: "", clabe: "", consent: false, ...values }}
      banks={BANKS}
      error={opts.error ?? null}
      busy={opts.busy ?? false}
      onChange={noop}
      onSubmit={noop}
    />,
  );

describe("bank compatibility before submitting (ADR-48)", () => {
  it("warns right under the bank's name when the bank is not in the CoDi table, without blocking", () => {
    const html = form({ holder: "Lupita", clabe: REVOLUT_CLABE, consent: true });
    const warning = "Revolut todavía no acepta cobros con CoDi. Usa una cuenta de otro banco.";
    expect(noCodiWarning("Revolut")).toBe(warning);
    expect(html).toContain(`<p class="clabe-bank">Revolut</p><p class="notice warning">${warning}</p>`);
    expect(html).toMatch(/<button class="primary" type="submit">Registrar mi cuenta<\/button>/); // not disabled
  });

  it("shows only the name for a CoDi bank, and nothing for an unknown or invalid CLABE", () => {
    const html = form({ clabe: BANORTE_CLABE });
    expect(html).toContain('<p class="clabe-bank">Banorte</p>');
    expect(html).not.toContain("notice warning");
    expect(form({ clabe: "999180012345678909" })).not.toContain("notice warning");
    expect(form({ clabe: "170180012345678900" })).not.toContain("Revolut"); // wrong check digit: no bank at all
  });

  it("'Ver bancos que sí aceptan CoDi' expands a plain alphabetical list of the CoDi banks", () => {
    expect(codiBankNames(BANKS)).toEqual(["Banamex", "Banorte", "BBVA", "Ualá"]);
    const closed = renderToStaticMarkup(<CodiBanks banks={BANKS} open={false} onToggle={noop} />);
    expect(closed).toContain('aria-expanded="false"');
    expect(text(closed).trim()).toBe("Ver bancos que sí aceptan CoDi");
    expect(closed).not.toContain("<ul");
    const open = renderToStaticMarkup(<CodiBanks banks={BANKS} open={true} onToggle={noop} />);
    expect(open).toContain('aria-expanded="true"');
    expect(open).toContain(
      '<ul id="codi-banks" class="codi-banks"><li>Banamex</li><li>Banorte</li><li>BBVA</li><li>Ualá</li></ul>',
    );
    expect(open).not.toContain("Revolut");
    // The form carries the link, folded.
    expect(text(form())).toContain("Ver bancos que sí aceptan CoDi");
    // An older answer without the flag: no list rather than a wrong one.
    expect(renderToStaticMarkup(<CodiBanks banks={{ "072": "Banorte" }} open={true} onToggle={noop} />)).toBe("");
  });
});

describe("after a failed submission", () => {
  it("shows the server's message, or a plain one, for any failure", async () => {
    const refused = "pey no aceptó esta cuenta. Prueba con una cuenta de otro banco o toca Ayuda.";
    expect(await sendBankForm(() => Promise.reject(new ApiError(422, refused)))).toEqual({ ok: false, error: refused });
    expect(await sendBankForm(() => Promise.reject(new ApiError(500, "Algo salió mal. Intenta de nuevo.")))).toEqual({
      ok: false,
      error: "Algo salió mal. Intenta de nuevo.",
    });
    expect(await sendBankForm(() => Promise.reject(new TypeError("boom")))).toEqual({
      ok: false,
      error: "No pudimos registrar tu cuenta. Intenta otra vez en un momento.",
    });
    expect(await sendBankForm(() => Promise.resolve({}))).toEqual({ ok: true });
  });

  it("the button works again and what was typed is still there", () => {
    const values = { holder: "Guadalupe Pérez Ruiz", clabe: REVOLUT_CLABE, consent: true };
    const busy = form(values, { busy: true });
    expect(busy).toMatch(/<button class="primary" type="submit" disabled="">Registrar mi cuenta<\/button>/);
    const after = form(values, { error: "pey no aceptó esta cuenta. Prueba con una cuenta de otro banco o toca Ayuda." });
    expect(after).toMatch(/<button class="primary" type="submit">Registrar mi cuenta<\/button>/);
    expect(after).toContain('value="Guadalupe Pérez Ruiz"');
    expect(after).toContain(`value="${REVOLUT_CLABE}"`);
    expect(after).toMatch(/<input type="checkbox" name="consent" checked=""/);
    expect(after).toContain('<div role="alert"><p class="notice error">pey no aceptó esta cuenta.');
  });
});
