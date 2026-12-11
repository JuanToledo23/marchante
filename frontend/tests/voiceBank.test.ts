import { describe, expect, it } from "vitest";
import { AnnouncementQueue, type Speaker } from "../src/lib/announcementQueue";
import { CLIP_GAP_MS, CLIP_READY_TIMEOUT_MS, VoiceBank, chalanSpeaker, parseManifest } from "../src/lib/voiceBank";
import type { PilonInfo } from "../src/lib/pilon";

const IDS = [
  "rec-p-187",
  "rec-p-021",
  "con-c-50",
  "banco-40012",
  "lleva-3-de-5",
  "lleva-1-de-5",
  "pilon",
  "sin-conexion",
  "saludo",
];
const FIXED = new Set(["pilon", "sin-conexion", "saludo"]);
const fileOf = (id: string) => `${id}.0123abcd.mp3`;

const MANIFEST = {
  voice_id: "test",
  clips: Object.fromEntries(IDS.map((id) => [id, { file: fileOf(id), group: FIXED.has(id) ? "fixed" : "amounts" }])),
  banks: { BBVA: "banco-40012" },
};

const progress = (position: number): PilonInfo => ({ position, every: 5, reward: position === 5, sayProgress: true });

/**
 * A fake network and audio output: a clip's bytes are its id, "decoding"
 * returns the id, and playing logs the ids in order.
 */
function setup(opts: { manifest?: unknown; failing?: string[]; hanging?: string[]; badDecode?: string[]; timeoutMs?: number } = {}) {
  const log: string[] = [];
  const fetched: string[] = [];
  const net = { down: false };
  const fetchFn = async (url: string) => {
    fetched.push(url);
    if (net.down) throw new TypeError("Failed to fetch");
    if (url === "/voz/manifest.json") {
      if (opts.manifest === undefined) return new Response(JSON.stringify(MANIFEST));
      if (opts.manifest === null) return new Response("not found", { status: 404 });
      return new Response(typeof opts.manifest === "string" ? opts.manifest : JSON.stringify(opts.manifest));
    }
    const id = url.replace("/voz/", "").split(".")[0];
    if (opts.hanging?.includes(id)) return new Promise<Response>(() => undefined);
    if (opts.failing?.includes(id)) return new Response("gone", { status: 404 });
    return new Response(id);
  };
  const output = {
    async decode(bytes: ArrayBuffer) {
      const id = new TextDecoder().decode(bytes);
      if (opts.badDecode?.includes(id)) throw new Error("cannot decode");
      return id;
    },
    async play(clips: string[], gapMs: number) {
      expect(gapMs).toBe(CLIP_GAP_MS);
      log.push(`clips:${clips.join(" ")}`);
    },
  };
  const phone: Speaker = {
    async chime(kind) {
      log.push(`chime:${kind}`);
    },
    async speak(text) {
      log.push(`phone:${text}`);
    },
  };
  const bank = new VoiceBank<string>(output, fetchFn, opts.timeoutMs ?? CLIP_READY_TIMEOUT_MS);
  const queue = new AnnouncementQueue(chalanSpeaker(bank, phone));
  return { bank, queue, log, fetched, net };
}

describe("parseManifest", () => {
  it("accepts the generator's manifest and drops unsafe or dangling entries", () => {
    const parsed = parseManifest({
      clips: { a: { file: "a.0123abcd.mp3", group: "fixed" }, b: { file: "../../etc/passwd" }, c: {} },
      banks: { BBVA: "a", Nu: "missing" },
    });
    expect(parsed).toEqual({ clips: { a: { file: "a.0123abcd.mp3", group: "fixed" } }, banks: { BBVA: "a" } });
  });

  it("rejects anything else", () => {
    for (const value of [null, "x", 3, {}, { clips: [] }, { clips: {} }]) expect(parseManifest(value)).toBeNull();
  });
});

