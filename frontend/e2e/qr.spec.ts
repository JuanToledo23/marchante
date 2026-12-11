import { expect, test } from "./fixtures";
import path from "node:path";
import { SCREENS_DIR, createStall, expectMobileAcceptance, shoot } from "./support";

test("QR page shows the stall, the QR and the instructions", async ({ page, request }) => {
  const stall = await createStall(request, "Pollería Doña Mari", "María López");
  await page.goto(stall.qrPath);
  await expect(page.getByRole("heading", { name: "Pollería Doña Mari" })).toBeVisible();
  const qr = page.getByRole("img", { name: "Código QR de Pollería Doña Mari" });
  await expect(qr).toBeVisible();
  const box = await qr.boundingBox();
  expect(box!.width).toBeGreaterThanOrEqual(280);
  await expect(page.getByText("Escanea desde la app de tu banco, escribe el monto y aprueba")).toBeVisible();
  await expect(page.getByText("El pago aparecerá a nombre de María López")).toBeVisible();
  await expect(page).toHaveTitle("Pollería Doña Mari · Marchante");
  await expect(page.locator(".privacy-footer")).toHaveText(/^Marchante · Aviso de privacidad: [\w.:-]+\/privacidad$/);
  await expectMobileAcceptance(page, { primaryActions: 0 });
  await shoot(page, "qr");

  await page.emulateMedia({ media: "print" });
  await page.pdf({ path: path.join(SCREENS_DIR, "qr-print.pdf"), format: "Letter", printBackground: true });
  await page.emulateMedia({ media: "screen" });
});

test("QR page without an account holder omits that line", async ({ page, request }) => {
  const stall = await createStall(request, "Fonda Lupita", null);
  await page.goto(stall.qrPath);
  await expect(page.getByRole("heading", { name: "Fonda Lupita" })).toBeVisible();
  await expect(page.getByText("El pago aparecerá a nombre de")).toHaveCount(0);
});

test("unknown QR id shows 'Puesto no encontrado'", async ({ page }) => {
  await page.goto("/qr/noexiste");
  await expect(page.getByRole("heading", { name: "Puesto no encontrado" })).toBeVisible();
  await expectMobileAcceptance(page, { primaryActions: 0 });
  await shoot(page, "qr-not-found");
});

test("QR page offers a retry when the network fails", async ({ page, request }) => {
  const stall = await createStall(request, "Jugos Mary", null);
  await page.route("**/api/stalls/**", (route) => route.abort("internetdisconnected"));
  await page.goto(stall.qrPath);
  await expect(page.getByRole("alert")).toHaveText("Sin conexión. Revisa tu internet e intenta de nuevo.");
  await expectMobileAcceptance(page);
  await shoot(page, "qr-network-error");
  await page.unroute("**/api/stalls/**");
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("heading", { name: "Jugos Mary" })).toBeVisible();
});
