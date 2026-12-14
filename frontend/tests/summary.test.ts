import { describe, expect, it, vi } from "vitest";
import {
  barPercent,
  bestDayText,
  bestHourText,
  breakdownLabel,
  comparisonSentence,
  emptyMessage,
  formatPesos,
  hourLabel,
  hourRange,
  hourRangeSpoken,
  paymentsText,
  periodLabel,
  pilonesText,
  shareReport,
  shareText,
  showPilones,
  spokenSummary,
  whatsappUrl,
  type BreakdownRow,
  type Period,
  type Summary,
} from "../src/lib/summary";
import { ownerHash, parseOwnerHash } from "../src/lib/ownerHash";

/** The spec's example: Thursday, December 10, 2026. */
function summary(patch: Partial<Summary> = {}): Summary {
  return {
    period: "today",
    date: { year: 2026, month: 12, day: 10, weekday: 4 },
    start: "2026-12-10T06:00:00+00:00",
    server_now: "2026-12-10T21:30:00+00:00",
    amount_centavos: 235_000,
    payments: 18,
    customers: 12,
    returning_customers: 5,
    new_customers: 7,
    rewards: 2,
    pilon_enabled: true,
    // The "Lo que te quedas" fields start hidden so the older exact texts stay
    // as they were; the SPEC 08 tests set them.
    terminal_fee_estimate: 0,
    terminal_fee_rate: "0.04",
    comparison: { previous_centavos: 205_000, difference_centavos: 30_000, direction: "more" },
    breakdown: [],
    best_hour: 13,
    best_day: null,
    ...patch,
  };
}

const empty = (period: Period) =>
  summary({
    period,
    amount_centavos: 0,
    payments: 0,
    customers: 0,
    returning_customers: 0,
    new_customers: 0,
    rewards: 0,
    comparison: null,
    best_hour: null,
  });

describe("money", () => {
  it.each([
    [0, "$0"],
    [1, "$0.01"],
    [50, "$0.50"],
    [100, "$1"],
    [18_750, "$187.50"],
    [235_000, "$2,350"],
    [235_005, "$2,350.05"],
    [123_456_789_00, "$123,456,789"],
  ])("%i centavos -> %s", (centavos, text) => {
    expect(formatPesos(centavos)).toBe(text);
  });

  it("counts payments", () => {
    expect(paymentsText(1)).toBe("1 pago");
    expect(paymentsText(18)).toBe("18 pagos");
    expect(paymentsText(1250)).toBe("1,250 pagos");
  });
});

describe("period words", () => {
  it("labels each period", () => {
    expect(periodLabel(summary())).toBe("Hoy, jueves 10 de diciembre");
    expect(periodLabel(summary({ period: "week" }))).toBe("Esta semana");
    expect(periodLabel(summary({ period: "month" }))).toBe("Diciembre");
    expect(periodLabel(summary({ period: "year" }))).toBe("2026");
    expect(periodLabel(summary({ date: { year: 2027, month: 3, day: 1, weekday: 1 } }))).toBe("Hoy, lunes 1 de marzo");
  });

  it("says when a period is empty", () => {
    expect(emptyMessage("today")).toBe("Todavía no hay pagos hoy");
    expect(emptyMessage("week")).toBe("Todavía no hay pagos esta semana");
    expect(emptyMessage("month")).toBe("Todavía no hay pagos este mes");
    expect(emptyMessage("year")).toBe("Todavía no hay pagos este año");
  });
});

describe("comparison sentence", () => {
  const cases: Array<[Period, "more" | "less" | "same", string]> = [
    ["today", "more", "Llevas $300 más que ayer a esta hora."],
    ["today", "less", "Llevas $300 menos que ayer a esta hora."],
    ["today", "same", "Vas igual que ayer a esta hora."],
    ["week", "more", "Llevas $300 más que la semana pasada a estas alturas."],
    ["week", "less", "Llevas $300 menos que la semana pasada a estas alturas."],
    ["week", "same", "Vas igual que la semana pasada a estas alturas."],
    ["month", "more", "Llevas $300 más que el mes pasado a estas alturas."],
    ["month", "less", "Llevas $300 menos que el mes pasado a estas alturas."],
    ["month", "same", "Vas igual que el mes pasado a estas alturas."],
    ["year", "more", "Llevas $300 más que el año pasado a estas alturas."],
    ["year", "less", "Llevas $300 menos que el año pasado a estas alturas."],
    ["year", "same", "Vas igual que el año pasado a estas alturas."],
  ];
  it.each(cases)("%s %s", (period, direction, text) => {
    const difference = direction === "same" ? 0 : 30_000;
    expect(
      comparisonSentence({ period, comparison: { previous_centavos: 1, difference_centavos: difference, direction } }),
    ).toBe(text);
  });

  it("shows centavos only when there are some", () => {
    expect(
      comparisonSentence({ period: "today", comparison: { previous_centavos: 0, difference_centavos: 1_050, direction: "more" } }),
    ).toBe("Llevas $10.50 más que ayer a esta hora.");
  });

  it("says nothing when the previous period had no payments", () => {
    expect(comparisonSentence({ period: "today", comparison: null })).toBeNull();
  });
});

