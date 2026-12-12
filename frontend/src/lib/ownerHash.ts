/**
 * The owner page keeps its section and period in the URL hash, so a reload
 * stays in place (SPEC 03 section 4.1): "#ventas/week", "#pilon/week",
 * "#celulares/week" (SPEC 06). The period is kept while on another section, so
 * going back to Ventas shows the same one.
 */

import { isPeriod, type Period } from "./summary";

export type OwnerSection = "ventas" | "pilon" | "celulares";

export interface OwnerView {
  section: OwnerSection;
  period: Period;
}

export const DEFAULT_VIEW: OwnerView = { section: "ventas", period: "today" };

export function parseOwnerHash(hash: string): OwnerView {
  const [section, period] = hash.replace(/^#/, "").split("/");
  return {
    section: section === "pilon" || section === "celulares" ? section : "ventas",
    period: isPeriod(period) ? period : DEFAULT_VIEW.period,
  };
}

export function ownerHash(view: OwnerView): string {
  return `#${view.section}/${view.period}`;
}
