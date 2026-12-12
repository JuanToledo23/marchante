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
  const demo = page.waitForResponse("**/api/public/demo");
  await page.goto("/");
  expect(await (await demo).json()).toEqual({ enabled: false });
  await expectHomeSections(page);
  await expect(page.getByRole("heading", { name: "Pruébalo" })).toHaveCount(0);
  await expect(page.getByRole("link", { name: "Abrir la Caja de demostración" })).toHaveCount(0);
  await expect(page).toHaveTitle("Marchante · Tu puesto dice en voz alta los pagos con su código");
  await expectMobileAcceptance(page, { primaryActions: 0 });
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
  await expectMobileAcceptance(page, { primaryActions: 1 });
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

// Leave no demo stall behind: later files expect the home page without one.
test.afterAll(() => removeDemoStall());
