/**
 * The owner's sales panel (SPEC 03): every word on the Ventas screen, in the
 * spoken summary and in the WhatsApp report is composed here from the numbers
 * the API returns. Pure functions, no DOM.
 */

import { amountToSpanish } from "./amountToSpanish";
import { countNoun, countToSpanish } from "./numberToSpanish";

export type Period = "today" | "week" | "month" | "year";

export const PERIODS: ReadonlyArray<{ key: Period; button: string }> = [
  { key: "today", button: "Hoy" },
  { key: "week", button: "Semana" },
  { key: "month", button: "Mes" },
  { key: "year", button: "Año" },
];

export function isPeriod(value: unknown): value is Period {
  return PERIODS.some((p) => p.key === value);
}

export interface BreakdownRow {
  /** Hour 0..23 (today), ISO weekday 1..7 (week), week of the month 1..5 (month), month 1..12 (year). */
  key: number;
  amount_centavos: number;
  payments: number;
  /** Not started yet: shown empty. */
  future: boolean;
  /** Month rows only. */
  from_day?: number;
  to_day?: number;
}

export interface Comparison {
  previous_centavos: number;
  difference_centavos: number;
  direction: "more" | "less" | "same";
}

/** GET /api/owner/{token}/summary. Numbers and keys only; no payer data. */
export interface Summary {
  period: Period;
  /** Today's date in Mexico City; weekday is ISO (1 = Monday). */
  date: { year: number; month: number; day: number; weekday: number };
  start: string;
  server_now: string;
  amount_centavos: number;
  payments: number;
  customers: number;
  returning_customers: number;
  new_customers: number;
  rewards: number;
  pilon_enabled: boolean;
  /** "Lo que te quedas" (SPEC 08): centavos a card terminal would have charged on amount_centavos. */
  terminal_fee_estimate: number;
  /** The rate behind it, as an exact decimal string ("0.04"). Never hardcoded here. */
  terminal_fee_rate: string;
  /** Null when the previous period had no payments at all. */
  comparison: Comparison | null;
  breakdown: BreakdownRow[];
  best_hour: number | null;
  best_day: number | null;
}

// Index 1 = Monday (ISO), index 1 = January.
const WEEKDAYS = ["", "lunes", "martes", "miércoles", "jueves", "viernes", "sábado", "domingo"];
const MONTHS = [
  "", "enero", "febrero", "marzo", "abril", "mayo", "junio",
  "julio", "agosto", "septiembre", "octubre", "noviembre", "diciembre",
];

const capitalize = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);

export const weekdayName = (isoWeekday: number) => WEEKDAYS[isoWeekday] ?? "";
export const monthName = (month: number) => MONTHS[month] ?? "";

// --- Money and counts -------------------------------------------------------------

const wholePesos = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
  minimumFractionDigits: 0,
  maximumFractionDigits: 0,
});
const withCentavos = new Intl.NumberFormat("es-MX", {
  style: "currency",
  currency: "MXN",
  minimumFractionDigits: 2,
  maximumFractionDigits: 2,
});

/** "$2,350", or "$2,350.50" only when there are centavos. */
export function formatPesos(centavos: number): string {
  return centavos % 100 === 0 ? wholePesos.format(centavos / 100) : withCentavos.format(centavos / 100);
}

const count = (n: number) => n.toLocaleString("es-MX");

/** "18 pagos", "1 pago". */
export function paymentsText(n: number): string {
  return `${count(n)} ${n === 1 ? "pago" : "pagos"}`;
}

// --- Period words -------------------------------------------------------------------

/** "Hoy, jueves 10 de diciembre", "Esta semana", "Diciembre", "2026". */
export function periodLabel(s: Pick<Summary, "period" | "date">): string {
  const { year, month, day, weekday } = s.date;
  switch (s.period) {
    case "today":
      return `Hoy, ${weekdayName(weekday)} ${day} de ${monthName(month)}`;
    case "week":
      return "Esta semana";
    case "month":
      return capitalize(monthName(month));
    case "year":
      return String(year);
  }
}

/** "hoy", "esta semana", "este mes", "este año". */
const WHEN: Record<Period, string> = {
  today: "hoy",
  week: "esta semana",
  month: "este mes",
  year: "este año",
};

/** "Todavía no hay pagos hoy". */
export function emptyMessage(period: Period): string {
  return `Todavía no hay pagos ${WHEN[period]}`;
}

/** What the comparison measures against, at the same point in time. */
const AGAINST: Record<Period, string> = {
  today: "que ayer a esta hora",
  week: "que la semana pasada a estas alturas",
  month: "que el mes pasado a estas alturas",
  year: "que el año pasado a estas alturas",
};

export function isEmpty(s: Pick<Summary, "payments">): boolean {
  return s.payments === 0;
}

