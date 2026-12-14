import { expect, test, type Page } from "./fixtures";
import { DEMO_CAJA_TOKEN, DEMO_STALL_PUBLIC_ID } from "./env";
import { createStall, expectMobileAcceptance, postWebhook, shoot, signedWebhook, spoken, sql, stubSpeech } from "./support";

/** The public page (SPEC 04 sections 4.1 and 4.2). Tests in this file run in order. */

function removeDemoStall(): void {
  // Rename any earlier demo stall away, so the configured ids name no stall.
  // The Caja link lives in the devices table since stage 6 (SPEC 06).
  sql(`UPDATE devices SET token = 'old-' || token WHERE token = '${DEMO_CAJA_TOKEN}'`);
  sql(`UPDATE stalls SET public_id = 'old' || id, caja_token = 'old-' || caja_token
       WHERE public_id = '${DEMO_STALL_PUBLIC_ID}' OR caja_token = '${DEMO_CAJA_TOKEN}'`);
}

async function makeDemoStall(request: Parameters<typeof createStall>[0]) {
  removeDemoStall();
  const stall = await createStall(request, "Puesto de demostración", null);
  sql(`UPDATE stalls SET public_id = '${DEMO_STALL_PUBLIC_ID}', caja_token = '${DEMO_CAJA_TOKEN}'
       WHERE public_id = '${stall.publicId}'`);
  sql(`UPDATE devices SET token = '${DEMO_CAJA_TOKEN}'
       WHERE number = 1 AND stall_id = (SELECT id FROM stalls WHERE public_id = '${DEMO_STALL_PUBLIC_ID}')`);
  return { ...stall, publicId: DEMO_STALL_PUBLIC_ID, cajaPath: `/caja/${DEMO_CAJA_TOKEN}`, qrPath: `/qr/${DEMO_STALL_PUBLIC_ID}` };
}

const SECTIONS = ["Cómo funciona", "Qué gana el comerciante", "Qué gana el cliente", "Cómo está hecho", "Estado actual"];

async function expectHomeSections(page: Page) {
  await expect(page.getByRole("heading", { level: 1, name: "Marchante" })).toBeVisible();
  await expect(page.getByText("Cada pago con el código de tu puesto, tu celular te lo dice en voz alta.")).toBeVisible();
  for (const name of SECTIONS) await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
  await expect(page.getByText("a través de la API de pey")).toBeVisible();
  await expect(page.getByText(/cuenta bancaria de pruebas de pey, con cobros de un centavo\.$/)).toBeVisible();
  await expect(page.getByRole("link", { name: "Aviso de privacidad" })).toHaveAttribute("href", "/privacidad");
}

