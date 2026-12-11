import { describe, expect, it } from "vitest";
import { countNoun, countToSpanish } from "../src/lib/numberToSpanish";

const m = (n: number) => countToSpanish(n, { gender: "masculine", beforeNoun: true });
const alone = (n: number) => countToSpanish(n, { gender: "masculine" });
const f = (n: number) => countToSpanish(n, { gender: "feminine" });

describe("countToSpanish", () => {
  // n, masculine before a noun, masculine on its own, feminine
  it.each([
    [0, "cero", "cero", "cero"],
    [1, "un", "uno", "una"],
    [2, "dos", "dos", "dos"],
    [9, "nueve", "nueve", "nueve"],
    [10, "diez", "diez", "diez"],
    [11, "once", "once", "once"],
    [15, "quince", "quince", "quince"],
    [16, "dieciséis", "dieciséis", "dieciséis"],
    [18, "dieciocho", "dieciocho", "dieciocho"],
    [20, "veinte", "veinte", "veinte"],
    [21, "veintiún", "veintiuno", "veintiuna"],
    [22, "veintidós", "veintidós", "veintidós"],
    [23, "veintitrés", "veintitrés", "veintitrés"],
    [26, "veintiséis", "veintiséis", "veintiséis"],
    [30, "treinta", "treinta", "treinta"],
    [31, "treinta y un", "treinta y uno", "treinta y una"],
    [45, "cuarenta y cinco", "cuarenta y cinco", "cuarenta y cinco"],
    [99, "noventa y nueve", "noventa y nueve", "noventa y nueve"],
    [100, "cien", "cien", "cien"],
    [101, "ciento un", "ciento uno", "ciento una"],
    [121, "ciento veintiún", "ciento veintiuno", "ciento veintiuna"],
    [200, "doscientos", "doscientos", "doscientas"],
    [251, "doscientos cincuenta y un", "doscientos cincuenta y uno", "doscientas cincuenta y una"],
    [500, "quinientos", "quinientos", "quinientas"],
    [999, "novecientos noventa y nueve", "novecientos noventa y nueve", "novecientas noventa y nueve"],
    [1000, "mil", "mil", "mil"],
    [1001, "mil un", "mil uno", "mil una"],
    [1100, "mil cien", "mil cien", "mil cien"],
    [2000, "dos mil", "dos mil", "dos mil"],
    [2350, "dos mil trescientos cincuenta", "dos mil trescientos cincuenta", "dos mil trescientas cincuenta"],
    [21000, "veintiún mil", "veintiún mil", "veintiún mil"],
    [21021, "veintiún mil veintiún", "veintiún mil veintiuno", "veintiún mil veintiuna"],
    [31000, "treinta y un mil", "treinta y un mil", "treinta y un mil"],
    [100000, "cien mil", "cien mil", "cien mil"],
    [121000, "ciento veintiún mil", "ciento veintiún mil", "ciento veintiún mil"],
    [200000, "doscientos mil", "doscientos mil", "doscientas mil"],
    [531001, "quinientos treinta y un mil un", "quinientos treinta y un mil uno", "quinientas treinta y un mil una"],
    [999999, "novecientos noventa y nueve mil novecientos noventa y nueve", "novecientos noventa y nueve mil novecientos noventa y nueve", "novecientas noventa y nueve mil novecientas noventa y nueve"],
    [99999, "noventa y nueve mil novecientos noventa y nueve", "noventa y nueve mil novecientos noventa y nueve", "noventa y nueve mil novecientas noventa y nueve"],
  ])("%i", (n, masculine, pronoun, feminine) => {
    expect(m(n)).toBe(masculine);
    expect(alone(n)).toBe(pronoun);
    expect(f(n)).toBe(feminine);
  });

  it("falls back to digits outside 0..999,999", () => {
    expect(m(-1)).toBe("-1");
    expect(m(1_000_000)).toBe("1000000");
    expect(m(1.5)).toBe("1.5");
  });

  it("puts the noun after the count", () => {
    expect(countNoun(1, "pago", "pagos")).toBe("un pago");
    expect(countNoun(21, "pago", "pagos")).toBe("veintiún pagos");
    expect(countNoun(18, "pago", "pagos")).toBe("dieciocho pagos");
    expect(countNoun(1, "hora", "horas", "feminine")).toBe("una hora");
    expect(countNoun(21, "hora", "horas", "feminine")).toBe("veintiuna horas");
    expect(countNoun(0, "pilón", "pilones")).toBe("cero pilones");
  });
});
