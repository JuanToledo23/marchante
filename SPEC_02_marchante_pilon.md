# SPEC 02 — Marchante pilón: returning-customer count, owner rule, payment recovery

You are building stage 2 of **Marchante**. Stage 1 (SPEC_01_marchante_core.md)
is built, committed on `main` and deployed. Read this whole document, then
`SPEC_01_marchante_core.md`, `DECISIONS.md`, `README.md` and the existing code
before writing anything. This spec is written so you can finish without asking
questions. Where something is ambiguous, choose the simplest option consistent
with both specs and record it in `DECISIONS.md`. Do not stop to ask.

Conversation language with the owner (Juan) is Spanish. Code, comments, commit
messages and `DECISIONS.md` are in English. All user-facing UI text and spoken
text is Spanish (es-MX). Runbooks and `README.md` are in Spanish.

Everything in SPEC 01 still holds unless this document changes it explicitly.
In particular: the payer CLABE is never stored or logged; no route, button or
flag in the deployed app fabricates a payment; real CoDi charges through the
pey API only; the product name never contains "pey" or "CoDi".

---

## 1. Context

Stage 1 delivers: one fixed open-amount QR per stall, a signed webhook that
creates a payment, and a Caja page that says the payment out loud. Other
hackathon entries do the same. What makes Marchante different starts here.

**Pilón** is the small extra a market vendor gives a regular customer.
Marchante recognizes the bank account that pays (by fingerprint, never by
CLABE), counts its purchases at that stall, and tells the vendor out loud when
that customer has earned a pilón. The customer does nothing: no sign-up, no
phone number, no app. The vendor touches nothing per sale. The pilón itself is
a physical thing the vendor hands over; Marchante does not know or care what it
is.

Juan's goal is a product that feels finished and could go to market with real
merchants he onboards in person. Quality bar: a market vendor of any age and
any level of schooling uses it without help after one visit.

## 2. Definition of Success

1. Every new payment updates one per-payer, per-stall record atomically in the
   same database transaction that inserts the payment. Two simultaneous
   payments from the same payer never lose a count and never produce two
   rewards for one threshold.
2. With the default rule (pilón every 5 purchases), the 5th counted payment
   from one payer at one stall is marked as a reward and announced with
   "Le toca su pilón."; the 6th starts again at 1.
3. The owner changes the rule on a private page without typing anything.
   Changes apply to future payments only and never rewrite past payments.
4. The Caja speaks progress ("Lleva tres de cinco.") when that setting is on,
   always speaks a reward when the pilón is on, and shows both on screen.
5. A payment whose webhook never arrived is recovered from pey within one
   reconciliation interval, inserted exactly once, counted, and delivered to
   Caja pages under the age rule. A payment present both in a webhook and in a
   reconciliation pass creates one row and one announcement.
6. No CLABE and no fragment that equals a payer CLABE exists in any table,
   including `payments.tracking_key`. Automated tests assert this, with a
   fixture whose tracking key embeds the CLABE.
7. Every screen passes the usability rules in section 6 at 360 px.
8. Full backend, frontend and e2e suites pass. No test removed or weakened.
9. `RUNBOOK_pilon_real_test.md` lets Juan verify the pilón with real MXN 0.01
   payments without further guidance.

## 3. Who this is for

Same ICP as SPEC 01 section 3, plus a second person:

- **The owner** of the stall. May be the same person who charges, or not. Sets
  the pilón rule once, during the installation visit, and rarely again. Opens
  a link received by WhatsApp. Does not type, does not log in, may read little.
- **Not** the customer: the customer still never opens Marchante.
- **Not** a business wanting discounts, points, tiers, coupons or a customer
  list. See section 11.

## 4. What is now verified about the pey API

From three real payments on 2026-12-10 (`INVESTIGATION_pey_payloads.md`, not
versioned). These replace the "unknown" items of SPEC 01 section 6.

Webhook body `codi.qr.payment_received` (values illustrative):

