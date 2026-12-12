# SPEC 06 — Workers' phones ("Celulares") and install as app

Paste this whole document into a new Claude Code session opened at the repo root
(`/Users/juantoledo/Personal/hackathon/marchante`, branch `main`).

## 0. Context you need

Marchante is a live product (FastAPI + SQLAlchemy async + Alembic + PostgreSQL; React 18 +
TypeScript + Vite; one Docker image on Fly.io, a single always-on machine with an in-memory live
emitter). A market stall has a fixed CoDi QR. A phone at the stall opens the **Caja**
(`/caja/{token}`), which plays a sound and says each payment aloud. The owner has a private page
(`/dueno/{token}`) with two sections, Ventas and Pilón. The installer has `/admin` (protected by
`ADMIN_TOKEN`, rate limited). There are no user accounts or passwords: **the private link is the
key.**

Today each stall has exactly one Caja link (`stalls.caja_token`). This stage lets the owner give
each worker their own Caja link, switch it off or delete it, and lets the Caja and the owner page
be installed as an app on the phone.

The product rule for every screen: **easy for anyone, regardless of age or schooling.** No typing,
few words, big text, one thing per screen, market vocabulary. All UI text is in Mexican Spanish;
use the exact copy given here.

Before writing code, read `README.md`, `DECISIONS.md` and the `SPEC_0*.md` files, then the code
for: stall creation, how `caja_token` and the owner token are generated and checked, every
endpoint the Caja uses (page data, live stream, recovery of missed payments), the owner page, the
admin page, security headers and the end-to-end test setup. Follow the repo's structure and
naming. Where this spec names something and the repo differs, follow the repo and say so in the
final report. Do not stop to ask questions: decide, and report the decision.

## 1. Hard rules for this session

- Work directly on `main`. No branches.
- Do not commit until Juan has reviewed and approved. Never push.
- Never `git add -A` or `git add .`; always explicit paths.
- No AI attribution anywhere: no "Co-Authored-By", no "Generated with", no session links.
- Never commit `.env`, `audio_raw/`, `audio_preview/`, `INVESTIGATION_*`, `HANDOFF_*` or test
  artifacts.
- Do not run any `fly` command. Do not call the ElevenLabs API or run
  `scripts/generate_voice_bank.py`.
- Do not delete or weaken any existing test. No new runbook files.
- Nothing in the deployed app may fabricate a payment or a pilón.
- No third-party requests at runtime; do not loosen the CSP beyond what this spec needs.
- Tokens, links and CLABEs never go to logs.
- The existing Caja link of every stall, and the demo stall's link (`DEMO_CAJA_TOKEN`), must keep
  working unchanged after this stage.

## 2. Part A — Devices

### 2.1 Data

New table for a stall's devices (name it per repo convention), one row per Caja link:

- stall reference, `number` (integer, starts at 1, unique per stall, **never reused**),
- token (unique; generated and stored exactly the way `caja_token` is today),
- `active` (boolean), `created_at`, `last_seen_at` (nullable), `deleted_at` (nullable).

Deleting is a soft delete: the row stays so its number is never handed out again and its token
can never work again. The next number is the highest number ever used in that stall plus one.

Migration `0004`, additive only:

- create the table;
- backfill one device per existing stall: `number = 1`, `token = stalls.caja_token`, active;
- keep the `stalls.caja_token` column. New stalls still fill it with their first device's token,
  but **all access checks go through the devices table**.
- The downgrade drops only the new table.

Creating a stall creates its device 1 in the same transaction.

### 2.2 Access

Every Caja endpoint (page data, live stream, recovery of missed payments, the web manifest in
Part C) resolves the token to a device and requires it to be active and not deleted.

- Unknown token: exactly today's behavior.
- Known token that is switched off or deleted: a distinct "no access" response that the frontend
  can recognize. It reveals nothing about the stall.
- When a device is switched off or deleted, the server **closes that device's open live
  stream(s) immediately**. Other devices of the same stall are not affected.
- Every active device of a stall receives every payment of that stall.
- `last_seen_at` is updated when a device's stream connects and at most once a minute while it
  stays connected, never on every request.

The Caja, on a "no access" response (at load or when its stream is closed for that reason):

- stops any sound and speech, stops reconnecting, and shows one screen:
  - title: **"Este celular ya no tiene acceso"**
  - text: **"Pídele al dueño que lo active."**
  - button: **"Intentar de nuevo"** (re-checks; it also re-checks when the page becomes visible
    again).
- If the owner switches it back on, "Intentar de nuevo" returns to the normal Caja.

