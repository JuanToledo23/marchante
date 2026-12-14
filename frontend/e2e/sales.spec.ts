import { expect, test, type Page } from "./fixtures";
import {
  OTHER_CLABE,
  PERIOD_START,
  TEST_CLABE,
  createStall,
  expectMobileAcceptance,
  insertPayment,
  postWebhook,
  seedSpread,
  shoot,
  signedWebhook,
  spoken,
  stubNoShare,
  stubShare,
  stubSpeech,
} from "./support";

/** Owner page: tap targets of at least 56 px (SPEC 02 section 6). */
const OWNER_TARGET = 56;
const NOTE = "Solo aparece lo cobrado con tu código de Marchante. El efectivo no se cuenta aquí.";

const periodButton = (page: Page, name: string) =>
  page.getByRole("group", { name: "Periodo" }).getByRole("button", { name, exact: true });
const navButton = (page: Page, name: "Inicio" | "Ventas" | "Pilón") =>
  page.getByRole("navigation", { name: "Secciones" }).getByRole("button", { name, exact: true });
const amount = (page: Page) => page.locator(".sales-amount");
/** "Hoy, …", "Esta semana": the period's heading, under the section's own "Ventas" title (SPEC 11). */
const periodHeading = (page: Page) => page.locator(".sales .period-heading h2");
const figure = (page: Page, label: string) => page.locator(".figures div").filter({ hasText: label }).locator("dd");

