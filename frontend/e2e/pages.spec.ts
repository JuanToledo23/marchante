import { expect, test } from "@playwright/test";
import { expectMobileAcceptance, shoot } from "./support";

test("home says what Marchante is, in Spanish", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("heading", { name: "Marchante" })).toBeVisible();
  await expect(page.getByText("Tu puesto dice en voz alta cada pago")).toBeVisible();
  await expect(page).toHaveTitle("Marchante");
  await expectMobileAcceptance(page, { primaryActions: 0 });
  await shoot(page, "home");
});

test("an unknown route falls back to the home page", async ({ page }) => {
  await page.goto("/no-existe");
  await expect(page.getByRole("heading", { name: "Marchante" })).toBeVisible();
});
