# SPEC 09 — Marchante: owner login with cell phone and SMS code

## Goal

Today the owner opens their panel with a secret link (/dueno/{token}).
Replace that, for stalls that have an owner phone, with a login:
cell phone number -> 6-digit SMS code -> long session on that phone.
Recovery is the same flow from any phone. Worker "Caja" links, the
public pages and the demo stall are NOT changed.

## Data model — migration 0005 (additive, with a working downgrade)

- owners: id, phone_e164 (unique, not null), created_at, last_login_at.
- owner_sessions: id, owner_id (FK), token_hash (unique), created_at,
  expires_at, revoked_at (nullable).
- stalls.owner_id: nullable FK to owners.
- login_code_requests: id, phone_e164, ip, created_at (for rate limits).

One owner can own several stalls. A stall has at most one owner.

## Phone numbers

Mexico only. Input is 10 digits (ignore spaces and dashes; accept an
optional leading +52 or 52). Store as +52XXXXXXXXXX. Reject anything
else with the "número" error below.

## SMS codes — Twilio Verify

Call Twilio Verify's REST API (v2) with the HTTP client the project
already uses for pey. Do not add the Twilio SDK.
- Start:  POST https://verify.twilio.com/v2/Services/{service_sid}/Verifications
          form fields To=+52..., Channel=sms, Locale=es
- Check:  POST https://verify.twilio.com/v2/Services/{service_sid}/VerificationCheck
          form fields To=+52..., Code=......   -> approved when status == "approved"
- Auth: HTTP Basic, account SID as user, auth token as password.
- Env vars: TWILIO_ACCOUNT_SID, TWILIO_AUTH_TOKEN,
  TWILIO_VERIFY_SERVICE_SID.
If you have web access, confirm these two calls against Twilio's
official Verify docs before coding; if they differ, follow the docs
and say so in the report.

Put the verifier behind a small interface with two implementations:
1. Twilio (used when all three env vars are set).
2. Fake, for local use and tests: enabled only when the env var
   LOGIN_FAKE_CODE is set and the Twilio vars are not. It sends
   nothing and accepts exactly that code.
If neither is configured, the app still starts and everything else
works; the login endpoints answer 503 with the "servicio" error below.

## Login flow (backend)

POST request-code {phone}:
- If no owner has that phone: do NOT call the verifier; return the
  "no registrado" error. (Deliberate: this audience needs a clear
  message; cost is protected because no SMS is sent. Record as an ADR.)
- Rate limits, checked before calling the verifier: per phone at most
  3 requests per 15 minutes and 6 per 24 hours; per IP at most 10 per
  hour; and at least 60 seconds between two requests for one phone.
- Otherwise start a verification and return ok.

POST verify-code {phone, code}:
- At most 5 checks per phone per 15 minutes (ours, on top of Twilio's).
- On approval: create a session, set last_login_at, set the cookie.

Session:
- Token: 32 random bytes, url-safe. Store only its SHA-256 hash.
- Cookie `marchante_owner`: HttpOnly, Secure, SameSite=Lax, Path=/,
  Max-Age 90 days. Fixed 90-day lifetime, no sliding renewal.
- Logout endpoint revokes that session and clears the cookie.
- Every state-changing endpoint authorized by this cookie must reject
  requests whose Origin header is not APP_BASE_URL.

Authorization (the critical part):
- A session may read or change a stall only if stalls.owner_id equals
  the session's owner. Anything else is 404, never another stall's data.
- For a stall WITH an owner: /dueno/{token} and its API stop returning
  any stall data. With a valid session for that stall, the page
  redirects to the new owner route; without one, it shows the "ahora
  con tu celular" screen.
- For a stall WITHOUT an owner: the token link works exactly as today.
- Caja tokens and their recovery window are untouched.
- The service worker must never cache the login endpoints or any
  owner data, same as today's rule for owner data.

## Screens

/entrar — step 1
  Title:   "Entra a tu puesto"
  Label:   "Tu número de celular"   helper: "10 dígitos"
  Button:  "Mandarme el código"
/entrar — step 2
  Text:    "Escribe el código que te llegó por mensaje al
            número que termina en 1234."
  Input:   6 digits, inputmode numeric, autocomplete one-time-code
  Button:  "Entrar"
  Links:   "No me llegó. Mandar otro" (disabled with a countdown
           "Puedes pedir otro en 45 s" until 60 s have passed) and
           "Cambiar número"

After login: if the owner has one stall, go straight to its panel; if
several, show a plain list of stall names to pick from. Serve the
existing owner page (Ventas, Pilón, Celulares) under a new
session-based route, e.g. /mi-puesto/{public_id}; reuse the existing
components, do not fork them.

On the owner page add, at the bottom: "Cerrar sesión en este celular".

Token link of a stall that has an owner:
  Text:    "Este puesto ahora se abre con tu celular."
  Button:  "Entrar con mi celular"

Errors (exact strings):
  número:        "Escribe tu número de 10 dígitos."
  no registrado: "Este número no está registrado. Pídele ayuda a
                  quien te instaló Marchante."
  código:        "Ese código no es. Revísalo e intenta otra vez."
  vencido:       "El código ya venció. Pide uno nuevo."
  intentos:      "Muchos intentos. Espera unos minutos e intenta
                  otra vez."
  servicio:      "No pudimos mandar el mensaje. Intenta otra vez en
                  un momento."

Follow the existing visual system (plain typeface, orange never as
text, legible at 360 px, no horizontal scroll).

## Admin

In /admin, per stall, add "Celular del dueño" (10 digits) with
"Guardar", and "Quitar celular" when one is set.
- Guardar: create the owner if that phone is new, then link the stall.
- Quitar: unlink the stall; its token link works again.
- Never link the demo stall (DEMO_STALL_PUBLIC_ID): hide the field
  for it.

## Out of scope

Self-registration, creating stalls, CLABE or bank accounts, PIN,
WhatsApp codes, e-mail, changing the Caja screens, changing the voice.
