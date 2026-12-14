/**
 * Self-service signup (SPEC 10): the "Ayuda" link and the "Para empezar"
 * checklist, as pure functions so their rules are unit-tested.
 */

import { useEffect, useState } from "react";
import { api } from "./api";

// --- "Ayuda" ---------------------------------------------------------------------

export const NO_STALL_YET = "todavía sin puesto";

/**
 * The WhatsApp link of the "Ayuda" button, or null when SUPPORT_WHATSAPP_E164 is
 * not set. The message names the step and the stall only: never a phone, a
 * CLABE or a token.
 */
export function helpLink(number: string | null | undefined, step: string, stallName?: string | null): string | null {
  const digits = (number ?? "").replace(/\D/g, "");
  if (!digits) return null;
  const message = `Hola, necesito ayuda con Marchante. Estoy en: ${step}. Mi puesto: ${stallName || NO_STALL_YET}.`;
  return `https://wa.me/${digits}?text=${encodeURIComponent(message)}`;
}

let supportNumber: Promise<string | null> | null = null;

/** The support number from GET /api/public/config, asked once per page load. */
export function useSupportNumber(): string | null {
  const [number, setNumber] = useState<string | null>(null);
  useEffect(() => {
    let alive = true;
    supportNumber ??= api
      .publicConfig()
      .then((c) => c.support_whatsapp)
      .catch(() => {
        supportNumber = null; // ask again on the next screen
        return null;
      });
    void supportNumber.then((n) => alive && setNumber(n));
    return () => {
      alive = false;
    };
  }, []);
  return number;
}

// --- "Para empezar" ------------------------------------------------------------------

export interface Checklist {
  account: boolean;
  first_payment: boolean;
  cartel: boolean;
  pilon: boolean;
  workers: boolean;
}

export type ChecklistKey = keyof Checklist;

export interface ChecklistRow {
  key: ChecklistKey;
  label: string;
  done: boolean;
  /** Rows 2 to 5 wait for row 1. */
  disabled: boolean;
  hint?: string;
}

export const FIRST_PAYMENT_HINT = "Imprime tu cartel o ábrelo en otro celular y págate $1 desde tu banco.";

const LABELS: [ChecklistKey, string][] = [
  ["account", "Tu cuenta para recibir"],
  ["first_payment", "Tu primer cobro"],
  ["cartel", "Tu cartel"],
  ["pilon", "Tu pilón"],
  ["workers", "Celulares de tus trabajadores (opcional)"],
];

export function checklistRows(c: Checklist): ChecklistRow[] {
  return LABELS.map(([key, label]) => ({
    key,
    label,
    done: c[key],
    disabled: key !== "account" && !c.account,
    hint: key === "first_payment" && !c.first_payment ? FIRST_PAYMENT_HINT : undefined,
  }));
}

/** Rows 1 to 4 done: the list collapses to "Todo listo." (row 5 is optional). */
export function checklistComplete(c: Checklist): boolean {
  return c.account && c.first_payment && c.cartel && c.pilon;
}