/** "Llevas $300 más que ayer a esta hora.", or null when there is nothing to compare with. */
export function comparisonSentence(s: Pick<Summary, "period" | "comparison">): string | null {
  const c = s.comparison;
  if (!c) return null;
  if (c.direction === "same") return `Vas igual ${AGAINST[s.period]}.`;
  return `Llevas ${formatPesos(c.difference_centavos)} ${c.direction === "more" ? "más" : "menos"} ${AGAINST[s.period]}.`;
}

/** The pilón figure is hidden when the pilón is off and none was given. */
export function showPilones(s: Pick<Summary, "pilon_enabled" | "rewards">): boolean {
  return s.pilon_enabled || s.rewards > 0;
}

/** "Diste 2 pilones", "Diste 1 pilón", "No diste pilones". */
export function pilonesText(rewards: number): string {
  if (rewards === 0) return "No diste pilones";
  return `Diste ${count(rewards)} ${rewards === 1 ? "pilón" : "pilones"}`;
}

// --- Hours ----------------------------------------------------------------------------

const twelveHour = (hour: number) => hour % 12 || 12;

/** The part of the day an hour starts in, as said in Mexico. */
function partOfDay(hour: number): string {
  if (hour >= 1 && hour <= 5) return "de la madrugada";
  if (hour >= 6 && hour <= 11) return "de la mañana";
  if (hour >= 12 && hour <= 18) return "de la tarde";
  return "de la noche"; // 19..23 and midnight
}

/** "de 1 a 2 de la tarde" for hour 13. */
export function hourRange(hour: number): string {
  return `de ${twelveHour(hour)} a ${twelveHour(hour + 1)} ${partOfDay(hour)}`;
}

/** "de una a dos de la tarde": hours are feminine ("la una"). */
export function hourRangeSpoken(hour: number): string {
  const word = (h: number) => countToSpanish(twelveHour(h), { gender: "feminine" });
  return `de ${word(hour)} a ${word(hour + 1)} ${partOfDay(hour)}`;
}

/** Breakdown label for an hour: "1 pm", "12 am". */
export function hourLabel(hour: number): string {
  return `${twelveHour(hour)} ${hour < 12 ? "am" : "pm"}`;
}

// --- Breakdown ----------------------------------------------------------------------------

export const BREAKDOWN_TITLE: Record<Period, string> = {
  today: "Por hora",
  week: "Por día",
  month: "Por semana",
  year: "Por mes",
};

export function breakdownLabel(period: Period, row: BreakdownRow): string {
  switch (period) {
    case "today":
      return hourLabel(row.key);
    case "week":
      return capitalize(weekdayName(row.key));
    case "month":
      return `${row.from_day} al ${row.to_day}`;
    case "year":
      return capitalize(monthName(row.key));
  }
}

/** Bar width in percent of the largest row. All zero: no bars, never a division by zero. */
export function barPercent(amount: number, rows: BreakdownRow[]): number {
  const max = Math.max(0, ...rows.map((r) => r.amount_centavos));
  if (max <= 0 || amount <= 0) return 0;
  return Math.max(2, Math.round((amount / max) * 100));
}

// --- Best moment ------------------------------------------------------------------------

export function bestHourText(s: Pick<Summary, "best_hour">): string | null {
  return s.best_hour === null ? null : `Tu mejor hora: ${hourRange(s.best_hour)}.`;
}

export function bestDayText(s: Pick<Summary, "best_day">): string | null {
  return s.best_day === null ? null : `Tu mejor día: ${weekdayName(s.best_day)}.`;
}

// --- "Lo que te quedas" (SPEC 08) ----------------------------------------------------

/** The card, the report line and the spoken sentence exist only from $0.01 up. */
export function showTerminalFee(s: Pick<Summary, "terminal_fee_estimate">): boolean {
  return s.terminal_fee_estimate >= 1;
}

/** The estimate as shown: whole pesos (half up) from $10, exact centavos below. */
export function terminalFeeShownCentavos(centavos: number): number {
  return centavos >= 1000 ? Math.floor((centavos + 50) / 100) * 100 : centavos;
}

/** "$94", "$1,250", "$9.48", "$0.01". */
export function formatTerminalFee(centavos: number): string {
  const shown = terminalFeeShownCentavos(centavos);
  return centavos >= 1000 ? wholePesos.format(shown / 100) : withCentavos.format(shown / 100);
}

/** "0.04" -> "4%", "0.035" -> "3.5%". */
export function ratePercent(rate: string): string {
  const percent = Math.round(Number(rate) * 10_000) / 100;
  return `${percent.toLocaleString("es-MX", { maximumFractionDigits: 2 })}%`;
}

export const TERMINAL_FEE_TITLE = "Lo que te quedas";

/** The card's body around the dominant number: before, the number, after. */
export function terminalFeeBody(s: Pick<Summary, "amount_centavos" | "terminal_fee_estimate">) {
  return {
    before: `Cobraste ${formatPesos(s.amount_centavos)} con CoDi. Con una terminal habrías pagado cerca de`,
    amount: formatTerminalFee(s.terminal_fee_estimate),
    after: "en comisiones. Aquí pagaste $0.",
  };
}

