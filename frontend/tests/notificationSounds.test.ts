import { describe, expect, it } from "vitest";
import { AnnouncementQueue, type Speaker } from "../src/lib/announcementQueue";
import { NotificationSounds, SOUND_TO_VOICE_GAP_MS, SOUND_URLS } from "../src/lib/notificationSounds";
import type { PilonInfo } from "../src/lib/pilon";
import type { ClipOutput } from "../src/lib/voiceBank";

/** A decoded sound in these tests: its name and how long it lasts. */
interface FakeSound {
  name: string;
  ms: number;
}

const URLS = { payment: "/assets/pago-1a2b3c4d.mp3", reward: "/assets/pilon-5e6f7a8b.mp3" };
const DURATION_MS: Record<string, number> = { pago: 60, pilon: 90 };
const pilonAt = (position: number): PilonInfo => ({ position, every: 5, reward: position === 5, sayProgress: true });

function setup(opts: { failing?: string[]; badDecode?: string[]; timeoutMs?: number } = {}) {
  const log: { at: number; what: string }[] = [];
  const t0 = Date.now();
  const note = (what: string) => log.push({ at: Date.now() - t0, what });
  const fetched: string[] = [];
  const fetchFn = async (url: string) => {
    fetched.push(url);
    const name = url.split("/").pop()!.split("-")[0];
    if (opts.failing?.includes(name)) return new Response("gone", { status: 404 });
    return new Response(name);
  };
  const output: ClipOutput<FakeSound> = {
    async decode(bytes) {
      const name = new TextDecoder().decode(bytes);
      if (opts.badDecode?.includes(name)) throw new Error("cannot decode");
      return { name, ms: DURATION_MS[name] };
    },
    async play([sound], gapMs) {
      expect(gapMs).toBe(0);
      note(`sound:${sound.name}`);
      await new Promise((r) => setTimeout(r, sound.ms));
      note(`ended:${sound.name}`);
    },
  };
  const bell = async (kind: string) => void note(`bell:${kind}`);
  const sounds = new NotificationSounds<FakeSound>(output, fetchFn, bell, URLS, opts.timeoutMs);
  const speaker: Speaker = {
    chime: (kind) => sounds.chime(kind),
    async speak(text) {
      note(`voice:${text}`);
    },
  };
  const queue = new AnnouncementQueue(speaker);
  const whats = () => log.map((l) => l.what);
  const at = (what: string) => log.find((l) => l.what === what)!.at;
  return { sounds, queue, log, whats, at, fetched };
}

describe("notification sounds", () => {
  it("are the two bundled files", () => {
    expect(SOUND_URLS.payment).toMatch(/pago.*\.mp3$/);
    expect(SOUND_URLS.reward).toMatch(/pilon.*\.mp3$/);
    expect(SOUND_TO_VOICE_GAP_MS).toBe(150);
  });

  it("play the payment sound before the voice, which starts after the sound ends plus the gap", async () => {
    const { sounds, queue, whats, at } = setup();
    sounds.load();
    queue.enqueuePayment(1, 18700, "BBVA");
    await queue.whenIdle();
    expect(whats()).toEqual(["sound:pago", "ended:pago", "voice:Recibiste ciento ochenta y siete pesos, de BBVA"]);
    const voice = "voice:Recibiste ciento ochenta y siete pesos, de BBVA";
    expect(at("ended:pago") - at("sound:pago")).toBeGreaterThanOrEqual(DURATION_MS.pago - 5);
    expect(at(voice) - at("ended:pago")).toBeGreaterThanOrEqual(SOUND_TO_VOICE_GAP_MS - 5);
  });

  it("use the pilón sound for a pilón and the payment sound for a normal payment", async () => {
    const { sounds, queue, whats } = setup();
    sounds.load();
    queue.enqueuePayment(1, 2100, null, pilonAt(4));
    queue.enqueuePayment(2, 2100, null, pilonAt(5));
    await queue.whenIdle();
    expect(whats()).toEqual([
      "sound:pago",
      "ended:pago",
      "voice:Recibiste veintiún pesos. Lleva cuatro de cinco.",
      "sound:pilon",
      "ended:pilon",
      "voice:Recibiste veintiún pesos. Le toca su pilón.",
    ]);
  });

  it("ring the old bell when a sound fails to load or decode, and the announcement still completes", async () => {
    for (const opts of [{ failing: ["pago"] }, { badDecode: ["pago"] }]) {
      const { sounds, queue, whats } = setup(opts);
      sounds.load();
      queue.enqueuePayment(1, 2100, null);
      queue.enqueuePayment(2, 2100, null, pilonAt(5));
      await queue.whenIdle();
      expect(whats()).toEqual([
        "bell:payment",
        "voice:Recibiste veintiún pesos",
        "sound:pilon",
        "ended:pilon",
        "voice:Recibiste veintiún pesos. Le toca su pilón.",
      ]);
    }
  });

  it("ring the old bell when the sound cannot play", async () => {
    const rung: string[] = [];
    const broken = new NotificationSounds<FakeSound>(
      { decode: async () => ({ name: "pago", ms: 1 }), play: () => Promise.reject(new Error("no context")) },
      async () => new Response("pago"),
      async (kind) => void rung.push(kind),
      URLS,
    );
    await broken.chime("payment");
    expect(rung).toEqual(["payment"]);
  });

  it("are fetched once, on the tap, and replay from memory for 'Repetir último'", async () => {
    const { sounds, queue, whats, fetched } = setup();
    sounds.load();
    expect(fetched).toEqual([URLS.payment, URLS.reward]);
    queue.enqueuePayment(7, 2100, null);
    await queue.whenIdle();
    queue.repeat(7, 2100, null);
    await queue.whenIdle();
    expect(whats()).toEqual([
      "sound:pago",
      "ended:pago",
      "voice:Recibiste veintiún pesos",
      "sound:pago",
      "ended:pago",
      "voice:Recibiste veintiún pesos",
    ]);
    expect(fetched).toHaveLength(2);
  });

  it("try again after a failure: the bell now, the sound once it loads", async () => {
    const opts = { failing: ["pago"] };
    const { sounds, queue, whats } = setup(opts);
    sounds.load();
    queue.enqueuePayment(1, 2100, null);
    await queue.whenIdle();
    opts.failing = [];
    queue.enqueuePayment(2, 2100, null);
    await queue.whenIdle();
    expect(whats()).toEqual(["bell:payment", "voice:Recibiste veintiún pesos", "sound:pago", "ended:pago", "voice:Recibiste veintiún pesos"]);
  });
});
