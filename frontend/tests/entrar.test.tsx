import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  ENTRAR_ERRORS,
  afterLogin,
  codeDigits,
  phoneDigits,
  resendCountdown,
  resendWait,
} from "../src/lib/entrar";
import { CodeStep, PhoneStep, StallPicker } from "../src/pages/EntrarPage";
import { MovedScreen } from "../src/pages/OwnerPage";
import { CODES_UNBLOCKED, OwnerPhone } from "../src/pages/AdminPage";
import type { AdminStall } from "../src/lib/api";

const noop = () => undefined;
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ");

const phoneStep = (patch: Partial<Parameters<typeof PhoneStep>[0]> = {}) =>
  renderToStaticMarkup(<PhoneStep phone="" error={null} busy={false} onPhone={noop} onSubmit={noop} {...patch} />);

const codeStep = (patch: Partial<Parameters<typeof CodeStep>[0]> = {}) =>
  renderToStaticMarkup(
    <CodeStep
      digits="5512341234"
      code=""
      error={null}
      busy={false}
      wait={0}
      onCode={noop}
      onSubmit={noop}
      onResend={noop}
      onChangeNumber={noop}
      {...patch}
    />,
  );

describe("/entrar step 1: the phone number", () => {
  it("shows the title, label, helper and button, with a numeric keypad", () => {
    const html = phoneStep();
    const words = text(html);
    expect(words).toContain("Entra a tu puesto");
    expect(words).toContain("¿Es tu primera vez? Con tu número creas tu puesto.");
    expect(words).toContain("Tu número de celular");
    expect(words).toContain("10 dígitos");
    expect(html).toMatch(/<button class="primary" type="submit">Mandarme el código<\/button>/);
    expect(html).toContain('inputMode="numeric"');
    expect(html).toContain('type="tel"');
  });

  it("accepts 10 digits with spaces, dashes or +52 and nothing else", () => {
    for (const raw of ["5512345678", "55 1234 5678", "55-1234-5678", "+52 55 1234 5678", "525512345678"]) {
      expect(phoneDigits(raw), raw).toBe("5512345678");
    }
    for (const raw of ["", "551234567", "55123456789", "+1 5512345678", "55l2345678"]) {
      expect(phoneDigits(raw), raw).toBeNull();
    }
  });

  it("shows each error string as an alert", () => {
    for (const error of [ENTRAR_ERRORS.number, ENTRAR_ERRORS.tooMany, ENTRAR_ERRORS.service]) {
      const html = phoneStep({ error });
      expect(html).toContain(`<div role="alert"><p class="notice error">${error}</p></div>`);
    }
  });
});

