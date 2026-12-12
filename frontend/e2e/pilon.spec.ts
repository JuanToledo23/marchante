import { expect, test, type Page } from "./fixtures";
import {
  OTHER_CLABE,
  createStall,
  expectMobileAcceptance,
  insertPastPayment,
  listTransactionWithoutWebhook,
  postWebhook,
  setNetworkDown,
  shoot,
  signedWebhook,
  spoken,
  stubSpeech,
} from "./support";

const status = (page: Page) => page.locator(".caja-header [role=status]");
// A counted row shows "k/N" and carries "k de N" for screen readers, so its
// whole text is "k/Nk de N".
const banner = (page: Page) => page.locator(".last .reward-banner");

async function openActiveCaja(page: Page, cajaPath: string) {
  await stubSpeech(page);
  await page.goto(cajaPath);
  await page.getByRole("button", { name: "Activar sonido" }).click();
  await expect(status(page)).toHaveText("Conectado");
}

async function pay(request: Parameters<typeof postWebhook>[0], stall: Parameters<typeof signedWebhook>[0], amountPesos: number, clabe?: string) {
  const res = await postWebhook(request, signedWebhook(stall, { amountPesos, clabe, bankCode: 40012 }));
  expect(res.body.status).toBe("processed");
}

test.afterEach(async ({ request }) => {
  await setNetworkDown(request, false);
});

test("five payments from one payer end in 'Le toca su pilón'; a second payer counts separately", async ({ page, request }) => {
  const stall = await createStall(request, "Pollería Doña Mari");
  await openActiveCaja(page, stall.cajaPath);

  const expected = ["Sonido activado"];
  const words = ["una", "dos", "tres", "cuatro"];
  for (let i = 0; i < 4; i++) {
    await pay(request, stall, 10);
    expected.push(`Recibiste diez pesos, de BBVA. Lleva ${words[i]} de cinco.`);
    await expect.poll(() => spoken(page)).toEqual(expected);
    await expect(page.locator(".last .pilon-count")).toHaveText(`${i + 1} de 5`);
  }
  await expect(page.locator(".last .marker.filled")).toHaveCount(4);
  await expect(page.locator(".last .marker")).toHaveCount(5);
  await expect(banner(page)).toHaveCount(0);
  await expectMobileAcceptance(page);
  await shoot(page, "caja-pilon-progress");

  // A second payer in between: counted on their own.
  await pay(request, stall, 25, OTHER_CLABE);
  expected.push("Recibiste veinticinco pesos, de BBVA. Lleva una de cinco.");
  await expect.poll(() => spoken(page)).toEqual(expected);
  await expect(page.locator(".last .pilon-count")).toHaveText("1 de 5");

  // The first payer's fifth purchase.
  await pay(request, stall, 10);
  expected.push("Recibiste diez pesos, de BBVA. Le toca su pilón.");
  await expect.poll(() => spoken(page)).toEqual(expected);
  await expect(banner(page)).toHaveText("¡Le toca su pilón!");
  await expect(page.locator(".last .pilon-count")).toHaveText("5 de 5");
  const rewardRow = page.locator(".payments li").first();
  await expect(rewardRow.locator(".pilon-mark")).toHaveText("Pilón");
  await expect(page.locator(".payments li").nth(1).locator(".pilon-mark")).toHaveText("1/51 de 5");
  await expect(page.locator(".payments li").nth(2).locator(".pilon-mark")).toHaveText("4/54 de 5");
  await expectMobileAcceptance(page);
  await shoot(page, "caja-pilon-reward");

  // "Repetir último" repeats the whole text.
  await page.getByRole("button", { name: "Repetir último" }).click();
  expected.push("Recibiste diez pesos, de BBVA. Le toca su pilón.");
  await expect.poll(() => spoken(page)).toEqual(expected);

  // The banner stays until the next payment, which starts a new cycle.
  await page.waitForTimeout(1500);
  await expect(banner(page)).toBeVisible();
  await pay(request, stall, 10);
  expected.push("Recibiste diez pesos, de BBVA. Lleva una de cinco.");
  await expect.poll(() => spoken(page)).toEqual(expected);
  await expect(banner(page)).toHaveCount(0);
  await expect(page.locator(".last .pilon-count")).toHaveText("1 de 5");
});

