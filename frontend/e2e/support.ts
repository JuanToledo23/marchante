import AxeBuilder from "@axe-core/playwright";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { ADMIN_TOKEN, BACKEND_URL, E2E_DATABASE, PEY_STUB_URL, SWITCH_CONTROL_URL, WEBHOOK_SECRET } from "./env";

const FRONTEND_DIR = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const SCREENS_DIR = path.join(FRONTEND_DIR, "e2e-artifacts", "screens");

/** Synthetic CLABE (not a real account), only for exercising the webhook path. */
export const TEST_CLABE = "012180098765432107";
/** A second synthetic payer. */
export const OTHER_CLABE = "072180011223344556";

// --- Database (test fixtures only, never part of the app) --------------------

/** Run SQL against the e2e database through the docker compose Postgres. */
export function sql(statement: string): string {
  return execFileSync(
    "docker",
    ["compose", "exec", "-T", "db", "psql", "-U", "marchante", "-d", E2E_DATABASE, "-v", "ON_ERROR_STOP=1", "-tAc", statement],
    { cwd: path.resolve(FRONTEND_DIR, ".."), encoding: "utf8" },
  ).trim();
}

/**
 * Store a payment received `minutesAgo` minutes ago for the stall, without
 * broadcasting it. Stands in for a payment that arrived while the Caja page was
 * offline; the page only learns about it through the reconnect replay.
 */
export function insertPastPayment(
  publicId: string,
  amountCentavos: number,
  minutesAgo: number,
  bankName = "Banorte",
  pilon: { position: number; every: number; reward: boolean } | null = null,
): number {
  const snapshot = pilon ? `${pilon.position}, ${pilon.every}, ${pilon.reward}` : "NULL, NULL, false";
  return Number(
    sql(`
      WITH s AS (SELECT id FROM stalls WHERE public_id = '${publicId}'),
      e AS (
        INSERT INTO webhook_events (webhook_id, event_type, received_at, status)
        VALUES ('e2e-past-${randomUUID()}', 'codi.qr.payment_received', now() - interval '${minutesAgo} minutes', 'processed')
        RETURNING id
      )
      INSERT INTO payments (stall_id, webhook_event_id, amount_centavos, bank_code, bank_name, payer_fingerprint, received_at,
                            pilon_position, pilon_every, pilon_reward)
      SELECT s.id, e.id, ${amountCentavos}, '072', '${bankName}', 'e2e', now() - interval '${minutesAgo} minutes', ${snapshot}
      FROM s, e
      RETURNING id`).split("\n")[0],
  );
}

/**
 * Store a payment for the owner's numbers without broadcasting it (the owner
 * page reads totals, not the live stream). `secondsAgo` is measured from the
 * database clock.
 */
export function insertPayment(
  publicId: string,
  opts: { amountCentavos: number; secondsAgo: number; payer: string; reward?: boolean },
): void {
  sql(`
    INSERT INTO payments (stall_id, amount_centavos, bank_code, bank_name, payer_fingerprint, received_at, paid_at, pilon_reward)
    SELECT id, ${opts.amountCentavos}, '072', 'Banorte', '${opts.payer}',
           now() - interval '${opts.secondsAgo} seconds', now() - interval '${opts.secondsAgo + 2} seconds', ${opts.reward ?? false}
    FROM stalls WHERE public_id = '${publicId}'`);
}

const LOCAL = "America/Mexico_City";
/** Local midnight of today / Monday of this week / day 1 / January 1, as timestamptz. */
export const PERIOD_START = {
  today: `date_trunc('day', now() AT TIME ZONE '${LOCAL}') AT TIME ZONE '${LOCAL}'`,
  week: `date_trunc('week', now() AT TIME ZONE '${LOCAL}') AT TIME ZONE '${LOCAL}'`,
  month: `date_trunc('month', now() AT TIME ZONE '${LOCAL}') AT TIME ZONE '${LOCAL}'`,
  year: `date_trunc('year', now() AT TIME ZONE '${LOCAL}') AT TIME ZONE '${LOCAL}'`,
} as const;