export function terminalFeeNote(s: Pick<Summary, "terminal_fee_rate">): string {
  return `Cálculo aproximado: usa una comisión promedio de ${ratePercent(s.terminal_fee_rate)}, parecida a la de las terminales más usadas.`;
}

// --- Spoken summary (SPEC 03 section 4.4) ---------------------------------------------------

const OPENING: Record<Period, string> = {
  today: "Hoy",
  week: "Esta semana",
  month: "Este mes",
  year: "Este año",
};

/** One string per sentence group, spoken in order; parts that do not apply are left out. */
export function spokenSummary(s: Summary): string[] {
  if (isEmpty(s)) return [`${emptyMessage(s.period)}.`];
  const parts = [
    `${OPENING[s.period]} recibiste ${amountToSpanish(s.amount_centavos)} en ${countNoun(s.payments, "pago", "pagos")}.`,
  ];
  const c = s.comparison;
  if (c) {
    parts.push(
      c.direction === "same"
        ? `Vas igual ${AGAINST[s.period]}.`
        : `Llevas ${amountToSpanish(c.difference_centavos)} ${c.direction === "more" ? "más" : "menos"} ${AGAINST[s.period]}.`,
    );
  }
  let customers = `Tuviste ${countNoun(s.customers, "cliente", "clientes")}.`;
  if (s.returning_customers > 0) {
    const who = capitalize(countToSpanish(s.returning_customers, { gender: "masculine" }));
    customers += ` ${who} ${s.returning_customers === 1 ? "regresó" : "regresaron"}.`;
  }
  parts.push(customers);
  if (s.rewards > 0) parts.push(`Diste ${countNoun(s.rewards, "pilón", "pilones")}.`);
  if (s.best_hour !== null) parts.push(`Tu mejor hora fue ${hourRangeSpoken(s.best_hour)}.`);
  if (s.best_day !== null) {
    // A week has one Saturday; a month or a year adds up all of them.
    const which = s.period === "week" ? "Tu mejor día" : "Tu mejor día de la semana";
    parts.push(`${which} fue el ${weekdayName(s.best_day)}.`);
  }
  if (showTerminalFee(s)) {
    const fee = amountToSpanish(terminalFeeShownCentavos(s.terminal_fee_estimate));
    parts.push(`Con una terminal habrías pagado cerca de ${fee} en comisiones.`);
  }
  return parts;
}

// --- WhatsApp report (SPEC 03 section 4.5) -------------------------------------------------

export const REPORT_FOOTER = "Solo lo cobrado con el código de Marchante.";

/**
 * Plain text, line breaks only. Never a link, a token or anything about a payer:
 * it is built only from the stall name and the period's totals.
 */
export function shareText(stallName: string, s: Summary): string {
  const lines = [stallName.trim(), periodLabel(s), ""];
  if (isEmpty(s)) {
    lines.push(emptyMessage(s.period), "", REPORT_FOOTER);
    return lines.join("\n");
  }
  lines.push(`Recibiste ${formatPesos(s.amount_centavos)} en ${paymentsText(s.payments)}`);
  const c = s.comparison;
  if (c) {
    lines.push(
      c.direction === "same"
        ? capitalize(`igual ${AGAINST[s.period]}`)
        : `${formatPesos(c.difference_centavos)} ${c.direction === "more" ? "más" : "menos"} ${AGAINST[s.period]}`,
    );
  }
  lines.push("", `Clientes: ${count(s.customers)}`, `Regresaron: ${count(s.returning_customers)}`, `Nuevos: ${count(s.new_customers)}`);
  if (showPilones(s)) lines.push(`Pilones: ${count(s.rewards)}`);
  if (s.best_hour !== null) lines.push(`Mejor hora: ${hourRange(s.best_hour)}`);
  if (s.best_day !== null) lines.push(`Mejor día: ${weekdayName(s.best_day)}`);
  if (showTerminalFee(s)) {
    lines.push(
      "",
      `Con terminal habrías pagado cerca de ${formatTerminalFee(s.terminal_fee_estimate)} en comisiones (aproximado). Con CoDi: $0.`,
    );
  }
  lines.push("", REPORT_FOOTER);
  return lines.join("\n");
}

export interface ShareEnv {
  share?: (data: { text: string }) => Promise<void>;
  open: (url: string) => void;
}

export function whatsappUrl(text: string): string {
  return `https://wa.me/?text=${encodeURIComponent(text)}`;
}

/**
 * The phone's share sheet when there is one (WhatsApp included); otherwise
 * WhatsApp directly. Closing the share sheet is not an error.
 */
export async function shareReport(text: string, env: ShareEnv): Promise<"shared" | "cancelled" | "whatsapp"> {
  if (env.share) {
    try {
      await env.share({ text });
      return "shared";
    } catch (err) {
      if (err instanceof Error && err.name === "AbortError") return "cancelled";
      // Share sheet refused (for example, not allowed here): fall back to WhatsApp.
    }
  }
  env.open(whatsappUrl(text));
  return "whatsapp";
}
