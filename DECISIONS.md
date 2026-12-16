# DECISIONS — Stages 1 to 12 (Marchante)

Choices made where the stage specs (`SPEC_01` to `SPEC_12`) were silent or
ambiguous, and every difference found between them and pey's published
documentation, from stage 1 (sections A to D) to stage 12 (section P) and the
later login fixes (section Q). Stage 11 has no section of its own: its one
decision, ADR-49, is in section O. ADR-1 to ADR-9 are in SPEC 01 and are not
repeated here.

## ADR index

Every numbered decision (ADR-1 to ADR-54), with no gaps and no duplicate
numbers. ADR-1 to ADR-19 were written in the stage specs; ADR-10 to ADR-19 are
also restated, with implementation detail, in this file. ADR-20 onwards live
only here. The section letter points to the part of this file that holds it.

| ADR | Decision | Where |
|---|---|---|
| ADR-1 | Stack | [`SPEC_01_marchante_core.md`](SPEC_01_marchante_core.md) |
| ADR-2 | One fixed open-amount QR per stall | [`SPEC_01_marchante_core.md`](SPEC_01_marchante_core.md) |
| ADR-3 | The signed webhook is the only source of payments | [`SPEC_01_marchante_core.md`](SPEC_01_marchante_core.md) |
| ADR-4 | SSE over WebSocket | [`SPEC_01_marchante_core.md`](SPEC_01_marchante_core.md) |
| ADR-5 | Browser `speechSynthesis` for the voice | [`SPEC_01_marchante_core.md`](SPEC_01_marchante_core.md) |
| ADR-6 | No transaction re-read before announcing | [`SPEC_01_marchante_core.md`](SPEC_01_marchante_core.md) |
| ADR-7 | HMAC fingerprint instead of CLABE | [`SPEC_01_marchante_core.md`](SPEC_01_marchante_core.md) |
| ADR-8 | In-process broadcaster and a single machine | [`SPEC_01_marchante_core.md`](SPEC_01_marchante_core.md) |
| ADR-9 | Money as integer centavos | [`SPEC_01_marchante_core.md`](SPEC_01_marchante_core.md) |
| ADR-10 | Reconciliation as a safety net | [`SPEC_02_marchante_pilon.md`](SPEC_02_marchante_pilon.md), `DECISIONS.md` §E.1 |
| ADR-11 | Per-payer row with an atomic upsert | [`SPEC_02_marchante_pilon.md`](SPEC_02_marchante_pilon.md), `DECISIONS.md` §E.1 |
| ADR-12 | Snapshot on the payment | [`SPEC_02_marchante_pilon.md`](SPEC_02_marchante_pilon.md), `DECISIONS.md` §E.1 |
| ADR-13 | A private owner link instead of accounts | [`SPEC_02_marchante_pilon.md`](SPEC_02_marchante_pilon.md), `DECISIONS.md` §E.1 |
| ADR-14 | The report is text, not a link | [`SPEC_03_marchante_panel.md`](SPEC_03_marchante_panel.md), `DECISIONS.md` §F.1 |
| ADR-15 | Calendar periods with a same-point comparison | [`SPEC_03_marchante_panel.md`](SPEC_03_marchante_panel.md), `DECISIONS.md` §F.1 |
| ADR-16 | A customer is a bank account | [`SPEC_03_marchante_panel.md`](SPEC_03_marchante_panel.md), `DECISIONS.md` §F.1 |
| ADR-17 | No-referrer everywhere | [`SPEC_04_marchante_entrega.md`](SPEC_04_marchante_entrega.md), `DECISIONS.md` §G.1 |
| ADR-18 | Deletion by unlinking | [`SPEC_04_marchante_entrega.md`](SPEC_04_marchante_entrega.md), `DECISIONS.md` §G.1 |
| ADR-19 | The demo is a real stall | [`SPEC_04_marchante_entrega.md`](SPEC_04_marchante_entrega.md), `DECISIONS.md` §G.1 |
| ADR-20 | A pre-generated voice bank | `DECISIONS.md` §H.1 |
| ADR-21 | Whole-sentence clips and composition | `DECISIONS.md` §H.1 |
| ADR-22 | Whole-announcement fallback | `DECISIONS.md` §H.1 |
| ADR-23 | Hashed file names and caching | `DECISIONS.md` §H.1 |
| ADR-24 | The bank list | `DECISIONS.md` §H.1 |
| ADR-25 | Recorded payment and pilón sounds, with the old bell as fallback | `DECISIONS.md` §I |
| ADR-26 | One link per device, soft delete, numbers never reused | `DECISIONS.md` §J.1 |
| ADR-27 | Access through the devices table, with an immediate stream cut | `DECISIONS.md` §J.1 |
| ADR-28 | The owner's link can be renewed from `/admin` | `DECISIONS.md` §J.1 |
| ADR-29 | A web manifest per private page, and an invitation to install | `DECISIONS.md` §J.1 |
| ADR-30 | A minimal hand-written service worker that caches no data | `DECISIONS.md` §J.1 |
| ADR-31 | The identity and its usability rules | `DECISIONS.md` §K.1 |
| ADR-32 | The palette and its contrast | `DECISIONS.md` §K.1 |
| ADR-33 | The font: Source Sans 3, self-hosted | `DECISIONS.md` §K.1 |
| ADR-34 | The poster works in black and white | `DECISIONS.md` §K.1 |
| ADR-35 | Gzip for text responses | `DECISIONS.md` §L |
| ADR-36 | A fixed, approximate terminal commission | `DECISIONS.md` §M |
| ADR-37 | The owner logs in; Cajas keep "the link is the key" | `DECISIONS.md` §N |
| ADR-38 | "no registrado" is said plainly | `DECISIONS.md` §N |
| ADR-39 | The session | `DECISIONS.md` §N |
| ADR-40 | Twilio Verify over its REST API, no SDK | `DECISIONS.md` §N |
| ADR-41 | Stage 9 hardening; the lost phone; two accepted risks | `DECISIONS.md` §N.2 |
| ADR-42 | Open signup replaces ADR-38's "no registrado" | `DECISIONS.md` §O |
| ADR-43 | The platform registers each merchant's own bank account, with consent | `DECISIONS.md` §O |
| ADR-44 | The full CLABE is never stored | `DECISIONS.md` §O |
| ADR-45 | "legacy" bank status | `DECISIONS.md` §O |
| ADR-46 | The status is never taken from the webhook payload | `DECISIONS.md` §O |
| ADR-47 | Stage 10 hardening; four accepted risks | `DECISIONS.md` §O |
| ADR-48 | Bank compatibility notice, pey refusal messages, and refusals count toward the daily limit | `DECISIONS.md` §O |
| ADR-49 | Owner navigation: a four-item bar with "Inicio" as the default; /admin as list, detail and form screens (SPEC 11) | `DECISIONS.md` §O |
| ADR-50 | Amount charges: a second, optional QR per sale, and every payment is recorded | `DECISIONS.md` §P |
| ADR-51 | "Cancelar" is local; pey has no cancel | `DECISIONS.md` §P |
| ADR-52 | Generic drawn guides instead of bank screenshots | `DECISIONS.md` §P |
| ADR-53 | A second stall from the owner's own screens | `DECISIONS.md` §P |
| ADR-54 | Looser per-phone and per-address code limits, one message per limit, and an admin unblock | `DECISIONS.md` §Q |

## A. Differences between SPEC 01 §6 and docs.pey.mx

Source: docs.pey.mx pages read on 2026-12-09 (`/en/docs/api/codi-api/`,
`/en/docs/webhooks/introduction/`, `/en/docs/webhooks/codi/qr/`,
`/en/docs/types/transaction-object/`, `/en/docs/api/get-co-di-qr-transactions/`,
`/openapi.json`). The docs win; the code follows them, and the parser still
accepts the spec's alternatives because no real payload had been seen yet.
(Stage 2 update: three real payments on 2026-12-10 confirmed the documented
shape; see SPEC 02 section 4 and section E below.)

| # | SPEC 01 §6 says | docs.pey.mx says | What the code does |
|---|---|---|---|
| A1 | `metadata` sent at QR creation comes back "plus the metadata sent at creation" inside `metadata` | Creation metadata comes back nested in `metadata.externalMetadata`, with values as strings | Stall fallback lookup searches every nested object, so `stall_id` is found in either place |
| A2 | Bank code format unknown (3 or 5 digits) | `metadata.bankCode` is a **number, 5 digits** (example `40012`) | `bank_name_for` accepts 3- and 5-digit codes, as a string or a number |
| A3 | Field names and nesting unknown | Flat body: top-level `type`, `amount`, `apiKeyId`, `bankAccountId`, `codiQrId`, `concept`, `datePaid`, `metadata`, `numRef`, `transactionId`. No `data` envelope | Parser checks the documented flat names first, then `data`/`metadata`/nested objects breadth-first |
| A4 | `amount` in pesos | Same, as a JSON number (example `150`) | Converted with `Decimal` to integer centavos; fractions of a centavo go to `needs_review` |
| A5 | `datePaid` (format unspecified) | Unix timestamp in **seconds** | Seconds, milliseconds and ISO 8601 are all accepted |
| A6 | `numRef` 1 to 7 digits | A **string** matching `^[0-9]{1,7}$` (default `"0"`) | Sent as a string |
| A7 | `POST /codi/qr` "returns id, qrString, qrImage" | Success is **HTTP 201**; `qrImage` is only present when `generateImage` is true | Accepts 200 or 201; `generateImage` is not sent, because the QR is rendered from `qrString` |
| A8 | The payer CLABE is in `metadata` | Key is `metadata.clabe` (18-digit string); also `accountType` (number), `description`, `trackingKey` | Same, plus alternative keys as a fallback |
| A9 | `GET /transaction/codi/qr/{id}` behavior for a multi-paid QR is unknown | Returns `{items: [...], nextToken}`, 20 per page, one item per transaction. Items use `id` (not `transactionId`). Not verified live | Not used in stage 1 (no polling). `investigate_pey.py` records the real response |
| A10 | Webhook retry policy unknown | Not documented. Delivery attempts are visible in the portal under "Webhook Logs" | The handler returns 500 on unexpected errors so a retry can succeed (§7.2.8) |
| A11 | (not mentioned) | `codi.pn.payment_received` has the same fields minus `codiQrId` | Stored as `ignored_type` |
| A12 | (not mentioned) | Webhook secrets use the `whsec_` prefix (docs example `whsec_123456789`) and can be rotated in the portal | `standardwebhooks.Webhook` strips the prefix itself |
| A13 | (not mentioned) | Errors look like `{"error": {"message", "type", "requestId"}}`; 429 `CALL_LIMIT_REACHED` exists | Only the error `type` is logged on a failed QR creation, never the message body |

## B. Choices not specified by SPEC 01

**Backend**

- **B1. Webhook processing is one database transaction.** Steps 2 to 6 run in a
  single transaction, and both idempotency checks use
  `INSERT … ON CONFLICT DO NOTHING RETURNING`: `webhook_id` for redeliveries,
  `pey_transaction_id` for duplicate transactions. Under concurrency, the second
  insert waits for the first transaction and then inserts nothing. Nothing commits
  before an unexpected error, so a retry with the same `webhook-id` is never
  blocked (§7.2.8).
- **B2. Repeated `webhook-id` returns `{"status": "already_received"}` with HTTP
  200.** The spec says no new row and the existing row stays unchanged, so the
  `duplicate` status is used only for a repeated transaction id under a new
  `webhook-id`.
- **B3. A signed body that is not valid JSON** is stored with `payload_redacted =
  null` and status `needs_review`.
- **B4. `webhook_rejections.reason`** is the verification library's message (for
  example "No matching signature found") or the exception class name. It never
  contains the body. `remote_ip` uses Fly's `Fly-Client-IP` header when present.
- **B5. Extra column `webhook_events.header_names`** (jsonb, header names only, no
  values). SPEC §8.4 asks the investigation to report "header names of the stored
  webhook events", and that needs this column.
- **B6. Redaction is broader than "the payer CLABE".** Every value under a key
  matching `clabe|account_number|cuenta`, the payer CLABE as a substring, any
  standalone run of exactly 18 digits, and any 17- or 18-digit JSON number becomes
  `"[redacted]"`. A CLABE sent as a number loses its leading zero; for the
  fingerprint it is zero-padded back to 18 digits.
- **B7. A CLABE is "missing" when it has no digits.** Its length is not checked,
  because pey may relay debit-card or phone-based accounts.
- **B8. `bank_code` stores what pey sent**, normalized to a digit string (for
  example `"40012"`). When pey sends no bank code, it falls back to the first 3
  CLABE digits.
- **B9. Error logs from the webhook route** include the exception type and stack
  frames only, never exception messages, because messages can echo values. The
  engine uses `hide_parameters=True`, so SQL errors never print bound values.
- **B10. QR `concept`** is the stall name converted to ASCII (accents removed,
  `ñ`→`n`) before being reduced to letters, digits and spaces, then truncated to
  40 characters. An empty result becomes `"Marchante"`. Reason: it is unknown
  whether every bank's CoDi screen renders non-ASCII.
- **B11. `numRef` = `((nextval(stall_numref_seq) − 1) mod 9,999,999) + 1`.** The
  sequence value is consumed even when pey fails, which leaves gaps; that is
  harmless.
- **B12. `public_id`** = 8 URL-safe characters (`token_urlsafe(6)`, 48 bits).
  **`caja_token`** = `token_urlsafe(16)` (128 bits).
- **B13. A failed QR creation at pey returns HTTP 502** with a Spanish message. A
  bad admin token returns 401. A blank name returns 422 before pey is called.
- **B14. "Today"** means `received_at` at or after midnight
  America/Mexico_City. The `tzdata` package is a dependency so the zone exists
  in the slim image.
- **B15. The payments endpoint also returns `last_payment_id`** (all days). The
  Caja page connects with `?after=<that id>`. Without it, a first connection
  with no payments today would replay the stall's whole history.
- **B16. Unmatched `/api/*` paths return a JSON 404** instead of the SPA, and
  `/docs` and `/openapi.json` are disabled.

**Live delivery (SSE)**

- **B17. Heartbeat every 5 s, sent as a comment line plus a named event
  (`event: heartbeat`, no `id`).** This differs from the spec's "comment
  heartbeat every 15 seconds", for two reasons. Browsers never expose SSE
  comments to JavaScript, so a comment alone cannot drive the "no event or
  heartbeat for 15 seconds" rule. And a heartbeat every 15 s with a 15 s timeout
  would flap. The comment line is kept as a proxy keep-alive. The interval is
  set with `SSE_HEARTBEAT_SECONDS`.
- **B18. The client timeout is 12 s, checked every 1 s.** "Sin conexión" therefore
  shows at most about 13 s after the last data. An `EventSource` error shows it
  immediately.
- **B19. The page reconnects itself.** On an error or a stale connection it
  closes the `EventSource` and opens a new one after 3 s with
  `?after=<highest id seen>`. The spec says "EventSource reconnects on its own",
  but native reconnection does not notice a silently dead mobile connection.
  Doing it ourselves handles both cases the same way. The server still honors
  `Last-Event-ID` (it takes precedence over `?after`) and sends `retry: 3000`.
- **B20. Subscribe first, then replay.** The server subscribes to the
  broadcaster before reading the replay from the database, and skips live
  events whose id the replay already sent, so nothing is lost or duplicated in
  between. Replay is read in pages of 500 until nothing is left (see D3). Each
  subscriber queue is capped at 1000 events; a stuck page catches up by replay
  after reconnecting.
- **B21. The heartbeat also carries `server_now`.** It is not used yet; the age
  rule uses the `server_now` on each payment event.

**Caja page**

- **B22. Payments already listed when the page loads are marked as seen** and
  never spoken. Only payments arriving after activation can be announced.
- **B23. "Sin conexión" and "Conexión recuperada" go through the same FIFO
  queue** as payments, without a chime, so speech never overlaps. "Sonido
  activado" is spoken directly in the tap handler (needed by iOS Safari).
- **B24. The time shown is `received_at`** in America/Mexico_City (HH:mm). The
  amount is formatted as MXN currency.
- **B25. A speech promise resolves on `end`, on `error`, or on a timeout of
  max(5 s, 150 ms per character).** Some browsers never fire `end`, which would
  otherwise block the queue.
- **B26. Voice:** the first `es-MX` voice, then any `es*` voice, then the
  default voice with `lang = "es-MX"`. Speech rate is 0.95.