describe("pilones, hours, days, breakdown", () => {
  it("pilones", () => {
    expect(pilonesText(2)).toBe("Diste 2 pilones");
    expect(pilonesText(1)).toBe("Diste 1 pilón");
    expect(pilonesText(0)).toBe("No diste pilones");
    expect(showPilones({ pilon_enabled: true, rewards: 0 })).toBe(true);
    expect(showPilones({ pilon_enabled: false, rewards: 0 })).toBe(false);
    expect(showPilones({ pilon_enabled: false, rewards: 3 })).toBe(true);
  });

  it.each([
    [0, "de 12 a 1 de la noche", "de doce a una de la noche", "12 am"],
    [1, "de 1 a 2 de la madrugada", "de una a dos de la madrugada", "1 am"],
    [7, "de 7 a 8 de la mañana", "de siete a ocho de la mañana", "7 am"],
    [11, "de 11 a 12 de la mañana", "de once a doce de la mañana", "11 am"],
    [12, "de 12 a 1 de la tarde", "de doce a una de la tarde", "12 pm"],
    [13, "de 1 a 2 de la tarde", "de una a dos de la tarde", "1 pm"],
    [18, "de 6 a 7 de la tarde", "de seis a siete de la tarde", "6 pm"],
    [19, "de 7 a 8 de la noche", "de siete a ocho de la noche", "7 pm"],
    [23, "de 11 a 12 de la noche", "de once a doce de la noche", "11 pm"],
  ])("hour %i", (hour, shown, said, label) => {
    expect(hourRange(hour)).toBe(shown);
    expect(hourRangeSpoken(hour)).toBe(said);
    expect(hourLabel(hour)).toBe(label);
  });

  it("best moment sentences", () => {
    expect(bestHourText({ best_hour: 13 })).toBe("Tu mejor hora: de 1 a 2 de la tarde.");
    expect(bestDayText({ best_day: 6 })).toBe("Tu mejor día: sábado.");
    expect(bestHourText({ best_hour: null })).toBeNull();
    expect(bestDayText({ best_day: null })).toBeNull();
  });

  const row = (key: number, amount = 0, extra: Partial<BreakdownRow> = {}): BreakdownRow => ({
    key,
    amount_centavos: amount,
    payments: amount ? 1 : 0,
    future: false,
    ...extra,
  });

  it("labels breakdown rows", () => {
    expect(breakdownLabel("today", row(13))).toBe("1 pm");
    expect(breakdownLabel("week", row(1))).toBe("Lunes");
    expect(breakdownLabel("week", row(7))).toBe("Domingo");
    expect(breakdownLabel("month", row(5, 0, { from_day: 29, to_day: 31 }))).toBe("29 al 31");
    expect(breakdownLabel("year", row(9))).toBe("Septiembre");
  });

  it("bar widths: relative to the largest, zero when everything is zero", () => {
    const rows = [row(1, 10_000), row(2, 5_000), row(3, 0), row(4, 1)];
    expect(rows.map((r) => barPercent(r.amount_centavos, rows))).toEqual([100, 50, 0, 2]);
    const zeros = [row(1), row(2)];
    expect(zeros.map((r) => barPercent(r.amount_centavos, zeros))).toEqual([0, 0]);
    expect(barPercent(0, [])).toBe(0);
  });
});

