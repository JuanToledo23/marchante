import { expect, test } from "./fixtures";
import { expectMobileAcceptance, shoot } from "./support";

test("home says what Marchante is, in Spanish", async ({ page }) => {
  // Screenshots and acceptance checks see the page at rest (no reveal or loop mid-way).
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(page.getByRole("heading", { level: 1, name: "Marchante" })).toBeVisible();
  await expect(page.getByText("Cada pago con el código de tu puesto, tu celular te lo dice en voz alta.")).toBeVisible();
  await expect(page).toHaveTitle("Marchante · Tu puesto dice en voz alta los pagos con su código");
  // One primary per card (SPEC 11): the hero's "Quiero Marchante en mi puesto" (stage 10).
  await expect(page.locator(".home-signup .primary")).toHaveCount(1);
  await expectMobileAcceptance(page, { primaryActions: 1 });
  await shoot(page, "home");
});

test("an unknown route falls back to the home page", async ({ page }) => {
  await page.goto("/no-existe");
  await expect(page.getByRole("heading", { level: 1, name: "Marchante" })).toBeVisible();
});