test("home without a demo stall shows no demo section and nothing broken", async ({ page }) => {
  removeDemoStall();
  // Screenshots and acceptance checks see the page at rest (no reveal or loop mid-way).
  await page.emulateMedia({ reducedMotion: "reduce" });
  const demo = page.waitForResponse("**/api/public/demo");
  await page.goto("/");
  expect(await (await demo).json()).toEqual({ enabled: false });
  await expectHomeSections(page);
  await expect(page.getByRole("heading", { name: "Pruébalo" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Abrir la Caja de demostración" })).toHaveCount(0);
  await expect(page).toHaveTitle("Marchante · Tu puesto dice en voz alta los pagos con su código");
  // One primary per card (SPEC 11): the hero's "Quiero Marchante en mi puesto" (stage 10).
  await expect(page.locator(".home-signup .primary")).toHaveCount(1);
  await expectMobileAcceptance(page, { primaryActions: 1 });
  await shoot(page, "home-no-demo");
});

test("home when the demo endpoint fails shows no demo section", async ({ page }) => {
  await page.route("**/api/public/demo", (route) => route.abort("internetdisconnected"));
  await page.goto("/");
  await expectHomeSections(page);
  await expect(page.getByRole("heading", { name: "Pruébalo" })).toHaveCount(0);
});

test("home with the demo stall leads to a working demo Caja and QR", async ({ page, request }) => {
  const stall = await makeDemoStall(request);
  await stubSpeech(page);
  // Screenshots and acceptance checks see the page at rest (no reveal or loop mid-way).
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expectHomeSections(page);
  const demo = page.locator("section").filter({ has: page.getByRole("heading", { name: "Pruébalo" }) });
  await expect(demo).toBeVisible();
  await expect(demo.getByRole("listitem")).toHaveText([
    "Abre la Caja en un celular y toca Activar sonido.",
    "Abre el código en otra pantalla y págalo desde la app de tu banco.",
    "Paga un centavo. Escucha.",
  ]);
  await expect(demo.getByRole("note")).toHaveText(
    "Es un cobro real. Va a la cuenta de pruebas de pey y no se devuelve. Paga solo un centavo.",
  );
  // The demo owner link never appears on the public page.
  expect(await page.content()).not.toContain("/dueno/");
  // One primary per card (SPEC 11): the hero's signup link and the demo card's Caja link.
  await expect(page.locator(".home-signup .primary")).toHaveCount(1);
  await expect(demo.locator(".primary")).toHaveCount(1);
  await expectMobileAcceptance(page, { primaryActions: 2 });
  await shoot(page, "home-demo");

  await page.getByRole("link", { name: "Ver el código para pagar" }).click();
  await expect(page).toHaveURL(stall.qrPath);
  await expect(page.getByRole("heading", { name: "Puesto de demostración" })).toBeVisible();
  await expect(page.getByRole("img", { name: "Código QR de Puesto de demostración" })).toBeVisible();

  await page.goto("/");
  await page.getByRole("link", { name: "Abrir la Caja de demostración" }).click();
  await expect(page).toHaveURL(stall.cajaPath);
  await page.getByRole("button", { name: "Activar sonido" }).click();
  await expect(page.locator(".caja-header [role=status]")).toHaveText("Conectado");
  expect((await postWebhook(request, signedWebhook(stall, { amountPesos: 0.01 }))).status).toBe(200);
  await expect.poll(() => spoken(page)).toEqual(["Sonido activado", "Recibiste un centavo, de BBVA. Lleva una de cinco."]);
  await expect(page.locator(".last-amount")).toHaveText("$0.01");
});

// --- The animated example (home page only) ---------------------------------------

const EXAMPLE_CLIPS = ["rec-p-187", "banco-40012", "lleva-3-de-5"];

/** 0.05 s of near-silence as 16-bit mono WAV, with the clip id in a private chunk (as in voice.spec.ts). */
function wav(id: string): Buffer {
  const u32 = (n: number) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n);
    return b;
  };
  const u16 = (n: number) => {
    const b = Buffer.alloc(2);
    b.writeUInt16LE(n);
    return b;
  };
  const tag = Buffer.from(`clip:${id};`);
  const tagChunk = Buffer.concat([Buffer.from("mrch"), u32(tag.length), tag, Buffer.alloc(tag.length % 2)]);
  const fmt = Buffer.concat([Buffer.from("fmt "), u32(16), u16(1), u16(1), u32(8000), u32(16000), u16(2), u16(16)]);
  const pcm = Buffer.alloc(800);
  const data = Buffer.concat([Buffer.from("data"), u32(pcm.length), pcm]);
  const body = Buffer.concat([Buffer.from("WAVE"), fmt, tagChunk, data]);
  return Buffer.concat([Buffer.from("RIFF"), u32(body.length), body]);
}

/** Serve a voice bank with the example's clips (overrides the fixture's missing manifest). */
async function serveExampleClips(page: Page): Promise<string[]> {
  const requested: string[] = [];
  const manifest = {
    clips: Object.fromEntries(EXAMPLE_CLIPS.map((id) => [id, { file: `${id}.0123abcd.mp3`, group: "amounts" }])),
    banks: { BBVA: "banco-40012" },
  };
  await page.route("**/voz/**", (route) => {
    const name = new URL(route.request().url()).pathname.replace("/voz/", "");
    if (name === "manifest.json") return route.fulfill({ json: manifest });
    const id = name.split(".")[0];
    requested.push(id);
    return route.fulfill({ body: wav(id), contentType: "audio/mpeg" });
  });
  return requested;
}

/** Record, in order, each clip played through Web Audio (by the id inside its WAV). */
async function recordClips(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const played: string[] = [];
    (window as unknown as { __played: string[] }).__played = played;
    const decode = BaseAudioContext.prototype.decodeAudioData;
    BaseAudioContext.prototype.decodeAudioData = function (this: BaseAudioContext, bytes: ArrayBuffer, ...rest: unknown[]) {
      const id = /clip:([a-z0-9-]+);/.exec(new TextDecoder("latin1").decode(bytes))?.[1] ?? "?";
      return (decode as (...a: unknown[]) => Promise<AudioBuffer>).call(this, bytes, ...rest).then((buffer) => {
        (buffer as AudioBuffer & { __clip?: string }).__clip = id;
        return buffer;
      });
    } as typeof decode;
    const start = AudioBufferSourceNode.prototype.start;
    AudioBufferSourceNode.prototype.start = function (...args: Parameters<typeof start>) {
      played.push((this.buffer as (AudioBuffer & { __clip?: string }) | null)?.__clip ?? "?");
      return start.apply(this, args);
    };
  });
}