describe("the Chalán in the Caja's queue", () => {
  it("plays a payment's clips in today's order, after the bell", async () => {
    const { bank, queue, log } = setup();
    expect(await bank.load()).toBe(true);
    queue.enqueuePayment(1, 18750, "BBVA", progress(3));
    queue.enqueuePayment(2, 2100, null, { ...progress(5), every: 5 });
    await queue.whenIdle();
    expect(log).toEqual(["chime:payment", "clips:rec-p-187 con-c-50 banco-40012 lleva-3-de-5", "chime:reward", "clips:rec-p-021 pilon"]);
  });

  it("speaks the whole announcement with the phone's voice when a clip is not in the manifest", async () => {
    const { bank, queue, log } = setup();
    await bank.load();
    queue.enqueuePayment(1, 18700, "Banorte", progress(3)); // no Banorte clip in this manifest
    queue.enqueuePayment(2, 99_999_00, null); // no rec-mil-99 clip
    await queue.whenIdle();
    expect(log).toEqual([
      "chime:payment",
      "phone:Recibiste ciento ochenta y siete pesos, de Banorte. Lleva tres de cinco.",
      "chime:payment",
      "phone:Recibiste noventa y nueve mil novecientos noventa y nueve pesos",
    ]);
  });

  it("falls back when a clip fails to load or decode, without blocking or reordering the queue", async () => {
    for (const opts of [{ failing: ["banco-40012"] }, { badDecode: ["banco-40012"] }]) {
      const { bank, queue, log } = setup(opts);
      await bank.load();
      queue.enqueuePayment(1, 18700, "BBVA", progress(3));
      queue.enqueuePayment(2, 2100, null, progress(1));
      await queue.whenIdle();
      expect(log).toEqual([
        "chime:payment",
        "phone:Recibiste ciento ochenta y siete pesos, de BBVA. Lleva tres de cinco.",
        "chime:payment",
        "clips:rec-p-021 lleva-1-de-5",
      ]);
    }
  });

  it("falls back when the clips are not ready in time", async () => {
    expect(CLIP_READY_TIMEOUT_MS).toBe(1500);
    const { bank, queue, log } = setup({ hanging: ["lleva-3-de-5"], timeoutMs: 40 });
    await bank.load();
    const started = Date.now();
    queue.enqueuePayment(1, 18700, "BBVA", progress(3));
    await queue.whenIdle();
    expect(Date.now() - started).toBeLessThan(1000);
    expect(log).toEqual(["chime:payment", "phone:Recibiste ciento ochenta y siete pesos, de BBVA. Lleva tres de cinco."]);
  });

  it("starts loading when the payment is queued, not when its turn comes", async () => {
    const { bank, queue, fetched } = setup();
    await bank.load();
    queue.enqueueMessage("Sin conexión", "sin-conexion");
    queue.enqueuePayment(1, 18700, "BBVA", progress(3));
    expect(fetched.filter((u) => u !== "/voz/manifest.json")).toEqual(
      ["sin-conexion", "rec-p-187", "banco-40012", "lleva-3-de-5"].map((id) => `/voz/${fileOf(id)}`),
    );
    await queue.whenIdle();
  });

  it("without a manifest behaves exactly as before (phone's voice)", async () => {
    for (const manifest of [null, "<!doctype html><html></html>", { clips: {} }]) {
      const { bank, queue, log, fetched } = setup({ manifest });
      expect(await bank.load()).toBe(false);
      queue.enqueuePayment(1, 18750, "BBVA", progress(3));
      queue.enqueueMessage("Sin conexión", "sin-conexion");
      await queue.whenIdle();
      expect(log).toEqual([
        "chime:payment",
        "phone:Recibiste ciento ochenta y siete pesos con cincuenta centavos, de BBVA. Lleva tres de cinco.",
        "phone:Sin conexión",
      ]);
      expect(fetched).toEqual(["/voz/manifest.json"]);
    }
  });

  it("loads the manifest once, and preloads the fixed clips even when asked before it arrived", async () => {
    const { bank, fetched } = setup();
    bank.preloadFixed();
    await bank.load();
    await bank.load();
    await new Promise((r) => setTimeout(r, 0));
    expect(fetched.filter((u) => u === "/voz/manifest.json")).toHaveLength(1);
    expect(fetched).toHaveLength(1 + FIXED.size);
  });

  it("'Repetir último' replays through the same path, from memory", async () => {
    const { bank, queue, log, fetched } = setup();
    await bank.load();
    queue.enqueuePayment(7, 18750, "BBVA", progress(3));
    await queue.whenIdle();
    const requests = fetched.length;
    queue.repeat(7, 18750, "BBVA", progress(3));
    await queue.whenIdle();
    const said = "clips:rec-p-187 con-c-50 banco-40012 lleva-3-de-5";
    expect(log).toEqual(["chime:payment", said, "chime:payment", said]);
    expect(fetched.length).toBe(requests);
  });

  it("says fixed phrases with their clip, or the phone's words when the clip cannot play", async () => {
    const { bank, queue, log, fetched } = setup();
    await bank.load();
    bank.preloadFixed();
    await bank.load();
    await Promise.resolve();
    expect(fetched.filter((u) => u.includes("."))).toHaveLength(1 + FIXED.size);
    queue.enqueueMessage("Sonido activado", "saludo"); // the greeting replaces "Sonido activado"
    queue.enqueueMessage("Conexión recuperada", "conexion-recuperada"); // not in this manifest
    await queue.whenIdle();
    expect(log).toEqual(["clips:saludo", "phone:Conexión recuperada"]);
  });

  it("never says both the greeting and 'Sonido activado'", async () => {
    const { bank, queue, log } = setup({ failing: ["saludo"] });
    await bank.load();
    queue.enqueueMessage("Sonido activado", "saludo");
    await queue.whenIdle();
    expect(log).toEqual(["phone:Sonido activado"]);
  });

  it("plays the preloaded 'Sin conexión' even when the network is gone", async () => {
    const { bank, queue, log, net } = setup();
    await bank.load();
    bank.preloadFixed();
    await bank.prepare(["sin-conexion"]);
    net.down = true;
    queue.enqueueMessage("Sin conexión", "sin-conexion");
    queue.enqueuePayment(1, 18700, "BBVA", progress(3)); // not loaded yet: phone's voice
    await queue.whenIdle();
    expect(log).toEqual([
      "clips:sin-conexion",
      "chime:payment",
      "phone:Recibiste ciento ochenta y siete pesos, de BBVA. Lleva tres de cinco.",
    ]);
  });
});