/**
 * Seed `count` realistic payments spread between `fromSql` and `toSql`
 * (timestamptz SQL expressions): amounts of 35 to 435 pesos (some with
 * centavos), `payers` different payers, a pilón every sixth payment.
 */
export function seedSpread(
  publicId: string,
  opts: { fromSql: string; toSql?: string; count: number; payers: number; payerPrefix?: string; salt?: number },
): void {
  const to = opts.toSql ?? "now() - interval '5 seconds'";
  const prefix = opts.payerPrefix ?? "seed";
  const salt = opts.salt ?? 0;
  sql(`
    INSERT INTO payments (stall_id, amount_centavos, bank_code, bank_name, payer_fingerprint, received_at, paid_at, pilon_reward)
    SELECT s.id,
           (35 + ((g + ${salt}) * 7919) % 400) * 100 + CASE WHEN g % 7 = 0 THEN 50 ELSE 0 END,
           '072', 'Banorte',
           '${prefix}-' || (((g + ${salt}) * 31) % ${opts.payers}),
           t.at, t.at - interval '2 seconds', g % 6 = 0
    FROM stalls s,
         generate_series(1, ${opts.count}) g,
         LATERAL (SELECT (${opts.fromSql}) + ((((g + ${salt}) * 104729) % 1000) / 1000.0) * ((${to}) - (${opts.fromSql})) AS at) t
    WHERE s.public_id = '${publicId}'`);
}

export function countRows(table: string, where = "TRUE"): number {
  return Number(sql(`SELECT count(*) FROM ${table} WHERE ${where}`));
}

// --- pey stub and backend -----------------------------------------------------

export interface CreatedStall {
  publicId: string;
  name: string;
  qrUrl: string;
  cajaUrl: string;
  cajaPath: string;
  qrPath: string;
  ownerPath: string;
  peyQrId: string;
}

export async function armPeyFailure(request: APIRequestContext, status = 500): Promise<void> {
  const res = await request.post(`${PEY_STUB_URL}/__stub/fail-next`, { data: { status } });
  expect(res.ok()).toBeTruthy();
}

export async function peyQrFor(request: APIRequestContext, publicId: string): Promise<string> {
  const qrs = (await (await request.get(`${PEY_STUB_URL}/__stub/qrs`)).json()) as Array<{
    id: string;
    body: { metadata: { stall_id: string } };
  }>;
  const qr = qrs.find((q) => q.body.metadata.stall_id === publicId);
  if (!qr) throw new Error(`pey stub has no QR for stall ${publicId}`);
  return qr.id;
}

/** Create a stall through the admin API (the admin screen itself is covered in admin.spec). */
export async function createStall(
  request: APIRequestContext,
  name = "Pollería Doña Mari",
  accountHolderName: string | null = "María López",
): Promise<CreatedStall> {
  const res = await request.post(`${BACKEND_URL}/api/admin/stalls`, {
    headers: { "X-Admin-Token": ADMIN_TOKEN },
    data: { name, account_holder_name: accountHolderName },
  });
  expect(res.status(), await res.text()).toBe(201);
  const body = await res.json();
  return {
    publicId: body.public_id,
    name: body.name,
    qrUrl: body.qr_url,
    cajaUrl: body.caja_url,
    qrPath: new URL(body.qr_url).pathname,
    cajaPath: new URL(body.caja_url).pathname,
    ownerPath: body.owner_path,
    peyQrId: await peyQrFor(request, body.public_id),
  };
}

export interface WebhookOptions {
  amountPesos: number;
  bankCode?: number | null;
  transactionId?: string;
  webhookId?: string;
  /** The payer's (synthetic) CLABE: who is paying, for the pilón count. */
  clabe?: string;
  /** Skew pey's `datePaid` from now (positive: in the past). */
  paidSecondsAgo?: number;
}

