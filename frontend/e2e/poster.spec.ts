import { readFileSync } from "node:fs";
import path from "node:path";
import { expect, test, type Page } from "./fixtures";
import { SCREENS_DIR, createStall, expectMobileAcceptance, shoot, sql } from "./support";

/** The stall poster, /cartel/{public_id} (SPEC 04 section 4.3). */

/** 9 cm in CSS pixels (96 px per inch). */
const NINE_CM_PX = (9 / 2.54) * 96;

function pdfPages(pdf: Buffer): { count: number; mediaBoxes: string[] } {
  const text = pdf.toString("latin1");
  return {
    count: (text.match(/\/Type\s*\/Page(?![s\w])/g) ?? []).length,
    mediaBoxes: [...text.matchAll(/\/MediaBox\s*\[([^\]]+)\]/g)].map((m) => m[1].trim().split(/\s+/).map(Number).join(" ")),
  };
}

async function printPdf(page: Page, name: string): Promise<Buffer> {
  await page.emulateMedia({ media: "print" });
  const file = path.join(SCREENS_DIR, `${name}.pdf`);
  // The page's own @page rule decides the paper: US Letter, portrait.
  await page.pdf({ path: file, preferCSSPageSize: true, printBackground: true });
  await page.emulateMedia({ media: "screen" });
  return readFileSync(file);
}

test("the poster shows the stall, the QR, three steps, the pilón and the holder", async ({ page, request }) => {
  const stall = await createStall(request, "Pollería Doña Mari", "María López");
  await page.goto(`/cartel/${stall.publicId}`);
  await expect(page.getByRole("heading", { level: 1, name: "Pollería Doña Mari" })).toBeVisible();
  await expect(page.getByText("Paga aquí con CoDi")).toBeVisible();
  await expect(page.getByRole("img", { name: "Código QR de Pollería Doña Mari" })).toBeVisible();
  await expect(page.locator(".poster-steps li")).toHaveText(["1 Abre la app de tu banco y escanea", "2 Escribe el monto", "3 Aprueba"]);
  await expect(page.getByText("Cada 5 compras, tu pilón.")).toBeVisible();
  await expect(page.getByText("El pago aparecerá a nombre de María López")).toBeVisible();
  await expect(page.locator(".poster-footer")).toHaveText(/^Marchante · Aviso de privacidad: [\w.:-]+\/privacidad$/);
  await expect(page).toHaveTitle("Cartel de Pollería Doña Mari · Marchante");
  // No logos or pictures: only inline drawings and the QR.
  await expect(page.locator(".poster img")).toHaveCount(0);
  await expectMobileAcceptance(page, { primaryActions: 1 });
  await shoot(page, "poster");
});

test("'Imprimir' opens the print dialog; the print is one Letter page with no button", async ({ page, request }) => {
  const stall = await createStall(request, "Pollería Doña Mari", "María López");
  await page.addInitScript(() => {
    (window as unknown as { __printed: number }).__printed = 0;
    window.print = () => {
      (window as unknown as { __printed: number }).__printed += 1;
    };
  });
  await page.goto(`/cartel/${stall.publicId}`);
  await page.getByRole("button", { name: "Imprimir" }).click();
  expect(await page.evaluate(() => (window as unknown as { __printed: number }).__printed)).toBe(1);

  await page.emulateMedia({ media: "print" });
  await expect(page.getByRole("button", { name: "Imprimir" })).toBeHidden();
  await expect(page.locator(".poster-toolbar")).toBeHidden();
  const qr = await page.locator(".poster-qr svg").boundingBox();
  expect(qr!.width, "QR at least 9 cm wide on paper").toBeGreaterThanOrEqual(NINE_CM_PX);
  // Black on white: nothing on the printed poster depends on color.
  const colors = await page.locator(".poster, .poster *").evaluateAll((els) =>
    [...new Set(els.map((el) => getComputedStyle(el).color))],
  );
  expect(colors).toEqual(["rgb(0, 0, 0)"]);
  await page.emulateMedia({ media: "screen" });

  const pdf = pdfPages(await printPdf(page, "poster-print"));
  expect(pdf.count, "printed pages").toBe(1);
  expect(pdf.mediaBoxes, "US Letter portrait, in points").toEqual(["0 0 612 792"]);
});

