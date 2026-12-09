# DECISIONS — Stage 1 (Marchante core)

Choices made where SPEC 01 was silent or ambiguous, and every difference found
between SPEC 01 section 6 and pey's published documentation. ADR-1 to ADR-9 are
in the spec and are not repeated here.

## A. Differences between SPEC 01 §6 and docs.pey.mx

Source: docs.pey.mx pages read on 2026-12-09 (`/en/docs/api/codi-api/`,
`/en/docs/webhooks/introduction/`, `/en/docs/webhooks/codi/qr/`,
`/en/docs/types/transaction-object/`, `/en/docs/api/get-co-di-qr-transactions/`,
`/openapi.json`). The docs win; the code follows them, and the parser still
accepts the spec's alternatives because no real payload has been seen yet.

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
  broadcaster before reading the replay from the database, and skips ids it has
  already sent, so nothing is lost or duplicated in between. Replay is capped at
  500 events. Each subscriber queue is capped at 1000 events; a stuck page
  catches up by replay after reconnecting.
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
  shape as `favicon.svg`.
- **B32. QR rendering:** `qrcode.react` `QRCodeSVG`, level M, 300 px, with a
  minimum of 280 px CSS width. It prints at 110 mm.

**Infrastructure**

- **B33. Local ports:** Postgres `5544`, API `8080`, Vite `5174`. The defaults
  5432, 5433, 8000 and 5173 were already in use on this machine. The tests use a
  separate `marchante_test` database, created by
  `scripts/init-test-db.sql`.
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

- The real webhook body, headers and bank-code format: `INVESTIGATION_pey_payloads.md`
  will document them.
- Whether the `codiQrId` in the webhook equals the `id` returned by
  `POST /codi/qr`. The docs suggest it (both are Banxico's IDC). If they differ,
  the `metadata.externalMetadata.stall_id` fallback still matches the stall.
- pey's retry policy and timeout.
- Spoken output on real phones (voice availability, iOS behavior). Chrome was not
  available for automated UI checks in this session. The UI was verified by build,
  type-check and API/SSE end-to-end runs only.
