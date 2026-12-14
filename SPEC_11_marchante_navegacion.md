# SPEC 11 — Marchante: navigation and layout pass

## Goal

The owner found the product hard to move around: content floating between
cards, near-duplicate buttons, no visible menu, a sticky "Guardado" bar over
the pilón settings, and an /admin page that was one long stack of links.
This pass changes structure and navigation only. No new features, no
backend changes, no change to authorization, sessions, Caja links or which
routes are public.

Users are market vendors of any age and schooling: one thing per screen,
few words, big targets. UI copy stays Mexican Spanish, "tú".

## Layout rules (every screen)

1. Every piece of content sits inside a card or a clearly titled section.
   Nothing floats between cards.
2. One primary button per card. Secondary actions are outline buttons or
   text links, never a second primary.
3. No two controls that do the same thing on one screen.
4. Only show actions that apply to the current state.
5. Fixed or sticky elements never cover content: their space is reserved,
   including the phone's bottom safe area.
6. Tap targets at least 48 px tall (56 px on the owner page); no horizontal
   scroll at 360 px.
7. On wide screens, content stays in a centred column of readable width
   (560 px; the landing and the cartel keep their own widths).

## Owner page (`/mi-puesto/{id}` and `/dueno/{token}`)

### A stall that can charge (active or legacy)

A section bar with four items, each an icon and a word: **Inicio**,
**Ventas**, **Pilón**, **Celulares**. Fixed at the bottom of a phone (the
page reserves its height plus the safe area), sticky at the top from 768 px
wide. The current item is filled dark, bold and underlined. The section and
the period live in the URL hash (`#inicio/today`, `#ventas/week`, …);
anything unknown opens **Inicio**, the default.

**Inicio**, in this order:

1. the stall name (`h1`), and "Cambiar de puesto" (a text link to
   `/entrar`, which lists "Tus puestos") when the logged-in owner has more
   than one stall;
2. a status card: "Tu puesto puede cobrar.";
3. one card with "Ver mi cartel" (outline) and "Abrir mi Caja" (the
   screen's one primary; only while Caja 1 is on);
4. the install invitation, when it applies (SPEC 06);
5. "Para empezar" (self-registered stalls only). Its old first line
   "¡Tu puesto ya puede cobrar!" is gone: the status card says it once;
6. one card with "Ayuda" (every owner, legacy included, whenever the support
   number is set; the same WhatsApp message naming the step and the stall)
   and "Cerrar sesión en este celular" (owner session only). Hidden when
   neither applies.

**Ventas**, **Pilón** and **Celulares** keep their content, one section per
screen, each starting with its title ("Ventas" is new; the period heading
follows it).

**Guardado.** The save status is a line inside the pilón card, right under
the rule sentence it saved. It is never sticky, its one line of room is
always reserved, and nothing ever sits on top of the card's last lines.

### A stall that cannot charge yet

- `none`: "Tu cuenta para recibir" (the bank form), as in SPEC 10.
- `pending`, `processing`, `error`: no section bar. One screen:
  1. the stall name (and "Cambiar de puesto" when it applies);
  2. the status card: "Tu cuenta está en revisión." with its line, or "No
     pudimos registrar tu cuenta." with its line and "Intentar con otra
     CLABE" inside the same card;
  3. a card titled "Mientras tanto" with "Ejemplo de la pantalla de la
     Caja" and ONE example button, "Escuchar un ejemplo". The card is not
     shown when the example voice is not available;
  4. the pilón card, without its own "Escuchar ejemplo";
  5. the "Ayuda" and "Cerrar sesión en este celular" card.

## /admin

- **Sign-in**: unchanged.
- **Puestos** (`#`): title, "Cambiar token" link, then one card with
  "Nuevo puesto" (the primary), a search box ("Buscar por nombre o
  celular") that filters as you type, and one compact row per stall: its
  name, a status chip, and the owner phone masked to its last 4 digits
  ("•••• 5678"). The search ignores case and accents; digits alone also
  match the owner phone. Chips (color and word together, never orange
  text):

  | Chip | When |
  | --- | --- |
  | Puede cobrar (green) | active or legacy, with a QR |
  | En revisión (yellow) | pending, processing |
  | Con error (red outline) | error |
  | Sin cuenta (grey) | none |
  | Demostración (dashed) | the demo stall |

- **Nuevo puesto** (`#nuevo`): the existing creation form on its own
  screen, with "← Volver". After creating, the new stall's screen opens with
  "Listo: se creó «…»".
- **A stall** (`#puesto/{public_id}`): "← Volver" (back to the list, with
  the search text kept), the name and its chip, then three cards:
  - **Abrir**: outline buttons in a grid of two columns (one below 360 px):
    Página del QR, Cartel, Caja, and Panel del dueño (only without an owner
    phone; with one, that link only says "ahora con tu celular"). The whole
    card is absent for a stall that cannot charge.
  - **Dueño**: the phone ("Ahora: …"), "Guardar", "Quitar celular",
    "Cerrar sesión en todos sus celulares" (never for the demo stall), and
    "Renovar enlace del dueño" only for a stall without an owner phone.
  - **Cuenta**: the bank status as a chip (Activa, De la plataforma
    (legacy), Pendiente, En registro con Banxico, Error, Sin registrar), then
    the bank name and last 4 on the next line, then pey's stored refusal or
    error message when there is one ("pey: …").

## Other screens

- `/entrar` (both steps), "Crea tu puesto", "Tu cuenta para recibir":
  "Ayuda" and the code step's "No me llegó. Mandar otro" / "Cambiar número"
  move inside the form's card. The CLABE box shows all 18 digits at 360 px.
- Cartel: the preview note and "Imprimir" share one card above the poster.
- Ventas: the "Lo que te quedas" note goes from 17.1 px to 18 px, the
  smallest text the owner page allows.
- Landing: one primary per card already holds (the hero's "Quiero Marchante
  en mi puesto", the demo card's "Abrir la Caja de demostración"); the
  acceptance tests now expect those counts.

## Tests never reach Twilio

Every local stack that starts the backend for tests forces `TWILIO_*` to
empty and sets `LOGIN_FAKE_CODE`, whatever `.env` holds: pytest
(`backend/tests/conftest.py`) and Playwright (`frontend/e2e/env.ts`, used by
the e2e config and the screen-capture harness). The environment beats `.env`
in pydantic-settings; a backend test proves the fake verifier is selected.
- Landing, Caja, QR page, privacy, "Tus puestos", "todavía no puede
  cobrar": already follow the rules; unchanged.

## Out of scope

New features, backend changes, copy rewrites beyond the strings named here.
