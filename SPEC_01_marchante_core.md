# SPEC 01 — Marchante core: stall QR, bank notice, spoken confirmation

You are building stage 1 of a new product called **Marchante**. Read this whole
document before writing code. It is written so you can finish without asking
questions. Where something is ambiguous, choose the simplest option consistent
with this spec and record it in `DECISIONS.md`. Do not stop to ask.

Conversation language with the owner (Juan) is Spanish. Code, comments, commit
messages and docs are in English. All user-facing UI text is in Spanish (es-MX).

---

## 1. Problem context

Small merchants in Mexico City markets (poultry stalls, butchers, tortillerías,
fondas) accept bank transfers today and confirm them by looking at the
customer's screen or at their own phone. That is slow, it requires clean hands,
it does not work when an employee without access to the owner's bank account is
charging, and fake transfer screenshots are a known fraud.

CoDi (Banco de México's instant payment scheme) lets a merchant receive a
payment with no per-sale fee. pey (api.pey.mx) exposes CoDi through an API and
sends a signed webhook when a payment arrives.

Marchante is a web app for the merchant. Stage 1 delivers the core loop:

1. A stall has one fixed, reusable CoDi QR with an open amount.
2. The customer scans it in their bank app, types the amount and approves.
3. A page open on a phone at the stall says the payment out loud.

Later stages (not in this spec) add a no-signup loyalty counter ("pilón"), an
owner panel and a printable poster. The data written in stage 1 must make those
possible without migration pain.

This project is an entry for a hackathon whose rules require: real CoDi charges
in production through the pey API, reacting to the real result, and never
presenting a simulation as real use. The product name must not contain "pey" or
"CoDi". Keep those rules in mind in every decision.

## 2. Definition of Success for this spec

1. Creating a stall takes exactly one input (its name) and produces a QR page
   and a private "Caja" link. Exactly one pey QR (amount 0, no expiration) is
   created per stall.
2. A validly signed `codi.qr.payment_received` webhook for a stall's QR creates
   exactly one payment row and emits one event to every connected Caja page.
   Server-side time from webhook receipt to event emission is under 1 second in
   the automated test.
3. Duplicate deliveries (same `webhook-id`, or same pey transaction id) never
   create a second payment or a second announcement. A webhook with an invalid
   signature gets HTTP 401 and creates no payment and stores no payload.
4. No payer CLABE exists anywhere in the database or in application logs. An
   automated test asserts this.
5. A Caja page that loses its connection shows "Sin conexión" within 15 seconds
   and, after reconnecting, receives every payment it missed: spoken if the
   payment is 120 seconds old or less, listed silently otherwise.
6. `amountToSpanish` passes its full test table (section 7.4).
7. The repository contains `DEPLOY.md` and `RUNBOOK_first_real_payment.md` with
   exact commands and steps that let Juan deploy and run one real MXN 0.01
   payment end to end without further guidance.

## 3. ICP for this spec

- **Who:** the person charging at a small market stall in Mexico City. Uses a
  mid-range Android phone or an iPhone, in the browser. Not technical.
- **Constraints:** hands busy and often dirty; noisy place; mobile data that
  drops; no patience for setup; Spanish only. The phone stays on a shelf,
  plugged in, with the page open. They will tap the screen once when they open
  the stall and should not need to touch it again.
- **Who this is NOT:**
  - Not the customer. The customer never opens Marchante in stage 1; they only
    use their own bank app.
  - Not an informal merchant without business tax registration. pey's terms
    require it, so that merchant cannot be onboarded. Do not design for them.
  - Not an owner who needs totals, roles or analytics. That is stage 3.
  - Not a business that charges fixed amounts per order. The amount is always
    typed by the payer in stage 1.

Mobile-first is a hard requirement, not an adaptation: design every screen for a
360 px wide viewport first. Minimum body text 18 px, the last payment amount at
least 48 px, one primary action per screen.

## 4. Scope

### In scope
- Backend API, database and webhook receiver.
- pey client for creating the stall QR.
- Three screens: admin "new stall", public QR page, private Caja page.
- Live delivery of payments to Caja pages and spoken announcement.
- Tests, local dev environment, deploy configuration and the two runbooks.

### Why the cut is here
Everything in scope is needed for one real payment to be heard at a stall.
Anything that is not needed for that sentence to be true is deferred (section
9) or discarded (section 10).

## 5. Baseline stack (already decided, do not re-evaluate)

- Backend: Python 3.12, FastAPI, SQLAlchemy 2 (async) with Alembic, PostgreSQL 16.
- Frontend: React 18 + TypeScript + Vite, built as an installable PWA
  (manifest + icons; no offline caching of API data).
- One deployable unit: a single Docker image where FastAPI serves the built
  frontend as static files and the API under `/api` and `/webhooks`.
- Hosting: Fly.io, organization `juantoledo`. You prepare the configuration;
  Juan runs the deploy (section 8.3).
- Local dev: `docker compose` with Postgres; backend and frontend run natively.

Repository layout:

```
backend/        FastAPI app, alembic/, tests/
frontend/       Vite app, src/, tests
scripts/        dev and investigation scripts
Dockerfile  fly.toml  docker-compose.yml  Makefile
.env.example  DECISIONS.md  DEPLOY.md  RUNBOOK_first_real_payment.md
```

## 6. What is known about the pey API

**Read https://docs.pey.mx before writing the pey client or the webhook
handler.** Where the docs and this section differ, the docs win; record each
difference in `DECISIONS.md`.

Verified by Juan with a real payment:
- Base URL `https://api.pey.mx`, `Authorization: Bearer <key>`. Production
  only; there is no sandbox. Tests are real payments of MXN 0.01.
- `POST /codi/qr`: `amount` in pesos (0 = payer types it); `expiration` 0 = no
  expiry, otherwise at least 360 s; `numRef` 1 to 7 digits; `concept` max 40
  characters; `metadata` up to 50 pairs; optional `bankAccountId`; optional
  `generateImage`. Returns `id`, `qrString`, `qrImage`. One QR can be paid many
  times until it expires.
- `GET /transaction/{id}` and `GET /transaction/codi/qr/{id}` exist. States are
  only PENDING and PAID. No cancel, refund, rejection or expiry events.
- Webhooks follow the Standard Webhooks spec; `webhook-id` is the idempotency
  key; one webhook URL per API key. Events: `codi.qr.payment_received` and
  `codi.pn.payment_received`.
- A payment includes the payer's full CLABE, bank code, account type and
  tracking key. It does not include the payer's name.
- The API key in use is tied to pey's official shared test bank account.

Reported by documentation research, not yet seen in a real payload:
- The `codi.qr.payment_received` body carries `amount`, `datePaid`, `concept`,
  `numRef`, `transactionId`, `codiQrId`, `bankAccountId` (if sent at creation)
  and `metadata` containing the payer CLABE, `bankCode`, `accountType`,
  `trackingKey`, plus the metadata sent at creation.

Unknown (do not assume; see section 8.4):
- The exact field names and nesting of a real webhook body.
- The format of the bank code (3-digit or 5-digit).
- What `GET /transaction/codi/qr/{id}` returns for a QR paid several times.
- pey's webhook retry policy.

Because the real payload has not been seen, the webhook handler must parse
defensively (section 7.2) and nothing in stage 1 may depend on polling.

## 7. System behavior

### 7.1 Data model

Amounts are integers in centavos. Timestamps are `timestamptz` in UTC. "Today"
always means the current day in `America/Mexico_City`.

- `stalls`: `id` bigserial; `public_id` (short random, URL-safe, unique);
  `caja_token` (128-bit random, URL-safe, unique); `name`;
  `account_holder_name` nullable; `pey_qr_id` unique; `qr_string`;
  `pey_bank_account_id` nullable; `created_at`.
- `webhook_events`: `id`; `webhook_id` unique; `event_type`; `received_at`;
  `payload_redacted` jsonb; `status` one of `processed`, `duplicate`,
  `unmatched`, `ignored_type`, `needs_review`.
- `webhook_rejections`: `id`; `received_at`; `reason`; `remote_ip`. No payload.
- `payments`: `id` bigserial (monotonic, used as the live event id);
  `stall_id` fk; `webhook_event_id` fk; `pey_transaction_id` unique nullable;
  `tracking_key` nullable; `amount_centavos`; `bank_code` nullable;
  `bank_name` nullable; `payer_fingerprint`; `paid_at` nullable;
  `received_at`. Indexes on `(stall_id, received_at desc)` and
  `(stall_id, payer_fingerprint)`.

**Payer privacy (hard rule).** The CLABE is never persisted and never logged.
On receipt, in memory only:
1. Compute `payer_fingerprint = HMAC-SHA256(PAYER_FINGERPRINT_PEPPER, clabe_digits)`
   as hex. The pepper is an environment secret and must never be rotated
   (rotation would break the stage 2 loyalty counts); say so in `.env.example`.
2. If no bank code is present, take the first three CLABE digits as bank code.
3. Replace every CLABE occurrence in the payload with the string `"[redacted]"`
   before storing `payload_redacted`.
Logging must never print raw request bodies of the webhook route.

**Bank names.** Implement `bank_name_for(code)` with a static catalog of
Mexican bank codes sourced from Banco de México's published participant list
(cite the source URL in a comment). Accept both 3-digit codes and 5-digit codes
whose last three digits are the 3-digit code. Unknown code returns `None` and
the announcement simply omits the bank.

### 7.2 Webhook receiver — `POST /webhooks/pey`

1. Read the raw body. Verify the signature with the `standardwebhooks` Python
   library and `PEY_WEBHOOK_SECRET` (check the library's current docs for exact
   usage). On failure: insert a `webhook_rejections` row, return 401, stop.
2. Insert `webhook_events` with the `webhook-id`. If the unique constraint
   fires, return 200 and stop (status of the existing row is unchanged).
3. If `event_type` is not `codi.qr.payment_received`: status `ignored_type`,
   return 200. (`codi.pn.payment_received` is stored but not used in stage 1.)
4. Parse defensively. Look for each needed value under the documented name
   first, at the top level and inside `data` and `metadata` objects:
   QR id, transaction id, amount, paid date, bank code, tracking key, CLABE.
   If the amount is missing, not a number, zero or negative, or the CLABE is
   missing: status `needs_review`, return 200, no payment, no announcement.
5. Match the stall by `pey_qr_id`. If none matches, try the `stall_id` you sent
   in metadata at creation. No match: status `unmatched`, return 200.
6. Insert the payment. If `pey_transaction_id` already exists, mark the event
   `duplicate`, return 200, do not announce.
7. Commit, then publish the payment to live listeners, then return 200.
8. Any unexpected error returns 500 so pey can retry; the `webhook_events` row
   must not be left in a state that blocks the retry from succeeding.

Steps 2 to 7 must be safe under concurrency: two identical requests arriving at
the same time produce one payment and one announcement. Rely on the database
unique constraints, not on in-memory checks.

The signature is the trust anchor. Stage 1 does not re-read the transaction
from pey before announcing (ADR-6).

### 7.3 Creating a stall

Screen `/admin` (Spanish UI): a field for the admin token (kept in
`sessionStorage`), a list of existing stalls with their two links, and a form
"Nuevo puesto" with one required field, **Nombre del puesto**, and one optional
field, **Nombre del titular de la cuenta**.

`POST /api/admin/stalls` (requires header `X-Admin-Token` equal to
`ADMIN_TOKEN`; otherwise 401):
1. Call `POST /codi/qr` with `amount: 0`, `expiration: 0`,
   `concept` = stall name reduced to letters, digits and spaces and truncated
   to 40 characters, `numRef` = a number from 1 to 9,999,999 derived from a
   database sequence, `metadata: {"stall_id": "<public_id>"}`. Do not send
   `bankAccountId` unless the stall has one.
2. Only if pey succeeds, insert the stall with the returned `id` and
   `qrString`. If pey fails, return a Spanish error message and persist
   nothing. If the insert fails after pey succeeded, log the orphan QR id.
3. Return the stall with its QR page URL and Caja URL.

### 7.4 Caja page — `/caja/{caja_token}`

This is the working screen at the stall. Unknown token shows "Puesto no
encontrado".

**Before activation.** Stall name and one large button: **Activar sonido**.
Browsers block audio until the user taps once, so nothing is spoken before
this. Tapping it:
- creates/resumes the `AudioContext`;
- speaks "Sonido activado" from inside the tap handler (this unlocks speech on
  iOS Safari);
- requests a screen wake lock (`navigator.wakeLock.request('screen')`),
  re-requested on `visibilitychange` when the page becomes visible again;
- opens the live connection.

**After activation.** Shows, top to bottom:
- connection status: "Conectado" or "Sin conexión";
- the last payment: amount (large), bank name if known, time (HH:mm);
- button **Repetir último**;
- today's payments, newest first, maximum 50, each with amount, bank and time;
- a small fixed note: "Mantén esta pantalla encendida y el celular conectado a
  la corriente."

No totals and no counts on this screen (owner data is stage 3).

**Live delivery.** `GET /api/caja/{caja_token}/events` is a Server-Sent Events
stream. Each payment is one event: `id` = payment id, `event: payment`,
`data` = `{id, amount_centavos, bank_name, paid_at, received_at, server_now}`.
Send a comment heartbeat every 15 seconds. On connect, if the request carries
`Last-Event-ID` (or `?after=<id>`), first replay all of that stall's payments
with a greater id, in order. `GET /api/caja/{caja_token}/payments` returns
today's list for the initial render.

**Announcement rules.**
- Age = `server_now - received_at` from the event. Age ≤ 120 s: speak it. Age
  > 120 s: add to the list with the label "Llegó sin conexión" and do not
  speak. The threshold is one named constant.
- Text: "Recibiste {amount in words}" plus ", de {bank}" when the bank is
  known. Example: "Recibiste ciento ochenta y siete pesos, de BBVA".
- Before each announcement play a short chime generated with the Web Audio API
  (no audio asset).
- Use `speechSynthesis` with the first available `es-MX` voice, then any `es-*`
  voice, then the default voice with `lang = 'es-MX'`.
- Announcements go through a FIFO queue: one at a time, in arrival order, never
  merged, never dropped. A payment id is announced at most once per page load.
- **Repetir último** re-queues the most recent payment's announcement.

**Connection loss.** If no event or heartbeat arrives for 15 seconds, show "Sin
conexión" and say "Sin conexión" once. `EventSource` reconnects on its own;
when it does, show "Conectado" and say "Conexión recuperada" once, then handle
replayed payments by the age rule.

**`amountToSpanish(centavos)`** returns Spanish words. Required cases:

| centavos | text |
|---|---|
| 1 | un centavo |
| 50 | cincuenta centavos |
| 100 | un peso |
| 2100 | veintiún pesos |
| 10000 | cien pesos |
| 10100 | ciento un pesos |
| 18700 | ciento ochenta y siete pesos |
| 18750 | ciento ochenta y siete pesos con cincuenta centavos |
| 100000 | mil pesos |
| 100001 | mil pesos con un centavo |
| 250000 | dos mil quinientos pesos |
| 100000000 | un millón de pesos |

Amounts above 999,999,999.99 pesos fall back to digits.

### 7.5 QR page — `/qr/{public_id}`

Public. Shows the stall name, the QR rendered from `qr_string` exactly as
received (use a QR library; medium or higher error correction; at least 280 px
on screen), the line "Escanea desde la app de tu banco, escribe el monto y
aprueba", and, when `account_holder_name` is set, "El pago aparecerá a nombre
de {account_holder_name}". Print stylesheet: one clean page with only that
content. Unknown id shows "Puesto no encontrado".

### 7.6 Home — `/`

A minimal page with the name "Marchante" and one sentence in Spanish saying
what it is. It will be replaced in a later stage. Do not add marketing content.

### 7.7 What must not exist

- No button, route or flag in the deployed app that fabricates a payment. A
  simulated payment exists only as the local script in section 8.2.
- No storage of customer phone numbers or names.
- No code copied from Juan's other repositories. Everything is new.

## 8. Engineering rules

### 8.1 Configuration
`.env` is never committed. Provide `.env.example` with: `DATABASE_URL`,
`PEY_API_KEY`, `PEY_API_BASE` (default `https://api.pey.mx`),
`PEY_WEBHOOK_SECRET`, `ADMIN_TOKEN`, `PAYER_FINGERPRINT_PEPPER`, `APP_BASE_URL`.
Never print secret values. Never ask Juan to paste a secret into the chat.

### 8.2 Tests
Backend (pytest, against the docker-compose Postgres):
- valid signature accepted; invalid rejected with 401 and nothing stored
  except the rejection row;
- same `webhook-id` twice, and same transaction id under a new `webhook-id`:
  one payment;
- two identical webhooks sent concurrently: one payment, one published event;
- unknown event type; unmatched QR; missing or invalid amount; missing CLABE;
- CLABE never present in any table row nor in captured logs;
- fingerprint is stable for the same CLABE and differs across CLABEs;
- bank name lookup for 3-digit, 5-digit and unknown codes;
- stall creation: pey success, pey failure (nothing persisted), bad admin
  token. Mock pey over HTTP in tests; tests never call the real API;
- SSE: live event, replay with `Last-Event-ID`, heartbeat.

Frontend (vitest): the `amountToSpanish` table; announcement queue order and
at-most-once; the 120-second age rule; connection-loss state machine.

`scripts/send_test_webhook.py` signs a sample payload with the local secret and
posts it to the local server, for development only. It must refuse to run
against any host other than `localhost` or `127.0.0.1`.

Running tests: while developing, run unit tests plus only the test files you
touched. Run the full backend and frontend suites once at the end. Never
delete, skip or weaken a test to make it pass or to save time.

### 8.3 Deployment (prepare, do not execute)
Do not run any `fly` command that creates, changes or deploys resources.
Deliver:
- `Dockerfile`: multi-stage, builds the frontend, runs the API with uvicorn,
  runs `alembic upgrade head` on release.
- `fly.toml`: one machine, always running (`min_machines_running = 1`, no
  auto-stop), HTTP health check on `/api/health`. Live delivery uses an
  in-process broadcaster, so the app must run as a single machine; state this
  in a comment.
- `Makefile` with `make dev`, `make test`, `make deploy` (`fly deploy`).
- `DEPLOY.md` with the exact first-time commands for Juan: launch in
  organization `juantoledo` choosing the region closest to Mexico City
  (check `fly platform regions`), create and attach a Postgres using the
  lowest-cost option Fly currently offers (check Fly's current docs and state
  the expected monthly cost), set every secret with `fly secrets set`, deploy.
  After that, updating the demo is the single command `make deploy`.

### 8.4 First real payment and payload capture
Write `RUNBOOK_first_real_payment.md` for Juan, in Spanish, with numbered
steps: deploy; register `https://<app>/webhooks/pey` as the webhook in pey's
portal and store its signing secret with `fly secrets set`; create a stall at
`/admin`; open the Caja link on a phone and tap **Activar sonido**; open the QR
page on another screen and pay MXN 0.01 from a bank app; confirm the spoken
announcement; run the investigation script.

Write `scripts/investigate_pey.py`. Run by Juan after the first real payment,
it writes `INVESTIGATION_pey_payloads.md` at the repository root containing:
the redacted body and header names of the stored webhook events, the responses
of `GET /transaction/{id}` and `GET /transaction/codi/qr/{id}` for that
payment (CLABEs redacted), and a short list of differences against section 6.
Every claim cites the command or request that produced it; anything not
confirmed goes under "Could not verify". Add `INVESTIGATION_*` and `HANDOFF_*`
to `.gitignore`; those files are never staged or committed.

### 8.5 Git
- `git init` if needed and work on a branch named `stage-1-core`.
- **Do not commit until Juan has reviewed and approved.** When all work and the
  full test run are done, stop and present: a summary of what was built, the
  test results, the contents of `DECISIONS.md`, and a proposed list of commits
  with the exact `git add <explicit paths>` for each.
- Never use `git add -A` or `git add .`. Always explicit paths.
- Never push and never open a pull request. Juan does both.
- No AI attribution anywhere: no "Co-Authored-By", no "Generated with", no
  session links, in commits, docs or code.

## 9. Deferred (with the signal that brings each back)

| Item | Why deferred | Signal to reconsider |
|---|---|---|
| Loyalty counter and "le toca su pilón" announcement | Stage 2; needs stage 1 payments and fingerprints first | Stage 1 real payment confirmed |
| Owner panel (daily total, count, new vs returning customers) | Stage 3 | Stage 2 done |
| Printable poster, public project page, privacy notice | Stage 4 | Stage 3 done |
| Each merchant connecting their own pey account or bank account | pey's rules for one integrator serving several merchants are unconfirmed | Written answer from pey |
| Polling pey as a backup to webhooks | Unknown what the QR endpoint returns for a multi-paid QR | `INVESTIGATION_pey_payloads.md` answers it |
| Re-reading the transaction before announcing | Signature already authenticates; adds latency | pey docs recommend it, or a forged-event concern appears |
| Pre-recorded audio clips instead of browser speech | Browser speech is enough to prove the loop | Voices missing or unintelligible on a real stall phone |
| Native app (announces with the phone locked) | Web first; measure real use | Merchants report the screen-on requirement as a blocker |
| Dedicated speaker device (ESP32) | Alternative to the phone | Same signal as native app, or a stall with no spare phone |
| Push charge to the customer's phone (`/codi/pn`) | Only useful for remote orders | A merchant asks for phone or delivery orders |
| Exact-amount QR per sale, scale integration | Requires the seller to touch a device per sale | A fixed-price business asks for it |
| Multiple machines / external pub-sub | One machine is enough | More than one machine needed |

## 10. Discarded

- **Announcing transfers that did not go through pey** (reading bank
  notifications). It cannot use the pey API, which the hackathon requires, and
  depends on each bank's notification format.
- **Storing the payer CLABE "for later".** The fingerprint covers every planned
  use; storing the CLABE adds privacy risk for no benefit.
- **A fake-payment button in the deployed demo.** Presenting a simulation as
  real use disqualifies the entry.
- **Customer accounts, phone numbers or sign-up.** The product promise is that
  the customer only pays.
- **Charging a percentage per sale.** Contradicts the zero-fee value of CoDi.

## 11. Decisions recorded

- **ADR-1, stack.** React/TypeScript, FastAPI, PostgreSQL, Fly.io. Baseline:
  it is Juan's working stack and he already has a Fly.io organization. Not
  evaluated against alternatives.
- **ADR-2, one fixed open-amount QR per stall.** The seller touches nothing per
  sale and the customer can pay from the queue. Cost: the customer may type a
  wrong amount; the two parties settle that directly and the merchant refunds
  from their bank. The system does not mediate amounts.
- **ADR-3, the signed webhook is the only source of payments.** Polling
  behavior for a multi-paid QR is unknown, and a forged or guessed payment
  must never be announced.
- **ADR-4, SSE over WebSocket.** One-way server-to-page traffic, built-in
  reconnect with `Last-Event-ID`, works through Fly's proxy.
- **ADR-5, browser `speechSynthesis` for the voice.** No assets, no external
  service, works after one tap. Known limits: needs the page open and the
  screen on; voice quality varies by device.
- **ADR-6, no transaction re-read before announcing.** See section 7.2.
- **ADR-7, HMAC fingerprint instead of CLABE.** Lets stage 2 recognize a
  returning payer without holding the account number. It is still pseudonymous
  personal data, so stage 4 must add a privacy notice.
- **ADR-8, in-process broadcaster and a single machine.** Simplest thing that
  works; replay from the database covers restarts.
- **ADR-9, money as integer centavos.** Avoids float errors; MXN 0.01 demo
  payments must be exact.

## 12. Final checklist before you stop

- [ ] Every Definition of Success item is met or, for item 7, the documents
      exist and are complete.
- [ ] Full backend and frontend test suites pass; no test was removed or
      weakened.
- [ ] No CLABE in database, logs, fixtures committed as real data, or docs.
- [ ] No secret in the repository; `.env.example` is complete.
- [ ] `DECISIONS.md` lists every choice you made that this spec did not
      specify, and every difference found against pey's docs.
- [ ] Nothing committed, nothing pushed. Summary and proposed commits
      presented to Juan.
