import { expect, test, type Page } from "@playwright/test";
import {
  createStall,
  expectMobileAcceptance,
  insertPastPayment,
  postWebhook,
  setNetworkDown,
  shoot,
  signedWebhook,
  spoken,
  stubSpeech,
} from "./support";

const status = (page: Page) => page.locator(".caja-header [role=status]");

async function openActiveCaja(page: Page, cajaPath: string) {
  await stubSpeech(page);
  await page.goto(cajaPath);
  await page.getByRole("button", { name: "Activar sonido" }).click();
  await expect(status(page)).toHaveText("Conectado");
}

test.afterEach(async ({ request }) => {
  await setNetworkDown(request, false);
});

test("unknown Caja token shows 'Puesto no encontrado'", async ({ page }) => {
  await page.goto("/caja/token-que-no-existe");
  await expect(page.getByRole("heading", { name: "Puesto no encontrado" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Activar sonido" })).toHaveCount(0);
  await expectMobileAcceptance(page, { primaryActions: 0 });
  await shoot(page, "caja-not-found");
});

test("Caja before activation: stall name and one big button, nothing spoken", async ({ page, request }) => {
  const stall = await createStall(request, "Pollería Doña Mari");
  await stubSpeech(page);
  await page.goto(stall.cajaPath);
  await expect(page.getByRole("heading", { name: "Pollería Doña Mari" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Activar sonido" })).toBeEnabled();
  await expect(page.getByText("Toca una vez para que el celular diga cada pago en voz alta.")).toBeVisible();
  await expectMobileAcceptance(page);
  await shoot(page, "caja-before-activation");

  // A payment that arrives before the tap is not spoken (browsers block audio).
  await postWebhook(request, signedWebhook(stall, { amountPesos: 10 }));
  await page.waitForTimeout(500);
  expect(await spoken(page)).toEqual([]);
});

test("Caja offers a retry when it cannot load", async ({ page, request }) => {
  const stall = await createStall(request, "Carnicería El Toro");
  await page.route("**/api/caja/**", (route) => route.abort("internetdisconnected"));
  await page.goto(stall.cajaPath);
  await expect(page.getByRole("alert")).toHaveText("Sin conexión. Revisa tu internet e intenta de nuevo.");
  await expect(page.getByRole("button", { name: "Activar sonido" })).toHaveCount(0);
  await expectMobileAcceptance(page);
  await shoot(page, "caja-load-error");
  await page.unroute("**/api/caja/**");
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("button", { name: "Activar sonido" })).toBeEnabled();
});

test("a signed webhook is shown within 2 s and spoken; 'Repetir último' repeats it", async ({ page, request }) => {
  const stall = await createStall(request, "Pollería Doña Mari");
  await openActiveCaja(page, stall.cajaPath);
  await expect(page.getByText("Esperando pagos…")).toBeVisible();
  await expect(page.getByRole("button", { name: "Repetir último" })).toBeDisabled();
  expect(await spoken(page)).toEqual(["Sonido activado"]);
  await expectMobileAcceptance(page);
  await shoot(page, "caja-active-waiting");

  const sentAt = Date.now();
  const res = await postWebhook(request, signedWebhook(stall, { amountPesos: 187.5 }));
  expect(res).toEqual({ status: 200, body: { status: "processed" } });
  await expect(page.locator(".last-amount")).toHaveText("$187.50", { timeout: 2000 });
  expect(Date.now() - sentAt).toBeLessThan(2000);
  await expect(page.locator(".last-meta")).toContainText("BBVA");

  // Stage 2: the default pilón rule (every 5 purchases, progress spoken) adds a sentence.
  const announcement = "Recibiste ciento ochenta y siete pesos con cincuenta centavos, de BBVA. Lleva una de cinco.";
  const second = "Recibiste veintiún pesos. Lleva dos de cinco.";
  await expect.poll(() => spoken(page)).toEqual(["Sonido activado", announcement]);

  // Second payment, unknown bank: spoken without the bank, after the first.
  await postWebhook(request, signedWebhook(stall, { amountPesos: 21, bankCode: 40999 }));
  await expect(page.locator(".last-amount")).toHaveText("$21.00", { timeout: 2000 });
  await expect.poll(() => spoken(page)).toEqual(["Sonido activado", announcement, second]);
  await expect(page.locator(".payments li")).toHaveCount(2);
  await expectMobileAcceptance(page);
  await shoot(page, "caja-active-payments");

  await page.getByRole("button", { name: "Repetir último" }).click();
  await expect
    .poll(() => spoken(page))
    .toEqual(["Sonido activado", announcement, second, second]);
});

test("a duplicate webhook is listed and announced once", async ({ page, request }) => {
  const stall = await createStall(request, "Fonda Lupita");
  await openActiveCaja(page, stall.cajaPath);

  const first = signedWebhook(stall, { amountPesos: 0.01, bankCode: 40072 });
  expect((await postWebhook(request, first)).body.status).toBe("processed");
  // pey redelivers the same message, and later the same transaction under a new webhook-id.
  expect((await postWebhook(request, first)).body.status).toBe("already_received");
  const sameTransaction = JSON.parse(first.body).transactionId as string;
  const again = signedWebhook(stall, { amountPesos: 0.01, bankCode: 40072, transactionId: sameTransaction });
  expect((await postWebhook(request, again)).body.status).toBe("duplicate");

  await expect(page.locator(".last-amount")).toHaveText("$0.01");
  await page.waitForTimeout(1500);
  expect(await spoken(page)).toEqual(["Sonido activado", "Recibiste un centavo, de Banorte. Lleva una de cinco."]);
  await expect(page.locator(".payments li")).toHaveCount(1);
});

test("connection loss and recovery: missed payments by the 120-second rule", async ({ page, request }) => {
  const stall = await createStall(request, "Pollería Doña Mari");
  await openActiveCaja(page, stall.cajaPath);

  // The phone's network dies silently (no error, no more bytes).
  const cutAt = Date.now();
  await setNetworkDown(request, true);
  await expect(page.getByRole("alert")).toContainText("Sin conexión", { timeout: 15_000 });
  expect(Date.now() - cutAt).toBeLessThanOrEqual(15_000);
  await expect.poll(() => spoken(page)).toEqual(["Sonido activado", "Sin conexión"]);
  await expectMobileAcceptance(page);
  await shoot(page, "caja-offline");

  // While offline: one payment received 5 minutes ago (stored without broadcast,
  // as if the outage had lasted that long) and one fresh payment.
  const oldId = insertPastPayment(stall.publicId, 4550, 5, "Banorte");
  expect((await postWebhook(request, signedWebhook(stall, { amountPesos: 12, bankCode: 40014 }))).body.status).toBe(
    "processed",
  );
  await page.waitForTimeout(1000);
  await expect(page.locator(".payments li")).toHaveCount(0);

  await setNetworkDown(request, false);
  await expect(status(page)).toHaveText("Conectado", { timeout: 10_000 });
  await expect(page.locator(".last-amount")).toHaveText("$12.00");

  // Recovered once, then only the fresh payment is spoken.
  await expect
    .poll(() => spoken(page))
    .toEqual([
      "Sonido activado",
      "Sin conexión",
      "Conexión recuperada",
      "Recibiste doce pesos, de Santander. Lleva una de cinco.",
    ]);
  const old = page.locator(`.payments li[data-payment-id="${oldId}"]`);
  await expect(old).toContainText("$45.50");
  await expect(old).toContainText("Llegó sin conexión");
  await expect(page.locator(".payments li").first()).not.toContainText("Llegó sin conexión");
  await page.waitForTimeout(1000);
  expect((await spoken(page)).join(" | ")).not.toContain("cuarenta y cinco");
  await expectMobileAcceptance(page);
  await shoot(page, "caja-recovered");
});

test("a webhook payment is spoken even when pey's clock is ten minutes off", async ({ page, request }) => {
  // The voice must not depend on a third party's clock: a webhook payment is
  // measured from when our server received it, not from pey's datePaid.
  const stall = await createStall(request, "Cremería La Vaquita");
  await openActiveCaja(page, stall.cajaPath);
  await postWebhook(request, signedWebhook(stall, { amountPesos: 5, paidSecondsAgo: 600 }));
  await postWebhook(request, signedWebhook(stall, { amountPesos: 6, paidSecondsAgo: -600 }));
  await expect
    .poll(() => spoken(page))
    .toEqual([
      "Sonido activado",
      "Recibiste cinco pesos, de BBVA. Lleva una de cinco.",
      "Recibiste seis pesos, de BBVA. Lleva dos de cinco.",
    ]);
  await expect(page.locator(".payments li")).toHaveCount(2);
  await expect(page.locator(".payments li", { hasText: "Llegó sin conexión" })).toHaveCount(0);
});
