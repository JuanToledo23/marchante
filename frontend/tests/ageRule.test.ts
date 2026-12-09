import { describe, expect, it } from "vitest";
import { MAX_SPOKEN_AGE_SECONDS, classifyPayment, paymentAgeSeconds } from "../src/lib/ageRule";

const at = (receivedAt: string, serverNow: string) => ({
  id: 1,
  amount_centavos: 100,
  bank_name: null,
  paid_at: null,
  received_at: receivedAt,
  server_now: serverNow,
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
    expect(classifyPayment({ id: 1, amount_centavos: 1, bank_name: null, paid_at: null, received_at: null })).toBe("speak");
  });
});
