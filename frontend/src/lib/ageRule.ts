import type { PaymentEvent } from "./types";

/** A payment older than this when it reaches the page is listed silently. */
export const MAX_SPOKEN_AGE_SECONDS = 120;

/** Age in seconds measured entirely on the server clock (server_now - received_at). */
export function paymentAgeSeconds(event: PaymentEvent): number | null {
  if (!event.server_now || !event.received_at) return null;
  const now = Date.parse(event.server_now);
  const received = Date.parse(event.received_at);
  if (Number.isNaN(now) || Number.isNaN(received)) return null;
  return (now - received) / 1000;
}

/** "speak" when age <= 120 s (or unknown), otherwise "silent" (label "Llegó sin conexión"). */
export function classifyPayment(event: PaymentEvent): "speak" | "silent" {
  const age = paymentAgeSeconds(event);
  if (age === null) return "speak";
  return age <= MAX_SPOKEN_AGE_SECONDS ? "speak" : "silent";
}
