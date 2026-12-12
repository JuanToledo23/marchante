import { expect, test, type Page } from "./fixtures";
import {
  createStall,
  expectMobileAcceptance,
  postWebhook,
  shoot,
  signedWebhook,
  spoken,
  stubShare,
  stubSpeech,
} from "./support";

/** Celulares, the no-access screen and the install invitation (SPEC 06). */

const OWNER_TARGET = 56;
const IPHONE_UA =
  "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/18.0 Mobile/15E148 Safari/604.1";

const row = (page: Page, number: number) => page.locator(`li.device[data-device="${number}"]`);
const deviceSwitch = (page: Page, number: number) => row(page, number).getByRole("switch");

async function openCelulares(page: Page, ownerPath: string) {
  await page.goto(ownerPath);
  await page.getByRole("button", { name: "Celulares" }).click();
  await expect(page).toHaveURL(/#celulares\/today$/);
  await expect(page.getByRole("heading", { name: "Celulares" })).toBeVisible();
}

async function openActiveCaja(page: Page, path: string) {
  // Extra pages do not get the fixture's setup: hide the voice bank here too,
  // so the phone's (recorded) voice is what speaks.
  await page.route("**/voz/manifest.json", (route) => route.fulfill({ status: 404, body: "Not found" }));
  await stubSpeech(page);
  await page.goto(path);
  await page.getByRole("button", { name: "Activar sonido" }).click();
  await expect(page.locator(".caja-header [role=status]")).toHaveText("Conectado");
}

test("walkthrough: add a phone, both Cajas announce, switch one off, then delete it", async ({ page, context, request }) => {
  const stall = await createStall(request, "Pollería Doña Mari");
  await stubShare(page);
  await openCelulares(page, stall.ownerPath);
  await expect(row(page, 1)).toContainText("Caja 1");
  await expect(row(page, 1)).toContainText("Nunca se conectó");
  await expect(deviceSwitch(page, 1)).toHaveAttribute("aria-checked", "true");
  await expect(deviceSwitch(page, 1)).toContainText("Prendido");

  // Add: the QR screen for Caja 2, and "Mandar por WhatsApp" with its link.
  await page.getByRole("button", { name: "Agregar celular" }).click();
  await expect(page.getByRole("heading", { name: "Caja 2" })).toBeVisible();
  await expect(page.locator(".device-qr-code svg")).toBeVisible();
  await expect(page.getByText("Escanéalo con el celular del trabajador.")).toBeVisible();
  await expectMobileAcceptance(page, { minTarget: OWNER_TARGET });
  await shoot(page, "celulares-add-qr");
  await page.getByRole("button", { name: "Mandar por WhatsApp" }).click();
  const shared = await page.evaluate(() => (window as unknown as { __shared: Array<{ text: string }> }).__shared);
  const match = /^Abre tu Caja de Pollería Doña Mari: (http:\/\/127\.0\.0\.1:\d+(\/caja\/[\w-]{22}))$/.exec(shared[0].text);
  expect(match, shared[0].text).not.toBeNull();
  const secondPath = match![2];
  expect(secondPath).not.toBe(stall.cajaPath);
  await page.getByRole("button", { name: "Listo" }).click();

  // The new link opens a Caja of the same stall, as "Caja 2"; both are connected.
  const caja1 = await context.newPage();
  const caja2 = await context.newPage();
  await openActiveCaja(caja1, stall.cajaPath);
  await openActiveCaja(caja2, secondPath);
  await expect(caja1.locator(".device-label")).toHaveText("Caja 1");
  await expect(caja2.locator(".device-label")).toHaveText("Caja 2");
  await expect(caja2.getByText("Pollería Doña Mari")).toBeVisible();

  await page.reload();
  await expect(row(page, 1)).toContainText("Conectado ahora");
  await expect(row(page, 2)).toContainText("Conectado ahora");
  await expectMobileAcceptance(page, { minTarget: OWNER_TARGET });
  await shoot(page, "celulares-two-devices");

  // One payment is announced on both Cajas.
  const announcement = "Recibiste ochenta y cinco pesos, de BBVA. Lleva una de cinco.";
  await postWebhook(request, signedWebhook(stall, { amountPesos: 85 }));
  await expect.poll(() => spoken(caja1)).toContain(announcement);
  await expect.poll(() => spoken(caja2)).toContain(announcement);

  // The owner switches Caja 2 off: it shows the no-access screen at once.
  let streamsAfterCut = 0;
  caja2.on("request", (r) => {
    if (r.url().includes("/events")) streamsAfterCut++;
  });
  await deviceSwitch(page, 2).click();
  await expect(deviceSwitch(page, 2)).toHaveAttribute("aria-checked", "false");
  await expect(deviceSwitch(page, 2)).toContainText("Apagado");
  await expect(caja2.getByRole("heading", { name: "Este celular ya no tiene acceso" })).toBeVisible({ timeout: 3000 });
  await expect(caja2.getByText("Pídele al dueño que lo active.")).toBeVisible();
  await expect(caja2.getByText("Pollería Doña Mari")).toHaveCount(0); // nothing about the stall
  await expectMobileAcceptance(caja2);
  await shoot(caja2, "caja-no-access");

  // Caja 1 keeps working; Caja 2 says nothing and does not reconnect.
  const second = "Recibiste cuarenta pesos, de BBVA. Lleva dos de cinco.";
  const caja2Said = await spoken(caja2);
  await postWebhook(request, signedWebhook(stall, { amountPesos: 40 }));
  await expect.poll(() => spoken(caja1)).toContain(second);
  await caja2.waitForTimeout(4000); // longer than the 3 s reconnect delay
  expect(await spoken(caja2)).toEqual(caja2Said);
  expect(streamsAfterCut).toBe(0);

  // "Intentar de nuevo" while still off: stays. Switched on again: back to the Caja.
  await caja2.getByRole("button", { name: "Intentar de nuevo" }).click();
  await expect(caja2.getByRole("heading", { name: "Este celular ya no tiene acceso" })).toBeVisible();
  await deviceSwitch(page, 2).click();
  await expect(deviceSwitch(page, 2)).toHaveAttribute("aria-checked", "true");
  await caja2.getByRole("button", { name: "Intentar de nuevo" }).click();
  await expect(caja2.locator(".caja-header [role=status]")).toHaveText("Conectado");
  await expect(caja2.locator(".last-amount")).toBeVisible();

  // Delete Caja 2: asked first, then gone from the list, and its Caja is cut.
  await row(page, 2).getByRole("button", { name: "Borrar" }).click();
  await expect(page.getByText("¿Borrar Caja 2? Ese celular ya no podrá entrar.")).toBeVisible();
  await page.getByRole("button", { name: "Cancelar" }).click();
  await expect(row(page, 2)).toBeVisible();
  await row(page, 2).getByRole("button", { name: "Borrar" }).click();
  await page.getByRole("button", { name: "Borrar" }).click();
  await expect(row(page, 2)).toHaveCount(0);
  await expect(row(page, 1)).toBeVisible();
  await expect(caja2.getByRole("heading", { name: "Este celular ya no tiene acceso" })).toBeVisible({ timeout: 3000 });
  await expect(caja1.locator(".caja-header [role=status]")).toHaveText("Conectado");

  // The next one is Caja 3: numbers are never reused.
  await page.getByRole("button", { name: "Agregar celular" }).click();
  await expect(page.getByRole("heading", { name: "Caja 3" })).toBeVisible();
});

test("a switch that cannot be saved goes back and says so", async ({ page, request }) => {
  const stall = await createStall(request, "Jugos Mary");
  await openCelulares(page, stall.ownerPath);
  await page.route("**/api/owner/*/devices/1", (route) => route.abort("internetdisconnected"));
  await deviceSwitch(page, 1).click();
  await expect(page.getByText("No se pudo. Intenta de nuevo.")).toBeVisible();
  await expect(deviceSwitch(page, 1)).toHaveAttribute("aria-checked", "true");
  await expect(deviceSwitch(page, 1)).toContainText("Prendido");
});

test("the limit of 5 phones disables 'Agregar celular'", async ({ page, request }) => {
  const stall = await createStall(request, "Fonda Lupita");
  for (let i = 0; i < 4; i++) {
    expect((await request.post(`/api/owner/${stall.ownerPath.split("/")[2]}/devices`)).status()).toBe(201);
  }
  await openCelulares(page, stall.ownerPath);
  await expect(page.locator("li.device")).toHaveCount(5);
  await expect(page.getByRole("button", { name: "Agregar celular" })).toBeDisabled();
  await expect(page.getByText("Máximo 5 celulares. Borra uno para agregar otro.")).toBeVisible();
});

test("a Caja link switched off before it opens shows the no-access screen", async ({ page, request }) => {
  const stall = await createStall(request, "Carnicería El Toro");
  const owner = stall.ownerPath.split("/")[2];
  expect((await request.patch(`/api/owner/${owner}/devices/1`, { data: { active: false } })).status()).toBe(200);
  await page.goto(stall.cajaPath);
  await expect(page.getByRole("heading", { name: "Este celular ya no tiene acceso" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Activar sonido" })).toHaveCount(0);
  // Switched on while the page is open: "Intentar de nuevo" brings the Caja back.
  await request.patch(`/api/owner/${owner}/devices/1`, { data: { active: true } });
  await page.getByRole("button", { name: "Intentar de nuevo" }).click();
  await expect(page.getByRole("button", { name: "Activar sonido" })).toBeEnabled();
});

test.describe("on an iPhone", () => {
  test.use({ userAgent: IPHONE_UA });

  test("the Caja invites to the home screen with a two-step guide, and stays dismissed", async ({ page, request }) => {
    const stall = await createStall(request, "Frutas Rosy");
    await page.goto(stall.cajaPath);
    const card = page.locator(".install-card");
    await expect(card).toContainText("Pon Marchante en tu pantalla de inicio");
    await expectMobileAcceptance(page);
    await card.getByRole("button", { name: "Ver cómo" }).click();
    await expect(page.getByText("Toca Compartir")).toBeVisible();
    await expect(page.getByText("Toca «Agregar a inicio»")).toBeVisible();
    await expectMobileAcceptance(page);
    await shoot(page, "install-iphone-guide");
    await page.getByRole("button", { name: "Entendido" }).click();
    await expect(page.locator(".install-card, .install-guide")).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("button", { name: "Activar sonido" })).toBeEnabled();
    await expect(page.locator(".install-card")).toHaveCount(0);
  });

  test("never while selling, and never on public pages", async ({ page, request }) => {
    const stall = await createStall(request, "Abarrotes Toño");
    await stubSpeech(page);
    await page.goto(stall.cajaPath);
    await expect(page.locator(".install-card")).toBeVisible();
    await page.getByRole("button", { name: "Activar sonido" }).click();
    await expect(page.locator(".install-card")).toHaveCount(0);
    await page.goto("/");
    await expect(page.getByRole("heading", { level: 1, name: "Marchante" })).toBeVisible();
    await expect(page.locator(".install-card")).toHaveCount(0);
  });

  test("the owner page invites too, and the close button remembers", async ({ page, request }) => {
    const stall = await createStall(request, "Tortillería La Güera");
    await page.goto(stall.ownerPath);
    await page.getByRole("button", { name: "Cerrar" }).click();
    await expect(page.locator(".install-card")).toHaveCount(0);
    await page.reload();
    await expect(page.getByRole("heading", { name: "Tortillería La Güera" })).toBeVisible();
    await expect(page.locator(".install-card")).toHaveCount(0);
  });
});

test("Android: 'Instalar en este celular' only after the browser offers it, and not once installed", async ({ page, request }) => {
  const stall = await createStall(request, "Jugos Abiertos");
  await page.addInitScript(() => {
    (window as unknown as { __prompted: number }).__prompted = 0;
  });
  await page.goto(stall.cajaPath);
  await expect(page.getByRole("button", { name: "Activar sonido" })).toBeEnabled();
  await expect(page.getByRole("button", { name: "Instalar en este celular" })).toHaveCount(0);

  await page.evaluate(() => {
    const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & Record<string, unknown>;
    event.prompt = async () => {
      (window as unknown as { __prompted: number }).__prompted++;
    };
    event.userChoice = Promise.resolve({ outcome: "accepted" });
    window.dispatchEvent(event);
  });
  const install = page.getByRole("button", { name: "Instalar en este celular" });
  await expect(install).toBeVisible();
  await expectMobileAcceptance(page);
  await install.click();
  expect(await page.evaluate(() => (window as unknown as { __prompted: number }).__prompted)).toBe(1);
  await expect(install).toHaveCount(0);
});

test("Android: nothing when the page already runs as an installed app", async ({ page, request }) => {
  const stall = await createStall(request, "Cremería La Vaquita");
  await page.addInitScript(() => {
    const real = window.matchMedia.bind(window);
    window.matchMedia = ((q: string) =>
      q === "(display-mode: standalone)" ? ({ matches: true, media: q } as MediaQueryList) : real(q)) as typeof window.matchMedia;
  });
  await page.goto(stall.cajaPath);
  await page.evaluate(() => {
    const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & Record<string, unknown>;
    event.prompt = async () => undefined;
    event.userChoice = Promise.resolve({ outcome: "dismissed" });
    window.dispatchEvent(event);
  });
  await expect(page.getByRole("button", { name: "Activar sonido" })).toBeEnabled();
  await page.waitForTimeout(300);
  await expect(page.getByRole("button", { name: "Instalar en este celular" })).toHaveCount(0);
});