/** A pey `codi.qr.payment_received` body in the documented shape, signed like pey signs it. */
export function signedWebhook(stall: CreatedStall, opts: WebhookOptions) {
  const body = JSON.stringify({
    type: "codi.qr.payment_received",
    amount: opts.amountPesos,
    apiKeyId: "E2EKEY",
    codiQrId: stall.peyQrId,
    concept: "Pago e2e",
    datePaid: Math.floor(Date.now() / 1000) - (opts.paidSecondsAgo ?? 0),
    numRef: "1",
    transactionId: opts.transactionId ?? `E2ETX${randomUUID().replace(/-/g, "").slice(0, 20).toUpperCase()}`,
    metadata: {
      clabe: opts.clabe ?? TEST_CLABE,
      bankCode: opts.bankCode === undefined ? 40012 : opts.bankCode,
      accountType: 40,
      trackingKey: `E2E${randomUUID().slice(0, 12)}`,
      externalMetadata: { stall_id: stall.publicId },
    },
  });
  const webhookId = opts.webhookId ?? `msg_e2e_${randomUUID()}`;
  const timestamp = Math.floor(Date.now() / 1000).toString();
  const key = Buffer.from(WEBHOOK_SECRET.replace(/^whsec_/, ""), "base64");
  const signature = createHmac("sha256", key).update(`${webhookId}.${timestamp}.${body}`).digest("base64");
  return {
    body,
    headers: {
      "content-type": "application/json",
      "webhook-id": webhookId,
      "webhook-timestamp": timestamp,
      "webhook-signature": `v1,${signature}`,
    },
  };
}

export async function postWebhook(
  request: APIRequestContext,
  webhook: ReturnType<typeof signedWebhook>,
): Promise<{ status: number; body: { status: string } }> {
  const res = await request.post(`${BACKEND_URL}/webhooks/pey`, { headers: webhook.headers, data: webhook.body });
  return { status: res.status(), body: await res.json() };
}

/**
 * List a paid transaction for the stall's QR in the pey stub, with no webhook:
 * only payment recovery can find it.
 */
export async function listTransactionWithoutWebhook(
  request: APIRequestContext,
  stall: CreatedStall,
  opts: { amountPesos: number; paidSecondsAgo?: number; clabe?: string; transactionId?: string },
): Promise<string> {
  const id = opts.transactionId ?? `E2ELOST${randomUUID().replace(/-/g, "").slice(0, 18).toUpperCase()}`;
  const paid = Math.floor(Date.now() / 1000) - (opts.paidSecondsAgo ?? 0);
  const item = {
    id,
    status: "PAID",
    amount: opts.amountPesos,
    amountBreakdown: { base: opts.amountPesos },
    currency: "MXN",
    paymentMethod: "CODI",
    description: "Pago e2e",
    dateCreated: paid,
    datePaid: paid,
    metadata: {
      accountType: 40,
      bankCode: 40012,
      clabe: opts.clabe ?? TEST_CLABE,
      description: "Pago e2e",
      trackingKey: `E2E${randomUUID().slice(0, 12)}`,
      externalMetadata: { stall_id: stall.publicId },
    },
  };
  const res = await request.post(`${PEY_STUB_URL}/__stub/transactions`, { data: { qrId: stall.peyQrId, item } });
  expect(res.ok()).toBeTruthy();
  return id;
}

/** Cut (true) or restore (false) the browser's connection to the backend. */
export async function setNetworkDown(request: APIRequestContext, down: boolean): Promise<void> {
  const res = await request.post(`${SWITCH_CONTROL_URL}/${down ? "down" : "up"}`);
  expect(res.ok()).toBeTruthy();
}

// --- Browser speech stub ------------------------------------------------------

/**
 * Replace speechSynthesis with a recorder before any page script runs, so tests
 * can assert the exact spoken strings and their order. Each utterance "ends"
 * after 50 ms, like a very fast voice.
 */
export async function stubSpeech(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const spoken: string[] = [];
    (window as unknown as { __spoken: string[] }).__spoken = spoken;
    class FakeUtterance {
      lang = "";
      voice: unknown = null;
      rate = 1;
      volume = 1;
      onend: ((e: Event) => void) | null = null;
      onerror: ((e: Event) => void) | null = null;
      constructor(public text: string) {}
    }
    const synth = {
      speaking: false,
      paused: false,
      pending: false,
      getVoices: () => [{ lang: "es-MX", name: "Prueba es-MX", default: true, localService: true, voiceURI: "e2e" }],
      speak(u: FakeUtterance) {
        // A blank utterance only unlocks speech on iOS (primeSpeech); nothing is said.
        if (u.text.trim()) spoken.push(u.text);
        setTimeout(() => u.onend?.(new Event("end")), 50);
      },
      cancel() {},
      pause() {},
      resume() {},
      addEventListener() {},
      removeEventListener() {},
    };
    Object.defineProperty(window, "speechSynthesis", { value: synth, configurable: true });
    Object.defineProperty(window, "SpeechSynthesisUtterance", { value: FakeUtterance, configurable: true });
  });
}