describe("spoken summary", () => {
  it("today, every part (the spec's example)", () => {
    expect(spokenSummary(summary())).toEqual([
      "Hoy recibiste dos mil trescientos cincuenta pesos en dieciocho pagos.",
      "Llevas trescientos pesos más que ayer a esta hora.",
      "Tuviste doce clientes. Cinco regresaron.",
      "Diste dos pilones.",
      "Tu mejor hora fue de una a dos de la tarde.",
    ]);
  });

  it("week, month and year open with their period and say the best day", () => {
    const week = summary({
      period: "week",
      comparison: { previous_centavos: 0, difference_centavos: 18_750, direction: "less" },
      best_day: 6,
    });
    expect(spokenSummary(week)).toEqual([
      "Esta semana recibiste dos mil trescientos cincuenta pesos en dieciocho pagos.",
      "Llevas ciento ochenta y siete pesos con cincuenta centavos menos que la semana pasada a estas alturas.",
      "Tuviste doce clientes. Cinco regresaron.",
      "Diste dos pilones.",
      "Tu mejor hora fue de una a dos de la tarde.",
      "Tu mejor día fue el sábado.",
    ]);
    const month = summary({
      period: "month",
      comparison: { previous_centavos: 1, difference_centavos: 0, direction: "same" },
      best_hour: null,
      best_day: 2,
    });
    expect(spokenSummary(month)).toEqual([
      "Este mes recibiste dos mil trescientos cincuenta pesos en dieciocho pagos.",
      "Vas igual que el mes pasado a estas alturas.",
      "Tuviste doce clientes. Cinco regresaron.",
      "Diste dos pilones.",
      "Tu mejor día de la semana fue el martes.",
    ]);
    const year = summary({ period: "year", amount_centavos: 100_000_000, payments: 21, best_hour: null, best_day: 7 });
    expect(spokenSummary(year)[0]).toBe("Este año recibiste un millón de pesos en veintiún pagos.");
    expect(spokenSummary(year)[1]).toBe("Llevas trescientos pesos más que el año pasado a estas alturas.");
    expect(spokenSummary(year).at(-1)).toBe("Tu mejor día de la semana fue el domingo.");
  });

  it("leaves out what does not apply, with singulars", () => {
    const one = summary({
      amount_centavos: 18_700,
      payments: 1,
      customers: 1,
      returning_customers: 1,
      new_customers: 0,
      rewards: 1,
      comparison: null,
      best_hour: null,
    });
    expect(spokenSummary(one)).toEqual([
      "Hoy recibiste ciento ochenta y siete pesos en un pago.",
      "Tuviste un cliente. Uno regresó.",
      "Diste un pilón.",
    ]);
    const none = summary({ returning_customers: 0, new_customers: 12, rewards: 0, comparison: null, best_hour: null });
    expect(spokenSummary(none)).toEqual([
      "Hoy recibiste dos mil trescientos cincuenta pesos en dieciocho pagos.",
      "Tuviste doce clientes.",
    ]);
  });

  it.each([
    ["today", "Todavía no hay pagos hoy."],
    ["week", "Todavía no hay pagos esta semana."],
    ["month", "Todavía no hay pagos este mes."],
    ["year", "Todavía no hay pagos este año."],
  ] as const)("empty %s", (period, text) => {
    expect(spokenSummary(empty(period))).toEqual([text]);
  });
});

