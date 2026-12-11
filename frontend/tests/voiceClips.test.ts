import { describe, expect, it } from "vitest";
// Shared with backend/tests/test_voice_catalog.py: both sides must pick the same clips.
import casesJson from "../../scripts/voice/composition_cases.json?raw";
import type { PilonInfo } from "../src/lib/pilon";
import { amountClips, paymentClips, pilonClips } from "../src/lib/voiceClips";

interface Cases {
  amounts: { centavos: number; clips: string[] | null }[];
  pilon: { position: number | null; every: number | null; reward: boolean; say_progress: boolean; clips: string[] | null }[];
}
const cases = JSON.parse(casesJson) as Cases;

const pilonInfo = (c: Cases["pilon"][number]): PilonInfo => ({
  position: c.position,
  every: c.every,
  reward: c.reward,
  sayProgress: c.say_progress,
});

describe("composition parity with the Python catalog", () => {
  it.each(cases.amounts)("amount $centavos centavos", ({ centavos, clips }) => {
    expect(amountClips(centavos)).toEqual(clips);
  });

  it.each(cases.pilon)("pilón $position of $every (reward $reward)", (c) => {
    expect(pilonClips(pilonInfo(c))).toEqual(c.clips);
  });
});

describe("amountClips", () => {
  it("has no clips for amounts the phone's voice must say", () => {
    for (const value of [NaN, Infinity, -Infinity, -1, 0, 0.4, 10_000_000, 1e12]) expect(amountClips(value)).toBeNull();
  });

  it("rounds like the spoken text does", () => {
    expect(amountClips(18749.6)).toEqual(["rec-p-187", "con-c-50"]);
  });
});

describe("paymentClips", () => {
  const banks: Record<string, string> = { BBVA: "banco-40012", Banorte: "banco-40072" };
  const bankClip = (name: string) => banks[name] ?? null;
  const progress: PilonInfo = { position: 3, every: 5, reward: false, sayProgress: true };

  it("keeps today's order: amount, bank, then progress or pilón", () => {
    expect(paymentClips(18750, "BBVA", progress, bankClip)).toEqual(["rec-p-187", "con-c-50", "banco-40012", "lleva-3-de-5"]);
    expect(paymentClips(125050, "BBVA", { ...progress, position: 5, reward: true }, bankClip)).toEqual([
      "rec-mil-01",
      "p-250",
      "con-c-50",
      "banco-40012",
      "pilon",
    ]);
  });

  it("omits an unknown bank, as the phone's voice does today", () => {
    expect(paymentClips(2100, null, undefined, bankClip)).toEqual(["rec-p-021"]);
  });

  it("gives up (phone's voice) for a named bank without a clip, rather than drop the bank", () => {
    expect(paymentClips(2100, "Nu", undefined, bankClip)).toBeNull();
  });

  it("gives up when the amount or the progress has no clip", () => {
    expect(paymentClips(10_000_000, "BBVA", undefined, bankClip)).toBeNull();
    expect(paymentClips(100, "BBVA", { position: 25, every: 30, reward: false, sayProgress: true }, bankClip)).toBeNull();
  });
});