The Caja shows its own name, **"Caja N"**, small and out of the way, so the owner can tell phones
apart.

### 2.3 Owner page: section "Celulares"

A third section next to Ventas and Pilón, same navigation pattern. It refreshes every 30 s like
the rest of the page.

List, one row per device that is not deleted, ordered by number:

- name: **"Caja N"**;
- status line, in Mexico City time:
  - stream open right now: **"Conectado ahora"**
  - otherwise: **"Última vez: hoy 3:40 p. m."**, **"Última vez: ayer"** or
    **"Última vez: 9 de diciembre"**
  - never connected: **"Nunca se conectó"**
- a large on/off switch with a visible label, **"Prendido"** / **"Apagado"** (never color alone);
- **"Ver código"**: shows that device's QR again (same screen as below);
- **"Borrar"**.

Empty list: **"No hay celulares. Agrega uno para cobrar."**

Add:

- Button **"Agregar celular"**. Maximum 5 devices per stall, not counting deleted ones. At the
  limit the button is disabled and shows **"Máximo 5 celulares. Borra uno para agregar otro."**
  The limit is enforced on the server, safely under concurrent requests.
- After creating, one screen:
  - title **"Caja N"**
  - a large QR of that device's Caja link, generated without third-party requests (reuse the QR
    code already in the repo)
  - text **"Escanéalo con el celular del trabajador."**
  - button **"Mandar por WhatsApp"**: opens WhatsApp share with the text
    `Abre tu Caja de {stall name}: {link}` (reuse the existing share mechanism). This link is
    sent on purpose; it is different from the sales report, which never carries links.
  - button **"Listo"**.

Switch off / on: takes effect immediately; if the request fails, the switch returns to its
previous position and shows **"No se pudo. Intenta de nuevo."**

Delete: confirmation **"¿Borrar Caja N? Ese celular ya no podrá entrar."** with buttons
**"Borrar"** and **"Cancelar"**.

The owner may switch off or delete any device, including Caja 1, and may end with none.

Owner API for this section uses the existing owner-token check. An owner token can only see and
change devices of its own stall.

## 3. Part B — Renew the owner's link from /admin

In `/admin`, per stall: button **"Renovar enlace del dueño"**, with confirmation
**"El enlace anterior dejará de servir. ¿Renovar?"**. It generates a new owner token the same way
the original is generated; the old one stops working immediately. The new link is shown once with
the existing copy/share controls. Protected by the existing admin check and rate limit. Devices
are not affected.

## 4. Part C — Install as app

Installing is an **invitation, never a requirement**. Everything keeps working in the browser.

### 4.1 Web manifest per private page

- `/caja/{token}` and `/dueno/{token}` each expose their own web manifest whose `start_url` and
  `scope` are that private page, `display: standalone`, `lang: es-MX`.
  - Caja: `name` "Marchante — Caja", `short_name` "Caja".
  - Owner: `name` "Marchante — Mi puesto", `short_name` "Mi puesto".
  - Icons and colors: the ones the app already has. Stage 7 replaces them.
- The manifest is served only for a valid token (and, for the Caja, an active device); otherwise
  404. It is served with no-store and is not indexable, like the private pages.
- The private page's HTML must reference its manifest. Prefer adding the link in the HTML the
  server returns for those routes; if the app serves one static `index.html` and that is not
  practical, add it from the client before first paint. Report which you used.
- Add the iOS home-screen tags needed for a proper title and icon.
- Public pages are not changed.
- CSP: allow `manifest-src 'self'` only if not already allowed.

### 4.2 Invitation

Shown only on `/caja/{token}` and `/dueno/{token}`, never inside the public page's demo section.
On the Caja it appears only on the screen that has "Activar sonido", never while selling. It
never covers amounts.

- **Android / Chrome** (the browser fires `beforeinstallprompt`): button
  **"Instalar en este celular"**. Tapping it opens the browser's install prompt. Hide it after
  install and whenever the page already runs as an installed app. If the event never fires, show
  nothing.
- **iPhone / iPad**, not running as an installed app: a small dismissible card
  **"Pon Marchante en tu pantalla de inicio"** with a button **"Ver cómo"** that opens a two-step
  guide with simple inline drawings (no external images):
  1. **"Toca Compartir"** (the share icon)
  2. **"Toca «Agregar a inicio»"**
  and a button **"Entendido"**.
- Dismissing is remembered per page with browser storage inside try/catch; if storage fails, the
  card simply shows again.

