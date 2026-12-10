import AxeBuilder from "@axe-core/playwright";
import { expect, type APIRequestContext, type Page } from "@playwright/test";
import { execFileSync } from "node:child_process";
import { createHmac, randomUUID } from "node:crypto";
import { mkdirSync } from "node:fs";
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

export async function spoken(page: Page): Promise<string[]> {
  return page.evaluate(() => [...(window as unknown as { __spoken: string[] }).__spoken]);
}

// --- Screenshots and acceptance checks ----------------------------------------

export const VIEWPORTS = [
  { width: 360, height: 740 },
  { width: 1280, height: 800 },
] as const;

/** Full-page screenshot at 360x740 and 1280x800, then back to the phone viewport. */
export async function shoot(page: Page, name: string): Promise<void> {
  mkdirSync(SCREENS_DIR, { recursive: true });
  for (const vp of VIEWPORTS) {
    await page.setViewportSize(vp);
    await page.waitForTimeout(150);
    await page.screenshot({ path: path.join(SCREENS_DIR, `${name}--${vp.width}x${vp.height}.png`), fullPage: true });
  }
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