const playedClips = (page: Page) => page.evaluate(() => [...(window as unknown as { __played: string[] }).__played]);

test("'Escuchar el ejemplo' plays the Chalán's three clips in order, only when tapped", async ({ page }) => {
  removeDemoStall();
  const requested = await serveExampleClips(page);
  await recordClips(page);
  await page.goto("/");
  const button = page.getByRole("button", { name: "Escuchar el ejemplo" });
  await expect(button).toBeVisible();
  // No autoplay: nothing loads or plays before the tap.
  await page.waitForTimeout(500);
  expect(requested).toEqual([]);
  expect(await playedClips(page)).toEqual([]);
  await button.click();
  await expect.poll(() => playedClips(page)).toEqual(EXAMPLE_CLIPS);
  expect(requested).toEqual(EXAMPLE_CLIPS);
  // The card jumps to the Caja beat, which matches the sentence being played.
  await expect(page.locator("figure.story")).toHaveAttribute("data-beat", "caja");
});

test("without a voice manifest there is no 'Escuchar el ejemplo' button", async ({ page }) => {
  removeDemoStall();
  // The fixture serves no manifest (404).
  const manifest = page.waitForResponse("**/voz/manifest.json");
  await page.goto("/");
  expect((await manifest).status()).toBe(404);
  await page.waitForTimeout(300);
  await expect(page.getByRole("button", { name: "Escuchar el ejemplo" })).toHaveCount(0);
  await expect(page.getByText("Ejemplo de la pantalla de la Caja")).toBeVisible();
});

test("with reduced motion the example and the sections show their final state, still", async ({ page }) => {
  removeDemoStall();
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  const story = page.locator("figure.story");
  await expect(story).toHaveAttribute("data-motion", "off");
  await expect(story).toHaveAttribute("data-beat", "caja");
  await expect(story).toHaveAttribute("data-variant", "pago");
  await expect(story.locator(".scene-caja .story-card-pago .example-amount")).toBeVisible();
  await expect(story.locator(".scene-caja .story-card-pago .example-amount")).toHaveText("$187.00");
  await expect(story.locator(".story-card-pago .example-progress")).toHaveText("3 de 5");
  await expect(story.locator(".story-card-pago .example-markers .filled")).toHaveCount(3);
  await expect(story.locator(".scene-scan")).toBeHidden();
  await expect(story.locator(".scene-pay")).toBeHidden();
  await expect(story.locator(".story-card-pilon")).toBeHidden();
  await expect(story.locator(".story-cap-pago")).toHaveText("Recibiste ciento ochenta y siete pesos, de BBVA. Lleva tres de cinco.");
  await page.waitForTimeout(3000);
  // Still the same card, nothing animating, nothing waiting to be revealed.
  await expect(story).toHaveAttribute("data-beat", "caja");
  const state = await page.evaluate(() => ({
    animations: document.getAnimations().length,
    reveal: document.querySelector(".home")?.getAttribute("data-reveal") ?? null,
    // The sound rings are only ever seen while they pulse.
    hidden: [...document.querySelectorAll(".home *:not(.story-ring)")].filter((el) => {
      const s = getComputedStyle(el);
      return s.visibility === "visible" && Number(s.opacity) < 1;
    }).length,
  }));
  expect(state).toEqual({ animations: 0, reveal: null, hidden: 0 });
});

test("the example plays its three beats and holds still off screen", async ({ page }) => {
  removeDemoStall();
  await page.emulateMedia({ reducedMotion: "no-preference" });
  await page.goto("/");
  const story = page.locator("figure.story");
  await expect(story).toHaveAttribute("data-motion", "on");
  await expect(story).toHaveAttribute("data-beat", "scan");
  await expect(story).toHaveAttribute("data-beat", "pay", { timeout: 4000 });
  await expect(story).toHaveAttribute("data-beat", "caja", { timeout: 4000 });
  // Labelled as an example the whole time.
  await expect(page.getByText("Ejemplo de la pantalla de la Caja")).toBeVisible();
  await page.getByRole("heading", { name: "Estado actual" }).scrollIntoViewIfNeeded();
  await expect(story).toHaveAttribute("data-paused", "true");
  const beat = await story.getAttribute("data-beat");
  await page.waitForTimeout(5000);
  await expect(story).toHaveAttribute("data-beat", beat!);
});

// Leave no demo stall behind: later files expect the home page without one.
test.afterAll(() => removeDemoStall());