test("the owner's rule reaches the Caja: progress off, minimum amount", async ({ page, request }) => {
  const stall = await createStall(request, "Carnicería El Toro");
  const put = (rule: object) =>
    request.put(`${stall.ownerPath.replace("/dueno/", "/api/owner/")}/pilon`, { data: rule });
  expect((await put({ enabled: true, every: 2, say_progress: false, min_centavos: 5000 })).ok()).toBeTruthy();
  await openActiveCaja(page, stall.cajaPath);

  await pay(request, stall, 20); // below the minimum: not counted
  await pay(request, stall, 60); // counted, progress not spoken
  await pay(request, stall, 80); // reward: always spoken
  await expect
    .poll(() => spoken(page))
    .toEqual([
      "Sonido activado",
      "Recibiste veinte pesos, de BBVA",
      "Recibiste sesenta pesos, de BBVA",
      "Recibiste ochenta pesos, de BBVA. Le toca su pilón.",
    ]);
  const rows = page.locator(".payments li");
  await expect(rows.nth(2).locator(".pilon-mark")).toHaveCount(0); // not counted
  await expect(rows.nth(1).locator(".pilon-mark")).toHaveText("1/21 de 2"); // shown even when not spoken
  await expect(rows.nth(0).locator(".pilon-mark")).toHaveText("Pilón");
});

test("N above 10 shows only the text, no markers", async ({ page, request }) => {
  const stall = await createStall(request, "Jugos Mary");
  await request.put(`${stall.ownerPath.replace("/dueno/", "/api/owner/")}/pilon`, {
    data: { enabled: true, every: 12, say_progress: true, min_centavos: null },
  });
  await openActiveCaja(page, stall.cajaPath);
  await pay(request, stall, 15);
  await expect.poll(() => spoken(page)).toContain("Recibiste quince pesos, de BBVA. Lleva una de doce.");
  await expect(page.locator(".last .pilon-count")).toHaveText("1 de 12");
  await expect(page.locator(".last .marker")).toHaveCount(0);
  await expectMobileAcceptance(page);
  await shoot(page, "caja-pilon-over-ten");
});

test("a reward that arrived while offline is listed with 'Le tocaba pilón' and not spoken", async ({ page, request }) => {
  const stall = await createStall(request, "Fonda Lupita");
  await openActiveCaja(page, stall.cajaPath);
  await setNetworkDown(request, true);
  await expect(page.getByRole("alert")).toContainText("Sin conexión", { timeout: 15_000 });

  const lateId = insertPastPayment(stall.publicId, 9000, 6, "Banorte", { position: 5, every: 5, reward: true });
  await setNetworkDown(request, false);
  await expect(status(page)).toHaveText("Conectado", { timeout: 10_000 });

  const row = page.locator(`.payments li[data-payment-id="${lateId}"]`);
  await expect(row).toContainText("Llegó sin conexión");
  await expect(row.locator(".pilon-mark")).toHaveText("Le tocaba pilón");
  await expect(page.locator(".last .late-reward")).toHaveText("Le tocaba pilón");
  await expect(banner(page)).toHaveCount(0);
  await page.waitForTimeout(1000);
  expect((await spoken(page)).join(" | ")).not.toContain("noventa");
  await expectMobileAcceptance(page);
  await shoot(page, "caja-late-reward");
});

