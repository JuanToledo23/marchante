import { expect, test } from "./fixtures";
import { createStall, shoot } from "./support";

/**
 * The service worker (SPEC 06 section 5): after one load with internet, the
 * Caja opens without internet and shows "Sin conexión" instead of the
 * browser's error page. The only test that lets the worker run.
 */
test.use({ serviceWorkers: "allow" });

test("after one online load, the Caja opens offline and shows 'Sin conexión'", async ({ page, context, request }) => {
  const stall = await createStall(request, "Fonda Sin Red");
  await page.goto(stall.cajaPath);
  await expect(page.getByRole("button", { name: "Activar sonido" })).toBeEnabled();

  // The worker installs, takes over, and keeps this page's shell.
  await expect
    .poll(
      () =>
        page.evaluate(async () => {
          const shell = await caches.match(location.origin + location.pathname);
          return Boolean(navigator.serviceWorker.controller) && Boolean(shell);
        }),
      { timeout: 10_000 },
    )
    .toBe(true);
  const cached = await page.evaluate(async () => {
    const names = await caches.keys();
    const urls: string[] = [];
    for (const name of names) for (const r of await (await caches.open(name)).keys()) urls.push(new URL(r.url).pathname);
    return urls;
  });
  // Only the shell and static files; never an API answer.
  expect(cached.filter((path) => path.startsWith("/api/"))).toEqual([]);
  expect(cached).toContain(new URL(stall.cajaUrl).pathname);
  expect(cached.some((path) => path.startsWith("/assets/"))).toBe(true);

  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.getByRole("alert")).toContainText("Sin conexión");
    await expect(page.getByRole("button", { name: "Reintentar" })).toBeVisible();
    await shoot(page, "caja-offline-from-service-worker");
  } finally {
    await context.setOffline(false);
  }
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByRole("button", { name: "Activar sonido" })).toBeEnabled();
});

test("the owner page opens offline too, with its 'Sin conexión'", async ({ page, context, request }) => {
  const stall = await createStall(request, "Jugos Sin Red");
  // Ventas holds the "Sin conexión" line; the page opens on Inicio (SPEC 11).
  await page.goto(`${stall.ownerPath}#ventas/today`);
  await expect(page.getByRole("heading", { name: "Ventas" })).toBeVisible();
  await expect
    .poll(() => page.evaluate(async () => Boolean(await caches.match(location.origin + location.pathname))), {
      timeout: 10_000,
    })
    .toBe(true);
  await context.setOffline(true);
  try {
    await page.reload();
    await expect(page.getByRole("alert")).toContainText("Sin conexión");
  } finally {
    await context.setOffline(false);
  }
});