/** Replace navigator.share with a recorder (the phone's share sheet). */
export async function stubShare(page: Page): Promise<void> {
  await page.addInitScript(() => {
    const shared: unknown[] = [];
    (window as unknown as { __shared: unknown[] }).__shared = shared;
    Object.defineProperty(navigator, "share", {
      value: async (data: unknown) => {
        shared.push(data);
      },
      configurable: true,
    });
  });
}

/**
 * A browser without navigator.share; window.open is recorded instead of opening
 * a tab. With `blocked`, it behaves like a pop-up blocker (returns null).
 */
export async function stubNoShare(page: Page, opts: { blocked?: boolean } = {}): Promise<void> {
  await page.addInitScript((blocked) => {
    const opened: string[] = [];
    (window as unknown as { __opened: string[] }).__opened = opened;
    Object.defineProperty(navigator, "share", { value: undefined, configurable: true });
    window.open = ((url: string) => {
      opened.push(String(url));
      return blocked ? null : ({ opener: window } as unknown as Window); // a tab that opened
    }) as typeof window.open;
  }, opts.blocked ?? false);
}

export async function spoken(page: Page): Promise<string[]> {
  return page.evaluate(() => [...(window as unknown as { __spoken: string[] }).__spoken]);
}

// --- Screenshots and acceptance checks ----------------------------------------

export const VIEWPORTS = [
  { width: 360, height: 740 },
  { width: 1280, height: 800 },
] as const;

/** Full-page screenshots at 360x740 and 1280x800, plus the phone's first screen; ends on the phone viewport. */
export async function shoot(page: Page, name: string): Promise<void> {
  mkdirSync(SCREENS_DIR, { recursive: true });
  for (const vp of VIEWPORTS) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SCREENS_DIR, `${name}--${vp.width}x${vp.height}.png`), fullPage: true });
  }
  // What the phone shows first, without scrolling. A full-page shot draws
  // position: fixed elements (the owner page's bottom buttons) mid-page.
  await page.setViewportSize(VIEWPORTS[0]);
  await page.waitForTimeout(150);
  await page.screenshot({ path: path.join(SCREENS_DIR, `${name}--${VIEWPORTS[0].width}x${VIEWPORTS[0].height}-first-screen.png`) });
  await page.setViewportSize(VIEWPORTS[0]);
}

// "Token" is not listed: "Token de administrador" is the wording SPEC 7.3 asks for.
const ENGLISH_UI_WORDS = /\b(Loading|Error|Submit|Not found|Cancel|Retry|Connected|Disconnected|Payment|Create)\b/;

/**
 * Acceptance rules for every screen at 360 px (SPEC section 3 and the release
 * checklist): no horizontal scroll, text >= 18 px, last amount >= 48 px, one
 * primary action, tap targets >= 48 px, WCAG AA (axe), Spanish UI, lang es-MX.
 */
