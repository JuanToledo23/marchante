import { APP_URL } from "./env";
import { expect, test } from "./fixtures";
import { createStall, insertPayment, stubSpeech } from "./support";

/** Hardening against the real app (SPEC 04 section 4.5). */

const HEADERS = {
  "referrer-policy": "no-referrer",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "permissions-policy": "camera=(), microphone=(), geolocation=(), payment=()",
};

test("every kind of response carries the security headers", async ({ request }) => {
  const stall = await createStall(request, "Puesto Seguro");
  for (const path of ["/", "/privacidad", stall.cajaPath, stall.ownerPath, stall.qrPath, "/admin", "/robots.txt",
    `/api/stalls/${stall.publicId}`, "/api/public/demo", "/api/no-existe", "/manifest.webmanifest"]) {
    const response = await request.get(APP_URL + path);
    const headers = response.headers();
    for (const [name, value] of Object.entries(HEADERS)) expect(headers[name], `${name} on ${path}`).toBe(value);
    expect(headers["strict-transport-security"], path).toMatch(/^max-age=31536000/);
    expect(headers["content-security-policy"], path).toContain("frame-ancestors 'none'");
    expect(headers["content-security-policy"], path).toContain("script-src 'self'");
  }
});

test("private pages and every API response are not cached", async ({ request }) => {
  const stall = await createStall(request, "Puesto Privado");
  for (const path of [stall.cajaPath, stall.ownerPath, "/admin", `/api/caja/${stall.cajaPath.split("/").pop()}/payments`, `/api/stalls/${stall.publicId}`]) {
    expect((await request.get(APP_URL + path)).headers()["cache-control"], path).toBe("no-store");
  }
  expect((await request.get(APP_URL + "/")).headers()["cache-control"]).toBe("no-cache");
});

test("robots.txt allows only the public page and the notice; private pages say noindex", async ({ page, request }) => {
  const robots = await (await request.get(APP_URL + "/robots.txt")).text();
  expect(robots).toContain("Allow: /$");
  expect(robots).toContain("Allow: /privacidad$");
  expect(robots).toContain("Disallow: /\n");
  for (const word of ["caja", "dueno", "admin", "cartel", "qr"]) expect(robots).not.toMatch(new RegExp(`Allow: /${word}`));

  const stall = await createStall(request, "Puesto Oculto");
  for (const path of [stall.cajaPath, stall.ownerPath, "/admin", stall.qrPath, `/cartel/${stall.publicId}`]) {
    const response = await page.goto(path);
    expect(response!.headers()["x-robots-tag"], path).toBe("noindex, nofollow");
    await expect(page.locator('meta[name="robots"]'), path).toHaveAttribute("content", "noindex, nofollow");
  }
  for (const path of ["/", "/privacidad"]) {
    const response = await page.goto(path);
    expect(response!.headers()["x-robots-tag"], path).toBeUndefined();
    await expect(page.locator('meta[name="robots"]'), path).toHaveCount(0);
  }
});

test("following the WhatsApp fallback from the owner page sends no Referer", async ({ page, context, request }) => {
  const stall = await createStall(request, "Puesto Sin Referer");
  insertPayment(stall.publicId, { amountCentavos: 18_750, secondsAgo: 3, payer: "e2e-ref" });
  const seen: Array<Record<string, string>> = [];
  await context.route("https://wa.me/**", async (route) => {
    seen.push(await route.request().allHeaders());
    await route.fulfill({ status: 200, contentType: "text/plain", body: "whatsapp" });
  });
  // A phone without a share sheet: the page opens WhatsApp in a new tab.
  await page.addInitScript(() => Object.defineProperty(navigator, "share", { value: undefined, configurable: true }));
  await page.goto(`${stall.ownerPath}#ventas/today`);
  await expect(page.locator(".sales-amount")).toHaveText("$187.50");
  const popup = page.waitForEvent("popup");
  await page.getByRole("button", { name: "Compartir" }).click();
  const tab = await popup;
  await tab.waitForLoadState();
  expect(tab.url()).toMatch(/^https:\/\/wa\.me\/\?text=/);
  expect(seen).toHaveLength(1);
  expect(seen[0].referer, "Referer sent to WhatsApp").toBeUndefined();
  expect(JSON.stringify(seen[0])).not.toContain(stall.ownerPath.split("/").pop()!);
  expect(await tab.evaluate(() => document.referrer)).toBe("");
  expect(await tab.evaluate(() => window.opener)).toBeNull();
});

