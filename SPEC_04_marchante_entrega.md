# SPEC 04 — Marchante delivery: public page, stall poster, privacy, hardening

You are building stage 4 of **Marchante**, the last one before the hackathon
submission. Stages 1 to 3 are built, committed on `main` and deployed. Read
this whole document, then `SPEC_01_marchante_core.md`,
`SPEC_02_marchante_pilon.md`, `SPEC_03_marchante_panel.md`, `DECISIONS.md`,
`README.md` and the existing code before writing anything. This spec is written
so you can finish without asking questions. Where something is ambiguous,
choose the simplest option consistent with the four specs and record it in
`DECISIONS.md`. Do not stop to ask.

Conversation language with the owner (Juan) is Spanish. Code, comments, commit
messages and `DECISIONS.md` are in English. All user-facing text is Spanish
(es-MX). `README.md` is in Spanish.

Everything in SPEC 01 to 03 still holds. In particular: the payer CLABE is
never stored or logged; no payer identifier leaves the server; nothing in the
deployed app fabricates a payment or a reward; merchants never type and never
log in; the product name never contains "pey" or "CoDi".

---

## 1. Context

The product works end to end with real payments: fixed QR, spoken payment,
pilón, owner's numbers. What is missing is everything around it that makes it
presentable and safe to hand to a real merchant and to a jury:

- The home page is still a placeholder.
- The stall has a bare QR page but no poster that tells a customer what to do
  and why.
- Marchante stores pseudonymous personal data (the payer fingerprint) and has
  no privacy notice and no way to honor a deletion request.
- Private links carry tokens in the URL and the app sends no security headers.

**Hackathon honesty rule (hard).** Presenting a simulation as real use
disqualifies the entry, and every claim must be verifiable. Therefore every
public sentence describes only what exists and works today. No testimonials,
no merchant counts, no adoption figures, no "trusted by", no statistics about
the market, no future feature described as present. When in doubt, leave the
sentence out.

## 2. Definition of Success

1. `/` explains what Marchante is, how it works and who it is for, in plain
   Spanish, and says explicitly that it charges with CoDi through pey's API
   and that the demo runs on a test account with one-centavo charges.
2. When a demo stall is configured, `/` lets a visitor open the demo Caja and
   the demo QR and hear a real payment. When it is not configured, that
   section does not render and nothing looks broken.
3. `/cartel/{public_id}` prints as one clean letter-size page that a customer
   understands without reading much: scan, type the amount, approve.
4. `/privacidad` states in plain Spanish what is stored, why, who processes
   it and how to ask for deletion, and `scripts/forget_payer.py` actually
   performs that deletion.
5. Every response carries the security headers of section 4.5, no private
   token can leak through a `Referer` header, and private pages are not
   indexable.
6. Every page has no serious or critical accessibility violation in an
   automated axe check, and passes the usability rules of SPEC 02 section 6
   at 360 px.
7. Full backend, frontend and e2e suites pass. No test removed or weakened.

## 3. Who this is for

- **The jury and anyone evaluating the project**: arrives at `/`, has three
  minutes, wants to see that it is real and try it.
- **The customer at the stall**: sees the poster for a few seconds while
  waiting. Has a bank app. May never have paid with a QR.
- **The installer (Juan)**: prints the poster during the installation visit.
- **Not** a marketing audience: no sign-up form, no pricing, no newsletter.

## 4. System behavior

### 4.1 Public page — `/`

One page, mobile first, using the visual language the app already has. Make
it feel designed, not templated: one strong idea per section, generous
spacing, the product's own screens as the visuals. Sections, in order:

1. **Name and one sentence.** "Marchante" and what it does for the merchant,
   in one line a vendor would say out loud.
2. **Cómo funciona**, three steps with simple drawings (inline SVG, no
   stock images, no logos of banks or of CoDi): the customer scans the
   stall's code from their bank app; types the amount and approves; the
   stall's phone says the payment out loud.
3. **Qué gana el comerciante**: knows the money arrived without checking
   screenshots; an employee can charge without access to the bank account;
   regular customers earn their pilón without signing up; sees what came in
   and how many customers return. Four short items, each true today.
4. **Qué gana el cliente**: pays from the queue; earns the pilón without
   giving a phone number or installing anything.
5. **Pruébalo** (only when a demo stall is configured, see 4.2).
6. **Cómo está hecho**, short and factual: real CoDi charges through pey's
   API; the money goes straight to the merchant's account; Marchante never
   stores the payer's account number, only a fingerprint that cannot be
   turned back into it; link to the public repository
   `https://github.com/JuanToledo23/marchante`.