test("the owner link opens on Inicio; Ventas, one tap away, shows a new stall's empty state", async ({ page, request }) => {
  const stall = await createStall(request, "Puesto Nuevo");
  await stubSpeech(page);
  await page.goto(stall.ownerPath);
  await expect(page).toHaveURL(/#inicio\/today$/);
  await expect(navButton(page, "Inicio")).toHaveAttribute("aria-pressed", "true");
  await navButton(page, "Ventas").click();
  await expect(page).toHaveURL(/#ventas\/today$/);
  await expect(navButton(page, "Ventas")).toHaveAttribute("aria-pressed", "true");
  await expect(periodButton(page, "Hoy")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByText("Todavía no hay pagos hoy", { exact: true })).toBeVisible();
  await expect(page.getByText(NOTE)).toBeVisible();
  await expect(page.locator(".figures")).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Compartir" })).toHaveCount(0);
  await expect(page.locator("input, textarea, select, [contenteditable=true]")).toHaveCount(0);
  await expectMobileAcceptance(page, { primaryActions: 1, minTarget: OWNER_TARGET });
  await shoot(page, "ventas-new-stall-today");

  await page.getByRole("button", { name: "Escuchar resumen" }).click();
  await expect.poll(() => spoken(page)).toEqual(["Todavía no hay pagos hoy."]);

  for (const [button, message] of [
    ["Semana", "Todavía no hay pagos esta semana"],
    ["Mes", "Todavía no hay pagos este mes"],
    ["Año", "Todavía no hay pagos este año"],
  ]) {
    await periodButton(page, button).click();
    await expect(page.getByText(message, { exact: true })).toBeVisible();
  }
  await shoot(page, "ventas-new-stall-year");
});

test("signed webhooks from two payers change the numbers within one refresh", async ({ page, request }) => {
  const stall = await createStall(request, "Pollería Refresco");
  await page.clock.install();
  await page.goto(`${stall.ownerPath}#ventas/today`);
  await expect(page.getByText("Todavía no hay pagos hoy", { exact: true })).toBeVisible();

  expect((await postWebhook(request, signedWebhook(stall, { amountPesos: 187.5, clabe: TEST_CLABE }))).status).toBe(200);
  expect((await postWebhook(request, signedWebhook(stall, { amountPesos: 100, clabe: OTHER_CLABE }))).status).toBe(200);
  expect((await postWebhook(request, signedWebhook(stall, { amountPesos: 12, clabe: TEST_CLABE }))).status).toBe(200);

  // Nothing changes before the refresh...
  await page.clock.runFor(29_000);
  await expect(page.getByText("Todavía no hay pagos hoy", { exact: true })).toBeVisible();
  // ...and everything does with it.
  await page.clock.runFor(2_000);
  await expect(amount(page)).toHaveText("$299.50");
  await expect(page.locator(".sales-payments")).toHaveText("3 pagos");
  await expect(figure(page, "Clientes")).toHaveText("2");
  await expect(figure(page, "Regresaron")).toHaveText("0");
  await expect(figure(page, "Nuevos")).toHaveText("2");
  // Default rule: no pilón yet, and the pilón is on, so the line shows.
  await expect(page.locator(".pilones")).toHaveText("No diste pilones");
});

test("a failed refresh keeps the numbers and says 'Sin conexión' until the next success", async ({ page, request }) => {
  const stall = await createStall(request, "Fonda Sin Red");
  insertPayment(stall.publicId, { amountCentavos: 5_000, secondsAgo: 3, payer: "e2e-a" });
  await page.clock.install();
  await page.goto(`${stall.ownerPath}#ventas/today`);
  await expect(amount(page)).toHaveText("$50");

  await page.route("**/api/owner/*/summary**", (route) => route.abort("internetdisconnected"));
  await page.clock.runFor(31_000);
  await expect(page.locator(".stale-note")).toHaveText("Sin conexión");
  await expect(amount(page)).toHaveText("$50");
  await expectMobileAcceptance(page, { primaryActions: 1, minTarget: OWNER_TARGET });
  await shoot(page, "ventas-refresh-offline");

  await page.unroute("**/api/owner/*/summary**");
  insertPayment(stall.publicId, { amountCentavos: 2_500, secondsAgo: 1, payer: "e2e-b" });
  await page.clock.runFor(31_000);
  await expect(amount(page)).toHaveText("$75");
  await expect(page.locator(".stale-note")).toHaveCount(0);
});

test("a first load that fails offers 'Reintentar'", async ({ page, request }) => {
  const stall = await createStall(request, "Jugos Reintento");
  await page.route("**/api/owner/*/summary**", (route) => route.abort("internetdisconnected"));
  await page.goto(`${stall.ownerPath}#ventas/today`);
  await expect(page.getByRole("alert")).toHaveText("No se pudieron cargar tus ventas. Revisa el internet del celular.");
  await expectMobileAcceptance(page, { primaryActions: 1, minTarget: OWNER_TARGET });
  await shoot(page, "ventas-load-error");
  await page.unroute("**/api/owner/*/summary**");
  await page.getByRole("button", { name: "Reintentar" }).click();
  await expect(page.getByText("Todavía no hay pagos hoy", { exact: true })).toBeVisible();
});

/** A busy stall: a full year, a full week and a busy day, plus last year and returning customers. */
async function busyStall(request: Parameters<typeof createStall>[0]) {
  const stall = await createStall(request, "Pollería La Güera de la Merced");
  const { publicId } = stall;
  seedSpread(publicId, {
    fromSql: `${PERIOD_START.year} - interval '1 year'`,
    toSql: PERIOD_START.year,
    count: 600,
    payers: 120,
    salt: 1,
  });
  seedSpread(publicId, { fromSql: PERIOD_START.year, count: 700, payers: 150, salt: 2 });
  seedSpread(publicId, { fromSql: `${PERIOD_START.week} - interval '7 days'`, toSql: PERIOD_START.week, count: 90, payers: 60, salt: 3 });
  seedSpread(publicId, { fromSql: PERIOD_START.week, count: 110, payers: 70, salt: 4 });
  seedSpread(publicId, { fromSql: `${PERIOD_START.today} - interval '1 day'`, toSql: PERIOD_START.today, count: 28, payers: 25, salt: 5 });
  seedSpread(publicId, { fromSql: PERIOD_START.today, count: 34, payers: 30, salt: 6 });
  return stall;
}

test("each period button shows its breakdown, and a reload stays in place", async ({ page, request }) => {
  const stall = await busyStall(request);
  await page.goto(`${stall.ownerPath}#ventas/today`);
  await expect(periodHeading(page)).toHaveText(/^Hoy, (lunes|martes|miércoles|jueves|viernes|sábado|domingo) \d{1,2} de [a-z]+$/);
  // Today's 34, plus whatever of this week's and this year's spread fell today.
  await expect(page.locator(".sales-payments")).toHaveText(/^\d+ pagos$/);
  expect(Number((await page.locator(".sales-payments").textContent())!.split(" ")[0])).toBeGreaterThanOrEqual(34);
  await expect(page.getByRole("heading", { name: "Por hora" })).toBeVisible();
  await expect(page.locator(".breakdown-label").first()).toHaveText(/^\d{1,2} (am|pm)$/);
  await expect(page.getByText(/^Tu mejor hora: de \d{1,2} a \d{1,2} de la (madrugada|mañana|tarde|noche)\.$/)).toBeVisible();
  await expectMobileAcceptance(page, { primaryActions: 1, minTarget: OWNER_TARGET });
  await shoot(page, "ventas-busy-today");

  await periodButton(page, "Semana").click();
  await expect(page).toHaveURL(/#ventas\/week$/);
  await expect(periodHeading(page)).toHaveText("Esta semana");
  await expect(page.getByRole("heading", { name: "Por día" })).toBeVisible();
  await expect(page.locator(".breakdown-label")).toHaveText(["Lunes", "Martes", "Miércoles", "Jueves", "Viernes", "Sábado", "Domingo"]);
  await expect(page.getByText(/^Tu mejor día: (lunes|martes|miércoles|jueves|viernes|sábado|domingo)\.$/)).toBeVisible();
  await expectMobileAcceptance(page, { primaryActions: 1, minTarget: OWNER_TARGET });
  await shoot(page, "ventas-busy-week");

  await periodButton(page, "Mes").click();
  await expect(page).toHaveURL(/#ventas\/month$/);
  await expect(periodHeading(page)).toHaveText(/^[A-Z][a-z]+$/);
  await expect(page.getByRole("heading", { name: "Por semana" })).toBeVisible();
  await expect(page.locator(".breakdown-label").first()).toHaveText("1 al 7");
  await expect(page.locator(".breakdown-label").nth(1)).toHaveText("8 al 14");
  await expectMobileAcceptance(page, { primaryActions: 1, minTarget: OWNER_TARGET });
  await shoot(page, "ventas-busy-month");

  await periodButton(page, "Año").click();
  await expect(page).toHaveURL(/#ventas\/year$/);
  await expect(periodHeading(page)).toHaveText(/^\d{4}$/);
  await expect(page.getByRole("heading", { name: "Por mes" })).toBeVisible();
  await expect(page.locator(".breakdown-label")).toHaveCount(12);
  await expect(page.locator(".breakdown-label").first()).toHaveText("Enero");
  await expect(page.locator(".breakdown-label").last()).toHaveText("Diciembre");
  await expect(page.locator(".sales-comparison")).toHaveText(/^(Llevas \$[\d,.]+ (más|menos)|Vas igual) que el año pasado a estas alturas\.$/);
  await expectMobileAcceptance(page, { primaryActions: 1, minTarget: OWNER_TARGET });
  await shoot(page, "ventas-busy-year");

  await page.reload();
  await expect(periodButton(page, "Año")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "Por mes" })).toBeVisible();
});

test("a sparse month and the pilón section, with the period kept across sections", async ({ page, request }) => {
  const stall = await createStall(request, "Tortillería Doña Chuy");
  insertPayment(stall.publicId, { amountCentavos: 4_500, secondsAgo: 2, payer: "e2e-sparse-1" });
  insertPayment(stall.publicId, { amountCentavos: 12_000, secondsAgo: 1, payer: "e2e-sparse-2" });
  seedSpread(stall.publicId, { fromSql: PERIOD_START.month, count: 3, payers: 3, payerPrefix: "sparse", salt: 9 });
  await page.goto(`${stall.ownerPath}#ventas/today`);
  await periodButton(page, "Mes").click();
  await expect(page.getByRole("heading", { name: "Por semana" })).toBeVisible();
  await expect(page.locator(".best")).toHaveCount(0); // under 10 payments
  await expectMobileAcceptance(page, { primaryActions: 1, minTarget: OWNER_TARGET });
  await shoot(page, "ventas-sparse-month");

  await navButton(page, "Pilón").click();
  await expect(page).toHaveURL(/#pilon\/month$/);
  await expect(page.getByRole("heading", { name: "Pilón" })).toBeVisible();
  await expect(page.getByRole("group", { name: "Periodo" })).toBeHidden();
  await expect(page.locator("input, textarea, select, [contenteditable=true]")).toHaveCount(0);
  await expectMobileAcceptance(page, { primaryActions: 0, minTarget: OWNER_TARGET });
  await shoot(page, "owner-pilon-section");

  await navButton(page, "Ventas").click();
  await expect(page).toHaveURL(/#ventas\/month$/);
  await expect(periodButton(page, "Mes")).toHaveAttribute("aria-pressed", "true");
  await expect(page.getByRole("heading", { name: "Por semana" })).toBeVisible();
});

/** Today: one returning and one new customer, one pilón; yesterday by this hour: $120. */
async function knownDay(request: Parameters<typeof createStall>[0], name: string) {
  const stall = await createStall(request, name);
  insertPayment(stall.publicId, { amountCentavos: 10_000, secondsAgo: 40 * 86_400, payer: "e2e-old" });
  insertPayment(stall.publicId, { amountCentavos: 12_000, secondsAgo: 86_400 + 60, payer: "e2e-yesterday" });
  insertPayment(stall.publicId, { amountCentavos: 18_750, secondsAgo: 3, payer: "e2e-old" });
  insertPayment(stall.publicId, { amountCentavos: 5_000, secondsAgo: 2, payer: "e2e-new", reward: true });
  insertPayment(stall.publicId, { amountCentavos: 10_000, secondsAgo: 1, payer: "e2e-new" });
  return stall;
}

test("'Escuchar resumen' speaks the summary, and a second tap stops it", async ({ page, request }) => {
  const stall = await knownDay(request, "Carnicería El Toro");
  await stubSpeech(page);
  await page.goto(`${stall.ownerPath}#ventas/today`);
  await expect(amount(page)).toHaveText("$337.50");
  await expect(page.locator(".sales-comparison")).toHaveText("Llevas $217.50 más que ayer a esta hora.");
  await page.getByRole("button", { name: "Escuchar resumen" }).click();
  await expect
    .poll(() => spoken(page))
    .toEqual([
      "Hoy recibiste trescientos treinta y siete pesos con cincuenta centavos en tres pagos.",
      "Llevas doscientos diecisiete pesos con cincuenta centavos más que ayer a esta hora.",
      "Tuviste dos clientes. Uno regresó.",
      "Diste un pilón.",
      // "Lo que te quedas" (SPEC 08): 4% of $337.50, rounded to whole pesos.
      "Con una terminal habrías pagado cerca de catorce pesos en comisiones.",
    ]);
  await expect(page.getByRole("button", { name: "Escuchar resumen" })).toBeVisible();

  // Each fake utterance lasts 50 ms; make them long so the second tap lands mid-speech.
  await page.evaluate(() => {
    const synth = window.speechSynthesis as unknown as { speak: (u: { text: string; onend?: () => void; onerror?: () => void }) => void; cancel: () => void };
    const spokenList = (window as unknown as { __spoken: string[] }).__spoken;
    let current: { onerror?: () => void } | null = null;
    synth.speak = (u) => {
      if (u.text.trim()) spokenList.push(u.text);
      current = u;
      setTimeout(() => u.onend?.(), 2_000);
    };
    synth.cancel = () => current?.onerror?.();
  });
  const before = (await spoken(page)).length;
  await page.getByRole("button", { name: "Escuchar resumen" }).click();
  await expect(page.getByRole("button", { name: "Detener" })).toBeVisible();
  await page.getByRole("button", { name: "Detener" }).click();
  await expect(page.getByRole("button", { name: "Escuchar resumen" })).toBeVisible();
  await page.waitForTimeout(2_500);
  expect((await spoken(page)).slice(before)).toEqual([
    "Hoy recibiste trescientos treinta y siete pesos con cincuenta centavos en tres pagos.",
  ]);
});

test("'Compartir' hands the plain-text report to the phone's share sheet", async ({ page, request }) => {
  const stall = await knownDay(request, "Puesto Jefe");
  await stubShare(page);
  await page.goto(`${stall.ownerPath}#ventas/today`);
  await expect(amount(page)).toHaveText("$337.50");
  const label = await periodHeading(page).textContent();
  await page.getByRole("button", { name: "Compartir" }).click();
  const shared = await page.evaluate(() => (window as unknown as { __shared: Array<{ text: string }> }).__shared);
  expect(shared).toHaveLength(1);
  expect(Object.keys(shared[0])).toEqual(["text"]);
  expect(shared[0].text).toBe(
    [
      "Puesto Jefe",
      label,
      "",
      "Recibiste $337.50 en 3 pagos",
      "$217.50 más que ayer a esta hora",
      "",
      "Clientes: 2",
      "Regresaron: 1",
      "Nuevos: 1",
      "Pilones: 1",
      "",
      // "Lo que te quedas" (SPEC 08).
      "Con terminal habrías pagado cerca de $14 en comisiones (aproximado). Con CoDi: $0.",
      "",
      "Solo lo cobrado con el código de Marchante.",
    ].join("\n"),
  );
  expect(shared[0].text).not.toMatch(/https?:|\/dueno\/|e2e-/);
  expect(shared[0].text).not.toContain(stall.ownerPath.split("/").pop()!);
  await expectMobileAcceptance(page, { primaryActions: 1, minTarget: OWNER_TARGET });
  await shoot(page, "ventas-known-day");
});

test("without a share sheet, 'Compartir' opens WhatsApp with the text", async ({ page, request }) => {
  const stall = await knownDay(request, "Jugos Mary");
  await stubNoShare(page);
  await page.goto(`${stall.ownerPath}#ventas/today`);
  await expect(amount(page)).toHaveText("$337.50");
  await page.getByRole("button", { name: "Compartir" }).click();
  const opened = await page.evaluate(() => (window as unknown as { __opened: string[] }).__opened);
  expect(opened).toHaveLength(1);
  expect(opened[0]).toMatch(/^https:\/\/wa\.me\/\?text=/);
  const text = decodeURIComponent(opened[0].replace("https://wa.me/?text=", ""));
  expect(text.split("\n").slice(0, 1)).toEqual(["Jugos Mary"]);
  expect(text).toContain("Recibiste $337.50 en 3 pagos");
});

test("very large amounts and a long stall name fit at 360 px", async ({ page, request }) => {
  const stall = await createStall(request, "Pollería y Carnicería Hermanos Rodríguez Hernández del Mercado de Jamaica");
  insertPayment(stall.publicId, { amountCentavos: 1_234_567_89, secondsAgo: 2, payer: "e2e-big" });
  insertPayment(stall.publicId, { amountCentavos: 9_876_543_21, secondsAgo: 1, payer: "e2e-big-2" });
  // The name (on Inicio since SPEC 11) takes at most two lines.
  await page.goto(stall.ownerPath);
  const nameLines = await page.locator(".stall-name").evaluate(
    (el) => el.getBoundingClientRect().height / parseFloat(getComputedStyle(el).lineHeight),
  );
  expect(nameLines).toBeGreaterThan(0.9);
  expect(nameLines).toBeLessThanOrEqual(2.05);
  await navButton(page, "Ventas").click();
  await expect(amount(page)).toHaveText("$11,111,111.10");
  await expectMobileAcceptance(page, { primaryActions: 1, minTarget: OWNER_TARGET });
  // Still the largest text on the screen, and on the first screen, above the bottom bar.
  const amountBottom = await amount(page).evaluate((el) => el.getBoundingClientRect().bottom);
  const navTop = await page.locator(".owner-nav").evaluate((el) => el.getBoundingClientRect().top);
  expect(amountBottom).toBeLessThan(navTop);
  const sizes = await page.evaluate(() => {
    const amountSize = parseFloat(getComputedStyle(document.querySelector(".sales-amount")!).fontSize);
    const others = [...document.querySelectorAll("body *:not(.sales-amount)")]
      .filter((el) => el.getClientRects().length > 0)
      .filter((el) => [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim()))
      .map((el) => parseFloat(getComputedStyle(el).fontSize));
    return { amountSize, largestOther: Math.max(...others) };
  });
  expect(sizes.amountSize).toBeGreaterThan(sizes.largestOther);
  await shoot(page, "ventas-large-amount");
});

test("an empty today after a day with sales shows no comparison (12:01 am)", async ({ page, request }) => {
  const stall = await createStall(request, "Fonda Medianoche");
  insertPayment(stall.publicId, { amountCentavos: 9_000, secondsAgo: 86_400 + 60, payer: "e2e-yesterday" });
  await page.goto(`${stall.ownerPath}#ventas/today`);
  await expect(page.getByText("Todavía no hay pagos hoy", { exact: true })).toBeVisible();
  await expect(page.locator(".sales-comparison")).toHaveCount(0);
  await expect(page.getByText(/ayer/)).toHaveCount(0);
});

test("opening on Pilón and tapping Ventas later shows fresh numbers at once", async ({ page, request }) => {
  const stall = await createStall(request, "Jugos Abiertos");
  await page.clock.install();
  await page.goto(`${stall.ownerPath}#pilon/today`);
  await expect(page.getByRole("heading", { name: "Pilón" })).toBeVisible();
  insertPayment(stall.publicId, { amountCentavos: 4_200, secondsAgo: 1, payer: "e2e-later" });
  await navButton(page, "Ventas").click();
  // No timer advanced: the refresh comes from the tap itself.
  await expect(amount(page)).toHaveText("$42");
});

test("switching period while the summary is spoken stops the voice", async ({ page, request }) => {
  const stall = await knownDay(request, "Pollería Voz");
  await stubSpeech(page);
  await page.goto(`${stall.ownerPath}#ventas/today`);
  await expect(amount(page)).toHaveText("$337.50");
  await periodButton(page, "Semana").click(); // cache the week
  await expect(periodHeading(page)).toHaveText("Esta semana");
  await periodButton(page, "Hoy").click();
  await expect(amount(page)).toHaveText("$337.50");
  await page.evaluate(() => {
    const synth = window.speechSynthesis as unknown as { speak: (u: { text: string; onend?: () => void; onerror?: () => void }) => void; cancel: () => void };
    const spokenList = (window as unknown as { __spoken: string[]; __cancels: number }).__spoken;
    (window as unknown as { __cancels: number }).__cancels = 0;
    let current: { onerror?: () => void } | null = null;
    synth.speak = (u) => {
      if (u.text.trim()) spokenList.push(u.text);
      current = u;
      setTimeout(() => u.onend?.(), 2_000);
    };
    synth.cancel = () => {
      (window as unknown as { __cancels: number }).__cancels++;
      current?.onerror?.();
    };
  });
  await page.getByRole("button", { name: "Escuchar resumen" }).click();
  await expect(page.getByRole("button", { name: "Detener" })).toBeVisible();
  await periodButton(page, "Semana").click();
  await expect(page.getByRole("button", { name: "Escuchar resumen" })).toBeVisible();
  await page.waitForTimeout(2_500);
  expect(await spoken(page)).toEqual(["Hoy recibiste trescientos treinta y siete pesos con cincuenta centavos en tres pagos."]);
  expect(await page.evaluate(() => (window as unknown as { __cancels: number }).__cancels)).toBeGreaterThanOrEqual(1);
});

test("when the browser blocks the WhatsApp tab, 'Compartir' goes there in this tab", async ({ page, request }) => {
  const stall = await knownDay(request, "Puesto Bloqueado");
  await stubNoShare(page, { blocked: true });
  await page.route("https://wa.me/**", (route) => route.fulfill({ status: 200, contentType: "text/plain", body: "whatsapp" }));
  await page.goto(`${stall.ownerPath}#ventas/today`);
  await expect(amount(page)).toHaveText("$337.50");
  await page.getByRole("button", { name: "Compartir" }).click();
  await expect(page).toHaveURL(/^https:\/\/wa\.me\/\?text=Puesto%20Bloqueado/);
});