test("when the WhatsApp tab is blocked, going there in the same tab sends no Referer", async ({ page, request }) => {
  const stall = await createStall(request, "Puesto Bloqueado Sin Referer");
  insertPayment(stall.publicId, { amountCentavos: 5_000, secondsAgo: 3, payer: "e2e-ref2" });
  const seen: Array<Record<string, string>> = [];
  await page.route("https://wa.me/**", async (route) => {
    seen.push(await route.request().allHeaders());
    await route.fulfill({ status: 200, contentType: "text/plain", body: "whatsapp" });
  });
  await page.addInitScript(() => {
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    window.open = (() => null) as typeof window.open;
  });
  await page.goto(`${stall.ownerPath}#ventas/today`);
  await expect(page.locator(".sales-amount")).toHaveText("$50");
  await page.getByRole("button", { name: "Compartir" }).click();
  await expect(page).toHaveURL(/^https:\/\/wa\.me\//);
  expect(seen).toHaveLength(1);
  expect(seen[0].referer).toBeUndefined();
});

test("links that leave the site carry noopener noreferrer and send no Referer", async ({ page, context, request }) => {
  const stall = await createStall(request, "Puesto Enlaces", "Ana");
  for (const path of ["/", "/privacidad", stall.qrPath, `/cartel/${stall.publicId}`]) {
    await page.goto(path);
    await page.waitForLoadState("networkidle");
    const rels = await page.locator('a[href^="http"]').evaluateAll((as) => as.map((a) => a.getAttribute("rel") ?? ""));
    for (const rel of rels) {
      expect(rel.split(" "), path).toEqual(expect.arrayContaining(["noopener", "noreferrer"]));
    }
  }
  const seen: Array<Record<string, string>> = [];
  await context.route("https://github.com/**", async (route) => {
    seen.push(await route.request().allHeaders());
    await route.fulfill({ status: 200, contentType: "text/plain", body: "github" });
  });
  await page.goto("/");
  await page.getByRole("link", { name: "github.com/JuanToledo23/marchante" }).click();
  await expect(page).toHaveURL("https://github.com/JuanToledo23/marchante");
  expect(seen[0].referer).toBeUndefined();
});

test("the Caja works under the policy: live stream, speech and audio", async ({ page, request }) => {
  // The fixture fails this test on any policy violation; this one exercises the
  // Caja's whole path (manifest, scripts, styles, SSE, Web Audio, speech).
  const stall = await createStall(request, "Puesto CSP");
  await stubSpeech(page);
  const cspHeader = page.waitForResponse((r) => r.url().endsWith(stall.cajaPath));
  await page.goto(stall.cajaPath);
  expect((await (await cspHeader).allHeaders())["content-security-policy"]).toContain("connect-src 'self'");
  await page.getByRole("button", { name: "Activar sonido" }).click();
  await expect(page.locator(".caja-header [role=status]")).toHaveText("Conectado");
  const manifest = await page.evaluate(async () => (await fetch("/manifest.webmanifest")).ok);
  expect(manifest).toBe(true);
});

test("the font and the brand images come from this site, under the unchanged policy (SPEC 07)", async ({ page, request }) => {
  const stall = await createStall(request, "Puesto Rotulado");
  const origin = new URL(APP_URL).origin;
  const fonts: string[] = [];
  const images: string[] = [];
  page.on("request", (r) => {
    if (r.resourceType() === "font") fonts.push(r.url());
    if (r.resourceType() === "image") images.push(r.url());
  });
  for (const path of ["/", stall.cajaPath, `/cartel/${stall.publicId}`]) {
    await page.goto(path);
    // Wait for the page's own content (the cartel loads its stall first), then for its fonts.
    await expect(page.locator("h1")).not.toHaveText(/Cargando/);
    await page.evaluate(async () => {
      await document.fonts.ready;
    });
    expect(await page.evaluate(() => document.fonts.check("700 20px 'Source Sans 3'")), path).toBe(true);
    const csp = (await request.get(APP_URL + path)).headers()["content-security-policy"];
    expect(csp, path).toContain("font-src 'self'");
    expect(csp, path).toContain("img-src 'self'");
    expect(csp, path).not.toMatch(/https?:|data:/);
  }
  expect(fonts.length, "font files requested").toBeGreaterThan(0);
  for (const url of [...fonts, ...images]) expect(new URL(url).origin, url).toBe(origin);
  for (const url of fonts) expect(url).toMatch(/\/assets\/source-sans-3-latin-(400|700|800)-normal-[\w-]+\.woff2$/);
  expect(images.some((url) => /\/assets\/wordmark-[\w-]+\.webp$/.test(url)), "the wordmark loaded").toBe(true);
});