7. **Estado actual**, stated plainly: built for Hackatón México 2026; the
   demo runs on pey's test bank account with one-centavo charges; needs
   internet, the screen on and the phone plugged in; shows only what is
   charged through Marchante's code.
8. Footer: link to `/privacidad`; contact email (section 4.4).

No analytics, no trackers, no third-party scripts or fonts. Set a proper
`<title>`, meta description and Open Graph tags in Spanish.

### 4.2 Demo stall

Two optional settings: `DEMO_STALL_PUBLIC_ID` and `DEMO_CAJA_TOKEN` (add to
`.env.example`; Juan sets them with `fly secrets set` after creating a stall
named for the demo). `GET /api/public/demo` returns the two paths when both
are set and the stall exists, otherwise `{"enabled": false}`.

The **Pruébalo** section shows two large buttons, "Abrir la Caja de
demostración" and "Ver el código para pagar", with these instructions:
1. Abre la Caja en un celular y toca **Activar sonido**.
2. Abre el código en otra pantalla y págalo desde la app de tu banco.
3. Paga **un centavo**. Escucha.

And one clear warning: "Es un cobro real. Va a la cuenta de pruebas de pey y
no se devuelve. Paga solo un centavo."

The demo owner link is never exposed here. The demo Caja is the normal Caja
page; add nothing to it.

### 4.3 Stall poster — `/cartel/{public_id}`

Public. Unknown id shows "Puesto no encontrado". Designed for US Letter
portrait, one page, black on white, printable on a home or copy-shop printer
in black and white without losing anything.

Content:
- Stall name, large.
- "Paga aquí con CoDi" as plain text. No CoDi logo and no bank logos: the
  rules for using those marks are not confirmed (record this in
  `DECISIONS.md`).
- The QR from `qr_string` exactly as stored, at least 9 cm wide on paper,
  medium or higher error correction, with a quiet zone.
- Three numbered steps with simple line drawings: "Abre la app de tu banco y
  escanea", "Escribe el monto", "Aprueba".
- When the stall's pilón is enabled: "Cada {N} compras, tu pilón." in words
  a customer understands. When it is disabled, this line does not appear.
  A public endpoint may expose only the stall name, the QR string, the
  account holder name, whether the pilón is on and N.
- When `account_holder_name` is set: "El pago aparecerá a nombre de
  {account_holder_name}".
- Small footer: "Marchante · Aviso de privacidad: {APP_BASE_URL host}/privacidad".

On screen: a preview of the page and one button, **Imprimir**, which calls
`window.print()`. The button and any screen-only chrome never print.
`/admin` shows a fourth link per stall, **Cartel**. The existing `/qr` page
stays and gains the same privacy footer line.

### 4.4 Privacy notice — `/privacidad` and deletion

Write the notice in plain Spanish, short enough to read on a phone in two
minutes, in these parts:

- **Quién responde**: Juan Alberto Toledo Tello, contact
  `johntoledot@gmail.com`. Keep both in one constants file so they change in
  one place.
- **Qué se guarda de quien paga**: a fingerprint derived from the account
  (not the account number, which is never stored and cannot be recovered
  from the fingerprint), the bank, the amount, the date and time, and the
  transfer's tracking key with any account number removed. Never a name, a
  phone number or an address.
- **Para qué**: to tell the merchant the payment arrived, to count purchases
  for the pilón, and to show the merchant their totals.
- **Con quién se comparte**: nobody buys or receives this data. It is
  processed by pey (the payment) and Fly.io (hosting, servers in the United
  States). The merchant sees amounts, banks and counts, never who paid.
- **Cuánto tiempo**: state the retention the system actually implements. If
  none is implemented, say the data is kept while the stall uses Marchante
  and is deleted on request; do not invent a period.
- **Cómo pedir que se borre o corregir**: write to the contact email with the
  account number that paid and the stall's name; Marchante computes the
  fingerprint, deletes or unlinks the records, and never stores the account
  number sent in the request.
- **Cambios al aviso** and the date of the current version.

