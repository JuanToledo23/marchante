import { expect, test, type Page } from "./fixtures";
import { ADMIN_TOKEN } from "./env";
import { createStall, expectMobileAcceptance, shoot, spoken, stubSpeech } from "./support";

/** Owner page: tap targets of at least 56 px (SPEC 02 section 6). */
const OWNER_TARGET = 56;

const toggle = (page: Page, name: string) => page.getByRole("switch", { name });
const stepper = (page: Page, name: string) => page.getByRole("group", { name, exact: true });

/** The owner link opens on Ventas (SPEC 03); the pilón rule is one tap away. */
async function openPilon(page: Page, ownerPath: string) {
  await page.goto(ownerPath);
  await page.getByRole("button", { name: "Pilón", exact: true }).click();
  await expect(page).toHaveURL(/#pilon\/today$/);
}

async function expectSaved(page: Page) {
  await expect(page.locator(".save-line")).toHaveText("✓ Guardado");
}

test("the owner page opens from the admin's 'Panel del dueño' link", async ({ page, request }) => {
  const stall = await createStall(request, "Pollería Doña Mari");
  await page.goto("/admin");
  await page.getByLabel("Token de administrador").fill(ADMIN_TOKEN);
  await page.getByRole("button", { name: "Entrar" }).click();
  // SPEC 11: the links live on the stall's own screen, opened from its row.
  await page.locator(".admin-row").filter({ hasText: "Pollería Doña Mari" }).first().click();
  const link = page.getByRole("link", { name: "Panel del dueño" });
  await expect(link).toHaveAttribute("href", stall.ownerPath);
  expect(stall.ownerPath).toMatch(/^\/dueno\/[\w-]{22}$/);
  await shoot(page, "admin-with-owner-link");

  await page.goto(stall.ownerPath);
  // SPEC 11: the stall's name heads Inicio; Pilón has its own title.
  await expect(page.getByRole("heading", { name: "Pollería Doña Mari" })).toBeVisible();
  await page.getByRole("button", { name: "Pilón", exact: true }).click();
  await expect(page).toHaveURL(/#pilon\/today$/);
  await expect(page.getByRole("heading", { name: "Pilón" })).toBeVisible();
  await expect(toggle(page, "Dar pilón")).toHaveAttribute("aria-checked", "true");
  await expect(stepper(page, "Cada cuántas compras").locator("output")).toHaveText("5");
  await expect(toggle(page, "Decir cuántas lleva")).toHaveAttribute("aria-checked", "true");
  await expect(toggle(page, "Compra mínima para que cuente")).toHaveAttribute("aria-checked", "false");
  await expect(page.getByText("Cada 5 compras, tu cliente gana su pilón.")).toBeVisible();
  await expect(page.locator("input, textarea, select")).toHaveCount(0);
  await expect(page.getByRole("button", { name: /guardar/i })).toHaveCount(0);
  await expectMobileAcceptance(page, { primaryActions: 0, minTarget: OWNER_TARGET });
  const numberSize = await stepper(page, "Cada cuántas compras")
    .locator("output")
    .evaluate((el) => parseFloat(getComputedStyle(el).fontSize));
  expect(numberSize).toBeGreaterThanOrEqual(40);
  await shoot(page, "owner-default");
});

test("stepper and toggles save at once and survive a reload", async ({ page, request }) => {
  const stall = await createStall(request, "Carnicería El Toro");
  await openPilon(page, stall.ownerPath);
  const every = stepper(page, "Cada cuántas compras");

  await every.getByRole("button", { name: /^Menos/ }).click();
  await expectSaved(page);
  for (let i = 0; i < 2; i++) await every.getByRole("button", { name: /^Menos/ }).click();
  await expect(every.locator("output")).toHaveText("2");
  await expect(every.getByRole("button", { name: /^Menos/ })).toBeDisabled(); // 2 is the minimum
  await expectSaved(page);

  await toggle(page, "Decir cuántas lleva").click();
  await expectSaved(page);
  await toggle(page, "Compra mínima para que cuente").click();
  const minimum = stepper(page, "Compra mínima");
  await expect(minimum.locator("output")).toHaveText("50 pesos");
  await minimum.getByRole("button", { name: /^Más/ }).click();
  await minimum.getByRole("button", { name: /^Más/ }).click();
  await expect(minimum.locator("output")).toHaveText("70 pesos");
  await expectSaved(page);
  await expect(page.getByText("Cada 2 compras de 70 pesos o más, tu cliente gana su pilón.")).toBeVisible();
  await expectMobileAcceptance(page, { primaryActions: 0, minTarget: OWNER_TARGET });
  await shoot(page, "owner-saved");

  await page.reload();
  await expect(every.locator("output")).toHaveText("2");
  await expect(toggle(page, "Decir cuántas lleva")).toHaveAttribute("aria-checked", "false");
  await expect(toggle(page, "Compra mínima para que cuente")).toHaveAttribute("aria-checked", "true");
  await expect(stepper(page, "Compra mínima").locator("output")).toHaveText("70 pesos");

  // Pilón off: the stepper is disabled and the sentence says so.
  await toggle(page, "Dar pilón").click();
  await expectSaved(page);
  await expect(every.getByRole("button", { name: /^Más/ })).toBeDisabled();
  await expect(page.getByText("El pilón está apagado: la caja no cuenta compras.")).toBeVisible();
  await expectMobileAcceptance(page, { primaryActions: 0, minTarget: OWNER_TARGET });
  await shoot(page, "owner-pilon-off");
  await page.reload();
  await expect(toggle(page, "Dar pilón")).toHaveAttribute("aria-checked", "false");
});

test("a failed save returns the control to its previous value and offers 'Reintentar'", async ({ page, request }) => {
  const stall = await createStall(request, "Fonda Lupita");
  await openPilon(page, stall.ownerPath);
  await page.route("**/api/owner/*/pilon", (route) => route.abort("internetdisconnected"));
  const every = stepper(page, "Cada cuántas compras");
  await every.getByRole("button", { name: /^Más/ }).click();
  await expect(page.getByRole("alert")).toContainText("No se pudo guardar el cambio.");
  await expect(every.locator("output")).toHaveText("5");
  await expectMobileAcceptance(page, { primaryActions: 1, minTarget: OWNER_TARGET });
  await shoot(page, "owner-save-error");

  await page.unroute("**/api/owner/*/pilon");
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expectSaved(page);
  await expect(every.locator("output")).toHaveText("6");
  await page.reload();
  await expect(every.locator("output")).toHaveText("6");
});

test("'Escuchar ejemplo' speaks the sample with the current settings and creates nothing", async ({ page, request }) => {
  const stall = await createStall(request, "Jugos Mary");
  await stubSpeech(page);
  await openPilon(page, stall.ownerPath);
  await page.getByRole("button", { name: "Escuchar ejemplo" }).click();
  await expect
    .poll(() => spoken(page))
    .toEqual([
      "Recibiste ciento ochenta y siete pesos. Lleva cuatro de cinco.",
      "Recibiste ciento ochenta y siete pesos. Le toca su pilón.",
    ]);

  const every = stepper(page, "Cada cuántas compras");
  for (let i = 0; i < 3; i++) await every.getByRole("button", { name: /^Menos/ }).click();
  await toggle(page, "Decir cuántas lleva").click();
  await expectSaved(page);
  await expect(page.getByRole("button", { name: "Escuchar ejemplo" })).toBeEnabled();
  await page.getByRole("button", { name: "Escuchar ejemplo" }).click();
  await expect
    .poll(async () => (await spoken(page)).slice(2))
    .toEqual(["Recibiste ciento ochenta y siete pesos", "Recibiste ciento ochenta y siete pesos. Le toca su pilón."]);

  // Nothing reached the stall: no payment was created.
  const list = await request.get(`${stall.cajaPath.replace("/caja/", "/api/caja/")}/payments`);
  expect((await list.json()).payments).toEqual([]);
});

test("owner page states: not found, loading error with retry", async ({ page, request }) => {
  await page.goto("/dueno/token-que-no-existe");
  await expect(page.getByRole("heading", { name: "Puesto no encontrado" })).toBeVisible();
  await expectMobileAcceptance(page, { primaryActions: 0, minTarget: OWNER_TARGET });
  await shoot(page, "owner-not-found");

  const stall = await createStall(request, "Tortillería La Güera");
  await page.route("**/api/owner/**", (route) => route.abort("internetdisconnected"));
  await page.goto(stall.ownerPath);
  await expect(page.getByRole("alert")).toHaveText("Sin conexión. Revisa tu internet e intenta de nuevo.");
  await expectMobileAcceptance(page, { primaryActions: 1, minTarget: OWNER_TARGET });
  await shoot(page, "owner-load-error");
  await page.unroute("**/api/owner/**");
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("heading", { name: "Tortillería La Güera" })).toBeVisible();
});
