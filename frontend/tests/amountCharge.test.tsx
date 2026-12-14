import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import {
  KEYPAD_START,
  afterPayment,
  afterTick,
  amountError,
  countdownText,
  localExpiry,
  pressKey,
  typedCentavos,
  typedDisplay,
  type ChargeScreen,
  type KeypadKey,
} from "../src/lib/amountCharge";
import { ChargeCode, ChargeExpired, ChargeKeypad, ChargePaid, RepeatNotice } from "../src/pages/CajaCharge";

const noop = () => undefined;
const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();
const type = (keys: string) => [...keys].reduce((typed, k) => pressKey(typed, (k === "<" ? "del" : k) as KeypadKey), "");

describe("keypad input rules", () => {
  it("types digits, one point and at most two decimals", () => {
    expect(type("85")).toBe("85");
    expect(type("85.5")).toBe("85.5");
    expect(type("85.505")).toBe("85.50");
    expect(type("8.5.5")).toBe("8.55");
  });

  it("starts a lone point with a zero and replaces a leading zero", () => {
    expect(type(".5")).toBe("0.5");
    expect(type("05")).toBe("5");
    expect(type("00")).toBe("0");
    expect(type("0.05")).toBe("0.05");
  });

  it("stops at five whole digits", () => {
    expect(type("1234567")).toBe("12345");
    expect(type("99999.99")).toBe("99999.99");
  });

  it("deletes the last character, and nothing when empty", () => {
    expect(type("85.5<")).toBe("85.");
    expect(type("85.5<<")).toBe("85");
    expect(type("<")).toBe("");
  });

  it("converts to centavos", () => {
    expect(typedCentavos("85")).toBe(8500);
    expect(typedCentavos("85.")).toBe(8500);
    expect(typedCentavos("85.5")).toBe(8550);
    expect(typedCentavos("0.05")).toBe(5);
    expect(typedCentavos("")).toBeNull();
  });

  it("allows $1.00 to $99,999.99 only", () => {
    const message = "Escribe un monto entre $1 y $99,999.99.";
    expect(amountError("")).toBe(message);
    expect(amountError("0.99")).toBe(message);
    expect(amountError("1")).toBeNull();
    expect(amountError("99999.99")).toBeNull();
  });

  it("shows the amount big as it is typed", () => {
    expect(typedDisplay("")).toBe("$0");
    expect(typedDisplay("1234.5")).toBe("$1,234.5");
    expect(typedDisplay("85.")).toBe("$85.");
  });
});

describe("the code's countdown", () => {
  it("reads minutes and seconds, never negative", () => {
    expect(countdownText(581_000)).toBe("9:41");
    expect(countdownText(600_000)).toBe("10:00");
    expect(countdownText(500)).toBe("0:01");
    expect(countdownText(-5000)).toBe("0:00");
  });

  it("measures the end on the server's clock", () => {
    const phoneNow = 1_000_000;
    expect(localExpiry("2026-12-14T18:10:00Z", "2026-12-14T18:00:00Z", phoneNow)).toBe(phoneNow + 600_000);
  });
});

describe("code screen states", () => {
  const code: ChargeScreen = { screen: "code", id: 7, amountCentavos: 8500, qrString: "QR", expiresAt: 10_000 };

  it("waiting: another payment leaves the code on screen", () => {
    expect(afterPayment(code, { amount_charge_id: null, amount_centavos: 8500 })).toBe(code);
    expect(afterPayment(code, { amount_charge_id: 8, amount_centavos: 8500 })).toBe(code);
    expect(afterPayment(code, { amount_centavos: 8500 })).toBe(code);
    expect(afterTick(code, 9_999)).toBe(code);
  });

  it("paid: the code's own payment turns it into Cobrado", () => {
    expect(afterPayment(code, { amount_charge_id: 7, amount_centavos: 8500 })).toEqual({ screen: "paid", amountCentavos: 8500 });
  });

  it("expired: the countdown reaching zero", () => {
    expect(afterTick(code, 10_000)).toEqual({ screen: "expired" });
  });

  it("other screens are not touched", () => {
    expect(afterPayment(null, { amount_charge_id: 7, amount_centavos: 1 })).toBeNull();
    expect(afterPayment(KEYPAD_START, { amount_charge_id: 7, amount_centavos: 1 })).toBe(KEYPAD_START);
    expect(afterTick({ screen: "paid", amountCentavos: 1 }, 99_999)).toEqual({ screen: "paid", amountCentavos: 1 });
  });

  it("renders the waiting code", () => {
    const html = renderToStaticMarkup(<ChargeCode amountCentavos={8500} qrString="QR" remainingMs={581_000} onCancel={noop} />);
    expect(text(html)).toContain("Cobro de $85.00");
    expect(text(html)).toContain("Que tu cliente escanee este código.");
    expect(text(html)).toContain("Vence en 9:41");
    expect(html).toContain("<svg");
    expect(html).toContain('class="secondary"');
    expect(text(html)).toContain("Cancelar");
    expect(html).not.toContain('class="primary"');
  });

  it("renders paid, expired and the repeat notice", () => {
    const paid = renderToStaticMarkup(<ChargePaid amountCentavos={8500} onAgain={noop} />);
    expect(text(paid)).toContain("Cobrado: $85.00");
    expect(text(paid)).toContain("Nuevo cobro");
    const expired = renderToStaticMarkup(<ChargeExpired onAgain={noop} onBack={noop} />);
    expect(text(expired)).toContain("El código venció.");
    expect(text(expired)).toContain("Nuevo cobro");
    expect(expired.match(/class="primary"/g)).toHaveLength(1);
    const repeat = renderToStaticMarkup(<RepeatNotice onDismiss={noop} />);
    expect(text(repeat)).toContain("Este código se pagó dos veces. Revísalo con tu cliente.");
    expect(repeat).toContain('role="alert"');
  });

  it("renders the keypad with one primary, disabled without connection", () => {
    const props = { typed: "85", error: null, busy: false, onKey: noop, onSubmit: noop, onBack: noop };
    const online = renderToStaticMarkup(<ChargeKeypad {...props} offline={false} />);
    expect(text(online)).toContain("¿Cuánto vas a cobrar?");
    expect(text(online)).toContain("$85");
    expect(online.match(/class="key( key-del)?"/g)).toHaveLength(12);
    expect(online.match(/class="primary"/g)).toHaveLength(1);
    expect(online).toMatch(/<button class="primary" type="submit">Mostrar código<\/button>/);
    const offline = renderToStaticMarkup(<ChargeKeypad {...props} offline={true} />);
    expect(offline).toMatch(/<button class="primary" type="submit" disabled="">Mostrar código<\/button>/);
    const error = renderToStaticMarkup(<ChargeKeypad {...props} offline={false} error="Escribe un monto entre $1 y $99,999.99." />);
    expect(text(error)).toContain("Escribe un monto entre $1 y $99,999.99.");
  });
});