export async function expectMobileAcceptance(
  page: Page,
  opts: { primaryActions?: number; minTarget?: number } = {},
): Promise<void> {
  const minTarget = opts.minTarget ?? 48;
  await page.setViewportSize(VIEWPORTS[0]);
  await page.waitForTimeout(100);
  const report = await page.evaluate((minTarget) => {
    const visible = (el: Element) => {
      const r = el.getBoundingClientRect();
      const s = getComputedStyle(el);
      return r.width > 0 && r.height > 0 && s.visibility !== "hidden" && s.display !== "none";
    };
    const smallText: string[] = [];
    const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT);
    for (let n = walker.nextNode(); n; n = walker.nextNode()) {
      const el = n.parentElement;
      if (!el || !n.textContent?.trim() || !visible(el)) continue;
      const size = parseFloat(getComputedStyle(el).fontSize);
      if (size < 18) smallText.push(`${size}px: ${n.textContent.trim().slice(0, 40)}`);
    }
    const smallTargets = [...document.querySelectorAll("a[href], button, input, select, textarea, [role=button]")]
      .filter(visible)
      .map((el) => ({ el, r: el.getBoundingClientRect() }))
      .filter(({ r }) => r.height < minTarget || r.width < minTarget)
      .map(({ el, r }) => `${el.tagName} "${(el.textContent || (el as HTMLInputElement).name || "").trim().slice(0, 30)}" ${Math.round(r.width)}x${Math.round(r.height)}`);
    const amount = document.querySelector(".last-amount");
    return {
      lang: document.documentElement.lang,
      scrollWidth: document.documentElement.scrollWidth,
      clientWidth: document.documentElement.clientWidth,
      smallText,
      smallTargets,
      amountSize: amount && visible(amount) ? parseFloat(getComputedStyle(amount).fontSize) : null,
      primaryActions: [...document.querySelectorAll(".primary")].filter(visible).length,
      text: document.body.innerText,
      textInputs: document.querySelectorAll("input, textarea, select, [contenteditable=true]").length,
    };
  }, minTarget);
  expect(report.lang).toBe("es-MX");
  expect(report.scrollWidth, "horizontal scroll at 360 px").toBeLessThanOrEqual(report.clientWidth);
  expect(report.smallText, "text below 18 px").toEqual([]);
  expect(report.smallTargets, `tap targets below ${minTarget} px`).toEqual([]);
  // No typing on merchant-facing screens (SPEC 02 section 6).
  if (/^\/(caja|dueno)\//.test(new URL(page.url()).pathname)) {
    expect(report.textInputs, "text inputs on a merchant screen").toBe(0);
  }
  if (report.amountSize !== null) expect(report.amountSize).toBeGreaterThanOrEqual(48);
  expect(report.primaryActions, "primary actions on screen").toBe(opts.primaryActions ?? 1);
  expect(report.text).not.toMatch(ENGLISH_UI_WORDS);

  const axe = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();
  expect(
    axe.violations.map((v) => `${v.id}: ${v.nodes.map((n) => n.target.join(" ")).join(", ")}`),
    "axe WCAG A/AA violations",
  ).toEqual([]);
}

// --- QR decoding (SPEC 07: the poster's QR must still scan) ---------------------

const JSQR_PATH = createRequire(import.meta.url).resolve("jsqr/dist/jsQR.js");

/**
 * Decode the QR in a PNG screenshot, in a blank page of the same browser (the
 * app's pages never load jsQR). With `grayscale`, the image is first turned to
 * gray, as a black-and-white printer would. Returns the text, or null.
 */
export async function decodeQr(page: Page, png: Buffer, opts: { grayscale?: boolean } = {}): Promise<string | null> {
  const blank = await page.context().newPage();
  try {
    await blank.setContent("<!doctype html><canvas></canvas>");
    await blank.addScriptTag({ path: JSQR_PATH });
    return await blank.evaluate(
      async ({ base64, grayscale }) => {
        const img = new Image();
        img.src = `data:image/png;base64,${base64}`;
        await img.decode();
        const canvas = document.querySelector("canvas")!;
        canvas.width = img.naturalWidth;
        canvas.height = img.naturalHeight;
        const ctx = canvas.getContext("2d", { willReadFrequently: true })!;
        if (grayscale) ctx.filter = "grayscale(1)";
        ctx.drawImage(img, 0, 0);
        const data = ctx.getImageData(0, 0, canvas.width, canvas.height);
        type JsQr = (d: Uint8ClampedArray, w: number, h: number) => { data: string } | null;
        const found = (window as unknown as { jsQR: JsQr }).jsQR(data.data, data.width, data.height);
        return found ? found.data : null;
      },
      { base64: png.toString("base64"), grayscale: opts.grayscale ?? false },
    );
  } finally {
    await blank.close();
  }
}