test("payment recovery: a payment pey lists but never webhooked is announced once", async ({ page, request }) => {
  const stall = await createStall(request, "Tortillería La Güera");
  await openActiveCaja(page, stall.cajaPath);

  await listTransactionWithoutWebhook(request, stall, { amountPesos: 33 });
  await expect
    .poll(() => spoken(page), { timeout: 15_000 })
    .toEqual(["Sonido activado", "Recibiste treinta y tres pesos, de BBVA. Lleva una de cinco."]);
  await expect(page.locator(".last-amount")).toHaveText("$33.00");

  // Later passes find it known: no second row, no second announcement.
  await page.waitForTimeout(5000);
  await expect(page.locator(".payments li")).toHaveCount(1);
  expect(await spoken(page)).toHaveLength(2);

  // A recovered payment paid long ago is listed silently.
  await listTransactionWithoutWebhook(request, stall, { amountPesos: 44, paidSecondsAgo: 600 });
  await expect(page.locator(".payments li")).toHaveCount(2, { timeout: 15_000 });
  await expect(page.locator(".payments li").first()).toContainText("Llegó sin conexión");
  await page.waitForTimeout(1000);
  expect(await spoken(page)).toHaveLength(2);
  await shoot(page, "caja-recovered-payment");
});

test("after a reload the reward banner does not come back", async ({ page, request }) => {
  const stall = await createStall(request, "Pollería El Gallo");
  await request.put(`${stall.ownerPath.replace("/dueno/", "/api/owner/")}/pilon`, {
    data: { enabled: true, every: 2, say_progress: true, min_centavos: null },
  });
  await openActiveCaja(page, stall.cajaPath);
  await pay(request, stall, 10);
  await pay(request, stall, 10);
  await expect(banner(page)).toBeVisible();

  await page.reload();
  await page.getByRole("button", { name: "Activar sonido" }).click();
  await expect(status(page)).toHaveText("Conectado");
  await expect(page.locator(".last-amount")).toHaveText("$10.00");
  await expect(banner(page)).toHaveCount(0); // it was for the customer who was there then
  await expect(page.locator(".payments li").first().locator(".pilon-mark")).toHaveText("Pilón");
  await expectMobileAcceptance(page);
  await shoot(page, "caja-reloaded-after-reward");
});

test("a recovered payment paid long ago does not take over the reward banner", async ({ page, request }) => {
  const stall = await createStall(request, "Frutas Rosy");
  await request.put(`${stall.ownerPath.replace("/dueno/", "/api/owner/")}/pilon`, {
    data: { enabled: true, every: 2, say_progress: true, min_centavos: null },
  });
  await openActiveCaja(page, stall.cajaPath);
  await pay(request, stall, 10);
  await pay(request, stall, 15);
  await expect(banner(page)).toBeVisible();

  await listTransactionWithoutWebhook(request, stall, { amountPesos: 44, paidSecondsAgo: 600, clabe: OTHER_CLABE });
  await expect(page.locator(".payments li")).toHaveCount(3, { timeout: 15_000 });
  await expect(page.locator(".payments li").first()).toContainText("Llegó sin conexión");
  await expect(page.locator(".last-amount")).toHaveText("$15.00");
  await expect(banner(page)).toBeVisible();
});

test("a reward after the owner lowers N shows N of N, not more", async ({ page, request }) => {
  const stall = await createStall(request, "Abarrotes Toño");
  await openActiveCaja(page, stall.cajaPath);
  for (let i = 0; i < 4; i++) await pay(request, stall, 10);
  await expect(page.locator(".last .pilon-count")).toHaveText("4 de 5");
  await request.put(`${stall.ownerPath.replace("/dueno/", "/api/owner/")}/pilon`, {
    data: { enabled: true, every: 3, say_progress: true, min_centavos: null },
  });
  await pay(request, stall, 10);
  // Five announcements in a row, each after its notification sound (ADR-25): allow the queue time to reach the last.
  await expect
    .poll(async () => (await spoken(page)).at(-1), { timeout: 15_000 })
    .toBe("Recibiste diez pesos, de BBVA. Le toca su pilón.");
  await expect(page.locator(".last .pilon-count")).toHaveText("3 de 3");
  await expect(page.locator(".last .marker.filled")).toHaveCount(3);
  await expect(banner(page)).toBeVisible();
});