describe("/entrar step 2: the code", () => {
  it("names the last four digits, asks for a one-time code and offers both links", () => {
    const html = codeStep();
    const words = text(html);
    expect(words).toContain(
      "Escribe el código que te llegó por mensaje al número que termina en 1234.",
    );
    expect(html).toContain('autoComplete="one-time-code"');
    expect(html).toContain('inputMode="numeric"');
    expect(html).toContain('maxLength="6"');
    expect(words).toContain("No me llegó. Mandar otro");
    expect(words).toContain("Cambiar número");
    // "Entrar" waits for six digits.
    expect(html).toMatch(/<button class="primary" type="submit" disabled="">Entrar<\/button>/);
    expect(codeStep({ code: "123456" })).toMatch(/<button class="primary" type="submit">Entrar<\/button>/);
  });

  it("keeps 'Mandar otro' disabled with a countdown until 60 s have passed", () => {
    expect(resendWait(0, 15_000)).toBe(45);
    expect(resendWait(0, 59_001)).toBe(1);
    expect(resendWait(0, 60_000)).toBe(0);
    expect(resendCountdown(45)).toBe("Puedes pedir otro en 45 s");
    const waiting = codeStep({ wait: 45 });
    expect(waiting).toMatch(/disabled="">No me llegó. Mandar otro<\/button>/);
    expect(text(waiting)).toContain("Puedes pedir otro en 45 s");
    const ready = codeStep({ wait: 0 });
    expect(ready).toMatch(/<button type="button" class="link-button">No me llegó. Mandar otro<\/button>/);
    expect(text(ready)).not.toContain("Puedes pedir otro");
  });

  it("keeps only six digits of what is typed or pasted", () => {
    expect(codeDigits("12 34-56 78")).toBe("123456");
    expect(codeDigits("abc")).toBe("");
  });

  it("shows the code errors with their exact words", () => {
    expect(ENTRAR_ERRORS).toEqual({
      number: "Escribe tu número de 10 dígitos.",
      code: "Ese código no es. Revísalo e intenta otra vez.",
      expired: "El código ya venció. Pide uno nuevo.",
      tooMany: "Muchos intentos. Espera unos minutos e intenta otra vez.",
      resendGap: "Acabamos de mandarte un código. Espera un minuto para pedir otro.",
      phoneShort: "Pediste varios códigos seguidos. Espera 15 minutos e intenta otra vez.",
      phoneDay: "Ya pediste muchos códigos hoy. Intenta mañana o toca Ayuda.",
      ipHour: "Muchos intentos desde esta conexión. Espera una hora o toca Ayuda.",
      service: "No pudimos mandar el mensaje. Intenta otra vez en un momento.",
    });
    for (const error of [ENTRAR_ERRORS.code, ENTRAR_ERRORS.expired, ENTRAR_ERRORS.tooMany]) {
      expect(codeStep({ error })).toContain(`<p class="notice error">${error}</p>`);
    }
  });
});

describe("after logging in", () => {
  it("opens the only stall, or lists several to pick from", () => {
    expect(afterLogin([{ public_id: "abc", name: "Fonda Lupita" }])).toEqual({ kind: "open", path: "/mi-puesto/abc" });
    const two = [
      { public_id: "abc", name: "Fonda Lupita" },
      { public_id: "xyz", name: "Pollería Doña Mari" },
    ];
    expect(afterLogin(two)).toEqual({ kind: "pick", stalls: two });
    // SPEC 10: no stall yet goes to "Crea tu puesto".
    expect(afterLogin([])).toEqual({ kind: "create" });
    const html = renderToStaticMarkup(<StallPicker stalls={two} />);
    expect(html).toContain('href="/mi-puesto/abc"');
    expect(text(html)).toContain("Pollería Doña Mari");
  });

  it("the old owner link of a linked stall points to /entrar", () => {
    const html = renderToStaticMarkup(<MovedScreen />);
    expect(text(html)).toContain("Este puesto ahora se abre con tu celular.");
    expect(html).toMatch(/<a class="primary button-link" href="\/entrar">Entrar con mi celular<\/a>/);
  });
});

describe("/admin: cut off an owner's sessions", () => {
  it("offers \"Cerrar sesión en todos sus celulares\" only when the stall has an owner phone", () => {
    const stall = { public_id: "pubA0001", name: "Puesto", owner_phone: "5512345678", is_demo: false } as AdminStall;
    const render = (s: AdminStall) =>
      text(renderToStaticMarkup(<OwnerPhone token="t" stall={s} onChanged={noop} onError={noop} />));
    expect(render(stall)).toContain("Cerrar sesión en todos sus celulares");
    expect(render({ ...stall, owner_phone: null })).not.toContain("Cerrar sesión en todos sus celulares");
  });
});

describe("/admin: unblock an owner's login codes", () => {
  it("offers \"Desbloquear códigos\" only when the stall has an owner phone", () => {
    const stall = { public_id: "pubA0001", name: "Puesto", owner_phone: "5512345678", is_demo: false } as AdminStall;
    const render = (s: AdminStall) => renderToStaticMarkup(<OwnerPhone token="t" stall={s} onChanged={noop} onError={noop} />);
    expect(render(stall)).toMatch(/<button type="button" class="link-button">Desbloquear códigos<\/button>/);
    expect(text(render({ ...stall, owner_phone: null }))).not.toContain("Desbloquear códigos");
    expect(CODES_UNBLOCKED).toBe("Listo. Ya puede pedir un código.");
  });
});