```json
{
  "type": "codi.qr.payment_received",
  "amount": 0.01,
  "numRef": "1",
  "concept": "Jefe",
  "apiKeyId": "<id>",
  "codiQrId": "<qr id>",
  "datePaid": 1796939299,
  "metadata": {
    "clabe": "<payer CLABE>",
    "bankCode": 40072,
    "accountType": 40,
    "description": "Jefe",
    "trackingKey": "<tracking key>",
    "externalMetadata": { "stall_id": "<public_id>" }
  },
  "bankAccountId": null,
  "transactionId": "<transaction id>"
}
```

- `amount` is a JSON float in pesos; `datePaid` is Unix seconds; `bankCode` is
  a 5-digit integer; `numRef` is a string; creation metadata is nested under
  `metadata.externalMetadata`. The payer's name is never sent.
- `GET /transaction/{id}` returns `id, status, amount, amountBreakdown,
  currency, paymentMethod, payableType, payableId, description, dateCreated,
  datePaid, metadata` (same `metadata` shape as the webhook).
- `GET /transaction/codi/qr/{qrId}` returns `{"items": [...], "nextToken":
  null}`. Each item has the same fields as a transaction except `payableType`
  and `payableId`. A QR paid three times listed three items.

Still unknown; do not assume:
- pey's webhook retry policy.
- The pagination parameter for `nextToken`, the page size and the item order.
- API rate limits.

**Read https://docs.pey.mx before writing the reconciliation client.** Where
the docs answer one of the unknowns, follow the docs and record it in
`DECISIONS.md`. Where they do not, follow section 5.6.

## 5. System behavior

### 5.1 Data model changes

One Alembic revision (two if clearer). Additive only: new columns with server
defaults, new tables, new indexes. No drops, no renames, no type changes of
existing columns. Provide a working downgrade. Test the upgrade against a
database that already holds stage 1 rows.

`stalls`, new columns:
- `owner_token`: 128-bit random, URL-safe, unique, not null. The migration
  generates one for every existing stall.
- `pilon_enabled` boolean not null default true.
- `pilon_every` integer not null default 5, check 2 to 20.
- `pilon_say_progress` boolean not null default true.
- `pilon_min_centavos` integer null (null means no minimum), check > 0.

`payer_stall_stats`, new table, one row per payer per stall:
- `stall_id` fk, `payer_fingerprint`; primary key on both.
- `payments_total` integer: every payment, counted or not.
- `count_since_reward` integer: counted purchases toward the next pilón.
- `rewards_total` integer.
- `first_paid_at`, `last_paid_at` timestamptz.

The migration backfills `payments_total`, `first_paid_at` and `last_paid_at`
from existing payments and sets `count_since_reward` and `rewards_total` to 0:
the pilón count starts when stage 2 is deployed. `payments_total` exists so
stage 3 can show new versus returning customers without another migration.

`payments`, new columns (a snapshot taken when the payment is inserted, never
recomputed):
- `pilon_position` integer null: this payment's place in the cycle (1..N).
  Null when the payment was not counted.
- `pilon_every` integer null: the stall's N at that moment.
- `pilon_reward` boolean not null default false.
- `source` text not null default `'webhook'`, one of `webhook`,
  `reconciliation`.
- `webhook_event_id` becomes nullable if it is not already (reconciled
  payments have none).

### 5.2 Counting rule

Runs inside the same transaction that inserts the payment, for every source.
If the payment insert fails or is a duplicate, nothing in
`payer_stall_stats` changes.

1. Upsert the stats row with one atomic statement that takes the row lock
   (`INSERT ... ON CONFLICT ... DO UPDATE ... RETURNING`), incrementing
   `payments_total` and updating `last_paid_at`.
2. The payment is **counted** when `pilon_enabled` is true and
   (`pilon_min_centavos` is null or `amount_centavos >= pilon_min_centavos`).
3. If counted: `count_since_reward += 1`; `pilon_position` = the new value;
   `pilon_every` = the stall's current N. If the new value is **greater than
   or equal to** N: `pilon_reward = true`, `count_since_reward = 0`,
   `rewards_total += 1`. Using "greater than or equal" keeps the rule correct
   when the owner lowers N.
4. If not counted: the three `pilon_*` snapshot fields stay null/false.

Concurrency must be safe by the database lock and constraints, not by
in-memory state. Test: twenty concurrent payments from one payer with N = 5
produce exactly four rewards and positions 1..5 four times.