test("the longest poster (long name, long holder, pilón on) still prints on one page", async ({ page, request }) => {
  // The longest values the admin accepts: an 80-character name and a 120-character holder, in wide letters.
  const name = "MERCADO WWW MAMÁ MÓNICA ".repeat(4).slice(0, 80).trim();
  const holder = "MARÍA GUADALUPE WWW MONTEMAYOR ".repeat(4).slice(0, 120).trim();
  const stall = await createStall(request, name, holder);
  sql(`UPDATE stalls SET pilon_min_centavos = 100000, pilon_every = 20 WHERE public_id = '${stall.publicId}'`);
  await page.goto(`/cartel/${stall.publicId}`);
  await expect(page.getByText("Cada 20 compras de $1,000 o más, tu pilón.")).toBeVisible();
  // Nothing is cut off: the whole name is visible under print media too.
  await page.emulateMedia({ media: "print" });
  const clipped = await page.locator(".poster-name").evaluate((el) => el.scrollHeight > el.clientHeight + 1);
  expect(clipped).toBe(false);
  await page.emulateMedia({ media: "screen" });
  await expectMobileAcceptance(page, { primaryActions: 1 });
  await shoot(page, "poster-long-name");
  const pdf = pdfPages(await printPdf(page, "poster-long-name-print"));
  expect(pdf.count).toBe(1);
});

test("with the pilón off and no holder, those lines do not appear", async ({ page, request }) => {
  const stall = await createStall(request, "Fonda Lupita", null);
  sql(`UPDATE stalls SET pilon_enabled = false WHERE public_id = '${stall.publicId}'`);
  await page.goto(`/cartel/${stall.publicId}`);
  await expect(page.getByRole("heading", { level: 1, name: "Fonda Lupita" })).toBeVisible();
  await expect(page.getByText(/tu pilón/)).toHaveCount(0);
  await expect(page.getByText("El pago aparecerá a nombre de")).toHaveCount(0);
  await expectMobileAcceptance(page, { primaryActions: 1 });
  await shoot(page, "poster-no-pilon");
  const pdf = pdfPages(await printPdf(page, "poster-no-pilon-print"));
  expect(pdf.count).toBe(1);
});

test("the pilón line follows the owner's N", async ({ page, request }) => {
  const stall = await createStall(request, "Tortillería La Güera", null);
  sql(`UPDATE stalls SET pilon_every = 12 WHERE public_id = '${stall.publicId}'`);
  await page.goto(`/cartel/${stall.publicId}`);
  await expect(page.getByText("Cada 12 compras, tu pilón.")).toBeVisible();
  sql(`UPDATE stalls SET pilon_min_centavos = 5000 WHERE public_id = '${stall.publicId}'`);
  await page.reload();
  await expect(page.getByText("Cada 12 compras de $50 o más, tu pilón.")).toBeVisible();
});

test("an unknown poster id shows 'Puesto no encontrado'", async ({ page }) => {
  await page.goto("/cartel/noexiste");
  await expect(page.getByRole("heading", { name: "Puesto no encontrado" })).toBeVisible();
  await expectMobileAcceptance(page, { primaryActions: 0 });
  await shoot(page, "poster-not-found");
});

test("the poster offers a retry when the network fails", async ({ page, request }) => {
  const stall = await createStall(request, "Jugos Mary", null);
  await page.route("**/api/stalls/**", (route) => route.abort("internetdisconnected"));
  await page.goto(`/cartel/${stall.publicId}`);
  await expect(page.getByRole("alert")).toHaveText("Sin conexión. Revisa tu internet e intenta de nuevo.");
  await expectMobileAcceptance(page);
  await shoot(page, "poster-network-error");
  await page.unroute("**/api/stalls/**");
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("heading", { name: "Jugos Mary" })).toBeVisible();
});
