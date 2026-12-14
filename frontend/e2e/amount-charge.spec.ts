import { PEY_STUB_URL } from "./env";
import { expect, test, type Page } from "./fixtures";
import { createStall, expectMobileAcceptance, postWebhook, shoot, signedWebhook, spoken, stubSpeech } from "./support";

/** SPEC 12 Part A: charge a fixed amount from the Caja, keypad to "Cobrado", with the fake pey. */

const status = (page: Page) => page.locator(".caja-header [role=status]");

interface StubQr {
  id: string;
  body: { amount: number; expiration: number; bankAccountId?: string; metadata: Record<string, string> };
}

test("amount charge: keypad, code, paid announcement, back to the Caja", async ({ page, request }) => {
  const stall = await createStall(request, "Frutería La Güera");
  await stubSpeech(page);
  await page.goto(stall.cajaPath);
  await page.getByRole("button", { name: "Activar sonido" }).click();
  await expect(status(page)).toHaveText("Conectado");

  // The fixed QR's Caja stays as it is; the option is a secondary button.
  await page.getByRole("button", { name: "Cobrar con monto" }).click();
  await expect(page.getByRole("heading", { name: "¿Cuánto vas a cobrar?" })).toBeVisible();

  // Nothing typed: the rule is said.
  await page.getByRole("button", { name: "Mostrar código" }).click();
  await expect(page.getByText("Escribe un monto entre $1 y $99,999.99.")).toBeVisible();

  const keypad = page.getByRole("group", { name: "Teclado" });
  for (const key of ["8", "5", ".", "5", "0", "0"]) await keypad.getByRole("button", { name: key, exact: true }).click();
  await expect(page.getByTestId("charge-typed")).toHaveText("$85.50");
  await keypad.getByRole("button", { name: "Borrar" }).click();
  await keypad.getByRole("button", { name: "Borrar" }).click();
  await keypad.getByRole("button", { name: "Borrar" }).click();
  await expect(page.getByTestId("charge-typed")).toHaveText("$85");
  await expectMobileAcceptance(page);
  await shoot(page, "caja-charge-keypad");

  await page.getByRole("button", { name: "Mostrar código" }).click();
  await expect(page.getByRole("heading", { name: "Cobro de $85.00" })).toBeVisible();
  await expect(page.getByText("Que tu cliente escanee este código.")).toBeVisible();
  await expect(page.getByRole("timer")).toHaveText(/^Vence en (10:00|9:[0-5]\d)$/);
  await expect(page.getByRole("button", { name: "Cancelar" })).toBeVisible();
  await expectMobileAcceptance(page, { primaryActions: 0 });
  await shoot(page, "caja-charge-code");

  // pey got a QR for exactly $85, expiring in 600 s, with the fixed QR's metadata plus
  // the charge's; this admin-created stall is legacy, so no bankAccountId.
  const qrs = (await (await request.get(`${PEY_STUB_URL}/__stub/qrs`)).json()) as StubQr[];
  const amountQr = qrs.find((q) => q.body.metadata.stall_id === stall.publicId && q.body.metadata.kind === "amount_charge");
  expect(amountQr).toBeTruthy();
  expect(amountQr!.body.amount).toBe(85);
  expect(amountQr!.body.expiration).toBe(600);
  expect(amountQr!.body.bankAccountId).toBeUndefined();

  // The customer pays the code on screen: announced like any payment, then "Cobrado".
  const res = await postWebhook(request, signedWebhook({ ...stall, peyQrId: amountQr!.id }, { amountPesos: 85 }));
  expect(res).toEqual({ status: 200, body: { status: "processed" } });
  await expect(page.getByText("Cobrado: $85.00")).toBeVisible({ timeout: 2000 });
  await expect.poll(() => spoken(page)).toEqual(["Sonido activado", "Recibiste ochenta y cinco pesos, de BBVA. Lleva una de cinco."]);
  await expect(page.getByRole("button", { name: "Nuevo cobro" })).toBeVisible();
  await expectMobileAcceptance(page);
  await shoot(page, "caja-charge-paid");

  // After 8 seconds, back to the Caja by itself, with the payment as the last one.
  await expect(page.getByRole("button", { name: "Cobrar con monto" })).toBeVisible({ timeout: 12_000 });
  await expect(page.locator(".last-amount")).toHaveText("$85.00");

  // A second payment to the same code is recorded, announced, and flagged.
  await postWebhook(request, signedWebhook({ ...stall, peyQrId: amountQr!.id }, { amountPesos: 85 }));
  await expect(page.getByText("Este código se pagó dos veces. Revísalo con tu cliente.")).toBeVisible({ timeout: 2000 });
  await expect(page.locator(".payments li")).toHaveCount(2);
  await shoot(page, "caja-charge-repeat");
});
