import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import type { Summary } from "../src/lib/summary";
import { TerminalFeeCard } from "../src/pages/SalesSection";

const summary = (patch: Partial<Summary>): Summary => ({
  period: "today",
  date: { year: 2026, month: 12, day: 10, weekday: 4 },
  start: "2026-12-10T06:00:00+00:00",
  server_now: "2026-12-10T21:30:00+00:00",
  amount_centavos: 235_000,
  payments: 18,
  customers: 12,
  returning_customers: 5,
  new_customers: 7,
  rewards: 0,
  pilon_enabled: false,
  terminal_fee_estimate: 9_400,
  terminal_fee_rate: "0.04",
  comparison: null,
  breakdown: [],
  best_hour: null,
  best_day: null,
  ...patch,
});

const text = (html: string) => html.replace(/<[^>]+>/g, " ").replace(/\s+/g, " ").trim();

describe("Lo que te quedas card (SPEC 08)", () => {
  it("shows the copy, the estimate as the big number and the rate from the API", () => {
    const html = renderToStaticMarkup(<TerminalFeeCard summary={summary({})} />);
    expect(text(html)).toBe(
      "Lo que te quedas " +
        "Cobraste $2,350 con CoDi. Con una terminal habrías pagado cerca de $94 en comisiones. Aquí pagaste $0. " +
        "Cálculo aproximado: usa una comisión promedio de 4%, parecida a la de las terminales más usadas.",
    );
    expect(html).toContain('<strong class="terminal-fee-amount">$94</strong>');
    const other = renderToStaticMarkup(<TerminalFeeCard summary={summary({ terminal_fee_rate: "0.035" })} />);
    expect(text(other)).toContain("comisión promedio de 3.5%");
  });

  it("formats small estimates with centavos and large ones in whole pesos", () => {
    const small = renderToStaticMarkup(<TerminalFeeCard summary={summary({ amount_centavos: 23_700, terminal_fee_estimate: 948 })} />);
    expect(small).toContain(">$9.48</strong>");
    const large = renderToStaticMarkup(<TerminalFeeCard summary={summary({ amount_centavos: 3_126_250, terminal_fee_estimate: 125_050 })} />);
    expect(large).toContain(">$1,251</strong>");
  });

  it("renders nothing below one centavo", () => {
    expect(renderToStaticMarkup(<TerminalFeeCard summary={summary({ amount_centavos: 12, terminal_fee_estimate: 0 })} />)).toBe("");
  });
});
