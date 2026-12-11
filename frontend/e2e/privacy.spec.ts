import { expect, test, type Page } from "./fixtures";
import { createStall, expectMobileAcceptance, shoot } from "./support";

/** The privacy notice (SPEC 04 section 4.4) and the ways to reach it. */

async function expectNotice(page: Page) {
  await expect(page).toHaveURL(/\/privacidad$/);
  await expect(page.getByRole("heading", { level: 1, name: "Aviso de privacidad" })).toBeVisible();
  for (const name of [
    "Quién responde",
    "Qué se guarda de quien paga",
    "Para qué",
    "Con quién se comparte",
    "Cuánto tiempo",
    "Cómo pedir que se borre o se corrija",
    "Cambios al aviso",
  ]) {
    await expect(page.getByRole("heading", { level: 2, name })).toBeVisible();
  }
}

test("the privacy notice reads well on a phone", async ({ page }) => {
  await page.goto("/privacidad");
  await expectNotice(page);
  await expect(page).toHaveTitle("Aviso de privacidad · Marchante");
  await expectMobileAcceptance(page, { primaryActions: 0 });
  await shoot(page, "privacy");
});

test("the privacy notice is reachable from the home page", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("link", { name: "Aviso de privacidad" }).click();
  await expectNotice(page);
  await page.getByRole("link", { name: "Marchante" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "Marchante" })).toBeVisible();
});

test("the privacy notice is reachable from the QR page and the poster", async ({ page, request }) => {
  const stall = await createStall(request, "Fonda Lupita", null);
  for (const path of [stall.qrPath, `/cartel/${stall.publicId}`]) {
    await page.goto(path);
    await expect(page.locator(".privacy-footer")).toHaveText(/^Marchante · Aviso de privacidad: [\w.:-]+\/privacidad$/);
    await page.locator(".privacy-footer a").click();
    await expectNotice(page);
  }
});