### 5.3 Announcement

`amount` and `bank` are built as in stage 1. A second sentence is added:

| Situation | Spoken text |
|---|---|
| Reward | "Recibiste {amount}, de {bank}. Le toca su pilón." |
| Counted, not a reward, `pilon_say_progress` on | "Recibiste {amount}, de {bank}. Lleva {k} de {N}." |
| Counted, progress off; or not counted | "Recibiste {amount}, de {bank}." |

The ", de {bank}" part is omitted when the bank is unknown, as in stage 1.

`{k}` and `{N}` are spoken as feminine Spanish words (they count "compras"):
una, dos, tres, cuatro, cinco, seis, siete, ocho, nueve, diez, once, doce,
trece, catorce, quince, dieciséis, diecisiete, dieciocho, diecinueve, veinte.
Example: "Lleva una de cinco.", "Lleva cuatro de cinco." Implement
`countToSpanishFeminine(n)` for 1 to 20 with a full test table.

A reward uses a different, longer chime than a normal payment (three rising
notes, Web Audio, no audio asset) so it is recognizable in a noisy market
without understanding the words.

Queue rules from stage 1 are unchanged: FIFO, one at a time, never merged,
never dropped, a payment id announced at most once per page load.
**Repetir último** repeats the full text, including the pilón sentence.