Legal accuracy: before writing, read the current Mexican federal law on
personal data held by private parties and the current authority that
enforces it, from official sources (dof.gob.mx, the authority's own site).
The legal landscape changed in 2025; do not rely on memory. Use the correct
current names and the elements the law requires in a privacy notice. Cite
the sources in `DECISIONS.md`. Anything you could not verify stays out of the
notice and goes in `DECISIONS.md` under "Could not verify". Add a line to
`README.md` under known limits: the notice is written in good faith for the
demo and must be reviewed by a lawyer before a commercial launch.

**Deletion that actually works.** `scripts/forget_payer.py`, run by Juan on
the Fly machine:
- reads the CLABE from standard input (never from an argument, so it does not
  land in shell history or process lists) and an optional stall public id;
- computes the fingerprint with the pepper, in memory;
- by default prints only what it would do: how many payments and stat rows
  match, per stall;
- with `--apply`: deletes the `payer_stall_stats` rows and replaces the
  fingerprint on the matching payments with a random value unique to each
  payment, so amounts and totals stay correct for the merchant but the
  payments can no longer be linked to each other or to the payer; clears the
  tracking key on those payments;
- prints counts only; never prints or logs the CLABE or a fingerprint;
- is copied into the Docker image with the other scripts; has tests,
  including that summary totals are unchanged after `--apply`.

### 4.5 Hardening

Private links (`/caja/{token}`, `/dueno/{token}`) are keys in a URL. Protect
them:

- **Headers on every response** (pages and API), via one middleware:
  `Referrer-Policy: no-referrer`; `X-Content-Type-Options: nosniff`;
  `Strict-Transport-Security` with a one-year max-age;
  `X-Frame-Options: DENY`; a `Content-Security-Policy` that allows only what
  the app uses (self for scripts, styles, images, connections; data URIs only
  where a QR or icon needs them; `frame-ancestors 'none'`); a
  `Permissions-Policy` that disables camera, microphone, geolocation and
  payment. Verify in e2e that the app still works under the CSP: speech,
  Web Audio, SSE, the service worker or manifest, the QR, printing, and the
  WhatsApp fallback link.
- **No token in a Referer.** In addition to the header, every link that
  leaves the site carries `rel="noopener noreferrer"`. Add an e2e test that
  follows the WhatsApp fallback from the owner page and asserts no `Referer`
  is sent.
- **Not indexable.** `X-Robots-Tag: noindex, nofollow` and a robots meta tag
  on `/caja`, `/dueno`, `/admin` and their APIs; a `robots.txt` that allows
  `/`, `/privacidad` and nothing private. `/qr` and `/cartel` are noindex too.
- **No caching of private data.** `Cache-Control: no-store` on all `/api`
  responses and on the private pages' HTML.
- **Admin brute force.** Limit failed `X-Admin-Token` attempts per client IP
  (use `Fly-Client-IP` when present) with a small in-process limiter: after
  10 failures in 10 minutes, respond 429 for 10 minutes. Compare tokens in
  constant time. The single-machine constraint makes in-process state
  acceptable; say so in a comment.
- **Dependency audit.** Run `npm audit` and the Python equivalent; fix what
  ships in production; record what remains and why in `DECISIONS.md`.

Check each change against the real app on the e2e stack, not only unit
tests: a wrong CSP silently breaks speech or SSE.

## 5. Engineering rules

### 5.1 Tests

Backend: demo endpoint enabled, disabled and with a missing stall; public
poster endpoint exposes only the allowed fields; every header on a page, an
API response, a 404 and an error; no-store on private responses; admin
limiter (counts failures only, resets, per IP, 429); constant-time compare
used; `forget_payer.py` dry run, apply, unknown CLABE, per-stall filter,
totals unchanged, nothing sensitive in output or logs.

Frontend: home renders with and without the demo section; the poster's
pilón line on, off and with different N; the privacy constants appear once.

E2E (Playwright, Chromium, local pey stub): home with demo configured leads
to a working demo Caja and QR; home without demo shows no broken section;
poster renders, prints to a one-page letter PDF, and the print has no button;
`/privacidad` reachable from home, QR page and poster; the full stage 1 to 3
flows still pass under the CSP; the no-Referer test; robots and noindex; an
axe accessibility scan of every page and state with no serious or critical
violations (add `@axe-core/playwright` as a dev dependency).

For every new screen and state, save screenshots at 360x740 and 1280x800 and
the poster PDF to the gitignored artifacts folder, open and look at each one
yourself, and fix what you see. Look at the poster PDF as a customer two
metres away would: is the QR the first thing seen, are the three steps
readable?

While developing, run unit tests plus only the test files you touched. Run
the full backend, frontend and e2e suites, type check and build once at the
end. Never delete, skip or weaken a test to make it pass or to save time.

### 5.2 Quality pass

Before presenting, have the stage 4 work reviewed by a reviewer who did not
write it, and fix what it finds, each fix with a test. Ask the reviewer in
particular to: read every public sentence and flag any that is not
verifiable today or describes the future as present; try to find a way a
private token leaves the site; check the poster in black and white.

### 5.3 Deployment, secrets, documents

Do not run any `fly` command that creates, changes or deploys resources.
Never print secret values. Never ask Juan to paste a secret.

Do not write a new runbook. In your final summary include "Cómo probarlo"
with numbered steps in Spanish, including how to create the demo stall and
set the two demo settings.

Update `README.md` so it is the jury's entry point: what Marchante is; that
it uses pey's API for real CoDi charges; the live demo URL; the payment loop;
pilón; owner's numbers; privacy design; how to run it locally and run the
tests; known limits; a section "Componentes previos" stating that all code
was written for this hackathon and listing the third-party libraries and
services used. Only what is true and verifiable today. Update `DECISIONS.md`
with every choice this spec did not specify, the legal sources, and ADR-17
to ADR-19.

### 5.4 Git

- Work directly on `main`. Do not create branches.
- **Do not commit until Juan has reviewed and approved.** When all work and
  the full test run are done, stop and present in Spanish: what was built,
  grouped by feature; the results of the three suites; the paths of the
  screenshots and the poster PDF; what the independent review found and what
  you fixed; the full text of the privacy notice for Juan to read; what you
  could not verify; "Cómo probarlo"; the new `DECISIONS.md` entries; and the
  proposed commits with the exact `git add <explicit paths>` for each.
- Commits follow the order a reader would follow: spec, hardening, poster,
  privacy notice and deletion, public page and demo, docs. One feature or one
  fix per commit, with its tests in the same commit. Imperative subject of 72
  characters or fewer and a body of two to five lines saying what and why.
- Never `git add -A` or `git add .`. Always explicit paths.
- Never push and never open a pull request. Juan does both.
- Never commit `.env`, `INVESTIGATION_*`, `HANDOFF_*` or test artifacts.
- No AI attribution anywhere: no "Co-Authored-By", no "Generated with", no
  session links, in commits, docs or code.

## 6. What must not exist

- Any claim on a public page that is not true and verifiable today.
- Testimonials, logos of banks, of CoDi, of pey or of the organizers, or any
  suggestion of endorsement.
- Any analytics, tracker, third-party script or third-party font.
- The demo owner link, or any private token, on a public page or in the
  repository.
- Any text suggesting CoDi payments are untraceable or help avoid taxes.
- Any sign-up, pricing, waiting list or contact form.

## 7. Deferred (with the signal that brings each back)

| Item | Why deferred | Signal to reconsider |
|---|---|---|
| Merchant self-onboarding with their own bank account | pey's rules for one integrator serving several merchants are unconfirmed; merchants are onboarded in person | Written answer from pey |
| Poster in other sizes and with a merchant's logo | One size proves it | Merchants ask during installation |
| Guide per bank to activate CoDi | Its usefulness is disputed | Customers fail to pay at a real stall |
| Automatic data retention limits | No evidence yet of the right period | Lawyer review before launch |
| Native app, speaker device, scale integration | See SPEC 01 section 9 | Same signals as there |

## 8. Decisions recorded

- **ADR-17, no-referrer everywhere.** Private links are keys in a URL; a
  single outbound navigation with a Referer would hand one over. A site-wide
  policy is simpler and safer than auditing each link.
- **ADR-18, deletion by unlinking.** Replacing the fingerprint with a random
  per-payment value removes the personal link while keeping the merchant's
  totals true, and needs the payer to supply the account number only once,
  never stored.
- **ADR-19, the demo is a real stall.** The jury tries the same Caja and QR
  a merchant uses, with a real one-centavo charge, instead of a simulation.

## 9. Final checklist before you stop

- [ ] Every Definition of Success item is met.
- [ ] Full backend, frontend and e2e suites pass; type check and build pass;
      no test was removed or weakened.
- [ ] Every public sentence is true and verifiable today.
- [ ] No private token in any public page, shared text, Referer, log or doc.
- [ ] The app works under the CSP: speech, audio, SSE, QR, print, share.
- [ ] `README.md` and `DECISIONS.md` are updated; no new runbook.
- [ ] Nothing committed, nothing pushed, no branch created. Summary, privacy
      notice text, "Cómo probarlo" and proposed commits presented to Juan.
