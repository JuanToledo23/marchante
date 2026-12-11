/**
 * The Chalán's voice (SPEC 05): a payment arrives and the Caja requests and
 * plays the expected clips after the bell; with a clip missing, the whole
 * announcement is said with the phone's voice. The clips are tiny synthetic
 * WAV files (not real voice audio) served under /voz/ through the real CSP.
 */
import type { Page, Route } from "@playwright/test";
import { expect, test } from "./fixtures";
import { createStall, postWebhook, setNetworkDown, signedWebhook, spoken, stubSpeech } from "./support";

const CLIPS = [
  "saludo",
  "sin-conexion",
  "conexion-recuperada",
  "pilon",
  "rec-p-187",
  "con-c-50",
  "rec-p-021",
  "banco-40012",
  "lleva-1-de-5",
  // No "lleva-2-de-5": the second payment must fall back to the phone's voice.
];
const FIXED = new Set(["saludo", "sin-conexion", "conexion-recuperada", "pilon"]);
const fileOf = (id: string) => `${id}.0123abcd.mp3`;

/** 0.1 s of near-silence as 16-bit mono WAV, with the clip id in a private chunk. */
function wav(id: string): Buffer {
  const rate = 8000;
  const samples = 800;
  const tag = Buffer.from(`clip:${id};`);
  const tagChunk = Buffer.concat([Buffer.from("mrch"), u32(tag.length), tag, Buffer.alloc(tag.length % 2)]);
  const fmt = Buffer.concat([Buffer.from("fmt "), u32(16), u16(1), u16(1), u32(rate), u32(rate * 2), u16(2), u16(16)]);
  const pcm = Buffer.alloc(samples * 2);
  for (let i = 0; i < samples; i++) pcm.writeInt16LE(i % 2 ? 40 : -40, i * 2);
  const data = Buffer.concat([Buffer.from("data"), u32(pcm.length), pcm]);
  const body = Buffer.concat([Buffer.from("WAVE"), fmt, tagChunk, data]);
  return Buffer.concat([Buffer.from("RIFF"), u32(body.length), body]);
}
function u32(n: number) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
}
function u16(n: number) {
  const b = Buffer.alloc(2);
  b.writeUInt16LE(n);
  return b;
}

const MANIFEST = {
  version: 1,
  voice_id: "e2e",
  model_id: "e2e",
  clips: Object.fromEntries(CLIPS.map((id) => [id, { file: fileOf(id), group: FIXED.has(id) ? "fixed" : "amounts" }])),
  banks: { BBVA: "banco-40012" },
};

/** Serve the fixture bank and record every clip request. */
async function serveVoiceBank(page: Page): Promise<string[]> {
  const requested: string[] = [];
  await page.route("**/voz/**", (route: Route) => {
    const name = new URL(route.request().url()).pathname.replace("/voz/", "");
    if (name === "manifest.json") return route.fulfill({ json: MANIFEST, headers: { "cache-control": "no-cache" } });
    const id = name.split(".")[0];
    requested.push(id);
    if (!CLIPS.includes(id) || name !== fileOf(id)) return route.fulfill({ status: 404, body: "Not found" });
    return route.fulfill({ body: wav(id), contentType: "audio/mpeg" });
  });
  return requested;
}

/** Record, in order, each chime (oscillators) and each clip played (buffer sources). */
async function recordAudio(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const played: string[] = [];
    (window as unknown as { __played: string[] }).__played = played;
    const decode = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = function (this: BaseAudioContext, bytes: ArrayBuffer, ...rest: unknown[]) {
      const text = new TextDecoder("latin1").decode(bytes);
      const id = /clip:([a-z0-9-]+);/.exec(text)?.[1] ?? "?";
      return (decode as (...a: unknown[]) => Promise<AudioBuffer>).call(this, bytes, ...rest).then((buffer) => {
        (buffer as AudioBuffer & { __clip?: string }).__clip = id;
        return buffer;
      });
    } as typeof decode;
    const startSource = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof startSource>) {
      played.push((this.buffer as (AudioBuffer & { __clip?: string }) | null)?.__clip ?? "?");
      return startSource.apply(this, args);
    };
    const startOsc = OscillatorNode.prototype.start;
    OscillatorNode.prototype.start = function (...args: Parameters<typeof startOsc>) {
      if (played[played.length - 1] !== "bell") played.push("bell");
      return startOsc.apply(this, args);
    };
  });
}

const played = (page: Page) => page.evaluate(() => [...(window as unknown as { __played: string[] }).__played]);

test.afterEach(async ({ request }) => {
  await setNetworkDown(request, false);
});

test("the Chalán says a payment with its clips, and falls back whole when one is missing", async ({ page, request }) => {
  const stall = await createStall(request, "Frutería El Chalán");
  const requested = await serveVoiceBank(page);
  await recordAudio(page);
  await stubSpeech(page);
  await page.goto(stall.cajaPath);
  await page.getByRole("button", { name: "Activar sonido" }).click();
  await expect(page.locator(".caja-header [role=status]")).toHaveText("Conectado");

  // The fixed clips are loaded on the tap; the greeting replaces "Sonido activado".
  await expect.poll(() => played(page)).toEqual(["saludo"]);
  expect(new Set(requested)).toEqual(FIXED);
  expect(await spoken(page)).toEqual([]);

  // A payment: the bell, then amount, centavos, bank and progress, in that order.
  await postWebhook(request, signedWebhook(stall, { amountPesos: 187.5 }));
  await expect(page.locator(".last-amount")).toHaveText("$187.50");
  await expect
    .poll(() => played(page))
    .toEqual(["saludo", "bell", "rec-p-187", "con-c-50", "banco-40012", "lleva-1-de-5"]);
  expect(requested).toEqual(expect.arrayContaining(["rec-p-187", "con-c-50", "banco-40012", "lleva-1-de-5"]));

  // "Repetir último": the same clips again, after the bell.
  await page.getByRole("button", { name: "Repetir último" }).click();
  await expect.poll(async () => (await played(page)).slice(6)).toEqual(["bell", "rec-p-187", "con-c-50", "banco-40012", "lleva-1-de-5"]);

  // No clip for "Lleva dos de cinco": the phone's voice says the whole announcement.
  await postWebhook(request, signedWebhook(stall, { amountPesos: 21 }));
  await expect(page.locator(".last-amount")).toHaveText("$21.00");
  await expect.poll(() => spoken(page)).toEqual(["Recibiste veintiún pesos, de BBVA. Lleva dos de cinco."]);
  await page.waitForTimeout(300);
  const after = (await played(page)).slice(11);
  expect(after).toEqual(["bell"]); // the bell, and no clip of this announcement
});

test("'Sin conexión' plays from memory while the network is down", async ({ page, request }) => {
  const stall = await createStall(request, "Frutería El Chalán");
  await serveVoiceBank(page);
  await recordAudio(page);
  await stubSpeech(page);
  await page.goto(stall.cajaPath);
  await page.getByRole("button", { name: "Activar sonido" }).click();
  await expect(page.locator(".caja-header [role=status]")).toHaveText("Conectado");
  await expect.poll(() => played(page)).toEqual(["saludo"]);

  await page.route("**/voz/**", (route) => route.abort("internetdisconnected"));
  await setNetworkDown(request, true);
  await expect(page.getByRole("alert")).toContainText("Sin conexión", { timeout: 15_000 });
  await expect.poll(() => played(page)).toEqual(["saludo", "sin-conexion"]);
  expect(await spoken(page)).toEqual([]);
});
