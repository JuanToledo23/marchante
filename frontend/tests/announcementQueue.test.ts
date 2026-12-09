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
