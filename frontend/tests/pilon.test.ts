import { describe, expect, it } from "vitest";
import {
  chimeFor,
  paymentText,
  pilonFromEvent,
  ruleSentence,
  sampleAnnouncements,
  type PilonInfo,
  type PilonSettings,
} from "../src/lib/pilon";
import { CHIMES, chimeDurationMs } from "../src/lib/speech";

const counted = (position: number, every: number, sayProgress = true): PilonInfo => ({
  position,
  every,
  reward: position >= every,
  sayProgress,
});
const notCounted: PilonInfo = { position: null, every: null, reward: false, sayProgress: true };

describe("announcement texts (SPEC 02 section 5.3)", () => {
  it.each([
    ["reward, with bank", 18700, "BBVA", counted(5, 5), "Recibiste ciento ochenta y siete pesos, de BBVA. Le toca su pilón."],
    ["reward, no bank", 18700, null, counted(5, 5), "Recibiste ciento ochenta y siete pesos. Le toca su pilón."],
    ["reward even with progress off", 100, "Banorte", counted(5, 5, false), "Recibiste un peso, de Banorte. Le toca su pilón."],
    ["progress, with bank", 18700, "BBVA", counted(3, 5), "Recibiste ciento ochenta y siete pesos, de BBVA. Lleva tres de cinco."],
    ["progress, no bank", 2100, null, counted(1, 5), "Recibiste veintiún pesos. Lleva una de cinco."],
    ["progress at N-1", 100, null, counted(4, 5), "Recibiste un peso. Lleva cuatro de cinco."],
    ["progress, feminine twenty", 100, null, counted(19, 20), "Recibiste un peso. Lleva diecinueve de veinte."],
    ["progress off, with bank", 18700, "BBVA", counted(3, 5, false), "Recibiste ciento ochenta y siete pesos, de BBVA"],
    ["progress off, no bank", 1, null, counted(3, 5, false), "Recibiste un centavo"],
    ["not counted, with bank", 18700, "BBVA", notCounted, "Recibiste ciento ochenta y siete pesos, de BBVA"],
    ["not counted, no bank", 1, null, notCounted, "Recibiste un centavo"],
    ["no pilón data (stage 1 shape)", 1, null, undefined, "Recibiste un centavo"],
  ])("%s", (_name, centavos, bank, pilon, text) => {
    expect(paymentText(centavos as number, bank as string | null, pilon as PilonInfo | undefined)).toBe(text);
  });

  it("a reward after the owner lowered N reads as a reward, not a count", () => {
    expect(paymentText(100, null, counted(5, 3))).toBe("Recibiste un peso. Le toca su pilón.");
  });
});

describe("reward chime selection", () => {
  it("uses the reward chime only for a reward", () => {
    expect(chimeFor(counted(5, 5))).toBe("reward");
    expect(chimeFor(counted(5, 5, false))).toBe("reward");
    expect(chimeFor(counted(4, 5))).toBe("payment");
    expect(chimeFor(notCounted)).toBe("payment");
    expect(chimeFor(undefined)).toBe("payment");
  });

  it("the reward chime is three rising notes, longer than a payment's", () => {
    const notes = CHIMES.reward.notes;
    expect(notes).toHaveLength(3);
    expect(notes[0].frequency).toBeLessThan(notes[1].frequency);
    expect(notes[1].frequency).toBeLessThan(notes[2].frequency);
    expect(CHIMES.payment.notes).toHaveLength(2);
    expect(chimeDurationMs("reward")).toBeGreaterThan(chimeDurationMs("payment"));
    expect(chimeDurationMs("payment")).toBe(480); // stage 1 timing unchanged
  });
});

describe("pilonFromEvent", () => {
  it("reads the snapshot and the stall's say_progress", () => {
    expect(
      pilonFromEvent({
        id: 1,
        amount_centavos: 1,
        bank_name: null,
        paid_at: null,
        received_at: null,
        age_reference_at: null,
        pilon_position: 2,
        pilon_every: 5,
        pilon_reward: false,
        say_progress: false,
      }),
    ).toEqual({ position: 2, every: 5, reward: false, sayProgress: false });
  });
});

const rule = (patch: Partial<PilonSettings> = {}): PilonSettings => ({
  enabled: true,
  every: 5,
  say_progress: true,
  min_centavos: null,
  ...patch,
});

describe("owner rule sentence", () => {
  it.each([
    [rule(), "Cada 5 compras, tu cliente gana su pilón."],
    [rule({ min_centavos: 5000 }), "Cada 5 compras de 50 pesos o más, tu cliente gana su pilón."],
    [rule({ every: 2, min_centavos: 100000 }), "Cada 2 compras de 1,000 pesos o más, tu cliente gana su pilón."],
    [rule({ enabled: false }), "El pilón está apagado: la caja no cuenta compras."],
  ])("%o", (settings, sentence) => {
    expect(ruleSentence(settings)).toBe(sentence);
  });
});

describe("Escuchar ejemplo", () => {
  it("speaks position N-1 and then the reward", () => {
    expect(sampleAnnouncements(rule())).toEqual([
      { text: "Recibiste ciento ochenta y siete pesos. Lleva cuatro de cinco.", chime: "payment" },
      { text: "Recibiste ciento ochenta y siete pesos. Le toca su pilón.", chime: "reward" },
    ]);
    expect(sampleAnnouncements(rule({ every: 2 }))[0].text).toBe(
      "Recibiste ciento ochenta y siete pesos. Lleva una de dos.",
    );
  });

  it("follows 'Decir cuántas lleva'", () => {
    expect(sampleAnnouncements(rule({ say_progress: false })).map((s) => s.text)).toEqual([
      "Recibiste ciento ochenta y siete pesos",
      "Recibiste ciento ochenta y siete pesos. Le toca su pilón.",
    ]);
  });

  it("says only the amount when such a purchase would not count", () => {
    const amountOnly = [{ text: "Recibiste ciento ochenta y siete pesos", chime: "payment" }];
    expect(sampleAnnouncements(rule({ enabled: false }))).toEqual(amountOnly);
    expect(sampleAnnouncements(rule({ min_centavos: 20000 }))).toEqual(amountOnly);
    expect(sampleAnnouncements(rule({ min_centavos: 18000 }))).toHaveLength(2);
  });
});
