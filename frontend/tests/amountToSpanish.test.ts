import { describe, expect, it } from "vitest";
import { amountToSpanish } from "../src/lib/amountToSpanish";

describe("amountToSpanish", () => {
  // SPEC 01, section 7.4 — required table.
  it.each([
    [1, "un centavo"],
    [50, "cincuenta centavos"],
    [100, "un peso"],
    [2100, "veintiún pesos"],
    [10000, "cien pesos"],
    [10100, "ciento un pesos"],
    [18700, "ciento ochenta y siete pesos"],
    [18750, "ciento ochenta y siete pesos con cincuenta centavos"],
    [100000, "mil pesos"],
    [100001, "mil pesos con un centavo"],
    [250000, "dos mil quinientos pesos"],
    [100000000, "un millón de pesos"],
  ])("%i -> %s", (centavos, text) => {
    expect(amountToSpanish(centavos)).toBe(text);
  });

  it.each([
    [0, "cero pesos"],
    [2121, "veintiún pesos con veintiún centavos"],
    [3100, "treinta y un pesos"],
    [99999, "novecientos noventa y nueve pesos con noventa y nueve centavos"],
    [2100000, "veintiún mil pesos"],
    [10100000, "ciento un mil pesos"],
    [15000000, "ciento cincuenta mil pesos"],
    [200000000, "dos millones de pesos"],
    [2100000000, "veintiún millones de pesos"],
    [110000000, "un millón cien mil pesos"],
    [123456789, "un millón doscientos treinta y cuatro mil quinientos sesenta y siete pesos con ochenta y nueve centavos"],
    [99999999999, "novecientos noventa y nueve millones novecientos noventa y nueve mil novecientos noventa y nueve pesos con noventa y nueve centavos"],
    [1600, "dieciséis pesos"],
    [2200, "veintidós pesos"],
  ])("extra case %i -> %s", (centavos, text) => {
    expect(amountToSpanish(centavos)).toBe(text);
  });

  it("falls back to digits above 999,999,999.99 pesos", () => {
    expect(amountToSpanish(100000000000)).toBe("1,000,000,000 pesos");
    expect(amountToSpanish(100000000005)).toBe("1,000,000,000 pesos con 5 centavos");
  });
});