describe("WhatsApp report", () => {
  it("has every line (the spec's example)", () => {
    expect(shareText("Puesto Jefe", summary())).toBe(
      [
        "Puesto Jefe",
        "Hoy, jueves 10 de diciembre",
        "",
        "Recibiste $2,350 en 18 pagos",
        "$300 más que ayer a esta hora",
        "",
        "Clientes: 12",
        "Regresaron: 5",
        "Nuevos: 7",
        "Pilones: 2",
        "Mejor hora: de 1 a 2 de la tarde",
        "",
        "Solo lo cobrado con el código de Marchante.",
      ].join("\n"),
    );
  });

  it("omits the lines that do not apply", () => {
    const text = shareText(
      "  Fonda Lupita  ",
      summary({ period: "month", comparison: null, pilon_enabled: false, rewards: 0, best_hour: null, best_day: null }),
    );
    expect(text).toBe(
      [
        "Fonda Lupita",
        "Diciembre",
        "",
        "Recibiste $2,350 en 18 pagos",
        "",
        "Clientes: 12",
        "Regresaron: 5",
        "Nuevos: 7",
        "",
        "Solo lo cobrado con el código de Marchante.",
      ].join("\n"),
    );
  });

  it("week with both best lines, less and same comparisons", () => {
    const week = shareText(
      "Pollería",
      summary({ period: "week", best_day: 6, comparison: { previous_centavos: 1, difference_centavos: 1_050, direction: "less" } }),
    );
    expect(week.split("\n")).toContain("$10.50 menos que la semana pasada a estas alturas");
    expect(week.split("\n")).toContain("Mejor hora: de 1 a 2 de la tarde");
    expect(week.split("\n")).toContain("Mejor día: sábado");
    const same = shareText("P", summary({ period: "year", comparison: { previous_centavos: 1, difference_centavos: 0, direction: "same" } }));
    expect(same.split("\n")).toContain("Igual que el año pasado a estas alturas");
  });

  it("empty period", () => {
    expect(shareText("Puesto Jefe", empty("week"))).toBe(
      ["Puesto Jefe", "Esta semana", "", "Todavía no hay pagos esta semana", "", "Solo lo cobrado con el código de Marchante."].join("\n"),
    );
  });

  it("never contains a link, markdown or a token", () => {
    for (const s of [summary(), empty("today"), summary({ period: "year", best_day: 1 })]) {
      const text = shareText("Puesto Jefe", s);
      expect(text).not.toMatch(/https?:|www\.|wa\.me|\/dueno\/|\/caja\/|:\/\//i);
      expect(text).not.toMatch(/[*_~`#]/);
    }
  });
});

describe("WhatsApp report: Lo que te quedas (SPEC 08)", () => {
  const feeLine = "Con terminal habrías pagado cerca de $94 en comisiones (aproximado). Con CoDi: $0.";

  it("adds the terminal line before the footer when the estimate shows", () => {
    const lines = shareText("Puesto Jefe", summary({ terminal_fee_estimate: 9_400 })).split("\n");
    expect(lines.slice(-4)).toEqual(["", feeLine, "", "Solo lo cobrado con el código de Marchante."]);
  });

  it("leaves it out below one centavo", () => {
    const text = shareText("Puesto Jefe", summary({ terminal_fee_estimate: 0 }));
    expect(text).not.toContain("terminal");
    expect(text).not.toContain("Con CoDi");
  });
});

describe("share", () => {
  it("uses the phone's share sheet when there is one", async () => {
    const share = vi.fn(async () => undefined);
    const open = vi.fn();
    expect(await shareReport("hola\nmundo", { share, open })).toBe("shared");
    expect(share).toHaveBeenCalledWith({ text: "hola\nmundo" });
    expect(open).not.toHaveBeenCalled();
  });

  it("falls back to WhatsApp when navigator.share is missing", async () => {
    const open = vi.fn();
    expect(await shareReport("Recibiste $2,350\nClientes: 12", { open })).toBe("whatsapp");
    expect(open).toHaveBeenCalledWith("https://wa.me/?text=Recibiste%20%242%2C350%0AClientes%3A%2012");
    expect(whatsappUrl("a&b")).toBe("https://wa.me/?text=a%26b");
  });

  it("closing the share sheet is not an error and opens nothing", async () => {
    const abort = Object.assign(new Error("closed"), { name: "AbortError" });
    const open = vi.fn();
    expect(await shareReport("x", { share: async () => Promise.reject(abort), open })).toBe("cancelled");
    expect(open).not.toHaveBeenCalled();
  });

  it("a refused share sheet falls back to WhatsApp", async () => {
    const refused = Object.assign(new Error("no"), { name: "NotAllowedError" });
    const open = vi.fn();
    expect(await shareReport("x", { share: async () => Promise.reject(refused), open })).toBe("whatsapp");
    expect(open).toHaveBeenCalledOnce();
  });
});

describe("owner page hash", () => {
  it.each([
    ["", { section: "inicio", period: "today" }],
    ["#ventas/week", { section: "ventas", period: "week" }],
    ["#pilon/year", { section: "pilon", period: "year" }],
    ["#pilon", { section: "pilon", period: "today" }],
    ["#cualquier/cosa", { section: "inicio", period: "today" }],
    ["#celulares/month", { section: "celulares", period: "month" }],
  ])("%s", (hash, view) => {
    expect(parseOwnerHash(hash)).toEqual(view);
  });

  it("round-trips", () => {
    expect(ownerHash({ section: "pilon", period: "month" })).toBe("#pilon/month");
    expect(parseOwnerHash(ownerHash({ section: "ventas", period: "year" }))).toEqual({ section: "ventas", period: "year" });
  });
});