The installed app opens directly on its private page. "Activar sonido" is still required on each
launch (browser rule); that is unchanged.

## 5. Part D — Minimal service worker

Today the repo has no service worker, so an installed app opened without internet shows the
browser's error page. Add a small hand-written service worker (no new dependency) registered only
from `/caja/{token}` and `/dueno/{token}`.

- **Navigations** to `/caja/*` and `/dueno/*`: network first. If the network fails, serve the
  last successfully loaded shell for that URL. Never serve a cached shell while online, so every
  deploy takes effect at once.
- **Hashed build assets** (`/assets/*`): cache first.
- **Voice clips** (`/voz/*.mp3`): cache first, with a cap of about 400 entries. Never precache
  the `/voz/` folder (2,684 files, 52 MB). `/voz/manifest.json`: network first.
- **Never intercepted**: all API calls, the live stream, webhooks, `/admin`, the web manifests,
  public pages.
- It caches no payment data and no owner data, only the app shell and static files.
- Updates: new worker takes over immediately; cache names carry a build identifier; old caches
  are deleted on activation.
- The service worker file itself is served with no-cache.

With the shell loaded offline, the Caja and the owner page must show their existing offline
state ("Sin conexión") instead of a broken screen. Fix any place where a failed first data
request leaves a blank or error page.

End-to-end tests intercept network requests; a service worker would bypass that. Configure the
test runner to block service workers by default and enable them only in the test that covers the
worker.

## 6. Tests (focused; no exhaustive matrices, no performance tests)

Run the unit tests and the files you touch while developing, and the full existing suites once at
the end. All existing tests must still pass.

Backend:

- Migration: an existing stall's Caja link still works after upgrade and is device 1; a stall
  created after the migration has device 1.
- A switched-off token and a deleted token are refused on page data, stream, recovery and
  manifest; an active one works; unknown tokens behave as before.
- Switching off or deleting closes that device's open stream and no other.
- Two active devices of one stall both receive the same payment.
- Limit of 5 holds under concurrent creates; numbers are never reused after a delete.
- An owner token cannot list or change another stall's devices.
- Renewing the owner link: the old token stops working, the new one works, admin check and rate
  limit apply.
- `last_seen_at` is written on connect and not on every request.

Frontend:

- Celulares list: the three status texts, empty state, limit state.
- Add flow shows the QR and the WhatsApp text; delete asks for confirmation; a failed switch
  returns to its previous position.
- The no-access screen appears, stops reconnecting, and "Intentar de nuevo" recovers.
- Install: the Android button appears only after `beforeinstallprompt` and hides when installed
  or standalone; the iPhone card appears only on iOS outside standalone and stays dismissed.

End to end, one walkthrough: the owner adds a device, the new Caja link opens, a payment (using
the test suite's existing way to deliver one) is announced on both Cajas, the owner switches the
second off and it shows the no-access screen while the first keeps working, then the owner
deletes it. One test for the service worker: after one online load, the Caja opens offline and
shows "Sin conexión".

Screenshots at 360 px wide, reviewed by you and listed in the report: Celulares list with two
devices, the add screen with the QR, the no-access screen, the iPhone guide.

## 7. Documentation

- Save this spec in the repo following the naming pattern of the existing `SPEC_0*` files.
- `DECISIONS.md`: new ADRs, continuing the numbering, for: one link per device with soft delete
  and numbers never reused; access through the devices table with immediate stream cut; owner
  link renewal; per-page web manifest and the install invitation; the minimal service worker and
  what it must never cache.
- `README.md`: update the description of what Marchante does, the routes, and the stated limits
  (an installed app still needs internet to receive payments; one link opened on two phones is
  one "Caja").
- No new runbooks.

## 8. Commits (only after Juan approves)

Clear history, by feature, in the order someone would read it; tests in the same commit as their
code; imperative subject of 72 characters or fewer; body of 2 to 5 lines; explicit paths.
Suggested:

1. Devices table, migration and access checks, with tests.
2. Owner API and the Celulares section, with tests.
3. Owner link renewal in admin, with tests.
4. Web manifests and install invitation, with tests.
5. Minimal service worker and offline state, with tests.
6. Docs.

## 9. Final report (in the chat, short)

- What you built and where (paths).
- Decisions you took where the repo differed from this spec.
- How the manifest link is added to the private pages.
- Exactly what the service worker caches and what it never touches.
- Test results (counts, all passing) and the screenshots you reviewed.
- Anything you could not verify, especially behavior that needs a real iPhone or Android phone.
- The checks Juan should do on real phones.
