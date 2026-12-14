import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { HelpLink } from "../src/components/HelpButton";
import { CLABE_ERRORS, CONSENT_ERROR, HOLDER_ERROR, clabeBank, clabeError } from "../src/lib/clabe";
import { checklistComplete, helpLink, type Checklist } from "../src/lib/setup";
import {
  AccountErrorScreen,
  BankForm,
  ReviewScreen,
  StartChecklist,
  bankFormError,
  setupView,
  type BankFormValues,
} from "../src/pages/SetupScreens";

const noop = () => undefined;
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");
// Synthetic CLABEs with a valid check digit (Banorte prefix). Not real accounts.
const CLABE = "072180012345678907";
const BANKS = { "072": "Banorte", "012": "BBVA" };

const form = (values: Partial<BankFormValues> = {}, error: string | null = null) =>
  renderToStaticMarkup(
    <BankForm
      stallName="Frutas Lupita"
      values={{ holder: "", clabe: "", consent: false, ...values }}
      banks={BANKS}
      error={error}
      busy={false}
      onChange={noop}
      onSubmit={noop}
    />,
  );

describe("Tu cuenta para recibir: validation", () => {
  it("checks length and check digit, ignoring spaces", () => {
    expect(clabeError(CLABE)).toBeNull();
    expect(clabeError("0721 8001 2345 6789 07")).toBeNull();
    expect(clabeError("072180012345678900")).toBe("Esa CLABE no es correcta. Revísala con calma.");
    expect(clabeError("07218001234567890")).toBe("Escribe los 18 números de tu CLABE.");
    expect(clabeError("")).toBe(CLABE_ERRORS.length);
  });

  it("names the bank of a valid CLABE and nothing for an unknown prefix", () => {
    expect(clabeBank(CLABE, BANKS)).toBe("Banorte");
    expect(clabeError("999180012345678909")).toBeNull();
    expect(clabeBank("999180012345678909", BANKS)).toBeNull(); // valid, unknown bank: nothing shown
    expect(text(form({ clabe: CLABE }))).toContain("Banorte");
  });

  it("asks for the holder, then the CLABE, then the authorization", () => {
    expect(bankFormError({ holder: "", clabe: CLABE, consent: true })).toBe(HOLDER_ERROR);
    expect(bankFormError({ holder: "Lupita", clabe: "123", consent: true })).toBe(CLABE_ERRORS.length);
    expect(bankFormError({ holder: "Lupita", clabe: "072180012345678900", consent: true })).toBe(CLABE_ERRORS.invalid);
    expect(bankFormError({ holder: "Lupita", clabe: CLABE, consent: false })).toBe(CONSENT_ERROR);
    expect(bankFormError({ holder: "Lupita", clabe: CLABE, consent: true })).toBeNull();
  });

  it("shows the fields, helpers, keypad and errors", () => {
    const html = form({}, CLABE_ERRORS.length);
    const words = text(html);
    for (const s of ["Tu cuenta para recibir", "Nombre del titular", "Como aparece en tu banco", "CLABE", "18 números",
      "¿Dónde encuentro mi CLABE?", "Autorizo a Marchante a registrar esta cuenta para recibir cobros con CoDi.",
      "Registrar mi cuenta"]) {
      expect(words).toContain(s);
    }
    expect(words).toContain("Como aparece en tu banco Este nombre aparece en tu cartel y en tu página de cobro.");
    expect(html).toContain('inputMode="numeric"');
    expect(html).toContain(`<div role="alert"><p class="notice error">${CLABE_ERRORS.length}</p></div>`);
    expect(text(form({ clabe: "072180012345678900" }))).toContain(CLABE_ERRORS.invalid);
  });
});

describe("the owner page by bank status", () => {
  it("none shows the form; error the error screen until 'Intentar con otra CLABE'", () => {
    expect(setupView("none", false)).toBe("bank-form");
    expect(setupView("error", false)).toBe("error");
    expect(setupView("error", true)).toBe("bank-form");
    expect(setupView("pending", false)).toBe("review");
    expect(setupView("processing", false)).toBe("review");
    expect(setupView("active", false)).toBe("panel");
    expect(setupView("legacy", false)).toBe("panel");
  });

  it("pending/processing: in review, then the pilón settings", () => {
    // "Mientras tanto" and its example appear once the voice bank answers (after render), see ownerNav.test.
    const words = text(renderToStaticMarkup(<ReviewScreen stallName="Frutas Lupita" pilon={<p>Pilón</p>} />));
    expect(words).toContain("Tu cuenta está en revisión.");
    expect(words).toContain("Puede tardar hasta 5 días hábiles. Aquí te avisamos cuando esté lista.");
    expect(words).toContain("Pilón");
  });

  it("error: says what to check and offers another CLABE", () => {
    const html = renderToStaticMarkup(<AccountErrorScreen stallName="Frutas Lupita" onRetry={noop} />);
    expect(text(html)).toContain("No pudimos registrar tu cuenta.");
    expect(text(html)).toContain("Revisa que la CLABE sea tuya y que tu banco tenga CoDi.");
    expect(html).toMatch(/<button type="button" class="primary">Intentar con otra CLABE<\/button>/);
  });

  it("active: 'Para empezar' (the status card says it can charge); collapses when rows 1 to 4 are done", () => {
    const fresh: Checklist = { account: true, first_payment: false, cartel: false, pilon: false, workers: false };
    const words = text(renderToStaticMarkup(<StartChecklist checklist={fresh} onRow={noop} />));
    expect(words).not.toContain("¡Tu puesto ya puede cobrar!");
    for (const s of ["Para empezar", "Tu cuenta para recibir", "Tu primer cobro",
      "Imprime tu cartel o ábrelo en otro celular y págate $1 desde tu banco.", "Tu cartel", "Tu pilón",
      "Celulares de tus trabajadores (opcional)"]) {
      expect(words).toContain(s);
    }
    const waiting = renderToStaticMarkup(<StartChecklist checklist={{ ...fresh, account: false }} onRow={noop} />);
    expect(waiting.match(/disabled=""/g)?.length).toBe(3); // rows 3 to 5 are buttons, all disabled
    const done = { ...fresh, first_payment: true, cartel: true, pilon: true };
    expect(checklistComplete(done)).toBe(true);
    expect(text(renderToStaticMarkup(<StartChecklist checklist={done} onRow={noop} />)).trim()).toBe("✓ Todo listo.");
  });
});

describe("Ayuda", () => {
  it("links to WhatsApp only when the number is set, without phone, CLABE or token", () => {
    expect(renderToStaticMarkup(<HelpLink number={null} step="Entrar" />)).toBe("");
    const html = renderToStaticMarkup(<HelpLink number="525500000000" step="Tu cuenta para recibir" stallName="Frutas Lupita" />);
    expect(html).toContain(">Ayuda</a>");
    const href = helpLink("525500000000", "Tu cuenta para recibir", "Frutas Lupita")!;
    expect(href.startsWith("https://wa.me/525500000000?text=")).toBe(true);
    const message = decodeURIComponent(href.split("?text=")[1]);
    expect(message).toBe("Hola, necesito ayuda con Marchante. Estoy en: Tu cuenta para recibir. Mi puesto: Frutas Lupita.");
    expect(message).not.toMatch(/\d{4,}/);
    expect(decodeURIComponent(helpLink("525500000000", "Entrar")!)).toContain("Mi puesto: todavía sin puesto.");
  });
});
