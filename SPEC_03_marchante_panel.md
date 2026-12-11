# SPEC 03 — Marchante panel: the owner's numbers, spoken summary, WhatsApp report

You are building stage 3 of **Marchante**. Stages 1 and 2 are built, committed
on `main` and deployed. Read this whole document, then
`SPEC_01_marchante_core.md`, `SPEC_02_marchante_pilon.md`, `DECISIONS.md`,
`README.md` and the existing code before writing anything. This spec is written
so you can finish without asking questions. Where something is ambiguous,
choose the simplest option consistent with the three specs and record it in
`DECISIONS.md`. Do not stop to ask.

Conversation language with the owner (Juan) is Spanish. Code, comments, commit
messages and `DECISIONS.md` are in English. All user-facing UI text, spoken
text and shared text is Spanish (es-MX). `README.md` is in Spanish.

Everything in SPEC 01 and SPEC 02 still holds unless this document changes it
explicitly. In particular: the payer CLABE is never stored or logged; no payer
identifier (fingerprint included) ever leaves the server; nothing in the
deployed app fabricates a payment; merchants never type and never log in.

---

## 1. Context

The stall owner today knows how much came in by transfer only by opening the
bank app and adding it up, and has no idea how many customers come back.
Marchante already stores every payment and, since stage 2, one row per payer
per stall. Stage 3 turns that into a screen the owner understands in five
seconds on a phone, can listen to, and can send by WhatsApp.

The reader is a market vendor of any age and any level of schooling. The test
for every element on this screen: does the owner understand it without anyone
explaining it? If not, it does not ship.

## 2. Definition of Success

1. The owner link opens on **Ventas** and shows, for the chosen period, the
   amount received, the number of payments, customers (new and returning) and
   pilones given. Every number equals what a direct SQL query over `payments`
   returns for that stall and period; tests assert this.
2. Four periods exist and are one tap away: **Hoy**, **Semana**, **Mes**,
   **Año**, each on the `America/Mexico_City` calendar. Payments at 23:59:59
   and 00:00:00 local time fall in the right day, week, month and year.
3. **Escuchar resumen** speaks the chosen period's summary in natural Spanish.
4. **Compartir** opens the phone's share sheet (WhatsApp included) with a
   plain-text report of the chosen period. The text contains no link, no token
   and no payer data.
5. The screen updates by itself while it is open.
6. The summary endpoint answers in under 300 ms for a stall with 50,000
   payments in the automated test.
7. Every screen passes the usability rules of SPEC 02 section 6 at 360 px.
8. Full backend, frontend and e2e suites pass. No test removed or weakened.

## 3. Who this is for

The owner defined in SPEC 02 section 3. Not an accountant, not an analyst:
no filters, no date pickers, no exports to spreadsheets, no charts that need a
legend.

## 4. System behavior

### 4.1 Owner page structure

`/dueno/{owner_token}` now has two sections, switched by two large buttons
fixed at the bottom of the screen: **Ventas** (default) and **Pilón**. The
Pilón section is the stage 2 settings page, unchanged in behavior. The chosen
section and period are kept in the URL hash so a reload stays in place.

### 4.2 Periods

Calendar periods in `America/Mexico_City`:

| Button | Period | Label shown |
|---|---|---|
| Hoy | today, 00:00 to now | "Hoy, jueves 10 de diciembre" |
| Semana | Monday 00:00 of this week to now | "Esta semana" |
| Mes | day 1, 00:00 of this month to now | "Diciembre" |
| Año | January 1, 00:00 of this year to now | "2026" |

A payment belongs to the moment given by the same reference timestamp the age
rule uses (received time for webhook payments, paid time for recovered ones).
If aggregating needs it, store that timestamp in an indexed column with an
additive migration and a backfill; no drops, no renames, working downgrade,
tested against a database holding stage 2 rows.

### 4.3 What Ventas shows, top to bottom

1. **Period buttons**: Hoy, Semana, Mes, Año. The selected one is obvious
   without relying on color alone.
2. **Amount received**, the largest thing on the screen, with the label
   "Recibiste". Format `es-MX` with the peso sign; show centavos only when the
   amount is not a whole number of pesos.
