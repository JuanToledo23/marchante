import { expect, test } from "@playwright/test";
import { VITE_PORT } from "./env";
import { createStall, signedWebhook, spoken, stubSpeech } from "./support";

/**
 * The Vite dev server runs on a non-default port here (see e2e/env.ts). The
 * page, the API, the SSE stream and the webhook route all go through its proxy:
 * nothing depends on the dev port and no CORS is involved.
 */
test(`dev server on port ${VITE_PORT}: admin links, API proxy and SSE work`, async ({ page, request, baseURL }) => {
  const stall = await createStall(request, "Puesto de prueba");

  await stubSpeech(page);
  await page.goto(stall.cajaPath);
  await page.getByRole("button", { name: "Activar sonido" }).click();
  await expect(page.locator(".caja-header [role=status]")).toHaveText("Conectado");

  // Post the webhook through the dev proxy too.
  const hook = signedWebhook(stall, { amountPesos: 3.5 });
  const res = await request.post(`${baseURL}/webhooks/pey`, { headers: hook.headers, data: hook.body });
  expect((await res.json()).status).toBe("processed");
  await expect(page.locator(".last-amount")).toHaveText("$3.50", { timeout: 2000 });
  await expect
    .poll(() => spoken(page))
    .toEqual(["Sonido activado", "Recibiste tres pesos con cincuenta centavos, de BBVA. Lleva una de cinco."]);

  // Same-origin requests only: nothing in the page talks to the backend port directly.
  const origins = new Set<string>();
  page.on("request", (r) => origins.add(new URL(r.url()).origin));
  await page.reload();
  expect([...origins]).toEqual([new URL(baseURL!).origin]);
});
