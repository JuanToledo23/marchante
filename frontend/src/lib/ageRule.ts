import type { PaymentEvent } from "./types";

/** A payment older than this when it reaches the page is listed silently. */
export const MAX_SPOKEN_AGE_SECONDS = 120;

/**
 * Age in seconds: server_now - age_reference_at. The server picks the reference
 * (received_at for a webhook payment, so the voice never depends on pey's clock;
 * paid_at for a recovered one), so the page applies one rule. Without it (an
 * older event shape) received_at is used, the stage 1 rule.
 */
export function paymentAgeSeconds(event: PaymentEvent): number | null {
  const since = event.age_reference_at ?? event.received_at;
  if (!event.server_now || !since) return null;
  const now = Date.parse(event.server_now);
  const then = Date.parse(since);
  if (Number.isNaN(now) || Number.isNaN(then)) return null;
  return (now - then) / 1000;
}

/** "speak" when age <= 120 s (or unknown), otherwise "silent" (label "Llegó sin conexión"). */
export function classifyPayment(event: PaymentEvent): "speak" | "silent" {
  const age = paymentAgeSeconds(event);
  if (age === null) return "speak";
  return age <= MAX_SPOKEN_AGE_SECONDS ? "speak" : "silent";
}