- **B27. If the payment list cannot load** when the page is activated, the page
  enters the "Sin conexión" state and retries.

**Frontend and PWA**

- **B28. No service worker.** Current Chrome no longer requires a service
  worker's fetch handler to install, and the spec forbids offline caching of
  API data. The manifest has no `start_url`, so an installed app opens the page
  it was installed from (the stall's Caja link).
- **B29. `<meta name="referrer" content="no-referrer">`** keeps the Caja token
  from leaking through the Referer header.
- **B30. The admin token is kept in `sessionStorage`** (as the spec says),
  inside try/catch for private browsing.
- **B31. Icons** are generated by `scripts/make_icons.py` from the same "M"
  shape as `favicon.svg`. (Replaced in stage 7: `scripts/build_brand_assets.py`
  makes every icon from the brand image, and both old files are gone; see K.)
- **B32. QR rendering:** `qrcode.react` `QRCodeSVG`, level M, 300 px, with a
  minimum of 280 px CSS width. It prints at 110 mm.

**Infrastructure**

- **B33. Local ports:** Postgres `5544`, API `8080`, Vite `5174`. The defaults
  5432, 5433, 8000 and 5173 were already in use on this machine. The tests use a
  separate `marchante_test` database and the end-to-end tests use
  `marchante_e2e`, both created by `scripts/init-test-db.sql` (and by
  `make e2e-db` on a volume created before that line existed).
- **B34. Fly region `dfw` (Dallas).** Fly has no region in Mexico (`qro` is no
  longer listed), and `dfw` is the closest region that supports Managed
  Postgres. `fly platform regions` could not be run because the local fly
  session had expired, so DEPLOY.md asks Juan to confirm.
- **B35. Database: Fly Managed Postgres, Developer plan (`--plan dev-256`),
  US$4.00/month, storage included.** Legacy unmanaged `fly postgres create`
  would be about US$2.34/month, but Fly marks it archived and unsupported. The
  app machine (shared-cpu-1x, 512 MB, always on) costs about US$3.69/month in the
  cheapest regions, so the total is about US$8/month.
- **B36. `auto_stop_machines = "off"` and `min_machines_running = 1`.** Fly
  documents that `min_machines_running` only applies when auto-stop is on; it is
  kept because the spec asks for it, and it is harmless.
- **B37. Deploy `strategy = "immediate"`.** With one machine, the default rolling
  strategy already replaces it; immediate avoids waiting on health checks twice.
  Caja pages reconnect and replay.
- **B38. uvicorn runs with one worker** (the in-process broadcaster requires
  one process), `--proxy-headers`, and a 5 s graceful shutdown so open SSE
  streams do not block deploys.
- **B39. `investigate_pey.py` ships in the image** and is meant to run on the Fly
  machine with `fly ssh console`, where the DB URL and API key already exist as
  secrets. Juan never handles the API key locally.
- **B40. pey is mocked with `respx`** (at the httpx transport layer) in the
  tests. SSE tests run against a real uvicorn server started inside the test
  event loop, because httpx's ASGI transport buffers streaming responses.

## C. Not verified (needs the first real payment)

> Stage 2 update (2026-12-10): the first real payments answered most of this
> section. Webhook body, header names and bank code format (5-digit integer,
> `40072`) are confirmed; `codiQrId` equals the `id` of `POST /codi/qr` (the
> payments matched their stall by QR id); `GET /transaction/codi/qr/{id}`
> lists one item per payment. Still unknown: pey's retry policy and timeout,
> and real-device speech. See section E.

- The real webhook body, headers and bank-code format: `INVESTIGATION_pey_payloads.md`
  will document them.
- Whether the `codiQrId` in the webhook equals the `id` returned by
  `POST /codi/qr`. The docs suggest it (both are Banxico's IDC). If they differ,
  the `metadata.externalMetadata.stall_id` fallback still matches the stall.
- pey's retry policy and timeout.
- Spoken output on real phones (voice availability, iOS behavior), the screen
  wake lock, and audio after the phone has been idle for hours. Every screen and
  state is verified in desktop Chromium by the end-to-end suite (section D), with
  `speechSynthesis` replaced by a recorder; real voices and real devices are not.

## D. Release-quality pass (end-to-end tests and review)

**End-to-end tests (`make e2e`, `frontend/e2e/`)**

- **D1. The e2e stack is the production shape.** FastAPI serves the built
  frontend from `frontend/dist`, against its own database `marchante_e2e`, so
  the tests exercise the same single-origin setup as the Fly image. A second
  Playwright project runs one test through the Vite dev server on port 5199 to
  prove the dev proxy, the API and SSE do not depend on the dev port.
- **D2. pey is a local stub** (`e2e/pey-stub.mjs`, a plain Node HTTP server).
  `PEY_API_BASE` points at it and `PEY_API_KEY` is a throwaway value, both set
  explicitly so nothing from a developer's `.env` leaks into the run. A failure
  is armed through a stub-only control route; the app has no such route.
- **D3. Connection loss is simulated with a TCP "network switch"**
  (`e2e/net-switch.mjs`) between the browser and the backend. Chromium's offline
  emulation does not interrupt an SSE stream that is already open (heartbeats
  kept arriving), so it cannot reproduce a mobile network that dies. The switch
  stops forwarding bytes in both directions (a silent failure, the hard case
  for the 15 s rule) and, when restored, drops the connections it held, as a
  phone's network stack would.
- **D4. The payment older than 120 s is inserted directly into the e2e
  database** while the page is cut off. `received_at` is set by the server at
  receipt, so the only alternative is a test that waits more than two minutes.
  The fresh payment in the same test goes through a real signed webhook.
- **D5. `speechSynthesis` is replaced by a recorder** in the e2e page, so tests
  assert the exact spoken strings and their order.
- **D6. Acceptance rules are checked automatically on every screen at 360 px**
  (`expectMobileAcceptance` in `e2e/support.ts`): no horizontal scroll, every
  visible text >= 18 px, last amount >= 48 px, the number of primary actions,
  every tap target >= 48 x 48 px, axe-core WCAG 2.1 A/AA with no violations,
  `lang="es-MX"`, and no common English UI words. Screenshots at 360x740 and
  1280x800 and a print-media PDF of the QR page go to
  `frontend/e2e-artifacts/` (git-ignored, excluded from the Docker context).

**Bugs fixed (each with a regression test that fails on the previous code)**

- **D7. `/payments` read `last_payment_id` after the list.** A payment
  committed between the two reads was counted in `last_payment_id` without
  being listed, and the SSE replay (`?after=last_payment_id`) skipped it, so the
  page never showed it. The id is now read first; a payment committed in
  between has a greater id and is replayed.
- **D8. The SSE stream dropped live payments with a lower id than the last one
  sent.** Two webhooks for one stall can commit in the opposite order of their
  ids. The stream now skips only ids its own replay already sent.
- **D9. The SSE replay stopped at 500 payments**, so a longer outage lost the
  rest until the next reconnect. It now pages until exhausted.
- **D10. The SSE endpoint subscribed before the response started.** A client
  that left before the first byte leaked a subscriber. It now subscribes inside
  the stream, whose `finally` always unsubscribes. The unused `Request`
  parameter was removed.
- **D11. An amount too large for BIGINT returned HTTP 500 on every retry.**
  Amounts above 999,999,999.99 pesos (the largest the Caja can say in words)
  now go to `needs_review`, like any other unusable amount.
- **D12. A signed body that is not JSON was stored as `ignored_type`**,
  contradicting B3. It is now `needs_review`.

**Security and privacy**

- **D13. The Caja token is masked in uvicorn access logs** (`/caja/***`). It is
  the only key to a stall's payments, and every Caja request carries it in the
  path, so `fly logs` would otherwise show it.
- **D14. `react-router-dom` 6 → 7.** `npm audit` reported a high-severity
  advisory for react-router 6, which ships to production. The app only uses
  `BrowserRouter`, `Routes`, `Route` and `useParams`, unchanged in v7; the e2e
  suite covers every route. `npm audit fix` also updated dev dependencies
  within their ranges.
- **D15. Remaining `npm audit` findings are accepted for now:** `vitest`
  (`@vitest/mocker`, `tinypool`). They affect only the local test runner, are
  not reachable from the app or the Docker image, and the fix is a major
  version (vitest 5).

**Screens**

- **D16. Admin signs in with an explicit "Entrar" step.** The token used to be
  checked on every keystroke, which sent one request per letter and flashed
  "token inválido" while typing. Now each step has one primary action: "Entrar",
  then "Crear puesto". A stored token is checked once when the page opens; a
  401 while creating returns to the sign-in step. "Cambiar token" signs out.
- **D17. Admin links are relative** (`qr_path`, `caja_path`, added to the API
  next to the absolute URLs). The absolute URLs come from `APP_BASE_URL`, which
  in dev is wrong whenever Vite moves to another port; relative links always
  open on the host the admin is using.
- **D18. "Sin conexión" is a large red banner**, not only a small pill: the
  phone sits on a shelf and is read from a distance, and while offline nothing
  is announced. It is a `role="alert"`; "Conectado" stays a polite
  `role="status"`.
- **D19. Load errors have a "Reintentar" button** on the Caja and the QR page;
  before, a network error left a disabled button and no way out but reloading.
- **D20. Visual tokens raised for sunlight:** darker text and muted text
  (>= 8.9:1), solid red banner, thicker borders, focus outline, disabled buttons
  with readable text, every link and button at least 48 px tall.


---

# DECISIONS — Stage 2 (Marchante pilón)

Choices made where SPEC 02 was silent or ambiguous, every difference found
against pey's documentation, the tracking key answer, and ADR-10 to ADR-13.

## E. Stage 2

### E.1 Decisions recorded by the spec (ADR-10 to ADR-13)

- **ADR-10, reconciliation as a safety net.** `GET /transaction/codi/qr/{id}`
  lists every payment of a QR (confirmed with a QR paid three times), so lost
  webhooks can be recovered. The signed webhook stays the primary, low-latency
  path; recovery's trust anchor is an authenticated TLS call to pey with our
  API key. Amends ADR-3.
- **ADR-11, per-payer row with an atomic upsert.** `payer_stall_stats` holds
  one row per payer fingerprint per stall. `INSERT … ON CONFLICT … DO UPDATE …
  RETURNING` takes the row lock, so counting is correct under concurrency
  without scanning payments, and stage 3 gets new/returning numbers from
  `payments_total`.
- **ADR-12, snapshot on the payment.** `pilon_position`, `pilon_every` and
  `pilon_reward` are stored when the payment is inserted, so replays, "Repetir
  último" and later rule changes never change what was announced.
- **ADR-13, a private owner link instead of accounts.** `/dueno/{owner_token}`
  (128 random bits). Whoever has the link can change the rule, so it is shown
  only in `/admin` and masked in access logs like the Caja token.

### E.2 pey documentation (read 2026-12-10)

Sources: `https://docs.pey.mx/openapi.json` (path `/transaction/codi/qr/{id}`,
read directly) and `https://docs.pey.mx/en/docs/api/get-co-di-qr-transactions/`.

| # | SPEC 02 §4 says | docs.pey.mx says | What the code does |
|---|---|---|---|
| E1 | Pagination parameter, page size and order unknown | Optional query parameter **`nextToken`**; **20 per page**; items **newest first** (the schema's own words for `items`: "Up to 20 transactions of the CoDi QR, newest first"); `nextToken` is null on the last page | Follows `nextToken` (see E21 for when it stops) |
| E2 | Rate limits unknown | No numeric limit. HTTP 429 `CALL_LIMIT_REACHED`, "API call limit reached for the current period". No `Retry-After` | On 429 the whole pass stops (the quota is per API key) and recovery waits `interval × 2ⁿ`, at most one hour |
| E3 | Retry policy unknown | Still not documented | Unchanged: the webhook returns 500 on unexpected errors so a retry can succeed; recovery covers retries that never come |
| E4 | (not mentioned) | A QR that does not exist or belongs to another API key returns 404 | Treated like any failure: logged, the stall backs off |
| E5 | Items have the transaction fields | Items may also carry `applicationFee` and `amountBreakdown.tip`/`fee` | The stored amount is `amount`, the same field the webhook uses |

### E.3 Tracking key: does it contain the payer CLABE?

The investigation report shows every tracking key as `3843CODI[redacted]`.
Reading the code that produced it:

- `scripts/investigate_pey.py` redacts pey's responses with `redact(body)`,
  **without** the payer CLABE. The only rule that can fire on a tracking key
  there is the pattern `(?<!\d)\d{18}(?!\d)`: any standalone run of exactly 18
  digits. The stored webhook payloads were redacted with `redact(body, clabe)`,
  which also replaces the CLABE itself, and show the same result.
- So a real tracking key is `3843CODI` followed by **exactly 18 digits**, and
  the redaction was **pattern-based**: it cut an 18-digit run because it
  *looks* like a CLABE. The report cannot tell whether those 18 digits *are*
  the payer's CLABE. Nothing in pey's docs describes the tracking key format.

**Answer: undetermined from the evidence available, and the system no longer
depends on it.** `payments.tracking_key` was stored by stage 1 exactly as
received (it was never redacted), so production may hold CLABEs there today.
`scripts/audit_tracking_keys.py` settles it on the real data without exposing
anything: it slides an 18-digit window over each stored key and compares the
window's fingerprint with the row's `payer_fingerprint`, printing only counts;
`--fix` redacts the matches. `RUNBOOK_pilon_real_test.md` step 7 runs it.
From stage 2 on, both the webhook and recovery replace the payer CLABE digits
in the tracking key with `[redacted]` before storing it.

### E.4 Choices not specified by SPEC 02

**Data model and counting**

- **E6. Order inside the payment transaction:** insert the payment (`ON
  CONFLICT (pey_transaction_id) DO NOTHING`), and only if it was inserted,
  upsert the stats row (lock), apply the rule, and write the snapshot onto the
  payment. A duplicate therefore changes nothing in `payer_stall_stats`.
  Positions follow the order in which transactions take the row lock.
- **E7. `first_paid_at` and `last_paid_at` use `coalesce(paid_at,
  received_at)`**, with `LEAST`/`GREATEST` on conflict, because a recovered
  payment can be older than the last one seen. The migration backfills them
  the same way.
- **E8. A recovered payment is counted when it is stored,** like any other
  payment, even if it was paid before a newer purchase of the same customer.
  The alternative (re-numbering) would rewrite snapshots, which ADR-12 forbids.
  This includes a stage 1 payment whose webhook was lost: the first recovery
  pass after deploy stores it and counts it. With three real payments so far,
  all received by webhook, this is not expected to happen; skipping such
  payments would need a cut-off date and was judged not worth the rule.
- **E9. Migration 0002:** each existing stall gets its own
  `secrets.token_urlsafe(16)` owner token, generated in Python (no `pgcrypto`
  needed). Constraint names are explicit (`uq_stalls_owner_token`,
  `ck_stalls_pilon_every`, `ck_stalls_pilon_min_centavos`,
  `ck_payments_source`). The downgrade restores `NOT NULL` on
  `payments.webhook_event_id` only when no recovered payment exists; otherwise
  it leaves the column nullable instead of deleting real payments (stage 1
  code reads such rows without trouble).
- **E10. The database enforces structure** (`pilon_every BETWEEN 2 AND 20`,
  `pilon_min_centavos > 0`, `source IN (…)`); the owner API enforces the full
  UI ranges (E15).

**Announcement and Caja**

- **E11. A single sentence keeps stage 1's text exactly**, without a final
  period ("Recibiste un peso, de BBVA"); a second sentence is joined with
  ". " and ends with a period ("Recibiste un peso, de BBVA. Lleva una de
  cinco."). The spec's table shows a final period in every row; it is not
  spoken, and keeping stage 1's strings avoids changing what was already
  verified on a real phone.
- **E12. Reward chime:** three rising notes G5–C6–G6, the last one held,
  louder than the payment chime (gain 0.7 vs 0.5), about 1.1 s. The payment
  chime keeps its stage 1 notes and 480 ms.
- **E13. `say_progress` on events** is read with the payment for live events
  (same transaction), per replay page for SSE replays, and per request for
  `/payments`.
- **E14. The age rule's reference is chosen by the server and sent as
  `age_reference_at`** in every payment event and in the payments list:
  `received_at` for a webhook payment, `coalesce(paid_at, received_at)` for a
  recovered one. The page applies one rule, `server_now - age_reference_at <=
  120 s`, without knowing the source, and shows that same moment as the
  payment's time. Reason: the measured skew between pey's `datePaid` and our
  clock on the three real payments was 2 to 3 seconds, but the Caja's voice
  must not depend on a third party's clock; a webhook payment is fresh when we
  receive it, whatever pey's clock says. A recovered payment has no receipt
  moment of its own that means anything, so it uses pey's payment time. The
  120-second constant is unchanged. "Today's list" selects payments paid
  today (`coalesce(paid_at, received_at)`), so a payment recovered after
  midnight but paid yesterday is not one of today's.
- **E14b. The last-payment card and the reward banner follow live payments.**
  A late payment (listed with "Llegó sin conexión", for example a recovered
  one) goes into the list but does not replace the card, so it cannot wipe a
  banner meant for the customer in front of the stall; the card shows a late
  payment only when nothing else is there, with "Le tocaba pilón" if it was a
  reward. The banner appears only for a reward that arrived while the page was
  open: after a reload, a reward from earlier keeps its "Pilón" mark in the
  list but gets no banner, so it is not handed to whoever is standing there.
- **E14c. A reward above N shows as N of N.** When the owner lowers N
  mid-cycle (4 counted, N from 5 to 3), the next payment is stored at position
  5 with N = 3; the card shows "3 de 3" and three filled markers instead of "5
  de 3". The snapshot itself is not changed.
- **E15. Markers:** filled versus outlined circles (shape, not only color),
  with "{k} de {N}" under them; above 10 only the text. List rows show
  "{k}/{N}"; a reward row shows a gift icon with "Pilón" (or "Le tocaba
  pilón") on a dark pill.

**Owner page and API**

- **E16. `PUT /api/owner/{token}/pilon` replaces the whole rule:** all four
  fields required, strict types (`"5"` or `1` for a boolean are rejected),
  extra fields rejected. `min_centavos` is null or a multiple of 1,000 between
  1,000 and 100,000 (10 to 1,000 pesos in steps of 10). Errors use FastAPI's
  standard 422 body; the page shows its own Spanish message.
- **E17. Saving:** one request at a time; the latest change wins (an
  intermediate value is skipped while a save is in flight). On failure every
  control returns to the last value the server confirmed, and "Reintentar"
  re-sends the latest intended change. The status line ("Guardando…", "✓
  Guardado", or the error with "Reintentar") sticks to the bottom of the
  screen, so it is visible next to whichever control was tapped.
- **E18. Only "Cada cuántas compras" is disabled when the pilón is off,** as
  the spec says; the other toggles stay usable so the owner can prepare the
  rule. Turning "Compra mínima" on always starts at 50 pesos.
- **E18b. Save errors say why in plain words:** no connection ("Revisa el
  internet del celular"), a link that no longer exists ("Este enlace ya no
  sirve…"), or anything else ("Intenta otra vez").
- **E19. Toggles are buttons with `role="switch"`,** showing "Sí"/"No" and a
  knob position, not only a color. "Escuchar ejemplo" is an outlined
  secondary button: the owner page's purpose is the rule itself, so in its
  normal state it has no primary action; "Reintentar" is the primary action
  when something fails.
- **E20. "Escuchar ejemplo"** uses no bank name; when a 187-peso purchase
  would not count (pilón off, or a minimum above 187 pesos) it says only the
  amount, once: that is exactly what the Caja would say for that sample, and
  the spec fixes the sample at 187 pesos. A silent utterance from the tap (`primeSpeech`) unlocks speech
  on iOS before the first chime.

**Payment recovery**

- **E21. Paging:** a stall's first complete read after each start reads every
  page. Later passes stop at the first page that has nothing new **and** whose
  newest `datePaid` is older than the start of the previous complete read of
  that stall, minus a 10-minute margin for clock skew. Pages are newest first,
  so everything after that page was checked then. Stopping at "nothing new"
  alone would miss a lost payment pushed to page 2 by twenty newer ones that
  did arrive by webhook (tested). A stall that failed or was skipped stays
  "never read" until it succeeds. At most 50 pages per stall per pass. Reading
  every page every 5 minutes would grow with each QR's history and spend pey's
  call quota for nothing.
- **E22. Timing:** first pass `min(10 s, interval)` after startup; stalls are
  read one after another with a 15 s request timeout. A failing stall waits
  `interval × 2^failures` (at most one hour) before its next attempt, so one
  failure always skips at least the next pass. A failed pass never stops the
  loop.
- **E23. Recovered payments:** `source = 'reconciliation'`, no webhook event,
  `received_at` = insertion time, `paid_at` = pey's `datePaid`. Only
  `status == "PAID"` items are considered. An item without an id, amount or
  CLABE is skipped; it is logged once per process, by count only (a pey
  transaction id can be used to look the payer up at pey), and it does not
  count as "new", so it does not keep later passes paging.
- **E23b. A webhook without `transactionId` goes to `needs_review`.** Nothing
  else makes such a payment unique (`ON CONFLICT` ignores NULL), so recovery
  could store and announce it a second time. Every real payload carries one.
- **E24. Logs:** one line per stall that recovered something ("stall 3
  recovered 1 payment(s)"), one per failure, and a pass summary at INFO only
  when something was recovered or failed (DEBUG otherwise).
- **E25. Disabled with `RECONCILE_INTERVAL_SECONDS=0`.** The backend tests set
  it to 0 and run passes explicitly; the e2e stack sets 2 seconds.

**Privacy**

- **E26. The tracking key is parsed up to 4,096 characters, scrubbed, then cut
  to 128.** Cutting first could split a CLABE and leave a fragment.
- **E27. The access-log filter masks `/caja/`, `/dueno/` and `/owner/` path
  segments** (renamed `MaskCajaToken` → `MaskPrivateTokens`).
- **E28. `audit_tracking_keys.py`** "checked" counts payments that have a
  tracking key; windows are 18 ASCII digits and cannot overlap. It runs in
  batches of 500, one transaction per batch.

**Independent review.** Before presenting, the stage 2 code was reviewed by a
reviewer that did not write it. Its findings changed E14b, E14c, E18b,
E21, E23 and E23b and added tests for each (reload without banner, recovered
payment that keeps the banner, "3 de 3", the lost payment on page 2, a forced
webhook/recovery race on the unique constraint, missing transaction id,
today's list by `paid_at`).

**Stage 1 code improved for stage 2 (each with a test)**

- **E29. `alembic/env.py` keeps existing loggers enabled**
  (`disable_existing_loggers=False`). Running migrations inside the test
  session used to disable the app's loggers, so log assertions saw nothing
  from `app.*`; `test_reconcile.py::test_recovery_logs_counts_only` and the
  CLABE-in-logs test now really capture app logs. Production is unaffected
  (migrations run in their own process).
- **E30. The webhook's insert moved to `app/intake.py`,** shared with
  recovery: same parser, same fingerprint, same unique constraint, same
  counting. Covered by every webhook test plus `test_reconcile.py`.
- **E31. Stage 1 e2e expectations now include the default pilón sentence**
  ("… Lleva una de cinco."). The assertions are otherwise identical (exact
  strings, same order). The acceptance check also asserts that Caja and owner
  screens have no text input, and 56 px tap targets on the owner page.


---

# DECISIONS — Stage 3 (Marchante panel)

Choices made where SPEC 03 was silent or ambiguous, and ADR-14 to ADR-16.

## F. Stage 3

### F.1 Decisions recorded by the spec (ADR-14 to ADR-16)

- **ADR-14, the report is text, not a link.** The owner link is the owner's
  key; a shared link would hand it to whoever receives the message. Text also
  works on any phone and stays readable in the chat history. `shareText`
  builds the report only from the stall name and the period's totals; a unit
  test asserts it holds no URL, and the e2e test asserts it holds neither the
  owner token nor any payer identifier.
- **ADR-15, calendar periods with a same-point comparison.** "This week
  against last week up to the same weekday and hour" is the only comparison
  that is fair in the middle of a period and can be said in one sentence.
- **ADR-16, a customer is a bank account.** It is the only identity Marchante
  has without asking the customer for anything. The screen says so in plain
  words ("Contamos una cuenta de banco como un cliente.").

### F.2 Choices not specified by SPEC 03

**Data and query**

- **F1. `payments.booked_at`, a stored generated column** (migration 0003):
  `CASE WHEN source = 'reconciliation' THEN coalesce(paid_at, received_at)
  ELSE received_at END`, the same moment the Caja's age rule uses (E14).
  Postgres fills it for existing rows when the column is added (the backfill)
  and for every new row, whatever inserts it, so it cannot drift from its
  inputs and the insert path did not change. Named "booked" rather than
  "counted" because "counted" already means "counted for the pilón". Two
  indexes: `(stall_id, booked_at) INCLUDE (amount_centavos, pilon_reward,
  payer_fingerprint)` for the period scans and `(stall_id, payer_fingerprint,
  booked_at)` for "paid here before the period". The downgrade drops the two
  indexes and the column; no data is lost because the column is derived.
- **F2. A period is `[start of the period, start of the next period)`**, not
  `[start, now]`. It is the same set of payments in practice, and a recovered
  payment whose pey timestamp is a few seconds ahead of our clock is not left
  out of today.
- **F3. Comparison.** The previous period is compared up to and including the
  same point in time (`<= cutoff`); today's, week's and year's cutoff is the
  same wall-clock moment, the month's and year's day is clamped to the
  previous month's length (March 31 → February 28; February 29 → February 28).
  "The previous period has no payments at all" is read literally: the whole
  previous period (not only up to the same point) is empty, so a stall whose
  yesterday's sales were all in the afternoon still hears "Llevas $300 más que
  ayer a esta hora" in the morning. The comparison is never shown in the empty
  state (at 12:01 am the owner sees "Todavía no hay pagos hoy").
- **F4. Customers are counted from `payments`, not from
  `payer_stall_stats`.** "Returning" needs the first payment's moment on the
  same clock as the period (`booked_at`), while `payer_stall_stats.first_paid_at`
  uses `coalesce(paid_at, received_at)` (E7); for a webhook payment received
  at 00:00:01 and paid by pey's clock at 23:59:58 the two disagree. Reading
  `payments` keeps every figure equal to a direct query over `payments`, as the
  spec requires, and costs one index probe per payer.
- **F5. Three queries per request.** One scan with `GROUPING SETS ((), (bucket),
  (hour), (weekday))` gives the totals, the breakdown and both "best"
  candidates; one gives the customers; one gives the previous period. With
  50,000 payments of one stall the year summary takes about 80 ms locally
  (limit 300 ms, asserted).
- **F6. `period` defaults to `today`** when missing; any other value than the
  four keys gets 422.

**What the screen shows**

- **F7. Breakdown rows.** Hoy: only hours with payments, labelled "1 pm",
  "12 am" (the spec's labels). Mes: rows of seven days from the 1st ("1 al 7"
  … "29 al 31"; February has four rows). Rows that have not started (future
  days, weeks or months) show their label in gray with an empty, dashed bar and
  no amount; past rows with no sales show "$0". All bars are relative to the
  largest row; when every row is zero there are no bars (no division by zero).
- **F8. Best moment.** "Tu mejor hora" over a week adds up each hour of the day
  across the week; "Tu mejor día" over a month or a year adds up each weekday
  (all Saturdays together). Ties go to the earliest hour, or the earliest day
  counting from Monday. Parts of the day: 1–5 "de la madrugada", 6–11 "de la
  mañana", 12–18 "de la tarde", 19–23 and midnight "de la noche".
- **F9. Pilones.** Shown whenever the pilón is on, even with none ("No diste
  pilones"), and when it is off but some were given in the period. The spoken
  summary leaves the sentence out when none were given; the report says
  "Pilones: 0" when the pilón is on.
- **F10. Customers are three rows** (label left, number right) instead of
  three columns: "Regresaron" does not fit a third of 360 px at 18 px.
- **F11. Empty period.** The message and the fixed note; **Escuchar resumen**
  stays (the spec defines its empty text, "Todavía no hay pagos hoy."),
  **Compartir** is hidden (there is nothing to report).
- **F12. One primary action:** **Escuchar resumen** is the filled button and
  **Compartir** the outlined one (SPEC 02 section 6). When the first load
  fails, **Reintentar** is the only primary action.
- **F13. The amount is sized to fit its card on one line**, from the card's
  width (CSS container units) and its number of characters: "$14,582" is about
  70 px at 360 px and "$11,111,111.10" about 35 px, still the largest text on
  the screen (asserted in e2e). The stall name on the owner page is 1.5rem and
  at most two lines, so a long name does not push the amount below the first
  screen (asserted in e2e).
- **F14. Selected buttons** (period and section) are filled dark with bold text
  and a white bar under the word; the others are outlined. Shape and weight
  tell them apart, not only color; `aria-pressed` tells screen readers.

**Behavior**

- **F15. URL hash `#ventas/today`, `#pilon/week`** (the API's period keys, so
  the hash stays ASCII). The period is kept while on Pilón, so going back shows
  the same one. The hash is updated with `history.replaceState`: the back
  button leaves the page instead of replaying taps.
- **F16. Both sections stay mounted**; the hidden one keeps its state (a pilón
  save in progress, the last numbers). Ventas refreshes only while it is
  shown; coming back to it refreshes at once, and leaving it stops the voice.
- **F17. Refresh.** Every 30 s while Ventas is shown and the page is visible,
  and on `visibilitychange` to visible. The last numbers of each period are
  kept, so switching period shows them at once and refreshes; an answer for a
  period no longer shown is ignored. A failed refresh keeps the numbers and
  shows a red-outlined "Sin conexión" next to the period name until the next
  success. Only a period with nothing to show yet has a loading state and, on
  failure, the error with **Reintentar**.
- **F18. Speech.** **Escuchar resumen** speaks one sentence group at a time
  with the Caja's `speak()`, after `primeSpeech()` and `unlockAudio()` from the
  tap. While it speaks the button reads **Detener**; tapping it calls
  `speechSynthesis.cancel()` and nothing further is said. Over a month or a
  year the best day is said as "Tu mejor día de la semana fue el sábado", since
  it adds up several Saturdays; over a week, "Tu mejor día fue el sábado".
  "Cinco regresaron" is left out when nobody returned; one is "Uno regresó".
  Switching period, leaving Ventas or leaving the page stops the voice.
- **F19. `countToSpanish`** covers 0 to 999,999 (the spec asks for 99,999; a
  busy stall's year can pass it) in three forms: masculine before
  a noun ("un pago", "veintiún pagos", "ciento un pagos"), masculine on its own
  ("uno", "veintiuno") and feminine ("una", "veintiuna", "doscientas").
  Before "mil" the shortened form is used for every gender ("veintiún mil"),
  while hundreds still agree ("doscientas mil").
  `amountToSpanish` and `countToSpanishFeminine` are unchanged.
- **F20. Share.** `navigator.share({ text })` when it exists. Closing the share
  sheet (`AbortError`) does nothing; any other refusal falls back to
  `https://wa.me/?text=…` in a new tab with its `opener` cut; if the browser
  blocks that tab (the tap's permission can be used up after the refused share
  sheet), the page goes to WhatsApp in the same tab instead of failing
  silently. Counts and money
  use es-MX digit grouping ("$2,350", "1,250 pagos").

**Tests and stage 2 code touched**

- **F21. The stage 2 owner e2e tests tap "Pilón" first**, because the owner
  link now opens on Ventas; their assertions are unchanged.
- **F22. Screenshots also save the phone's first screen**
  (`*--360x740-first-screen.png`): a full-page screenshot draws the fixed
  bottom buttons in the middle of the page, so it cannot show what the owner
  sees on opening the link.
- **F23. The gift icon moved to `src/components/Icons.tsx`**, shared by the
  Caja and the owner page.

**Independent review.** Before presenting, the stage 3 code was reviewed by a
reviewer that did not write it. It found no error in the period arithmetic,
the boundaries or the customer definition. What it found, and what changed
(each fix with a test that fails on the previous code):

- **F24. The spoken summary kept reading the previous period** after a
  period switch (the button stayed mounted when the new period was cached), and
  a voice cut short by leaving the page was not cancelled. The button is now
  keyed by period and cancels speech when it goes away.
- **F25. Opening the link on `#pilon/…` and tapping Ventas later showed numbers
  from page load** for up to 30 s. Becoming visible now always refreshes, except
  on the first render when Ventas is what opened.
- **F26. The WhatsApp fallback could be blocked silently** (F20).
- **F27. Long stall names pushed the amount below the first screen** (F13).
- **F28. One snapshot per request.** The endpoint runs its queries in a
  `REPEATABLE READ` transaction, so a payment committed between two of them
  cannot produce "3 pagos" next to "Clientes: 4".
- **F29. The previous-period query** checks "any payment at all" with an
  `EXISTS` probe and sums only up to the cutoff, instead of scanning the whole
  previous period.
- **F30. Tests that depended on the calendar.** The performance test seeded
  50,000 payments over the last 365 days, so the year held 50,000 only in
  December; it now fixes the endpoint's clock (`app.summary.utc_now`) at
  December 10, 2026, seeds this year and last year, and asserts that the year
  holds exactly 50,000 and has a comparison. The API tests use the same fixed
  clock. The 12:01 am test's docstring now says what it asserts (the API
  returns $0 vs $0; the page shows only the empty message, covered in e2e).

Noted and accepted, not changed:

- **F31. Migration 0003 rewrites `payments`** (a stored generated column)
  under an exclusive lock; webhooks wait for it during the deploy (pey retries
  on failure, and recovery covers the rest). At pilot size it takes well under
  a second. The new `(stall_id, payer_fingerprint, booked_at)` index makes the
  stage 1 `(stall_id, payer_fingerprint)` index redundant; dropping it is
  forbidden in this migration and left for a later one.
- **F32. The Caja's "today" list and Ventas "Hoy" can differ by a payment
  around midnight.** The Caja lists by `coalesce(paid_at, received_at)` (E14);
  Ventas counts a webhook payment at `received_at`, as SPEC 03 requires. A
  payment pey timestamps at 23:59:58 and we receive at 00:00:01 is in today's
  Ventas but not in today's Caja list. The Caja was left as verified in
  stage 2.
- **F33. The stall name goes into the report as written by the admin.** A name
  that is itself a web address would appear in the text; names are set in
  person by the admin, so it is not filtered.
- **F34. "Tu mejor día: sábado." over a month or a year** follows the spec's
  wording on screen and in the report; only the spoken summary says "de la
  semana".
- **F35. The e2e seeds are relative to the database clock;** a run during the
  first minute after midnight (or a Monday, the 1st, or January 1) can see
  "today" payments as yesterday's. The backend tests use a fixed calendar.


---

# DECISIONS — Stage 4 (Marchante entrega)

Choices made where SPEC 04 was silent or ambiguous, the legal sources of the
privacy notice, what could not be verified, and ADR-17 to ADR-19.

## G. Stage 4

### G.1 Decisions recorded by the spec (ADR-17 to ADR-19)

- **ADR-17, no-referrer everywhere.** Private links are keys in a URL; a single
  outbound navigation with a Referer would hand one over. A site-wide
  `Referrer-Policy: no-referrer` header (plus the existing meta tag, B29) is
  simpler and safer than auditing each link. Every outbound link also carries
  `rel="noopener noreferrer"`, and e2e tests follow the WhatsApp fallback (new
  tab and same tab) and the GitHub link and assert no `Referer` is sent.
- **ADR-18, deletion by unlinking.** `scripts/forget_payer.py` deletes the
  payer's `payer_stall_stats` rows and gives each of their payments a random
  fingerprint of its own, so amounts, payment counts and pilones stay true for
  the merchant while the payments can no longer be linked to each other or to
  the payer. The payer supplies the account number once; it is read from
  standard input and never stored.
- **ADR-19, the demo is a real stall.** The jury opens the same Caja and QR a
  merchant uses and pays a real one-centavo charge, instead of a simulation.

### G.2 Privacy notice: legal sources (read 2026-12-10)

- **Law:** *Ley Federal de Protección de Datos Personales en Posesión de los
  Particulares*, "Nueva Ley publicada en el Diario Oficial de la Federación el
  20 de marzo de 2025", consolidated text "Última reforma publicada DOF
  14-11-2025": <https://www.diputados.gob.mx/LeyesBiblio/pdf/LFPDPPP.pdf>.
  Transitorio Segundo abrogates the 2010 law. Transitorio Primero: in force
  "al día siguiente de su publicación".
- **Authority:** Art. 2 XV, "Secretaría: Secretaría Anticorrupción y Buen
  Gobierno"; complaints go "ante la Secretaría" (Art. 40). INAI's files passed
  to it (transitorios). gob.mx release of 12 May 2025:
  <https://www.gob.mx/buengobierno/prensa/inician-trabajos-autoridades-garantes-federales-de-acceso-a-la-informacion-y-proteccion-de-datos-personales>.
- **What the notice must contain (Art. 15):** identity and domicile of the
  responsible; the data processed, identifying sensitive data; purposes,
  distinguishing those that need consent; options to limit use or disclosure;
  how to exercise ARCO rights; how changes to the notice are communicated.
  Art. 7: the notice must say how to revoke consent. The notice covers each
  part with the sections the spec asked for.
- **Personal data (Art. 2 V)** includes indirectly identifiable data, so the
  fingerprint is personal data (as ADR-7 already said). **Sensitive data (Art.
  2 VI)** lists origin, health, beliefs, political opinions, sexual preference;
  nothing Marchante stores is in that list. The notice still does not say so:
  see the next paragraph.
- **No "dato sensible" sentence (Juan's review).** The first draft said
  "Ninguno de estos datos es un dato sensible." Juan removed it before the
  commit: it is a legal conclusion that only a lawyer can confirm (Art. 2 VI
  is not a closed list, and Art. 7 treats financial data separately). The
  notice keeps the fact, "Nunca guardamos tu nombre, tu teléfono ni tu
  domicilio", and a unit test keeps the word "sensible" out of it.
- **ARCO deadline (Art. 31):** answer within "veinte días", and Art. 2 VIII
  defines "Días: Días hábiles"; hence "20 días hábiles".
- **Processors:** the 2025 law defines "persona encargada" (Art. 2 XII) and
  excludes it from "transferencia" (Art. 2 XX); pey and Fly.io are named as
  processors anyway, as the spec asks.

### G.3 Could not verify (kept out of the notice)

- **The DOF original.** dof.gob.mx timed out on every request; dates come from
  the Cámara de Diputados consolidated text above.
- **The responsible's domicile (Art. 15 I).** The law asks for it; Juan's
  address is not in the repository and was not invented. **Juan must add a
  domicile (or a lawyer must say how to satisfy it) before a commercial
  launch.**
- **Express consent for financial data (Art. 7).** "Los datos financieros o
  patrimoniales requerirán el consentimiento expreso… salvo las excepciones…
  de los artículos 9 y 36". Whether a fingerprint of the paying account, bank
  and amount are "financial data" here, and whether an exception applies
  (Art. 9 IV, a legal relationship with the responsible), needs a lawyer. The
  notice states no legal basis rather than claim one.
- **Which purposes need consent (Art. 15 III).** All three purposes are needed
  for the service the merchant uses; whether the law treats them as not
  requiring consent was not verified, so the notice does not classify them.
- **A new Reglamento.** None found; the 2011 Reglamento is still listed, but it
  was issued under the abrogated law.
- **An SABG page for private parties' data protection.** None found, so the
  notice names the authority without a link.
- **Backups.** Fly Managed Postgres backup retention was not checked; the
  notice says only that backups "pueden conservar los datos anteriores por un
  tiempo".
- **Log retention.** How long Fly keeps access logs (visitors' addresses) was
  not checked; the notice gives no period.

### G.4 Choices not specified by SPEC 04

**Hardening**

- **G1. The headers are one plain ASGI wrapper around the whole FastAPI app**
  (`app.main.app = SecurityHeaders(create_app())`), not a Starlette
  middleware: Starlette's `ServerErrorMiddleware` is always outermost, so a 500
  it writes would otherwise skip user middleware. The wrapper also covers SSE
  and static files.
- **G2. CSP:** `default-src 'self'; script-src 'self'; style-src 'self';
  img-src 'self'; font-src 'self'; connect-src 'self'; manifest-src 'self';
  worker-src 'self'; media-src 'self'; object-src 'none'; base-uri 'none';
  form-action 'self'; frame-ancestors 'none'`. **No `data:`**: the QR is inline
  SVG and every icon is a file, so nothing needs one. React's inline styles
  (bar widths, `--chars`) go through the CSSOM, which `style-src 'self'`
  allows. Every e2e test fails on any CSP violation (`e2e/fixtures.ts`), which
  is how "the app still works under the CSP" is verified.
- **G3. HSTS** is `max-age=31536000; includeSubDomains` (no `preload`: that is
  a commitment for the whole domain, which is Fly's).
- **G4. `X-Robots-Tag: noindex, nofollow`** on `/caja/`, `/dueno/`, `/admin`,
  `/api/`, `/webhooks/`, `/qr/` and `/cartel/`. The robots meta tag is added
  **by the server** into the HTML of those pages (the SPA has one
  `index.html`), so it does not depend on JavaScript. `robots.txt` allows
  `/$`, `/privacidad$` and the static assets the home page needs to render,
  and disallows the rest.
- **G5. `Cache-Control: no-store`** on every `/api` response (replacing the
  SSE stream's `no-cache`) and on the HTML of `/caja/`, `/dueno/` and
  `/admin`. Other HTML keeps `no-cache`.
- **G6. Admin limiter:** failures per IP in a sliding 10-minute window; the
  10th failure blocks the address for 10 minutes, during which even the right
  token gets 429 (otherwise the block would not slow a guesser). A success
  clears the address's failures. A missing token counts as a failure. The
  address is `Fly-Client-IP` (Fly's proxy sets it) or the peer address. At
  most 10,000 addresses are tracked; older entries are pruned first. The
  comparison is `hmac.compare_digest` through `security.tokens_match`.
- **G7. Dependency audit (2026-12-10).** `npm audit --omit=dev`: 0. `npm
  audit` (dev): 3 advisories in `vitest` 3 (`@vitest/mocker`, `tinypool`, two
  critical), fixed by upgrading to **vitest 5.1.2**; `vite.config.ts` now
  imports `defineConfig` from `vitest/config`. This closes D15. `pip-audit`
  2.10.1 over the locked backend requirements, with and without dev groups:
  no known vulnerabilities. Nothing remains.

**Public page and demo**

- **G8. `GET /api/public/demo`** is enabled only when both settings are set
  **and name the same stall** (public id and Caja token of one row). It
  returns `caja_path` and `qr_path`, never the owner path. While it loads, or
  if it fails, the home page has no demo section. The demo stall's Caja token
  is public by design (ADR-19); `.env.example` says to use a stall created only
  for the demo.
- **G9. `GET /api/public/site`** returns APP_BASE_URL's host, for the poster's
  and QR page's "Aviso de privacidad: {host}/privacidad". A separate endpoint
  keeps the public stall endpoint to the stall's own fields (G16). Until it
  answers, the page's own host is shown.
- **G10. The home page's visual is the Caja's own last-payment card** (amount,
  bank, time, pilón markers, "3 de 5") drawn in HTML and labelled "Ejemplo de
  la pantalla de la Caja", with the sentence the Caja would say. It is an
  illustration, not a payment, and creates nothing.
- **G11. Wording of the money flow.** "El pago va directo a la cuenta bancaria
  ligada al código; Marchante no mueve ni guarda dinero. En la demostración,
  esa cuenta es la de pruebas de pey." Every QR is created without
  `bankAccountId`, so it pays into the account tied to the API key; a first
  draft said "la cuenta del puesto", which the review showed is not true today
  (H1). The tagline, title and descriptions say "con el código de tu puesto",
  since only payments to that code are announced (H6). "La demostración
  cobra…" is shown only when a demo exists; otherwise the page says how real
  tests are run (H10).
- **G12. Open Graph:** `og:type`, `og:site_name`, `og:locale`, `og:title`,
  `og:description` in `index.html`. No `og:image` or `og:url`, which need an
  absolute URL that the static build does not know.
- **G13. Drawings** are inline SVG strokes in `currentColor`, with no `<text>`
  (a "$" is drawn), `aria-hidden`, always next to words saying the same.

**Poster**

- **G14. `GET /api/stalls/{public_id}` gained `pilon_enabled` and
  `pilon_every`**, the two fields SPEC 04 allows. The stage 1 test that pins
  that response's exact fields was updated to include them; it still asserts
  no token or QR id is exposed.
- **G15. Paper:** a named page, `@page poster { size: letter portrait; margin:
  10mm }`, so the QR page keeps its own print rule. QR 110 mm wide, level M,
  4-module quiet zone (`marginSize={4}`); with a name of 48+ characters or a
  holder of 60+, the poster is "tight": QR 100 mm and smaller type. The e2e
  test measures the QR at 9 cm or more under print media and asserts one
  Letter page (612 × 792 pt) in the PDF, including the worst case the admin
  accepts (80-character all-caps name, 120-character holder, a minimum
  purchase on), and that the name is never clipped. Every printed element
  computes to pure black (asserted); lines are 2-3 pt.
- **G16. Pilón on the poster:** "Cada {N} compras, tu pilón." with N in
  digits (read at a glance), plus "Sin registrarte: contamos las compras que
  pagas aquí desde la misma cuenta." **Deviation from SPEC 04 §4.3:** the
  public stall endpoint also returns `pilon_min_centavos`, and the line becomes
  "Cada {N} compras de $50 o más, tu pilón." Without it a stall with a minimum
  would print a promise that is false for small purchases (H5). The minimum is
  not private: the vendor tells customers anyway. Nothing else was added.
- **G17. No CoDi or bank logos.** "Paga aquí con CoDi" is plain text: the rules
  for using those marks are not confirmed.
- **G18. Screen preview:** the poster at phone width (steps stacked), one
  primary action **Imprimir** (`window.print()`); the toolbar is `screen-only`.
  Loading, not found and error with **Reintentar** follow the QR page.

**Privacy notice and deletion**

- **G19. The responsible's name, e-mail and the notice date** live only in
  `frontend/src/lib/privacyContact.ts` (a unit test asserts no other source
  file contains them). The notice date is the version date, 10 December 2026.
- **G20. The notice lists what is actually stored:** fingerprint, bank,
  amount, date and time, tracking key without account numbers, the technical
  fields of pey's notice kept in the redacted payload (transaction id, account
  type), and each payer's purchase count per stall. Retention: none is
  implemented, so it says "mientras el puesto use Marchante, y se borran
  cuando lo pides".
- **G21. `forget_payer.py` details.** Reads one line from a pipe, or a hidden
  prompt (`getpass`) on a terminal; keeps only digits. Dry run by default;
  `--apply` runs in one transaction, locking the payer's payments. It also sets
  every tracking-key field to null inside the stored payload of every webhook
  event of those transactions, matched by link **or** by `transactionId`, so a
  redelivery stored as `duplicate` (no payment points to it) is cleaned too
  (H3). Input that is not an 18-digit CLABE with a valid check digit is still
  processed (pey may relay card-based accounts, B7) but prints a warning on
  stderr, so a typo is not mistaken for "no data" (H7). It **keeps `pey_transaction_id`**:
  recovery uses it to know a payment is stored and would otherwise import it
  again under the payer's real fingerprint. New fingerprints are 64 random hex
  characters, the same shape as real ones. Output is per stall public id
  (public) and counts; never the account number or a fingerprint. A later
  payment from the same account starts a new count from one (tested).
- **G22. After `--apply` the owner's "Clientes"** counts each unlinked payment
  as a separate customer; amounts, payment counts, pilones and the breakdown
  are unchanged (tested against the summary query). One random value per
  stall instead of per payment would keep "Clientes" exact but keep the
  payments linked to each other, which SPEC 04 and ADR-18 rule out. The notice
  promises only that the payments keep adding up in what the stall received.

### G.5 Independent review

Before presenting, the stage 4 work was reviewed by a reviewer that did not
write it, asked to read every public sentence, look for a way a private token
leaves the site, and check the poster in black and white. It found no token
leak (Referer, logs, meta tags, public endpoints, robots.txt, caching, demo
endpoint, window.open). What it found and what changed, each with a test:

- **H1. "El dinero va directo a la cuenta del puesto" was not true today**
  (every QR uses the API key's account). Reworded (G11); a unit test rejects
  the old sentence.
- **H2. The notice overclaimed deletion.** "Ya no se pueden relacionar" is
  false while pey keeps the transaction (with the payer's account) and backups
  exist. It now says Marchante stops relating them, pey keeps its own record,
  backups may hold earlier data for a while, and retention says "se desligan"
  rather than "se borran". Asserted in `privacy.test.tsx`.
- **H3. Duplicate webhook events kept the tracking key after `--apply`.** Fixed
  (G21); `test_apply_scrubs_duplicate_events_no_payment_points_to`.
- **H4. The deletion e-mail.** The notice now says the e-mail reaches Gmail
  (Google) and is deleted once the request is handled. **This is a commitment
  Juan must keep by hand.**
- **H5. A poster could promise a pilón for purchases under the minimum.** Fixed
  (G16), unit and e2e tests.
- **H6. "Cada pago que te hacen"** overclaimed; now "Cada pago con el código de
  tu puesto". Unit test rejects the old tagline.
- **H7. A mistyped account number looked like "no data".** Warning added (G21).
- **H8. Poster name could be clipped** by a print `max-height`; removed, the
  tight variant added, worst case tested (G15).
- **H9. The home quote could drift from what the Caja says.** It is now built
  with the Caja's own `paymentText` (unit test).
- **H10. "La demostración cobra…" showed without a demo** (G11, unit test).
- **H11. Limiter:** a comment on trusting `Fly-Client-IP` (set by Fly's proxy);
  pruning limited to once a second (`test_limiter_prunes_at_most_once_a_second`).
- **H12. Page visitors' IP addresses** in the server's logs are now mentioned
  in one sentence of the notice (moves the G.3 item into the notice).
- **H13. README's live demo line** now says the "Pruébalo" section appears
  once the demo stall is configured.

Noted and accepted, not changed: `Disallow: /` in robots.txt means crawlers
never fetch private pages to read their `noindex` (a linked URL could be
listed by address alone; the header and the 128-bit tokens make that
harmless); the vitest 3 → 5 upgrade is a major version of a test-only tool,
done because `npm audit` reported critical advisories (G7); old printed posters
show an old rule after the owner changes it (README known limits).

## H. Stage 5 (the Chalán's voice)

SPEC 05 gives the Caja one voice of its own, the same on every phone: every
phrase is generated once, offline, with ElevenLabs, kept as static audio in
`frontend/public/voz/`, and stitched together by the Caja. Production never
calls ElevenLabs.

### H.1 Decisions (ADR-20 to ADR-24)

- **ADR-20, a pre-generated voice bank.** Device speech sounds different, and
  sometimes poor, on each phone; runtime text to speech would add a third-party
  request to every payment, a key on the server, a cost per payment and a new
  way for the voice to fail, and the CSP forbids third-party requests. A bank
  generated once costs one batch of credits (85,178 characters), works with
  the existing CSP (`connect-src 'self'`), and the phone's voice remains as
  the fallback.
- **ADR-21, whole-sentence clips and composition.** Each clip is a complete
  short sentence generated on its own ("Recibiste ciento ochenta y siete
  pesos.", "De Banorte.", "Lleva tres de cinco."), never cut out of a longer
  recording, so every clip has a natural start and end. An amount is one clip
  up to 999 pesos, plus "Con … centavos." when there are centavos; from 1,000
  to 99,999 pesos, "Recibiste {T} mil" continues in a "{R} pesos." clip (the
  one place a sentence spans two clips; "mil pesos" exact amounts have their
  own clip). 100,000 pesos or more, zero, negative or not finite: the phone's
  voice. The rules live in `scripts/voice_catalog.py` (the catalog of ids and
  texts) and `frontend/src/lib/voiceClips.ts` (ids only, never words), and one
  shared fixture (`scripts/voice/composition_cases.json`) is checked by both.
- **ADR-22, whole-announcement fallback.** If any clip of an announcement is
  not in the manifest, fails to load or decode, or is not ready 1.5 s after
  the announcement was queued, the phone's voice says the whole announcement
  through the old code path. Two voices are never mixed inside one
  announcement, nothing is ever left unsaid, and the queue's order is never
  changed.
- **ADR-23, hashed file names and caching.** A clip file is
  `{id}.{hash8}.mp3`, where hash8 covers the text, voice, model, generation
  settings, seed and post-processing settings: a file never changes under its
  name, so `/voz/*.mp3` is `public, max-age=31536000, immutable`, and
  `/voz/manifest.json`, which names the current files, is `no-cache`. A
  missing `/voz/` path is a 404, never the app's HTML.
- **ADR-24, the bank list.** One bank clip for every bank in the app's
  existing catalog (`backend/app/banks.py`, 96 institutions), so a payment
  from any bank the app knows plays from clips. `scripts/voice/banks.json`
  marks with `codi: true` the 38 that appear in Banco de México's CoDi table
  (H.2); the other 58 come only from the app's catalog. A payment whose bank
  the app does not know says no bank, as today.

### H.2 Bank list source (read 2026-12-11)

- **Source:** Banco de México, "Avances detallados de las instituciones
  financieras en la implantación de CoDi®",
  <https://www.banxico.org.mx/sistemas-de-pago/codi-avances-banco-mexico.html>,
  "Última Actualización: 10 de julio de 2026", table 1 (PDF linked from that
  page): 33 *participantes obligados* and 5 *voluntarios* (ASP Integra,
  Bancrea, Bankaool, Fincomún, STP), 38 institutions. Table 2 lists third-party
  developers and merchants that generate charges; they are not paying banks
  and get no clip.
- **Codes:** the table has no codes. Each name was matched to its 5-digit code
  in `backend/app/banks.py` (Banxico's "Listado de instituciones
  financieras", see its docstring), recorded in `scripts/voice/banks.json` with the table's own
  spelling (`codi_name`) and `codi: true`. All 38 matched; nothing was added
  or invented.
- **The rest of the app's catalog** (58 banks, `codi: false`) also has clips,
  at Juan's request, so a bank known to the app is never a reason to fall back
  to the phone's voice. A test asserts the clip list equals the app's catalog
  exactly.
  Matches by name only, where the spelling differs: BABIEN → Banco del
  Bienestar (37166), BBASE → Banco Base (40145), BMONEX → Banco Monex (40112),
  INMOBILIARIO → Banco Inmobiliario (40150), UALÁ → Ualá (40138).
- **Spoken names** default to the app's display name. A `spoken_name` in
  `banks.json` changes what the Chalán says without touching code; review them
  with `generate_voice_bank.py plan --texts banks` before paying for them.
  Set so far: "Dondé" (40151) and "Spin" (90728), chosen by Juan, and "Banco S
  tres" (40160), because clip texts never contain digits.

### H.3 Choices not specified by SPEC 05, and differences from it

- **H1. The Caja knows a payment's bank by its display name, not its code.**
  The live payment event carries `bank_name` only. Rather than change the
  payment event, the manifest has a `banks` map (display name → bank clip
  id), written by the generator from the same `banks.py` names the server
  uses.
- **H2. A known bank without a clip falls back to the phone's voice** for the
  whole announcement (ADR-22) instead of dropping the bank: silence there
  would lose information. Since every bank in the app's catalog has a clip
  (ADR-24), this only happens while a bank clip is missing from `/voz/`. A
  bank the app does not know at all (no name) is omitted, as today.
- **H3. "Sonido activado"** is the one other fixed phrase the Caja speaks
  (inventory: "Sonido activado", "Sin conexión", "Conexión recuperada", the
  payment sentence and "Le toca su pilón."; a purchase under the minimum is
  simply not counted and has no phrase). With a manifest, the tap primes the
  phone's speech silently (as the owner page does), decodes the fixed clips,
  and queues the greeting **in place of** "Sonido activado" (Juan's review:
  never both). If the greeting clip cannot play, the phone's voice says
  "Sonido activado" instead, like any other fallback. Without a manifest, the
  tap says "Sonido activado" with the phone's voice exactly as before. So
  "Sonido activado" has no clip.
- **H4. The 1.5 s limit runs from the moment the announcement is queued**,
  when its clips start loading, so it overlaps the bell and any earlier
  announcement and never adds more than 1.5 s of silence.
- **H5. No service worker exists in this repo** (the app is installable with
  its web manifest only), so there is no precache list to keep `/voz/` out
  of and no runtime rule to add. Clips are cached by the browser through the
  immutable header. Adding a service worker was out of scope.
- **H6. Paths.** The catalog is `scripts/voice_catalog.py` with its data in
  `scripts/voice/` (`banks.json`, `composition_cases.json`); the generator is
  `scripts/generate_voice_bank.py`, run with `uv run --project backend` like
  the other scripts, and uses `httpx` (already a backend dependency). Neither
  is copied into the Docker image; `frontend/public/voz/` is, through the
  frontend build. `audio_raw/` and `audio_preview/` are in `.gitignore` and
  `.dockerignore`.
- **H7. The hash includes the post-processing settings**, so changing them
  makes every clip pending again, and `run` re-renders it from `audio_raw/`
  without calling the API (only clips without a raw download cost credits).
  `redo` uses the clip's seed plus one, recorded per clip in the manifest.
- **H8. Generation request:** `POST /v1/text-to-speech/{voice_id}` with
  `xi-api-key`, query `output_format=mp3_44100_128` (the raw download; the
  final clip is 64 kbps after processing), body `text`, `model_id`
  (`eleven_v4`), `language_code: "es"`, `voice_settings: {stability: 0.5,
  similarity_boost: 0.75}` and `seed` (fixed, 20261211). Credits: `GET
  /v1/user/subscription`, `character_limit - character_count`. Source: the
  API reference pages for both endpoints and the models page, read
  2026-12-11.
- **H9. Processing:** trim leading and trailing silence below −50 dB keeping
  20 ms, 5 ms fades, then one gain per clip that brings its RMS level to
  −18 dBFS unless that would put its peak above −1 dBFS (measured with
  `astats` after trimming; no EBU loudnorm), mono 44.1 kHz MP3 at 64 kbps.
- **H10. Memory.** Fixed clips stay decoded; at most 40 other decoded clips
  are kept (most recently used), enough for "Repetir último" and repeated
  amounts on a phone.
- **H11. e2e tests hide the manifest by default** (`e2e/fixtures.ts`), so the
  existing tests keep asserting the phone's voice whatever `/voz/` holds;
  `voice.spec.ts` serves tiny synthetic WAV clips (not voice audio) and checks
  the clips played, in order, after the bell, the whole fallback, "Repetir
  último" and "Sin conexión" from memory with the network down.

### H.4 Could not verify

- **Which settings `eleven_v4` honors.** The API reference lists
  `language_code`, `seed` and `voice_settings` for the endpoint without
  per-model limits, except that `language_code` is not supported by
  `multilingual_v2`. Whether `eleven_v4` applies `stability` and
  `similarity_boost` is not stated; `generate_voice_bank.py check` confirms
  the request is accepted, not that each setting has an effect. The seed is
  best effort ("Determinism is not guaranteed").
- **The quota error's shape.** The reference documents only 422. The
  generator treats HTTP 402, or an error whose status or message mentions
  quota, credit or "insufficient", as out of credit, and HTTP 429 and 5xx as
  transient (retried 4 times with backoff, then a clean stop).
- **The cost per character of `eleven_v4`** is not on the models page; the
  spec says 1 credit per character, and `plan` compares characters with the
  credits the subscription endpoint reports.
- **Voluntary participants beyond table 1.** codi.org.mx lists institutions
  too, but its names did not come through in the fetched page; only
  Banxico's table was used.

## I. Notification sounds

- **ADR-25, recorded payment and pilón sounds, with the old bell as
  fallback.** The two bells synthesized with Web Audio (two rising tones for
  a payment, three for a pilón) are replaced by two recorded sounds made with
  ElevenLabs Sound Effects. `scripts/build_notification_sounds.py` (ffmpeg,
  no network) turns the git-ignored sources in `audio_raw/sonidos/` into
  `frontend/src/sounds/pago.mp3` and `pilon.mp3`: silence trimmed with about
  10 ms kept, 5 ms fades, cut at 0.8 s (payment) or 2.0 s (pilón) with a
  150 ms fade out when longer, then leveled with the voice clips' own rule
  and values (RMS target -18 dBFS, peak ceiling -1 dBFS) so sound and voice
  feel like one product; mono MP3, 44.1 kHz, 96 kbps. The payment sound was
  cut (1.56 s after trimming, 0.80 s final; it was cut at 1.2 s until the
  shorter limit of L3); the pilón sound was not (1.83 s). Both reach the
  peak ceiling before the RMS target (about -20.4 and -20.9 dBFS RMS): a
  percussive sound cannot be as dense as speech without clipping. Vite bundles them like the app's scripts, with a content hash in
  the file name (`/assets/pago-<hash>.mp3`), so a phone never keeps a stale
  sound. "Activar sonido" fetches and decodes both through the AudioContext
  it unlocked, so they play at once and offline; the voice starts 150 ms
  after the sound really ends (its decoded duration, never a fixed number).
  If a sound fails to load or decode, or cannot play, the Caja rings the old
  synthesized bell for that announcement exactly as before and tries the
  file again on the next one: the Caja is never silent because of a sound
  file. "Repetir último" goes through the same path.

## J. Stage 6 (workers' phones and install as app)

SPEC 06 lets the owner give each worker their own Caja link, switch it off or
delete it, renews the owner's link from `/admin`, and lets the Caja and the
owner page be installed as an app on the phone.

### J.1 Decisions (ADR-26 to ADR-30)

- **ADR-26, one link per device, soft delete, numbers never reused.** A
  stall's Caja links are rows of a new `devices` table (migration 0004,
  additive): `stall_id`, `number`, `token`, `active`, `created_at`,
  `last_seen_at`, `deleted_at`. The token is made exactly like
  `stalls.caja_token` (`secrets.token_urlsafe(16)`, 128 bits). The migration
  gives every existing stall its device 1 whose token **is** its current
  `caja_token`, so every link already handed out, the demo's included, keeps
  working unchanged. `stalls.caja_token` stays and new stalls still fill it
  with device 1's token, created in the same transaction. Deleting sets
  `deleted_at` and keeps the row: the next number is the highest ever used in
  the stall plus one, and a deleted token can never work again. At most 5
  devices not deleted per stall, enforced on the server by locking the
  stall's row (`SELECT … FOR UPDATE`) while counting and numbering, so
  concurrent adds cannot pass the limit or share a number.
- **ADR-27, access through the devices table, with an immediate stream cut.**
  Every Caja endpoint (page data, today's payments, the live stream and its
  replay of missed payments, the web manifest) resolves the token through
  `devices` only. Unknown token: 404 "Puesto no encontrado", as before. Known
  but switched off or deleted: **403** "Este celular ya no tiene acceso."
  (the manifest answers 404), which says nothing about the stall. Each live
  subscription is registered under its device in the in-memory broadcaster;
  switching a device off or deleting it ends that device's open streams at
  once with an `event: revoked` message and touches no other device. A
  stream re-checks its device right after subscribing, so one that was
  switched off between the access check and the subscription is cut too.
  `last_seen_at` is written when a stream connects and then at most once a
  minute while it stays connected; "Conectado ahora" means a stream of that
  device is open in this process right now (single machine, ADR-8).
- **ADR-28, the owner's link can be renewed from `/admin`.** "Renovar enlace
  del dueño", after "El enlace anterior dejará de servir. ¿Renovar?", makes a
  new owner token the same way as the first; the old one is 404 at once.
  Behind the same admin token check and failure rate limit as the rest of
  `/api/admin`. Devices are not touched.
- **ADR-29, a web manifest per private page, and an invitation to install.**
  `/api/caja/{token}/manifest.webmanifest` and
  `/api/owner/{token}/manifest.webmanifest` describe that very page
  (`start_url` and `scope` are the private page, `display: standalone`,
  `lang: es-MX`; "Marchante — Caja"/"Caja", "Marchante — Mi puesto"/"Mi
  puesto"; the existing icons and colors). Only for a valid link (and an
  active device), otherwise 404; under `/api/`, so no-store and noindex like
  every private answer. The server rewrites the manifest link in the HTML it
  returns for `/caja/{token}` and `/dueno/{token}` and adds
  `apple-mobile-web-app-title`; public pages keep the site manifest. The
  invitation appears only on those two pages (on the Caja, only on the
  "Activar sonido" screen): Chrome's `beforeinstallprompt` shows "Instalar en
  este celular"; an iPhone or iPad outside the app gets a small card with a
  two-step drawn guide. Installing is never required.
- **ADR-30, a minimal hand-written service worker that caches no data.**
  `src/sw/sw.ts`, built to `/sw.js` by a small Vite plugin (no dependency),
  served `no-cache`, registered only from the Caja (scope `/caja/`) and the
  owner page (scope `/dueno/`), so it never controls `/admin` or a public
  page. Navigations to `/caja/*` and `/dueno/*`: network first, the last
  good shell of that URL only when the network fails (never while it
  answers, whatever the status). `/assets/*` (the hashed build files,
  precached when it installs): cache first. `/voz/*.mp3`: cache first, at
  most 400 kept, never precached. `/voz/manifest.json`: network first. It
  **never** handles an API request (payments, owner data, the devices list),
  the live stream, the web manifests, webhooks, `/admin` or a public page,
  so no payment or owner data is ever stored. Cache names carry a build id
  (a hash of the hashed file names); a new worker takes over at once and
  deletes the other builds' caches. With the shell loaded offline, the pages
  show their existing "Sin conexión". Receiving payments still needs
  internet.

### J.2 Choices not specified by SPEC 06, and differences from it

- **J1. Table and API names.** The table is `devices` (the repo names tables
  in plural English). The owner's API is
  `GET|POST /api/owner/{token}/devices` and
  `PATCH|DELETE /api/owner/{token}/devices/{number}` (`{"active": bool}`,
  strict); a device is addressed by its number, which is unique per stall and
  never reused. The renewal is `POST /api/admin/stalls/{public_id}/owner-link`.
  The page data now also returns `device_number`, for "Caja N".
- **J2. The "no access" response is HTTP 403**, which the Caja tells apart
  from 404. EventSource cannot read a status, so the stream sends
  `event: revoked` before closing, and after any stream error the Caja asks
  the page data once whether the reason is a 403. On no access it closes the
  stream, cancels the reconnect timer, drops queued announcements, cancels
  speech and suspends the audio context; "Intentar de nuevo" (and the page
  becoming visible again) asks again. Back with access, an already activated
  Caja reconnects and replays what it missed (the 120-second rule decides
  what is spoken); one that was not activated shows "Activar sonido".
- **J3. Deleting is final.** A deleted device cannot be switched on again
  (404 for that number); its row stays only so its number and token are
  never handed out again. A soft-deleted device also counts as "no access"
  (403) when its old link is opened.
- **J4. The demo.** The home page's demo is shown only while the demo
  stall's `DEMO_CAJA_TOKEN` is an active device of that stall, so the public
  page never links to a Caja that refuses it.
- **J5. "Última vez".** Computed on the phone from the server's clock in the
  list's answer, in Mexico City time, with the hour written "3:40 p. m." by
  hand (browsers format the a. m./p. m. marker differently). A date in an
  earlier year adds the year ("9 de diciembre de 2025"); the spec gives no
  rule for that.
- **J6. The device QR and WhatsApp.** The QR is drawn with `qrcode.react`,
  already used for the stall's QR (no request). The link inside it and in
  "Mandar por WhatsApp" is built from the page's own origin plus the
  device's path, like the admin's links. "Mandar por WhatsApp" reuses the
  sales report's sharing code: the phone's share menu (WhatsApp included)
  when there is one, `wa.me` otherwise.
- **J7. Admin.** `/admin` has no copy or share controls (it shows links), so
  after a renewal the new link is shown once in the stall's card, and the
  card's "Dueño (privado)" link points at it from then on. The admin's "Caja
  (privado)" link stays the stall's original link (device 1's token); if the
  owner deletes Caja 1 that link stops working, by design.
- **J8. The install invitation's details.** The iPhone card closes with a
  "×" button (named "Cerrar" for screen readers); "Entendido" closes the
  guide and also dismisses the card. Dismissal is remembered per page kind
  (`caja`, `dueno`) in `localStorage`, inside try/catch; tokens never go to
  storage. Chrome's own install bar is held back (`preventDefault`) only on
  the private pages. The install button is a secondary button, so each
  screen keeps one primary action.
- **J9. The manifest link is added by the server**, in the HTML it already
  rewrites for `noindex`; no script is involved. The Vite dev server (`make
  dev`) serves the site manifest on every page and no service worker; both
  are production-build features, covered by the end-to-end tests.
- **J10. No timeout before the offline shell.** The worker falls back to the
  cached shell only when the network fails, never after a delay, to keep the
  rule "never a cached shell while online". A connection that hangs instead
  of failing shows the browser's loading state until it gives up.
- **J11. Voice clips and H5.** H5 (stage 5: no service worker) no longer
  holds: ADR-30 adds one. Clips enter its cache as the Caja plays them, from
  the first load after it is installed; `/voz/` is still never precached.
- **J12. Tests.** End-to-end tests block service workers by default
  (`serviceWorkers: "block"` in `playwright.config.ts`), because they replace
  network answers with `page.route`; only `e2e/offline.spec.ts` allows them,
  and it goes offline with the browser's own offline switch, which fails
  requests at once.

- **J13. The replay window: 24 hours.** A Caja's replay of missed payments
  (`?after=` or `Last-Event-ID` on the live stream) only sends payments the
  server received in the last 24 hours (`REPLAY_WINDOW` in `app/stalls.py`,
  measured on `received_at`; the replay still runs in id order). An older
  `after` counts as the start of the window. Before stage 6 one Caja link
  served the whole stall, so replaying its full history (`?after=0`) only
  showed what the owner already had; now every worker gets a link, and a
  worker's link should not download the stall's sales history. Twenty-four
  hours covers any realistic outage of a working day, and payments recovered
  from pey get `received_at` = the moment they were recovered, so they are
  inside the window however late they were paid. Inside the window nothing is
  lost and there is no count cap (the earlier rule of
  `test_sse_replay_is_not_capped`, now
  `test_sse_replay_covers_the_window_without_a_count_cap`). The Caja's
  today's list (`/api/caja/{token}/payments`) already returns only today's
  payments, at most 50, and is unchanged.
- **J14. The cut interrupts a replay.** Switching a device off or deleting
  it marks its open subscriptions as revoked in the broadcaster at once; a
  stream that is still replaying checks that mark before each page and before
  each payment, so it sends no further payment and ends with `event: revoked`.
  Before, the mark only sat in the queue, which the stream reads after the
  replay, so a long replay kept going after the cut.
- **J15. The cached shell is an accepted trade-off.** The service worker
  keeps the last good HTML of `/caja/{token}` and `/dueno/{token}` in Cache
  Storage (which ignores `no-store`), and that HTML names its token in the
  manifest link. It stays on the phone until the next deploy's worker clears
  old caches, even after the device is deleted. It holds no payment or owner
  data, and offline it only shows "Sin conexión"; without it, an installed app
  opened without internet shows the browser's error page. Accepted.
- **J16. Device numbers in the owner API are 1 to 2147483647** (the range of
  the PostgreSQL `integer` column); anything else answers 422, never a
  database error.
- **J17. Renewing the owner link warns about the Celulares.** Renewing does
  not change the Caja links, and whoever had the old owner link could have
  copied them from the device list. After a renewal `/admin` says "Revisa
  también Celulares y borra los que no reconozcas."

### J.3 Could not verify

- Real phones: Chrome's install prompt on Android, "Agregar a inicio" on an
  iPhone and iPad (title and icon on the home screen), the installed app
  opening on its own page, standalone mode hiding the invitation, and the
  installed app opened without internet. Headless Chromium never offers to
  install, so the Android button is tested with a synthetic
  `beforeinstallprompt` event and the iPhone card with an iPhone user agent.

## K. Stage 7 (visual identity, "rótulo de mercado")

SPEC 07 applies the chosen identity, sign-painter lettering from a Mexican
market, to every surface, without changing any behavior. Its source is one
concept board, `brand/source/identidad-original.jpeg` (2688x1512, an image
generated with Google Gemini and chosen by the author), from which exactly two
things are taken: the "Marchante" wordmark and the green square with the M.

### K.1 Decisions (ADR-31 to ADR-34)

- **ADR-31, the identity and its usability rules.** The product rule wins
  over the identity: easy for anyone, regardless of age or schooling. So the
  sign-painter lettering exists **only as the wordmark image**
  (`<img alt="Marchante">`), never as a font, and never for stall names,
  amounts or UI text. Everything else is one plain sans-serif. Amounts stay
  large and bold in that font, undecorated. The QR stays pure black on white
  with its quiet zone and nothing touches it. The pilón moment is a **yellow
  band with black text** (and its list mark, yellow with a black border),
  always with its words and gift icon, never color alone. Decoration (double
  rules, corner flourishes drawn by hand as inline SVG) is limited to the
  public page's title and the poster's sheet, and never sits next to an
  amount, a QR or a primary button. Where the wordmark goes: the Caja's
  "Activar sonido" screen (modest, 200 px, with "Tu Chalán te avisa cada
  pago." under the button), never while selling; the owner page's header
  (small); the public page (large, inside the painted-sign frame, with
  "Marchante y su Chalán: la voz que te avisa cada pago."); the privacy
  notice's header (as the link home); the poster's header. Admin and the QR
  page get the palette and the font only.
- **ADR-32, the palette and its contrast.** Five colors sampled from the
  board's swatches, kept as sampled because every pairing used passes WCAG AA:
  `--naranja-mamey` #e46135, `--amarillo-calido` #edb544, `--verde-profundo`
  #326a51, `--crema` #f8f1df, `--negro` #181914. Derived shades:
  `--verde-oscuro` #1e4d38 (links, pressed buttons), `--verde-suave` #dde9da
  (tinted panels), `--crema-clara` #fffbf2 (cards), `--gris` #4a4639
  (secondary text), `--linea` #d9cfb8 (rules, never text), `--gris-suave`
  #ebe4d2 (empty bars, "off" switches), `--borde-fuerte` #6b6453 (borders
  that must be seen). Contrast: negro on crema 15.7:1; negro on crema-clara
  17.1:1; crema on verde profundo 5.6:1 (primary buttons, "Prendido", "Sí");
  negro on amarillo 9.5:1 (pilón); crema on negro 15.7:1 (selected tabs);
  verde oscuro on crema 8.6:1 and on verde suave 7.7:1; gris on crema 8.4:1;
  borde fuerte on crema 5.2:1 (non-text, 3:1 needed). **Naranja on crema is
  only 3.1:1**, so orange is never text: it is decoration only (rules,
  flourishes). The functional red #a4231b (errors, "Sin conexión"; crema on
  it 6.6:1) and amber #7a4f00 ("Llegó sin conexión", 6.3:1) stay: they are
  state colors, not brand colors. The old variable names (`--bg`, `--green`,
  …) now point at the palette, so no screen's structure changed. There is no
  dark theme and none was added. Web manifests and the theme-color meta use
  verde profundo (#326a51) and crema (#f8f1df).
- **ADR-33, the font: Source Sans 3, self-hosted** (Atkinson Hyperlegible
  Next until L2). Atkinson draws its zero with a slash and its Fontsource
  files carry no plain-zero alternate (their only OpenType features are
  `ccmp`, `frac`, `locl`, `pnum`, `tnum`; glyphs `zero` and `zero.tf`), and a
  slashed zero confuses people in amounts such as $100. Source Sans 3 is a
  sturdy humanist sans with a plain zero, a tailed `l` and a flagged `1`
  (I, l and 1 stay distinct), and tabular figures by default. License: SIL
  Open Font License 1.1 (checked in the package's `LICENSE` and
  `package.json`; © 2023 Adobe, Reserved Font Name "Source", from the font's
  own name table). From the npm package `@fontsource/source-sans-3` 5.3.2;
  `src/fonts.css` declares only the Latin subset, WOFF2 only, weights 400,
  700 and 800 (extra-bold for amounts), `font-display: swap`, with the
  previous system stack as fallback. Vite bundles the three files (about
  15 KB each) into `/assets/` with hashed names, so the service worker's
  existing rule for hashed build files covers them and nothing else is
  precached. The CSP already allowed `font-src 'self'` and `img-src 'self'`;
  it is unchanged. Tabular figures stay on for amounts, as before.
- **ADR-34, the poster works in black and white.** Text on the printed
  poster stays black on white (the existing test that every text is
  `rgb(0, 0, 0)` in print still passes). The frame (a green border with an
  orange rule inside, drawn as border and outline so it prints without
  "background graphics") and the corners are the only color and turn into
  grays. The color wordmark turns muddy in grayscale (orange letters and green
  shadow become similar grays and the flourishes fade), so **on paper the
  poster uses the one-color wordmark** and the screen preview the color one.
  The QR stays 110 mm (100 mm for very long texts, as before). The PDF was
  converted to grayscale and the QR decodes from that render.

### K.2 Choices not specified by SPEC 07, and differences from it

- **K1. Where the files live.** Masters at native resolution in `brand/`
  (`wordmark-color.png`, `wordmark-black.png`, `app-icon-source.png`); the
  pages' copies in `frontend/src/assets/brand/` as WebP (1120 px wide, about
  2x the widest use; color 132 KB, one-color 54 KB) so Vite hashes them and
  the service worker treats them like any build file; icons in
  `frontend/public/icons/`; the share image at `frontend/public/share.png`.
  The script runs like the old icon script:
  `uv run --with pillow python scripts/build_brand_assets.py` (Pillow is not
  added to any project; it never reaches the production image). Two runs give
  byte-identical files.
- **K2. Sizes of the crops.** The wordmark crop is 1684x644 px (flourishes
  included, as they are part of the lettering); it is never upscaled (the
  share image uses it at 900 px). The icon square is 501x501 px, so the
  512 px icon is upscaled slightly (Lanczos); every other icon is a
  reduction. The favicons (32 and 16) use the M alone, cropped from inside the
  square (317x317 px), because the square's frame is noise at that size.
- **K3. Background removal.** Alpha from each pixel's color distance to the
  board's paper, a soft ramp at the edges, light brush streaks inside the
  strokes filled only where there is paint (so narrow gaps of bare paper stay
  transparent), and the edge colors "un-mixed" from the paper so there is no
  cream halo on white or dark backgrounds. The mock poster that touches the
  wordmark's lower right corner on the board is cut away.
- **K4. The one-color wordmark** is built from the letter shapes, not a
  threshold: each pixel is classed by the nearest of the four painted colors;
  the letters' painted body plus the black outline that hugs it become solid
  black; the yellow inline stays open, like the painted highlight; the green
  3D shadow and the shadow's own outline are dropped; specks under 120 px are
  removed. It reads clearly at 40 mm wide (checked at 300 dpi).
- **K5. Icons.** "Any" icons (192, 512) keep the board's rounded square on
  transparency; the corners of the painted square are filled with flat green
  for the full-bleed versions. The maskable icon puts the square at 86% on
  flat green, with a feathered edge, so the M sits well inside the central
  safe circle. The iPhone icon (180) is the full-bleed square, no
  transparency. `favicon.svg` (the old white M) is deleted and replaced by
  PNG favicons; `scripts/make_icons.py` is deleted because it would overwrite
  the new icons with the old design.
- **K6. The share image is added by the server to `/` only.** Every page is
  the same `index.html`, so `backend/app/sharecard.py` adds `og:url`,
  `og:image` (absolute, from `APP_BASE_URL`), its type, size and alt text,
  and `twitter:card` to the HTML returned for `/`, the way stage 6 rewrites
  the manifest link of the private pages. The existing `og:title` and
  `og:description` in `index.html` were already there for every page and are
  unchanged.
- **K7. The poster's print layout gave up a little room** for the wordmark
  and the frame: page margins 8 mm (were 10), the name 32 pt (was 36), the
  pay line 22 pt (was 26), the step drawings 18 mm (were 26), the step text
  15 pt (was 17). The QR is untouched. The frame fills the printable sheet
  (min-height 262 mm) and its corners are at least 40 mm from the QR. The
  toolbar now says "Se imprime en una hoja tamaño carta, a color o en blanco y
  negro."
- **K8. Tests that forbade any image were narrowed, not dropped.** Two unit
  tests (public page, poster) and one end-to-end check (poster) said "no
  `<img>` at all", meaning no third-party resources and no bank or CoDi logos.
  The spec now requires the wordmark there, so they now say: the only images
  are Marchante's own wordmark, with `alt="Marchante"`, served from this site
  (`/assets/wordmark…webp`); scripts, stylesheets and frames stay forbidden.
- **K9. Line height of the poster's name** went from 1.1 to 1.25: with
  Atkinson's taller accents (Á, Ó) the existing "nothing is cut off" check
  measured overflow at 1.1. With Source Sans 3 (L2) it also has
  `padding-block: 0.1em`: that font's line box is 1.42 em tall, so at 1.25
  the first and last lines stuck out of the element by about 0.09 em.
- **K10. QR decoding in tests** uses `jsqr` (Apache-2.0), a development
  dependency loaded only into a blank test page, never into the app.
- **K11. The QR page** keeps its layout (no wordmark): the spec asks only
  that the QR stay clean; it gets the palette and the font.

### K.3 Could not verify

- Printing on paper, in color and on a black-and-white printer: checked only
  as PDFs (color, and a grayscale rasterization at 150 dpi from which the QR
  decodes), not on real printers or real paper.
- Real phones: the new icons on an Android home screen (maskable crop) and
  on an iPhone (apple-touch-icon), the theme color in the browser bar, the
  font rendering on low-end Android screens, and how a shared link to the
  public page looks in WhatsApp (the Open Graph tags are tested, not a real
  preview).

## L. Small technical fixes

- **ADR-35 / L1, gzip for text responses.** `/voz/manifest.json` (443,467
  bytes) was sent uncompressed to the home page and to every Caja; gzipped
  it is 46,170 bytes. `app.compression.CompressText` wraps the app just
  inside the security headers (`app.main.serve`): Starlette's
  `GZipMiddleware` (level 6, responses of 500 bytes or more), restricted to
  an allow-list of media types: `text/html`, `text/css`, `text/javascript`,
  `application/javascript`, `application/json`, `application/manifest+json`.
  Everything else goes out untouched: the live event stream
  (`text/event-stream`, never compressed or buffered, so a payment still
  arrives at once), MP3s, images, fonts. Brotli would need a new runtime
  dependency (`brotli` is not installed), so only gzip is offered. Cache
  headers are unchanged; a compressed response adds `Content-Encoding`,
  `Vary: Accept-Encoding`, and drops `Content-Length` for files streamed in
  chunks. Fetch, the service worker's Cache API and the Caja's clip player
  decode gzip transparently (the end-to-end voice and offline tests pass
  against the compressed server). A static file keeps the same `ETag` in
  both encodings; browsers key their caches on `Vary`, so this is harmless
  here.
- **L2, a plain zero.** See ADR-33: the font is now Source Sans 3.
- **L3, a shorter payment sound.** `scripts/build_notification_sounds.py`
  cuts the payment sound at 0.8 s (was 1.2 s), still with a 150 ms fade
  out: 0.80 s, RMS -20.4 dBFS, peak -1.3 dBFS. The pilón sound is unchanged
  (rebuilt byte-identical).

### L.1 Could not verify

- Compression through Fly's proxy and on real phones (checked against
  uvicorn locally and in the end-to-end suite only).
- Source Sans 3 on paper and on low-end Android screens; the printed poster
  was checked as a PDF only (one Letter page, QR decodes).
- The shorter payment sound on a real phone speaker.

## M. Stage 8 ("Lo que te quedas")

- **ADR-36, a fixed, approximate terminal commission.** The Ventas section
  shows what a card terminal would have charged on the period's total
  (SPEC 08). The rate is one constant, `app.config.TERMINAL_FEE_RATE =
  Decimal("0.04")`: a round average close to the commissions of the most
  used terminals, not any one provider's price, so no terminal brand is ever
  named. It lives in code, not in an environment variable, and the owner
  cannot edit it: changing it is a code change reviewed like any other. It is
  always shown as an estimate ("cerca de", "Cálculo aproximado", "(aproximado)")
  and never touches taxes. Only the backend computes it, in `Decimal` on the
  same total the panel shows (`terminal_fee_estimate(amount_centavos)`),
  rounded half up to the centavo; the summary response carries
  `terminal_fee_estimate` (integer centavos, like every other money field)
  and `terminal_fee_rate` (the exact decimal as a string, `"0.04"`). The page
  never hardcodes the rate: the "4%" of the small print is rendered from that
  string. Below one centavo nothing is shown at all. From $10 up the estimate
  is shown, written in the WhatsApp report and spoken in whole pesos (half
  up), below $10 with centavos, so "cerca de" never reads as false precision.

## N. Stage 9 (owner login with cell phone and SMS code)

- **ADR-37, the owner logs in; Cajas keep "the link is the key".** ADR-13
  made the owner's private link the key to the panel. A link is easy to
  forward, lands in chat histories, and is lost with the phone. For owners
  only, a stall with an owner phone (`stalls.owner_id`) now opens with that
  phone and an SMS code at `/entrar`, and the panel lives at
  `/mi-puesto/{public_id}`. The same flow from any phone is the recovery. The
  owner link of such a stall answers **410** on every owner endpoint with no
  stall data (`{"message", "moved_to"}`); `moved_to` is only filled in when the
  request already holds that stall's owner session, so the page can go
  straight to the panel. A stall without an owner phone works exactly as
  before, so nothing breaks on deploy and the admin moves stalls one by one.
  Worker Cajas stay link-based: a worker's phone must work without a login,
  and the owner already switches Cajas off or deletes them (SPEC 06). The demo
  stall is never linked. Both doors use the same endpoints and the same page:
  `app.owner.owner_route` registers each owner endpoint under
  `/api/owner/{owner_token}` and `/api/mi-puesto/{public_id}`, and
  `resolve_owner_stall` picks the door from the path parameter, so there is
  one implementation of Ventas, Pilón and Celulares. The session door is
  checked by `stalls.owner_id = session owner`; anything else is 404, the same
  answer as a stall that does not exist. "Registered" means an owner with that
  phone owns at least one stall: an owner whose last stall was unlinked gets
  "no registrado", never an empty panel.
- **ADR-38, "no registrado" is said plainly.** An unknown number gets "Este
  número no está registrado. Pídele ayuda a quien te instaló Marchante." This
  tells whoever types a number whether it belongs to an owner (enumeration).
  The trade is deliberate: market vendors of any schooling need to know why
  no SMS arrived, and a vague "if the number is registered you will get a
  code" leaves them waiting. The cost side is protected because no SMS is
  sent for an unknown number (the verifier is never called), and enumeration
  is bounded by the per-address limit, where every attempt counts, registered
  or not (10 per hour). Knowing a number is an owner's gives nothing without
  the code sent to that phone.
- **ADR-39, the session.** 32 random bytes (`secrets.token_urlsafe(32)`) in a
  cookie `marchante_owner`: `HttpOnly`, `Secure`, `SameSite=Lax`, `Path=/`,
  `Max-Age` 90 days. Only its SHA-256 is stored (`owner_sessions.token_hash`),
  so a database leak does not hand out sessions. Fixed 90-day life, no sliding
  renewal: simple to reason about, and logging in again is the same 30-second
  flow. Logout revokes the row (`revoked_at`) and clears the cookie. Because
  the cookie travels on its own, every state-changing request it authorizes
  (`PUT/POST/PATCH/DELETE /api/mi-puesto/…`) and every `POST /api/entrar/…`
  must carry `Origin` equal to `APP_BASE_URL` (a missing Origin is refused
  too); `SameSite=Lax` already blocks most cross-site writes, the Origin check
  closes the rest. Rate limits on "Mandarme el código" are checked in the
  database (`login_code_requests`) before the verifier is called: per phone 3
  per 15 minutes, 6 per 24 hours and 60 seconds between two; per address 10
  per hour. A request is recorded before the provider is called, so a failed
  send still counts. The 5 code checks per phone per 15 minutes are counted in
  process memory (`app.owner_auth.CheckLimiter`), like the admin limiter
  (ADR-8, one process): a restart forgets them, and Twilio keeps its own limit
  per verification. The session page's web manifest
  (`/api/mi-puesto/{id}/manifest.webmanifest`) needs no session, because
  browsers fetch manifests without cookies; it holds no stall data, only the
  page's own path, and is 404 unless the stall has an owner. `/entrar` and
  `/mi-puesto/` are `noindex` and `no-store`; the service worker caches only
  the `/mi-puesto/{id}` shell, never `/entrar` or any `/api/` answer.
- **ADR-40, Twilio Verify over its REST API, no SDK.** Twilio Verify keeps the
  codes, their expiry (10 minutes) and its own fraud limits, so Marchante
  stores no code at all. Two calls with httpx, the client already used for
  pey: `POST /v2/Services/{sid}/Verifications` (`To`, `Channel=sms`,
  `Locale=es`) and `POST /v2/Services/{sid}/VerificationCheck` (`To`,
  `Code`; approved when `status == "approved"`), HTTP Basic with the account
  SID and auth token. Checked against Twilio's Verify docs on 2026-12-14; they
  match. A check answering 404 means Twilio no longer has the verification
  (expired, already approved, or maximum checks reached): the page says "El
  código ya venció. Pide uno nuevo." A 429 from Twilio becomes "Muchos
  intentos…"; anything else, "No pudimos mandar el mensaje…". The SDK would
  add a large dependency for two form posts. The verifier sits behind a small
  interface (`app.verifier`): Twilio when all three `TWILIO_*` variables are
  set; a fake that sends nothing and accepts exactly `LOGIN_FAKE_CODE` only
  when that is set and no Twilio variable is; otherwise none, and the login
  endpoints answer 503 while the rest of the app runs. Logs show only the last
  four digits of a phone and never a code.

### N.1 Could not verify

- A real SMS through Twilio (no real SMS is sent by the tests or during
  development); the Spanish wording of Twilio's own SMS template.
- `autocomplete="one-time-code"` filling the code from the SMS on real
  Android and iPhone keyboards.
- The login and the session page installed as an app on a real phone.

### N.2 Hardening after the security review

- **ADR-41, stage 9 hardening; the lost phone; two accepted risks.** Changes
  after the stage 9 security review, with no new migration:
  - The fake verifier can never answer in production. It is used only when no
    `TWILIO_*` value is set, `LOGIN_FAKE_CODE` is exactly 6 ASCII digits,
    `FLY_APP_NAME` is not set (Fly sets it on every machine) and
    `APP_BASE_URL` does not start with `https://`. Otherwise there is no
    verifier (login answers 503) and one error line names the reason, never
    the code (`app.verifier.fake_refusal`). This tightens ADR-40.
  - "Quitar celular" also revokes every live session of that stall's owner
    (on all their phones and stalls) and gives the stall a new owner token, so
    a link handed out before the phone was linked never works again. The
    admin shows the new link.
  - New admin action `POST /api/admin/stalls/{id}/owner-sessions/revoke`
    ("Cerrar sesión en todos sus celulares" in `/admin`): revokes every live
    session of that stall's owner and leaves the phone linked; 409 when the
    stall has no owner.
  - "Mandarme el código" runs its limit reads and its insert in one
    transaction that first takes two `pg_advisory_xact_lock`s, always address
    then phone (keys: the first 8 bytes of a SHA-256), so parallel requests
    cannot all read "under the limit". The verifier is called only after that
    transaction commits.
  - Each request first deletes `login_code_requests` rows older than 24 hours
    (the longest window); the privacy notice says so. A client address that
    is not a valid IPv4/IPv6 address is stored and limited as `unknown`, and
    never more than 64 characters are stored.

  **Lost phone.** The owner tells whoever installed Marchante; the admin
  presses "Cerrar sesión en todos sus celulares" on that stall. Every phone
  logged in as that owner is out at once; the owner logs in again with the
  same number on the new phone (same SIM) or the admin changes the number.

  **Accepted risks.** (1) Anyone who knows an owner's number can use up that
  number's codes for the day (6 per 24 hours), keeping the owner out until
  the window passes; no SMS cost beyond those 6, and the admin can still
  help. (2) The client address comes from Fly's `Fly-Client-IP` header (ADR-8
  and `app.admin.client_ip`); the per-address limit is only as good as that
  proxy header, and off Fly it can be forged.

## O. Stage 10 (self-service signup and bank account registration)

- **ADR-42, open signup replaces ADR-38's "no registrado".** `POST
  /api/entrar/codigo` now sends a code to any valid Mexican number; the
  "no registrado" branch and its message are gone. On the first correct code
  the owner row is created (`owner_for_phone`: an `INSERT … ON CONFLICT DO
  NOTHING` on the unique phone, so two racing logins make one owner). Why: a
  merchant must be able to start alone, and "pídele ayuda a quien te
  instaló" has no meaning when nobody installed it. What changes in the
  trade of ADR-38: enumeration is gone (every number gets the same answer),
  and SMS cost is now bounded only by the stage 9 limits, unchanged and
  still checked under the advisory locks before the verifier is called (per
  phone 3 per 15 min, 6 per day, 60 s apart; per address 10 per hour). An
  owner with no stall goes to "Crea tu puesto"; limits there: 3 stalls per
  owner and 1 new stall per owner per 24 hours (serialized per owner with an
  advisory lock).
- **ADR-43, the platform registers each merchant's own bank account, with
  consent.** Self-registered stalls charge into the merchant's account: the
  server calls pey `POST /bank-account` (alias = stall name, name = holder,
  clabe, entity `PERSON`) and, once pey says `ACTIVE`, creates the stall's QR
  with `bankAccountId`, so money goes straight from the payer's bank to the
  merchant's; Marchante never holds it. The owner must tick an authorization
  ("Autorizo a Marchante a registrar esta cuenta…"); the stall keeps the
  consent timestamp and the text version (`signup.CONSENT_VERSION`). The QR
  and Caja 1 are created under the stall's row lock and only while the stall
  is in review, so two triggers at once create exactly one QR. If pey
  refuses the QR, the stall stays in review and the next trigger retries
  ("active" always means "has a QR"). Submissions: 3 per stall per 24 h, in
  process memory like the code-check limiter (ADR-8: one machine); a
  restart forgets them, and pey keeps its own limits.
- **ADR-44, the full CLABE is never stored.** It exists in memory for the
  one request that sends it to pey. The row keeps `clabe_last4`, the bank
  name (from the bank table, by the CLABE's first 3 digits) and the holder
  (`account_holder_name`, already shown on the QR page as "El pago aparecerá
  a nombre de…"). Logs carry `***1234`; the API returns only the last 4. A
  `bank.account.updated` webhook payload carries the CLABE and the holder:
  only its type and `bankAccountId` are stored. pey keeps the account; to
  change it the merchant registers a new one (changing an active one is out
  of scope).
- **ADR-45, "legacy" bank status.** Migration 0006 adds `stalls.bank_status`
  with default `legacy`: every stall that existed before it, and every stall
  the admin creates, charges through the API key's default account exactly
  as before and is never touched by the bank account code (no pey bank
  calls, no checklist). Self-registered stalls go `none → pending/processing
  → active` or `error`. Until a stall is `active` or `legacy` it has no QR,
  so its cartel, QR page and Caja answer 409 "Tu puesto todavía no puede
  cobrar." (`can_charge`), and the owner cannot add Caja links.
  `pey_qr_id` and `qr_string` became nullable for these stalls; the
  downgrade deletes stalls without a QR (they have no payments and no
  devices) before restoring NOT NULL.
- **ADR-46, the status is never taken from the webhook payload.** pey sends
  `bank.account.updated` only when an account becomes ACTIVE (docs.pey.mx,
  not in the OpenAPI file, whose `webhooks` is empty). The handler verifies
  the Standard Webhooks signature exactly like payments, records the event
  (idempotent on `webhook-id`), then calls `GET /bank-account/{id}` and uses
  that answer. The same function runs from the recovery loop (every pass,
  for stalls in `pending`/`processing`) and when the owner opens the page
  and the last check is over 60 seconds old (5 s timeout; a failure just
  shows the last known status). A forged or replayed payload can therefore
  at most cause one extra status check.
- **ADR-47, stage 10 hardening; four accepted risks.** Changes from the
  stage 10 security review:
  - *Daily SMS cap.* `SMS_DAILY_CAP` (default 200) bounds codes sent in any
    24 hours, all numbers together, on top of the per-phone and per-address
    limits of ADR-42. It is checked in `request_code` under its own advisory
    lock, taken before the address and phone locks (same order everywhere,
    so no deadlock), by counting `login_code_requests` of the last 24 hours.
    A row is written only for a request that passed every limit, right
    before the provider is called, so the rows are the sends (a send the
    provider then failed counts too, as for the other limits). At the cap
    the provider is not called: 503 with the usual "No pudimos mandar el
    mensaje…" and one warning log line without the number. The global lock
    serializes every code request for a few milliseconds; fine at this size.
  - *IPv6 by /64.* `owner_auth.stored_ip` reduces an IPv6 address to its /64
    network before it is a rate-limit key or stored (one subscriber usually
    holds a whole /64, so per-address limits were trivial to dodge). An
    IPv4-mapped IPv6 address is treated as its IPv4 address. IPv4 is
    unchanged. The admin token limiter keeps its raw-address key.
  - *The holder name is public.* It is printed on the cartel and the payment
    page ("El pago aparecerá a nombre de…"), so the form says so under
    "Nombre del titular" and the privacy page says so in "Si tienes un
    puesto". The consent text and `CONSENT_VERSION` are unchanged: they are
    about registering the account, not about this display.
  - *Capped bank checks.* Each recovery pass asks pey for at most 20 stalls
    in review, oldest check first, and only those not checked for 10
    minutes; the webhook and the owner page stay the fast paths. A failed
    check (pey error or rate limit) from the owner page or the loop records
    its time in `bank_checked_at`, so the owner page's 60-second throttle
    holds after failures and a stall that keeps failing goes to the back of
    the loop's queue.
  - *Webhook and pey text.* The bank event is recognized under the same
    event-name keys as payments (`type`, `event_type`, `eventType`), with
    `bankAccountId` at the top level or one level down. Every event other
    than the QR payment is stored as its type only (plus the account id for
    the bank event), never its body. pey's `errorMessage` goes through
    `privacy.redact` before it is cut to 500 characters and stored.

  Accepted risks, left open:
  - Stall and holder names are free text: someone can type an offensive or
    misleading name, and both appear publicly. No automatic filter and no
    admin rename yet; it would be fixed by hand in the database.
  - If pey's answer to `POST /bank-account` or `POST /codi/qr` is lost
    (timeout after pey acted), a retry can leave a duplicate account or QR at
    pey that no stall points to. Harmless to money (nothing charges into an
    unknown QR); cleaned up by hand if it ever matters.
  - The 3 submissions per stall per day live in process memory (ADR-8); a
    restart forgets them. pey keeps its own limits.
  - The global SMS cap can be used up by an attacker spread over many
    addresses, blocking real logins until the window moves. That is the
    trade: a bounded bill over availability; raise `SMS_DAILY_CAP` if real
    traffic nears it.
- **ADR-48, bank compatibility notice, pey refusal messages, and refusals
  count toward the daily limit.** A merchant's CLABE (prefix 170, Revolut)
  was refused by pey and the app answered 500: the refusal branch of
  `submit_bank_account` logged `stall.public_id` after `session.rollback()`.
  A rollback expires every loaded object even with `expire_on_commit=False`,
  and the read became a synchronous lazy load (MissingGreenlet). The pey
  error and rate-limit branch had the same bug. Stage 10 code now reads
  every value it needs after a commit or rollback into locals first. The
  tests had used the real route and session factory all along; none of
  them reached the error branches.
  - *Before submitting.* `app.banks` marks the 38 institutions in Banxico's
    CoDi table (H.2) and the same 38 as `scripts/voice/banks.json`; a test
    keeps the two equal. `GET /api/public/bancos` now answers
    `{prefix: {"name", "codi"}}`. For a valid CLABE from a known bank that
    is not in the table, the form shows "<Banco> todavía no acepta cobros
    con CoDi. Usa una cuenta de otro banco." under the bank's name, in an
    amber warning style. The button stays enabled, because the table can lag
    behind and pey decides. "Ver bancos que sí aceptan CoDi" under the CLABE
    field unfolds the participants' names in alphabetical order.
  - *After a refusal* (HTTP 400 or 422 to `POST /bank-account`, any error
    type). "Esa CLABE no es correcta. Revísala con calma." appears only when
    pey's message clearly says the CLABE is malformed AND our own check
    digit check rejects it too. Our check runs before pey is called, so in
    practice the owner never sees it after a refusal. The `INVALID_CLABE`
    code alone does not count, because pey also uses it for a bank without
    CoDi. For a known bank outside the table, or when pey's text says the
    bank has no CoDi, the owner sees "pey no aceptó tu cuenta de <Banco>
    porque ese banco todavía no tiene CoDi. Usa una cuenta de otro banco."
    Anything else, including an unknown bank: "pey no aceptó esta cuenta.
    Prueba con una cuenta de otro banco o toca Ayuda." The bank status is
    not changed ("none" stays "none", "error" stays "error"), so another
    CLABE can be sent right away. pey's HTTP status, error code and message
    (through `privacy.redact`, with the submitted CLABE too) are logged and
    stored in `bank_error_message`, which /admin shows for any status. A
    later accepted submission clears it.
  - *The limit.* A refusal counts toward the 3 submissions per stall per
    day: it is a real pey call about a real account, and not counting it
    would turn the form into an unlimited way to ask pey whether a CLABE is
    accepted. Three tries are enough to switch to another bank after a
    refusal. A failure on pey's side (5xx, timeout, 429) gives the attempt
    back, because it says nothing about the account and the owner did
    nothing wrong.
  - *Retry safety.* Once pey accepts, the account id, status and the rest
    of the row are written in one UPDATE and committed before anything else
    runs. Activation (QR and Caja 1) comes after that, and if it fails the
    request still answers "en revisión" and the owner page or the recovery
    loop finishes it. If a stall in review or active receives the same
    holder, bank and last 4 digits again, the request answers with the
    stored state, without calling pey or using an attempt. The ADR-47 risk
    of a lost pey answer *before* the commit remains.
- **ADR-49, owner navigation: a four-item bar with "Inicio" as the
  default; /admin as list, detail and form screens (SPEC 11).** The owner
  page had three section buttons plus shortcuts, the checklist, "Ayuda" and
  logout stacked above every section, and a sticky "Guardado" bar that sat
  over the last lines of the pilón card. Now:
  - *Inicio holds everything that is not a section.* Status, "Ver mi
    cartel" / "Abrir mi Caja", "Para empezar", "Ayuda" and logout appear
    once, on Inicio, which is the default (`#inicio/…`; an unknown hash also
    opens it). Old links to `#ventas/…`, `#pilon/…`, `#celulares/…` still
    open their section. The bar is a `nav` of toggle buttons
    (`aria-pressed`), as before, fixed at the bottom of a phone with its
    height and the safe area reserved, sticky at the top from 768 px.
    Sections stay mounted (hidden), so each keeps its state.
  - *No bar while the stall cannot charge.* Review and error share one
    screen (status, "Mientras tanto" with the one example, pilón without
    its own example, Ayuda and logout). The error screen gains the pilón
    card and the logout link it lacked; "Intentar con otra CLABE" moves
    into the status card. `none` keeps the bank form (SPEC 10).
  - *"Guardado" is inline.* It sits inside the pilón card under the rule
    sentence, in a line whose room is always reserved: it can never cover
    content and the card does not jump.
  - *"Cambiar de puesto"* reuses `/entrar`, which already lists "Tus
    puestos" for a logged-in owner with several stalls; the owner page asks
    `GET /api/entrar/sesion` (already public to the session) to know
    whether to show it. No backend change.
  - */admin screens in the URL hash* (`#`, `#nuevo`, `#puesto/{id}`), so
    the browser's back button works and the search text, kept in the page,
    survives going to a stall and back. The token stays in sessionStorage
    as before. "Panel del dueño" is listed only without an owner phone
    (with one, the owner link only points to /entrar), and no link at all
    for a stall that cannot charge, as SPEC 11 asks; "Renovar enlace del
    dueño" shows only without an owner phone. The phone is masked on the
    list and shown whole on the stall's screen, where it can be changed.
  - *"Ayuda" for every owner,* legacy stalls and the not-yet-charging
    screens included, still hidden when `SUPPORT_WHATSAPP_E164` is unset.
  - *Tests never reach Twilio.* A capture run for this pass picked up the
    developer `.env`'s Twilio values (they take precedence over
    `LOGIN_FAKE_CODE`) and asked Twilio for a code; the send failed. pytest's
    conftest and `frontend/e2e/env.ts` now force `TWILIO_*` empty and set
    `LOGIN_FAKE_CODE`; process environment beats `.env`, and
    `test_verifier_overrides.py` checks it.
  - *Rejected:* real routes (`/admin/puesto/…`) would need new server
    routes and robots/CSP review for no gain; a hamburger menu hides the
    sections from people who do not know to look for it.

## P. Stage 12 (amount charge in the Caja, picture guides, second stall)

- **ADR-50, amount charges: a second, optional QR per sale, and every payment
  is recorded.** The stall keeps its one fixed open-amount QR (ADR-2). From
  the Caja, "Cobrar con monto" creates a QR for exactly the typed total
  (`POST /api/caja/{token}/cobros`, authorized by the device token like every
  Caja endpoint: unknown 404, off or deleted 403, a stall that cannot charge
  409). pey `POST /codi/qr` gets the amount in pesos, `expiration` 600 s, the
  fixed QR's concept and metadata (`stall_id`), plus `kind: amount_charge` and
  the local `amount_charge_id`.
  - *Money routing.* `admin.qr_bank_account_id` is now the one function that
    decides where any QR of a stall sends the money; `admin.create_stall_qr`
    calls it for the fixed QR (activation in `signup.apply_bank_status`, admin
    creation) and for amount charges. Legacy: no `bankAccountId` (the API
    key's default account, as always). Any other status: the stall's own
    `pey_bank_account_id`; without one it raises `NoBankAccount` before pey
    is called, and the endpoint answers 409. There is no fallback to the
    default account. Before this stage the decision lived in the callers
    (the admin passed nothing, activation passed the account id).
  - *Data (migration 0007).* Table `amount_charges` (stall, device, pey QR
    id, amount, created, expires, first paid at, payments count, cancelled
    at) and `payments.amount_charge_id`. The row is inserted and committed
    before pey is called, because its id goes in the metadata; it is deleted
    if pey fails (the attempt is given back). The limit, 60 per stall per
    hour, counts rows under a per-stall advisory lock, so concurrent taps
    cannot both pass it; it lives in the database, not process memory.
  - *Matching.* `intake.match_stall`, used by the webhook: the stall's fixed
    QR id, else an amount charge's QR id, else the metadata's stall id (and
    the metadata's charge id only if that charge belongs to that stall). The
    last case covers a crash between pey's answer and storing the QR id.
  - *Why every payment is recorded.* One CoDi QR can be paid many times until
    it expires (SPEC 01, verified), the customer's bank may take the payment
    after the Caja's countdown, and "Cancelar" does not reach pey. The money
    has moved in every one of those cases, so the payment is stored,
    announced and counted for the pilón exactly like any other
    (`intake.record_payment`, same transaction). The charge only counts it
    (`payments_count`, `first_paid_at`); from the second payment on, the live
    event carries `amount_charge_repeat` and every Caja of the stall shows
    "Este código se pagó dos veces. Revísalo con tu cliente." The merchant
    sorts out the refund with the customer; Marchante cannot.
  - *Recovery.* The loop reads each amount QR created in the last 24 hours
    (`GET /transaction/codi/qr/{id}`) on every pass until a pass that began
    10 minutes after the QR expired has read it completely; then it is not
    read again (an in-memory set; a restart reads the last 24 hours once
    more). A pey rate limit ends the pass as for stalls.
  - *The Caja.* It knows a code was paid from the payment event's
    `amount_charge_id`, which is stored on the payment, so a payment that
    arrives through the replay after a reconnection also turns the code into
    "Cobrado". The repeat notice is live only (it is not stored per payment).
    The countdown is measured on the server's clock (`expires_at` minus
    `server_now`, moved to the phone's clock); the local expiry is computed
    before pey is called, so it never outlasts pey's. Without connection the
    option is disabled and the existing "Sin conexión" banner shows.
  - *Rejected:* replacing the fixed QR, or making the amount QR the default
    (the merchant would have to touch the phone for every sale, which ADR-2
    avoided); storing the QR string (a reload goes back to the Caja's main
    screen; a new code takes one tap).
- **ADR-51, "Cancelar" is local; pey has no cancel.** pey's API has no way to
  cancel or expire a CoDi QR early (SPEC 01: no cancel, refund or expiry
  events). "Cancelar" therefore only sets `amount_charges.cancelled_at` and
  takes the code off the screen; the QR stays payable at pey until its 600
  seconds pass. A payment made in that window is recorded and announced
  (ADR-50), and the count on the charge shows it was paid after the cancel.
  The cancel request is fire-and-forget on the Caja: if it fails, the screen
  still goes back, because nothing about the money depends on it.
- **ADR-52, generic drawn guides instead of bank screenshots.** "¿Dónde
  encuentro mi CLABE?" and the QR page's how-to-pay steps are inline SVG line
  drawings in the product's stroke style (`components/Drawings.tsx`): a
  generic phone, a grid of generic app squares, an account row, eighteen
  digit marks, a paper statement. Never a bank's name, logo, colors or
  screen. Why: every bank app looks different and changes often, so a
  screenshot of one is wrong for most merchants and soon wrong for all; a
  real bank's look also raises trademark questions and can read as an
  endorsement. The drawings carry a text alternative (`role="img"` with an
  `aria-label`) where they explain a step; on the landing and the cartel they
  stay decorative next to words that say the same. The printed cartel is
  unchanged. The words of each step stay the same as before, so the
  drawings add to them and never replace them.
- **ADR-53, a second stall from the owner's own screens.** "Agregar otro
  puesto" in "Tus puestos" (outline button) and in Inicio's bottom card (a
  link above "Cerrar sesión en este celular") opens `/entrar#nuevo`, which
  for a logged-in owner below the limit shows the existing "Crea tu puesto";
  then the existing bank form. The limits and their message are the
  server's, unchanged (3 stalls per owner, 1 new per 24 hours). Both entry
  points hide at 3 stalls (the count comes from `GET /api/entrar/sesion`,
  already used for "Cambiar de puesto"); within 24 hours of the last stall
  they still show and the server answers with the existing message. The new
  stall's bank form now carries "Cambiar de puesto" when the owner has more
  than one stall. Only for owner sessions: an owner link (`/dueno/…`) has no
  owner to add a stall to. No backend change.

## Q. Login code limits after real use

- **ADR-54, looser per-phone and per-address code limits, one message per
  limit, and an admin unblock.** The owner of the product was locked out of
  `/entrar` after several logins in one day, and the page said "Espera unos
  minutos" while the 24-hour limit was the one that applied. Changes, with no
  new migration:
  - *Limits.* "Mandarme el código" now allows 5 codes per phone per 15
    minutes (was 3), 20 per phone per 24 hours (was 6) and 30 per address per
    hour (was 10), read from settings: `LOGIN_CODES_PER_PHONE_15MIN`,
    `LOGIN_CODES_PER_PHONE_DAY`, `LOGIN_CODES_PER_IP_HOUR`. Why: a merchant
    who logs in on two phones, mistypes, or loses signal can easily ask for
    six codes in a day, and a market or a family often shares one connection.
    The windows, the 60-second gap between two codes for one phone, the 5
    code checks per phone per 15 minutes, the advisory locks and the global
    `SMS_DAILY_CAP` (ADR-47) are unchanged; that cap still bounds the total
    SMS cost whatever these three values are. The cost of the looser limits:
    one number can now cost up to 20 SMS a day instead of 6, and the accepted
    risk (1) of ADR-41 (someone using up an owner's codes for the day) needs
    20 requests instead of 6.
  - *Messages.* Each code-request limit has its own text, so the page says
    what is true: the gap "Acabamos de mandarte un código. Espera un minuto
    para pedir otro.", 15 minutes "Pediste varios códigos seguidos. Espera 15
    minutos e intenta otra vez.", the day "Ya pediste muchos códigos hoy.
    Intenta mañana o toca Ayuda.", the address "Muchos intentos desde esta
    conexión. Espera una hora o toca Ayuda." The limits are checked from the
    longest wait to the shortest (phone per day, address per hour, phone per
    15 minutes, then the gap), so when several apply the message names the
    one that really decides when to try again. The code-check limit, and a
    429 from Twilio itself (which does not say which of its limits applied),
    keep "Muchos intentos. Espera unos minutos e intenta otra vez."
  - *Unblock.* In `/admin`, in the stall's "Dueño" card, "Desbloquear
    códigos" (only when the stall has an owner phone) calls `POST
    /api/admin/stalls/{id}/login-codes/unblock`, behind the admin token like
    every admin endpoint: it deletes every `login_code_requests` row of that
    phone and forgets its code checks in memory (`CheckLimiter.forget`); 409
    when the stall has no owner phone. The admin sees "Listo. Ya puede pedir
    un código." Those rows were also the record of the sends counted by the
    global daily cap, so unblocking gives those sends back to the cap: the
    cap can let through up to that many extra codes in the next 24 hours.
    Nothing else of the cap's history is touched; rows of other phones stay,
    so the per-address count drops only by that phone's own requests.