The payment event and the payments list gain these fields: `pilon_position`,
`pilon_every`, `pilon_reward` (from the snapshot) and `say_progress` (the
stall's current setting when the event is sent). No fingerprint and no
per-customer identifier ever leaves the server.

### 5.4 Age rule change

Reconciled payments are inserted long after they were paid, so
`received_at` no longer measures how old a payment is. From now on:

`age = server_now - coalesce(paid_at, received_at)`

Age of 120 seconds or less: spoken. Older: listed silently with "Llegó sin
conexión". Keep one named constant. Add `paid_at` to the event if it is not
already there, and update the stage 1 tests for this rule without weakening
what they check.

### 5.5 Caja page changes

No totals and no sales counts on this screen (still stage 3). Changes:

- **Last payment card**: under the amount, when the payment was counted, a row
  of N markers with `k` filled, and the text "{k} de {N}". For N above 10 show
  only the text.
- **Reward**: a full-width, high-contrast banner "¡Le toca su pilón!" on the
  last payment card. It stays until the next payment arrives. The vendor
  never has to dismiss anything.
- **Today's list**: each counted row shows "{k}/{N}"; reward rows show a clear
  pilón mark (text plus icon, not color alone).
- **Late reward**: a payment listed under "Llegó sin conexión" that was a
  reward also shows "Le tocaba pilón", so the vendor can make it right if the
  customer is still there.
- Status changes and the reward banner are announced with `aria-live`.

### 5.6 Owner page — `/dueno/{owner_token}`

Private. Unknown token shows "Puesto no encontrado". This page is the owner's
door; stage 3 will add the sales panel to it, so build it as a page with one
section, "Pilón", and room for more.

Content, top to bottom:
1. Stall name.
2. Toggle **Dar pilón** (on by default).
3. Stepper **Cada cuántas compras**: big minus and plus buttons around a large
   number, 2 to 20. Disabled when the pilón is off.
4. Toggle **Decir cuántas lleva** (on by default).
5. Toggle **Compra mínima para que cuente** (off by default). When on, a
   stepper in pesos: 10 to 1,000 in steps of 10, starting at 50.
6. A sentence that always reflects the current settings in plain words, for
   example: "Cada 5 compras de 50 pesos o más, tu cliente gana su pilón."
7. Button **Escuchar ejemplo**: speaks exactly what the Caja would say for a
   sample 187-peso payment at position N-1 and then for a reward, using the
   current settings. It is clearly a sample and creates nothing on the server.

Behavior:
- No text input anywhere on this page. No save button: each change is saved
  immediately and confirmed with a visible "Guardado". On failure the control
  returns to its previous value and a plain Spanish message offers
  "Reintentar".
- `GET /api/owner/{owner_token}` returns the stall name and settings.
  `PUT /api/owner/{owner_token}/pilon` validates on the server (ranges above)
  and returns the saved settings. Invalid values get HTTP 422 and change
  nothing.
- Changes apply to payments inserted after the change. Existing
  `count_since_reward` values are kept.
- The owner token is masked in access logs exactly like the Caja token.

`/admin` and `POST /api/admin/stalls` now also return and show a third link
per stall: **Dueño (privado)**.

### 5.7 Payment recovery (reconciliation)

Purpose: a payment whose webhook was lost (restart, deploy, network) must not
be lost and must not break a customer's pilón count.

- A background task in the single app process, started on application startup
  and stopped cleanly on shutdown. It runs once shortly after startup and then
  every `RECONCILE_INTERVAL_SECONDS` (default 300; 0 disables it). Add the
  variable to `.env.example` and `fly.toml` `[env]`.
- Each pass, for each stall, sequentially: `GET /transaction/codi/qr/{pey_qr_id}`
  with a timeout. For every item with status `PAID` whose `id` is not already
  a `payments.pey_transaction_id`, normalize it with the **same** parsing code
  the webhook uses and insert it through the **same** insert path: fingerprint
  in memory, CLABE never stored, counting rule, unique constraint on
  `pey_transaction_id`, commit, then publish to live listeners. `source` is
  `reconciliation`.
- An item missing amount or CLABE is skipped and logged without payer data.
- A webhook and a reconciliation pass racing on the same transaction produce
  one payment and one published event; rely on the unique constraint.
- Pagination: if the docs give the parameter for `nextToken`, follow every
  page. If they do not, process the first page only, log a warning (no payer
  data) whenever `nextToken` is not null, and record the limitation in
  `DECISIONS.md` and in `README.md` under known limits.
- Failures (timeout, 4xx, 5xx, bad JSON) are logged and never crash the app
  or stop later passes. After a failed pass, back off before the next attempt
  to that stall. Respect any rate limit the docs state.
- Logs say how many payments a pass recovered per stall, nothing about payers.

This amends SPEC 01 ADR-3. The signed webhook stays the primary path;
reconciliation is the safety net, and its trust anchor is an authenticated
TLS call to pey with our API key (ADR-10).

### 5.8 Tracking key privacy audit

In the investigation report the tracking key appears partly redacted
("3843CODI[redacted]"). Find out why by reading the redaction code and the
investigation script, and answer in `DECISIONS.md`: does a real tracking key
contain the payer's CLABE, or did a pattern-based redaction in the script cut
a long digit run?

Regardless of the answer, make the system safe:
- Before storing `payments.tracking_key`, remove any occurrence of the payer's
  CLABE digits from it (replace with `[redacted]`). Apply the same rule in the
  reconciliation path.
- Extend the "no CLABE anywhere" tests with a fixture whose tracking key
  contains the CLABE.
- Write `scripts/audit_tracking_keys.py`, run by Juan on the Fly machine. For
  each payment it slides an 18-digit window over the stored tracking key,
  computes the fingerprint of each window with the pepper, and compares it to
  the row's `payer_fingerprint`. It prints only counts ("checked N, containing
  the payer CLABE: M"), never a key or a digit. With `--fix` it replaces the
  matching window with `[redacted]` and reports how many rows it changed.
  Copy it into the Docker image next to the investigation script.

### 5.9 Stage 1 leftovers

- First deployment created two machines. `make deploy` becomes
  `fly deploy --ha=false`, and `DEPLOY.md` says why.
- `DEPLOY.md` additions learned on the real deploy: `fly launch` rewrites
  `fly.toml` and strips its comments, so run `git checkout fly.toml`
  afterwards; `fly mpg create` and `fly mpg attach` print a connection string
  with a password, never share that output; generate secrets with
  `openssl rand -hex 24 | pbcopy` so they never appear on screen; run `clear`
  before copying terminal output.
- Update the bank code and payload notes in docs that still call them unknown.

## 6. Usability rules (acceptance criteria for every screen)

Design every screen for a 360 px wide viewport first.

- No passwords and no accounts for merchants: a private link is the key.
- No typing on any merchant-facing screen (Caja, owner page).
- One purpose per screen, one primary action.
- Few words, short sentences, market vocabulary: puesto, pilón, compra,
  cliente. No technical terms, no English, no abbreviations.
- Numbers large. Body text at least 18 px; the last payment amount at least
  48 px; steppers' numbers at least 40 px.
- Tap targets at least 56 px on the owner page, at least 48 px elsewhere.
- Never rely on color alone: pair it with text or an icon.
- WCAG AA contrast, legible in bright light.
- Every state has a screen: loading, saved, error with "Reintentar", not found.
- No horizontal scroll. Correct Spanish accents. `html lang="es-MX"`.

## 7. Engineering rules

### 7.1 Tests

Backend (pytest, docker-compose Postgres; pey always mocked over HTTP):
- counting: positions 1..N, reward on N, restart at 1; per stall and per payer
  isolation; minimum amount on and off; pilón off; N lowered mid-cycle; N
  raised mid-cycle; snapshot not rewritten after a rule change;
- twenty concurrent payments from one payer (section 5.2);
- duplicate webhook and duplicate transaction id leave stats unchanged;
- migration upgrade on a database holding stage 1 rows, and downgrade;
- owner API: read, valid update, each invalid value rejected, unknown token,
  token masked in logs;
- reconciliation: recovers a missed payment once; skips known ones; race with
  a webhook gives one payment and one event; malformed item skipped; pey
  errors do not crash and later passes still run; interval 0 disables it;
  pagination behavior as implemented;
- age rule with `paid_at`; a reconciled payment paid long ago is not spoken;
- CLABE never in any table or log, including the tracking key fixture;
- `audit_tracking_keys.py` counts and `--fix`.

Frontend (vitest): `countToSpanishFeminine` table; the three announcement
texts with and without bank; reward chime selection; queue order and
at-most-once still hold; age rule with `paid_at`; owner settings state
(optimistic change, rollback on failure).

E2E (Playwright, Chromium, local pey stub, as in stage 1): owner page loads
from the admin link; stepper and toggles save and survive reload; no text
input exists on the owner page; five signed webhooks from one payer produce
the spoken sequence ending in the reward text; a second payer is counted
separately; the reward banner appears and is replaced by the next payment; a
late reward shows "Le tocaba pilón"; "Escuchar ejemplo" speaks the expected
strings; reconciliation recovers a payment the stub lists but never
webhooked.

For every screen and state, save screenshots at 360x740 and 1280x800 to the
gitignored artifacts folder, open and look at each one yourself, and fix what
you see until section 6 holds.

While developing, run unit tests plus only the test files you touched. Run
the full backend, frontend and e2e suites, type check and build once at the
end. Never delete, skip or weaken a test to make it pass or to save time.

### 7.2 Quality pass

Before presenting, review all stage 2 code as a strict reviewer who did not
write it, and fix what you find: bugs, races, unclear names, dead code,
missing states, messages a merchant would not understand. You may improve
stage 1 code where it makes stage 2 more robust; each such change gets a
test and a line in `DECISIONS.md`. No new features beyond this spec.

### 7.3 Deployment and secrets

Do not run any `fly` command that creates, changes or deploys resources. Juan
deploys with `make deploy`. Never print secret values. Never ask Juan to
paste a secret. `.env` is never committed.

### 7.4 Documents

- `RUNBOOK_pilon_real_test.md` (Spanish, numbered steps): deploy; open the
  **Dueño** link from `/admin`; set the pilón to every 2 purchases and leave
  the minimum off; open the Caja and tap **Activar sonido**; pay MXN 0.01
  twice from the same bank app; expect "Lleva una de dos." then "Le toca su
  pilón."; pay from a second bank if available and confirm it counts
  separately; run the tracking key audit; set the pilón back to 5. Include a
  table of what to check in `fly logs` if something is not heard.
- `README.md`: add the pilón and payment recovery, state only what is true and
  verifiable today, and list the known limits: a customer paying from a
  different account counts as a different customer; the count starts when
  stage 2 is deployed; the fingerprint is pseudonymous personal data.
- `DECISIONS.md`: every choice this spec did not specify, every difference
  found against pey's docs, the tracking key answer, and ADR-10 to ADR-13.

### 7.5 Git

- Work directly on `main`. Do not create branches.
- **Do not commit until Juan has reviewed and approved.** When all work and
  the full test run are done, stop and present in Spanish: what was built,
  grouped by feature; the results of the three suites; the paths of the final
  screenshots; what you could not verify and what Juan must test on a real
  phone; the new `DECISIONS.md` entries; and the proposed commits with the
  exact `git add <explicit paths>` for each.
- Commits follow the order a reader would follow to understand the product:
  spec first, then data model, counting, announcement, Caja, owner page,
  recovery, privacy audit, deploy and docs. One feature or one fix per
  commit, with its tests in the same commit. Imperative subject of 72
  characters or fewer and a body of two to five lines saying what and why.
- Never `git add -A` or `git add .`. Always explicit paths.
- Never push and never open a pull request. Juan does both.
- Never commit `.env`, `INVESTIGATION_*`, `HANDOFF_*` or test artifacts.
- No AI attribution anywhere: no "Co-Authored-By", no "Generated with", no
  session links, in commits, docs or code.

## 8. What must not exist

- Any customer list, customer profile or per-customer screen.
- Any payer identifier (fingerprint included) in an API response, page, log
  line or document.
- Any way to give, reset or edit a customer's count by hand.
- Any discount, points, coupon or price calculation.
- Any route, button or flag in the deployed app that fabricates a payment or
  a reward. "Escuchar ejemplo" only speaks text in the browser.

## 9. Deferred (with the signal that brings each back)

| Item | Why deferred | Signal to reconsider |
|---|---|---|
| Owner panel: today's total, payment count, new and returning customers | Stage 3; `payer_stall_stats` already supports it | Stage 2 verified with real payments |
| Discount as the reward | With an open-amount QR the payer types the amount before Marchante knows who is paying, so a discount cannot be applied or verified at charge time | Exact-amount charges exist |
| Reward described in words on the owner page | Requires typing; the vendor already knows what the pilón is | Merchants ask for it |
| Telling the customer their progress outside the stall | Needs a customer-facing channel; the product promise is that the customer only pays | A merchant or pey asks for it |
| Expiring counts after a period without purchases | No evidence merchants want it | A merchant asks for it |
| Merging two accounts of the same customer | Would need customer identity | Customer accounts exist |
| Poster, public page, privacy notice | Stage 4 | Stage 3 done |

## 10. Discarded

- **Saying the payer's name.** pey does not send it, and announcing a name to
  a queue would be invasive.
- **Announcing a future discount ("next purchase 50% off").** Customers forget
  and others would claim it without having earned it; the vendor could not
  verify the claim before charging.
- **Letting the employee change the rule from the Caja.** The rule belongs to
  the owner; the Caja link is for charging.

## 11. Decisions recorded

- **ADR-10, reconciliation as a safety net.** `GET /transaction/codi/qr/{id}`
  is now known to list every payment of a QR, so lost webhooks can be
  recovered. The webhook remains the primary, low-latency path.
- **ADR-11, per-payer row with an atomic upsert.** A row lock makes counting
  correct under concurrency without scanning payments, and gives stage 3 its
  new/returning numbers for free.
- **ADR-12, snapshot on the payment.** Position, N and reward are stored when
  the payment is inserted, so replays, repeats and later rule changes never
  change what was announced.
- **ADR-13, a private owner link instead of accounts.** Merchants are
  onboarded in person and open links from WhatsApp; a login would be the
  hardest step of the whole product. Cost: whoever has the link can change
  the rule, so it is shown only in `/admin` and masked in logs.

## 12. Final checklist before you stop

- [ ] Every Definition of Success item is met.
- [ ] Full backend, frontend and e2e suites pass; type check and build pass;
      no test was removed or weakened.
- [ ] No CLABE in any table, log, fixture presented as real data, or doc.
- [ ] No payer identifier leaves the server.
- [ ] No text input on Caja or owner pages; section 6 holds on every
      screenshot you reviewed.
- [ ] No secret in the repository; `.env.example` is complete.
- [ ] `DECISIONS.md`, `README.md`, `DEPLOY.md` and the new runbook are
      updated.
- [ ] Nothing committed, nothing pushed, no branch created. Summary and
      proposed commits presented to Juan.
