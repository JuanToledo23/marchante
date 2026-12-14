import { expect, test, type Page } from "./fixtures";
import { ADMIN_TOKEN } from "./env";
import { armPeyFailure, countRows, createStall, expectMobileAcceptance, shoot } from "./support";

async function signIn(page: Page, token: string) {
  await page.goto("/admin");
  await page.getByLabel("Token de administrador").fill(token);
  await page.getByRole("button", { name: "Entrar" }).click();
}

/** SPEC 11: "Nuevo puesto" opens the creation form on its own screen. */
async function openNewStall(page: Page) {
  await page.getByRole("link", { name: "Nuevo puesto" }).click();
  await expect(page.getByRole("heading", { name: "Nuevo puesto" })).toBeVisible();
}

/** SPEC 11: a stall's links and owner actions live on its own screen, opened from its row. */
async function openStall(page: Page, name: string) {
  await page.locator(".admin-row").filter({ hasText: name }).first().click();
  await expect(page.getByRole("heading", { level: 1, name })).toBeVisible();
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
  await expect(page.getByRole("link", { name: "Nuevo puesto" })).toHaveCount(0);
  await expectMobileAcceptance(page);
  await shoot(page, "admin-bad-token");
});

test("a good token creates a stall with relative QR and Caja links", async ({ page }) => {
  await signIn(page, ADMIN_TOKEN);
  await expect(page.getByRole("heading", { name: "Puestos", exact: true })).toBeVisible();
  await expectMobileAcceptance(page);
  await shoot(page, "admin-signed-in");

  await openNewStall(page);
  await page.getByLabel("Nombre del puesto").fill("Tortillería La Güera");
  await page.getByLabel("Nombre del titular de la cuenta (opcional)").fill("Ana Güemes");
  await page.getByRole("button", { name: "Crear puesto" }).click();
  await expect(page.getByRole("status")).toContainText("Listo: se creó «Tortillería La Güera».");

  // The new stall's own screen: its links in the "Abrir" card.
  await expect(page.getByRole("heading", { level: 1, name: "Tortillería La Güera" })).toBeVisible();
  const card = page.locator("section").filter({ has: page.getByRole("heading", { name: "Abrir" }) });
  const qrHref = await card.getByRole("link", { name: "Página del QR" }).getAttribute("href");
  const cajaHref = await card.getByRole("link", { name: "Caja", exact: true }).getAttribute("href");
  expect(qrHref).toMatch(/^\/qr\/[\w-]{8}$/);
  expect(cajaHref).toMatch(/^\/caja\/[\w-]{22}$/);
  // The fourth link: the stall's printable poster (SPEC 04 section 4.3).
  const posterHref = await card.getByRole("link", { name: "Cartel" }).getAttribute("href");
  expect(posterHref).toBe(qrHref!.replace("/qr/", "/cartel/"));
  for (const link of await card.getByRole("link").all()) {
    expect(await link.getAttribute("rel")).toBe("noopener noreferrer");
  }
  await expectMobileAcceptance(page, { primaryActions: 0 });
  await shoot(page, "admin-created");

  // The token survives a reload within the browser session.
  await page.reload();
  await expect(page.getByRole("heading", { level: 1, name: "Tortillería La Güera" })).toBeVisible();
  // Back on the list, the form is empty again.
  await page.getByRole("link", { name: /Volver/ }).click();
  await openNewStall(page);
  await expect(page.getByLabel("Nombre del puesto")).toHaveValue("");

  await page.goto(qrHref!);
  await expect(page.getByRole("heading", { name: "Tortillería La Güera" })).toBeVisible();
});

test("when pey fails, the merchant sees why and nothing is saved", async ({ page, request }) => {
  await signIn(page, ADMIN_TOKEN);
  await openNewStall(page);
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

test("renewing the owner's link: confirmation, new link shown, old one stops working", async ({ page, request }) => {
  const stall = await createStall(request, "Fonda Renovada", null);
  await signIn(page, ADMIN_TOKEN);
  await openStall(page, "Fonda Renovada");
  const card = page.locator("main");
  await card.getByRole("button", { name: "Renovar enlace del dueño" }).click();
  await expect(card.getByText("El enlace anterior dejará de servir. ¿Renovar?")).toBeVisible();
  await card.getByRole("button", { name: "Cancelar" }).click();
  await expect(card.getByRole("link", { name: "Panel del dueño" })).toHaveAttribute("href", stall.ownerPath);

  await card.getByRole("button", { name: "Renovar enlace del dueño" }).click();
  await card.getByRole("button", { name: "Renovar", exact: true }).click();
  const renewed = card.locator(".renewed a");
  await expect(renewed).toBeVisible();
  await expect(card.getByText("Revisa también Celulares y borra los que no reconozcas.")).toBeVisible();
  const newPath = (await renewed.getAttribute("href"))!;
  expect(newPath).toMatch(/^\/dueno\/[\w-]{22}$/);
  expect(newPath).not.toBe(stall.ownerPath);
  await expect(card.getByRole("link", { name: "Panel del dueño" })).toHaveAttribute("href", newPath);
  await shoot(page, "admin-owner-link-renewed");

  await page.goto(stall.ownerPath);
  await expect(page.getByRole("heading", { name: "Puesto no encontrado" })).toBeVisible();
  await page.goto(newPath);
  await expect(page.getByRole("heading", { name: "Fonda Renovada" })).toBeVisible();
});