3. **Payments**: "18 pagos" (singular "1 pago").
4. **One comparison sentence**, in words, against the previous period at the
   same point in time (yesterday up to this same hour; last week up to this
   same weekday and hour; last month up to this same day and hour, clamped to
   that month's length; last year up to this same date and hour):
   - "Llevas $300 más que ayer a esta hora."
   - "Llevas $300 menos que la semana pasada a estas alturas."
   - "Vas igual que el mes pasado a estas alturas."
   - If the previous period has no payments at all, show nothing.
5. **Customers**: three figures with plain labels:
   - "Clientes": distinct payers in the period.
   - "Regresaron": payers in the period whose first payment at this stall was
     before the period started, or who paid on two or more different local
     days within the period.
   - "Nuevos": the rest.
   Under them, one fixed line of small text: "Contamos una cuenta de banco
   como un cliente."
6. **Pilones**: "Diste 2 pilones" (rewards in the period). Hidden when the
   pilón is off and the period has none.
7. **Breakdown**, a list of rows, each with a label, a horizontal bar and the
   amount written as a number (the bar is never the only way to read it):
   - Hoy: one row per hour that has payments ("1 pm", "2 pm").
   - Semana: seven rows, lunes to domingo; future days shown empty.
   - Mes: one row per week of the month ("1 al 7", "8 al 14", ...).
   - Año: twelve rows, enero to diciembre; future months shown empty.
8. **Best moment**, shown only when the period has at least 10 payments:
   - Hoy and Semana: "Tu mejor hora: de 1 a 2 de la tarde."
   - Semana, Mes and Año: "Tu mejor día: sábado."
   Best means highest amount received; ties resolve to the earliest.
9. **Escuchar resumen** and **Compartir**, two large buttons.
10. One fixed line: "Solo aparece lo cobrado con tu código de Marchante. El
    efectivo no se cuenta aquí."

Empty period: instead of zeros everywhere, one message, "Todavía no hay pagos
hoy" (or "esta semana", "este mes", "este año"), with the fixed line of
point 10. Loading and error states follow SPEC 02 section 6, with
"Reintentar".

No customer list, no per-customer row, no payment-by-payment list on this
page (the Caja already has today's list).

### 4.4 Spoken summary

**Escuchar resumen** speaks the selected period using the same speech code as
the Caja, unlocking audio from the tap itself. Text, built from parts and
omitting any part that does not apply:

- "Hoy recibiste dos mil trescientos cincuenta pesos en dieciocho pagos."
- "Llevas trescientos pesos más que ayer a esta hora."
- "Tuviste doce clientes. Cinco regresaron."
- "Diste dos pilones."
- "Tu mejor hora fue de una a dos de la tarde."

For other periods the opening changes: "Esta semana recibiste...", "Este mes
recibiste...", "Este año recibiste...". Empty period: "Todavía no hay pagos
hoy." Amounts use `amountToSpanish`. Counts need a masculine/feminine-aware
number-to-words function for at least 0 to 99,999 ("un pago", "veintiún
pagos", "una hora"); implement it with a full test table or extend the
existing ones. Tapping the button again while speaking stops the speech.

### 4.5 WhatsApp report

**Compartir** calls `navigator.share({ text })` when available; otherwise it
opens `https://wa.me/?text=<encoded text>`. The report is plain text with
line breaks, no markdown, no emoji required, readable by someone who never
saw Marchante:

```
Puesto Jefe
Hoy, jueves 10 de diciembre

Recibiste $2,350 en 18 pagos
$300 más que ayer a esta hora

Clientes: 12
Regresaron: 5
Nuevos: 7
Pilones: 2
Mejor hora: de 1 a 2 de la tarde

Solo lo cobrado con el código de Marchante.
```

Lines that do not apply are omitted, as on screen. The text never contains a
URL, the owner token, a bank name per customer, or anything that identifies a
payer. Sharing a link was considered and rejected: the owner link is a key,
and whoever received it could change the pilón rule (ADR-14).

### 4.6 API

`GET /api/owner/{owner_token}/summary?period=today|week|month|year` returns
one JSON document with everything section 4.3 needs: period label parts,
totals in centavos, counts, the comparison amount and direction, the
breakdown rows, the best hour and best day when they apply, and `server_now`.
All text is composed in the frontend; the API returns numbers and keys.

- Unknown token: 404. Invalid period: 422.
- Aggregate in SQL, in one or a few queries, using indexes; never load all
  payments into Python. Add indexes with an additive migration if needed.
- The owner token is masked in access logs as in stage 2.
- The response contains no fingerprint and nothing derived from one payer.

### 4.7 Live update

While the Ventas section is visible, refetch the summary every 30 seconds and
whenever the page becomes visible again. Numbers change in place without a
loading flash and without moving the layout. A failed refresh keeps the last
numbers and shows a small "Sin conexión" note until the next success.

## 5. Engineering rules

### 5.1 Tests

Backend (pytest, docker-compose Postgres):
- every figure against an independent SQL query, for the four periods;
- timezone edges: 23:59:59 and 00:00:00 local on a day boundary, a Sunday to
  Monday boundary, a month boundary and December 31 to January 1;
- comparison: more, less, equal, previous period empty, and the month clamp
  (March 31 compared with February);
- customers: new only, returning from before the period, returning within the
  period on two different days, one payer paying twice on the same day (one
  customer, new);
- pilones count; pilón off;
- best hour and best day: hidden under 10 payments, ties;
- recovered payments counted at their paid time, webhook payments at their
  received time;
- stalls are isolated from each other;
- unknown token, invalid period, token masked in logs, no fingerprint in any
  response;
- performance: 50,000 seeded payments for one stall, summary under 300 ms;
- migration upgrade on a database holding stage 2 rows, and downgrade, if a
  migration is added.

Frontend (vitest): money formatting with and without centavos; every
sentence variant of the comparison; the spoken summary for each period and
for the empty case; number-to-words table; the shared text with and without
optional lines, and a test that it contains no URL; share fallback when
`navigator.share` is missing; refresh keeps old numbers on failure.

E2E (Playwright, Chromium, local pey stub): the owner link opens on Ventas;
signed webhooks from two payers change the numbers within one refresh; each
period button shows its breakdown; Escuchar resumen speaks the expected
strings (stubbed speech); Compartir passes the expected text to a stubbed
`navigator.share`; switching to Pilón and back keeps the period; no text
input exists anywhere on the owner page; the empty state.

For every screen, period and state, save screenshots at 360x740 and 1280x800
to the gitignored artifacts folder, open and look at each one yourself, and
fix what you see until the usability rules hold. Seed realistic data for the
screenshots (a busy day, a full week, a sparse month, a new stall).

While developing, run unit tests plus only the test files you touched. Run
the full backend, frontend and e2e suites, type check and build once at the
end. Never delete, skip or weaken a test to make it pass or to save time.

### 5.2 Quality pass

Before presenting, have the stage 3 code reviewed by a reviewer who did not
write it, as you did in stage 2, and fix what it finds, each fix with a test.
Look hard at: off-by-one errors on period boundaries, the comparison at the
very start of a period, division or bar widths when every amount is zero,
long stall names, very large amounts on a 360 px screen, and what the owner
sees at 12:01 am.

### 5.3 Deployment, secrets, documents

Do not run any `fly` command that creates, changes or deploys resources.
Never print secret values. Never ask Juan to paste a secret.

Do not write a new runbook. In your final summary to Juan, include a short
section "Cómo probarlo" with numbered steps in Spanish.

Update `README.md` (what the owner sees, stated only as what is true and
verifiable today; known limit: cash and payments made outside Marchante's QR
do not appear) and `DECISIONS.md` (every choice this spec did not specify,
and ADR-14 to ADR-16).

### 5.4 Git

- Work directly on `main`. Do not create branches.
- **Do not commit until Juan has reviewed and approved.** When all work and
  the full test run are done, stop and present in Spanish: what was built,
  grouped by feature; the results of the three suites; the paths of the final
  screenshots; what the independent review found and what you fixed; what you
  could not verify and what Juan must test on a real phone; "Cómo probarlo";
  the new `DECISIONS.md` entries; and the proposed commits with the exact
  `git add <explicit paths>` for each.
- Commits follow the order a reader would follow: spec first, then the
  summary query and API, the Ventas screen, the spoken summary, the WhatsApp
  report, docs. One feature or one fix per commit, with its tests in the same
  commit. Imperative subject of 72 characters or fewer and a body of two to
  five lines saying what and why.
- Never `git add -A` or `git add .`. Always explicit paths.
- Never push and never open a pull request. Juan does both.
- Never commit `.env`, `INVESTIGATION_*`, `HANDOFF_*` or test artifacts.
- No AI attribution anywhere: no "Co-Authored-By", no "Generated with", no
  session links, in commits, docs or code.

## 6. What must not exist

- Any customer list, ranking or per-customer figure.
- Any payer identifier in a response, page, shared text, log or document.
- Any link or token inside the shared report.
- Any text input, date picker or filter on the owner page.
- Any chart that needs a legend or cannot be read without color.
- Any figure presented as total sales of the business: the page always says
  it shows only what was charged through Marchante.

## 7. Deferred (with the signal that brings each back)

| Item | Why deferred | Signal to reconsider |
|---|---|---|
| Scheduled daily report sent automatically | Needs a messaging provider and the owner's phone number | Owners ask for it after using Compartir |
| Picking any date range | A date picker is hard for this user | Owners ask to see a past day |
| Recording cash sales | Requires the vendor to type per sale | A merchant asks and accepts the effort |
| Export to a spreadsheet or to the accountant | Not this user | An accountant or merchant asks |
| Several stalls under one owner view | One stall per owner today | An owner has two stalls |
| Poster, public page, privacy notice | Stage 4 | Stage 3 verified |

## 8. Decisions recorded

- **ADR-14, the report is text, not a link.** The owner link is the owner's
  key; a shared link would hand it to whoever receives the message. Text also
  works on any phone and stays readable in the chat history.
- **ADR-15, calendar periods with a same-point comparison.** "This week
  against last week up to the same weekday and hour" is the only comparison
  that is fair in the middle of a period and can be said in one sentence.
- **ADR-16, a customer is a bank account.** It is the only identity Marchante
  has without asking the customer for anything. The screen says so in plain
  words instead of hiding the limit.

## 9. Final checklist before you stop

- [ ] Every Definition of Success item is met.
- [ ] Full backend, frontend and e2e suites pass; type check and build pass;
      no test was removed or weakened.
- [ ] No CLABE and no payer identifier in any table beyond what stage 2
      stores, and none in any response, shared text, log or doc.
- [ ] No text input on the owner page; the usability rules hold on every
      screenshot you reviewed.
- [ ] `README.md` and `DECISIONS.md` are updated; no new runbook.
- [ ] Nothing committed, nothing pushed, no branch created. Summary, "Cómo
      probarlo" and proposed commits presented to Juan.
