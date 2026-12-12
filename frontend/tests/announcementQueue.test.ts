import { describe, expect, it } from "vitest";
import { AnnouncementQueue, paymentText, type Speaker } from "../src/lib/announcementQueue";

function recordingSpeaker(delayMs = 5) {
  const log: string[] = [];
  let active = 0;
  let maxActive = 0;
  const speaker: Speaker = {
    async chime() {
      log.push("chime");
    },
    async speak(text) {
      active += 1;
      maxActive = Math.max(maxActive, active);
      await new Promise((r) => setTimeout(r, delayMs));
      log.push(text);
      active -= 1;
    },
  };
  return { speaker, log, maxActive: () => maxActive };
}

describe("paymentText", () => {
  it("includes the bank when known", () => {
    expect(paymentText(18700, "BBVA")).toBe("Recibiste ciento ochenta y siete pesos, de BBVA");
    expect(paymentText(1, null)).toBe("Recibiste un centavo");
  });
});

describe("AnnouncementQueue", () => {
  it("speaks in arrival order, one at a time, chime before each payment", async () => {
    const { speaker, log, maxActive } = recordingSpeaker();
    const q = new AnnouncementQueue(speaker);
    q.enqueuePayment(1, 100, null);
    q.enqueuePayment(2, 200, "BBVA");
    q.enqueueMessage("Sin conexión");
    q.enqueuePayment(3, 300, null);
    await q.whenIdle();
    expect(log).toEqual([
      "chime",
      "Recibiste un peso",
      "chime",
      "Recibiste dos pesos, de BBVA",
      "Sin conexión",
      "chime",
      "Recibiste tres pesos",
    ]);
    expect(maxActive()).toBe(1);
  });

  it("never merges or drops a burst of payments", async () => {
    const { speaker, log } = recordingSpeaker(1);
    const q = new AnnouncementQueue(speaker);
    for (let i = 1; i <= 20; i++) q.enqueuePayment(i, 100 * i, null);
    await q.whenIdle();
    expect(log.filter((l) => l !== "chime")).toHaveLength(20);
  });

  it("announces a payment id at most once", async () => {
    const { speaker, log } = recordingSpeaker();
    const q = new AnnouncementQueue(speaker);
    expect(q.enqueuePayment(7, 100, null)).toBe(true);
    expect(q.enqueuePayment(7, 100, null)).toBe(false);
    await q.whenIdle();
    expect(q.enqueuePayment(7, 100, null)).toBe(false);
    await q.whenIdle();
    expect(log).toEqual(["chime", "Recibiste un peso"]);
  });

  it("does not announce ids marked as seen", async () => {
    const { speaker, log } = recordingSpeaker();
    const q = new AnnouncementQueue(speaker);
    q.markSeen(5);
    expect(q.enqueuePayment(5, 100, null)).toBe(false);
    await q.whenIdle();
    expect(log).toEqual([]);
  });

  it("repeat re-queues the last payment even though it was announced", async () => {
    const { speaker, log } = recordingSpeaker();
    const q = new AnnouncementQueue(speaker);
    q.enqueuePayment(9, 5000, "Banorte");
    await q.whenIdle();
    q.repeat(9, 5000, "Banorte");
    await q.whenIdle();
    expect(log.filter((l) => l !== "chime")).toEqual([
      "Recibiste cincuenta pesos, de Banorte",
      "Recibiste cincuenta pesos, de Banorte",
    ]);
  });

  it("a failing utterance does not block the queue", async () => {
    const log: string[] = [];
    const q = new AnnouncementQueue({
      async chime() {},
      async speak(text) {
        if (text.includes("un peso")) throw new Error("synthesis failed");
        log.push(text);
      },
    });
    q.enqueuePayment(1, 100, null);
    q.enqueuePayment(2, 200, null);
    await q.whenIdle();
    expect(log).toEqual(["Recibiste dos pesos"]);
  });
});

describe("AnnouncementQueue with the pilón (SPEC 02)", () => {
  function kindRecorder() {
    const log: string[] = [];
    const speaker: Speaker = {
      async chime(kind) {
        log.push(`chime:${kind}`);
      },
      async speak(text) {
        log.push(text);
      },
    };
    return { speaker, log };
  }
  const at = (position: number, every = 5, sayProgress = true) => ({
    position,
    every,
    reward: position >= every,
    sayProgress,
  });

  it("speaks the progress, then the reward with its own chime, in order", async () => {
    const { speaker, log } = kindRecorder();
    const q = new AnnouncementQueue(speaker);
    q.enqueuePayment(1, 100, "BBVA", at(4));
    q.enqueuePayment(2, 100, null, at(5));
    q.enqueuePayment(3, 100, null, at(1));
    await q.whenIdle();
    expect(log).toEqual([
      "chime:payment",
      "Recibiste un peso, de BBVA. Lleva cuatro de cinco.",
      "chime:reward",
      "Recibiste un peso. Le toca su pilón.",
      "chime:payment",
      "Recibiste un peso. Lleva una de cinco.",
    ]);
  });

  it("'Repetir último' repeats the full text, pilón sentence and chime included", async () => {
    const { speaker, log } = kindRecorder();
    const q = new AnnouncementQueue(speaker);
    q.enqueuePayment(9, 5000, "Banorte", at(5));
    await q.whenIdle();
    q.repeat(9, 5000, "Banorte", at(5));
    await q.whenIdle();
    expect(log).toEqual([
      "chime:reward",
      "Recibiste cincuenta pesos, de Banorte. Le toca su pilón.",
      "chime:reward",
      "Recibiste cincuenta pesos, de Banorte. Le toca su pilón.",
    ]);
  });

  it("keeps at-most-once for rewards too", async () => {
    const { speaker, log } = kindRecorder();
    const q = new AnnouncementQueue(speaker);
    expect(q.enqueuePayment(4, 100, null, at(5))).toBe(true);
    expect(q.enqueuePayment(4, 100, null, at(5))).toBe(false);
    await q.whenIdle();
    expect(log.filter((l) => l.startsWith("chime"))).toEqual(["chime:reward"]);
  });

  it("status messages have no chime", async () => {
    const { speaker, log } = kindRecorder();
    const q = new AnnouncementQueue(speaker);
    q.enqueueMessage("Sin conexión");
    await q.whenIdle();
    expect(log).toEqual(["Sin conexión"]);
  });
});

describe("AnnouncementQueue.clear (a Caja that lost access, SPEC 06)", () => {
  it("drops what was not said yet; later announcements still play", async () => {
    const { speaker, log } = recordingSpeaker();
    const queue = new AnnouncementQueue(speaker);
    queue.enqueueMessage("Uno");
    queue.enqueueMessage("Dos");
    queue.enqueueMessage("Tres");
    queue.clear();
    await queue.whenIdle();
    expect(log).toEqual(["Uno"]); // already speaking when cleared
    queue.enqueueMessage("Cuatro");
    await queue.whenIdle();
    expect(log).toEqual(["Uno", "Cuatro"]);
  });
});
