import { describe, expect, it } from "vitest";
import { countToSpanishFeminine } from "../src/lib/countToSpanish";

describe("countToSpanishFeminine", () => {
  // SPEC 02 section 5.3: purchases ("compras") are counted in the feminine.
  it.each([
    [1, "una"],
    [2, "dos"],
    [3, "tres"],
    [4, "cuatro"],
    [5, "cinco"],
    [6, "seis"],
    [7, "siete"],
    [8, "ocho"],
    [9, "nueve"],
    [10, "diez"],
    [11, "once"],
    [12, "doce"],
    [13, "trece"],
    [14, "catorce"],
    [15, "quince"],
    [16, "dieciséis"],
    [17, "diecisiete"],
    [18, "dieciocho"],
    [19, "diecinueve"],
    [20, "veinte"],
  ])("%i -> %s", (n, word) => {
    expect(countToSpanishFeminine(n)).toBe(word);
  });

  it("falls back to digits outside 1..20", () => {
    expect(countToSpanishFeminine(0)).toBe("0");
    expect(countToSpanishFeminine(21)).toBe("21");
    expect(countToSpanishFeminine(2.5)).toBe("2.5");
  });
});
