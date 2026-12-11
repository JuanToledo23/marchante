import { expect, test, type Page } from "./fixtures";
import { ADMIN_TOKEN } from "./env";
import { armPeyFailure, countRows, expectMobileAcceptance, shoot } from "./support";

async function signIn(page: Page, token: string) {
  await page.goto("/admin");
  await page.getByLabel("Token de administrador").fill(token);
  await page.getByRole("button", { name: "Entrar" }).click();
}

test("sign-in screen", async ({ page }) => {
  await page.goto("/admin");
  await expect(page.getByRole("heading", { name: "Administración" })).toBeVisible();
  await expect(page.getByRole("button", { name: "Entrar" })).toBeDisabled();
  await expectMobileAcceptance(page);
  await shoot(page, "admin-sign-in");
});

test("a wrong admin token is refused and shows no stall data", async ({ page }) => {
  await signIn(page, "token-equivocado");
  await expect(page.getByRole("alert")).toHaveText("Token de administrador inválido.");
  await expect(page.getByRole("heading", { name: "Nuevo puesto" })).toHaveCount(0);
  await expectMobileAcceptance(page);
  await shoot(page, "admin-bad-token");
});

test("a good token creates a stall with relative QR and Caja links", async ({ page }) => {
  await signIn(page, ADMIN_TOKEN);
  await expect(page.getByRole("heading", { name: "Nuevo puesto" })).toBeVisible();
  await expectMobileAcceptance(page);
  await shoot(page, "admin-signed-in");

  await page.getByLabel("Nombre del puesto").fill("Tortillería La Güera");
  await page.getByLabel("Nombre del titular de la cuenta (opcional)").fill("Ana Güemes");
  await page.getByRole("button", { name: "Crear puesto" }).click();
  await expect(page.getByRole("status")).toContainText("Listo: se creó «Tortillería La Güera».");

  const card = page.locator(".stall-list li").filter({ hasText: "Tortillería La Güera" });
  const qrHref = await card.getByRole("link", { name: "Página del QR" }).getAttribute("href");
  const cajaHref = await card.getByRole("link", { name: "Caja (privado)" }).getAttribute("href");
  expect(qrHref).toMatch(/^\/qr\/[\w-]{8}$/);
  expect(cajaHref).toMatch(/^\/caja\/[\w-]{22}$/);
  // The fourth link: the stall's printable poster (SPEC 04 section 4.3).
  const posterHref = await card.getByRole("link", { name: "Cartel" }).getAttribute("href");
  expect(posterHref).toBe(qrHref!.replace("/qr/", "/cartel/"));
  for (const link of await card.getByRole("link").all()) {
    expect(await link.getAttribute("rel")).toBe("noopener noreferrer");
  }
  await expect(page.getByLabel("Nombre del puesto")).toHaveValue("");
  await expectMobileAcceptance(page);
  await shoot(page, "admin-created");

  // The token survives a reload within the browser session.
  await page.reload();
  await expect(page.getByRole("heading", { name: "Nuevo puesto" })).toBeVisible();

  await page.goto(qrHref!);
  await expect(page.getByRole("heading", { name: "Tortillería La Güera" })).toBeVisible();
});

test("when pey fails, the merchant sees why and nothing is saved", async ({ page, request }) => {
  await signIn(page, ADMIN_TOKEN);
  await expect(page.getByRole("heading", { name: "Nuevo puesto" })).toBeVisible();
  const before = countRows("stalls");
  await armPeyFailure(request, 500);
  await page.getByLabel("Nombre del puesto").fill("Carnicería El Toro");
  await page.getByRole("button", { name: "Crear puesto" }).click();
  await expect(page.getByRole("alert")).toHaveText(
    "No se pudo crear el código QR con el banco. No se guardó nada; intenta de nuevo.",
  );
  expect(countRows("stalls")).toBe(before);
  // The form keeps what was typed so the admin can retry.
  await expect(page.getByLabel("Nombre del puesto")).toHaveValue("Carnicería El Toro");
  await expectMobileAcceptance(page);
  await shoot(page, "admin-pey-failure");
});
