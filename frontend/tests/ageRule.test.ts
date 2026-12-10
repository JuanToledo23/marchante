import { describe, expect, it } from "vitest";
import { MAX_SPOKEN_AGE_SECONDS, classifyPayment, paymentAgeSeconds } from "../src/lib/ageRule";
import type { PaymentEvent } from "../src/lib/types";

const NO_PILON = {
  pilon_position: null,
  pilon_every: null,
  pilon_reward: false,
  say_progress: true,
  age_reference_at: null,
};

const at = (receivedAt: string, serverNow: string, paidAt: string | null = null): PaymentEvent => ({
  id: 1,
  amount_centavos: 100,
  bank_name: null,
  paid_at: paidAt,
  received_at: receivedAt,
  server_now: serverNow,
  ...NO_PILON,
});

describe("120-second age rule", () => {
  it("is one named constant of 120 s", () => {
    expect(MAX_SPOKEN_AGE_SECONDS).toBe(120);
  });

  it("speaks a fresh payment", () => {
    expect(classifyPayment(at("2026-12-09T18:00:00Z", "2026-12-09T18:00:01Z"))).toBe("speak");
  });

  it("speaks exactly at 120 s", () => {
    const e = at("2026-12-09T18:00:00Z", "2026-12-09T18:02:00Z");
    expect(paymentAgeSeconds(e)).toBe(120);
    expect(classifyPayment(e)).toBe("speak");
  });

  it("lists silently after 120 s", () => {
    expect(classifyPayment(at("2026-12-09T18:00:00Z", "2026-12-09T18:02:00.001Z"))).toBe("silent");
    expect(classifyPayment(at("2026-12-09T18:00:00Z", "2026-12-09T19:00:00Z"))).toBe("silent");
  });

  it("uses only the server clock (timezone offsets included)", () => {
    expect(classifyPayment(at("2026-12-09T12:00:00-06:00", "2026-12-09T18:01:00+00:00"))).toBe("speak");
  });

  it("speaks when the age cannot be computed", () => {
    expect(classifyPayment({ ...at("x", "y") })).toBe("speak");
    expect(
      classifyPayment({ id: 1, amount_centavos: 1, bank_name: null, paid_at: null, received_at: null, ...NO_PILON }),
    ).toBe("speak");
  });
});

describe("age rule with the server's age_reference_at (SPEC 02 section 5.4)", () => {
  const withReference = (reference: string | null, serverNow: string, paidAt: string | null) => ({
    ...at("2026-12-09T18:10:00Z", serverNow, paidAt),
    age_reference_at: reference,
  });

  it("a webhook payment whose paid_at is ten minutes behind is still spoken", () => {
    // The server sends received_at as the reference for webhook payments.
    const e = withReference("2026-12-09T18:10:00Z", "2026-12-09T18:10:01Z", "2026-12-09T18:00:00Z");
    expect(paymentAgeSeconds(e)).toBe(1);
    expect(classifyPayment(e)).toBe("speak");
  });

  it("a webhook payment whose paid_at is ten minutes ahead is still spoken", () => {
    const e = withReference("2026-12-09T18:10:00Z", "2026-12-09T18:10:01Z", "2026-12-09T18:20:00Z");
    expect(classifyPayment(e)).toBe("speak");
  });

  it("a reconciled payment paid ten minutes ago is listed silently", () => {
    // The server sends paid_at as the reference for recovered payments.
    const e = withReference("2026-12-09T18:00:00Z", "2026-12-09T18:10:01Z", "2026-12-09T18:00:00Z");
    expect(paymentAgeSeconds(e)).toBe(601);
    expect(classifyPayment(e)).toBe("silent");
  });

  it("speaks a recovered payment paid within 120 s", () => {
    const e = withReference("2026-12-09T18:08:01Z", "2026-12-09T18:10:01Z", "2026-12-09T18:08:01Z");
    expect(paymentAgeSeconds(e)).toBe(120);
    expect(classifyPayment(e)).toBe("speak");
  });

  it("falls back to received_at when there is no reference", () => {
    expect(classifyPayment(at("2026-12-09T18:00:00Z", "2026-12-09T18:02:00.001Z"))).toBe("silent");
    expect(classifyPayment(at("2026-12-09T18:00:00Z", "2026-12-09T18:01:00Z"))).toBe("speak");
  });

  it("speaks when the reference cannot be parsed", () => {
    expect(classifyPayment(withReference("not a date", "2026-12-09T18:00:00Z", null))).toBe("speak");
  });
});
