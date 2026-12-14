# SPEC 10 — Marchante: self-service signup and bank account registration

## Goal

A merchant can sign up alone: phone + SMS code, name the stall, give the bank
account that receives the money, wait for activation, then start charging.
Money always goes straight to the merchant's own account. Existing stalls
created from /admin keep working unchanged.

pey facts, confirmed against https://docs.pey.mx/openapi.json and the docs
site (2026-12-14):
- `POST /bank-account`: required `alias`, `name`, `clabe` (18 digits),
  `entity` (`PERSON` | `BUSINESS`); optional `taxId`. Answers **200** with
  `id` and `codiStatus`. 400 `INVALID_CLABE` for a bad CLABE or a bank
  without CoDi.
- `GET /bank-account/{id}`: `codiStatus` and, only for `ERROR`,
  `errorMessage`.
- `codiStatus`: `PENDING`, `PROCESSING`, `ACTIVE`, `ERROR`.
- Webhook `bank.account.updated`, documented on the docs site only (the
  OpenAPI `webhooks` is empty), sent only on the transition to `ACTIVE`,
  signed with Standard Webhooks like the payment webhook.
- `POST /codi/qr` takes an optional `bankAccountId` (the account must be
  ACTIVE).
- Registration with Banxico takes up to 5 business days.

## 1. Open signup at /entrar

- `POST /api/entrar/codigo` sends a code to any valid Mexican number. The
  "no registrado" branch and message are removed. Every stage 9 rate limit
  and advisory lock stays.
- On a correct code, if no owner has that phone, the owner is created.
- After login: no stall → "Crea tu puesto"; one stall → that stall; several
  → the list.
- Landing page: button "Quiero Marchante en mi puesto" → /entrar. The
  "Pruébalo" section is unchanged.
- /entrar keeps the title "Entra a tu puesto"; under the button: "¿Es tu
  primera vez? Con tu número creas tu puesto."

## 2. Create the stall

`POST /api/mi-puesto {name}` (session + Origin). Screen "Crea tu puesto": one
field "¿Cómo se llama tu puesto?" and "Continuar". Same name rule as the
admin (1 to 80 characters after trimming). At most 3 stalls per owner and 1
new stall per owner per 24 hours, else 409 "Por ahora no puedes crear más
puestos. Si necesitas ayuda, toca Ayuda." The stall has no QR, no device and
bank status `none`.

## 3. Bank account form

Screen "Tu cuenta para recibir": "Nombre del titular" ("Como aparece en tu
banco"), "CLABE" ("18 números", numeric keypad), the expandable "¿Dónde
encuentro mi CLABE?", the required authorization checkbox and "Registrar mi
cuenta".

Validation on the client and on the server: exactly 18 digits (spaces
ignored) and the check digit (weights 3, 7, 1; each product mod 10; check =
(10 − sum mod 10) mod 10). A valid CLABE shows its bank from the bank table
(first 3 digits); an unknown prefix shows nothing. Errors: "Escribe los 18
números de tu CLABE." / "Esa CLABE no es correcta. Revísala con calma."

`POST /api/mi-puesto/{public_id}/cuenta {holder_name, clabe, consent}` calls
pey `POST /bank-account` (alias = stall name, name = holder, entity
`PERSON`) and stores the pey account id, the status, the holder, the CLABE's
last 4, the bank name, the consent time and the consent text version. 3
submissions per stall per 24 hours (429).

## 4. Status and activation

Bank status: `none`, `pending`, `processing`, `active`, `error`, and
`legacy` for every stall that existed before migration 0006 and every stall
the admin creates (they charge through the API key's default account and are
never touched).

Sync, always through `GET /bank-account/{id}`, never the webhook payload:
a. `bank.account.updated` webhook (signature verified like payments).
b. Every recovery pass, for stalls in `pending`/`processing`.
c. The owner opening the page when the last check is over 60 s old.

On ACTIVE: the stall's QR is created with the shared provisioning code and
`bankAccountId` (amount 0, no expiration), plus Caja 1, under the stall's
row lock: concurrent triggers create one QR. On ERROR: pey's `errorMessage`
is stored for the admin and the owner can submit another CLABE.

Owner screens: pending/processing "Tu cuenta está en revisión." / "Puede
tardar hasta 5 días hábiles. Aquí te avisamos cuando esté lista." with
"Mientras tanto": "Escuchar un ejemplo" (the landing example audio, labelled
as an example) and the Pilón settings; error "No pudimos registrar tu
cuenta." / "Revisa que la CLABE sea tuya y que tu banco tenga CoDi." with
"Intentar con otra CLABE"; active "¡Tu puesto ya puede cobrar!" and the
checklist. Until active or legacy, the cartel, QR page and Caja answer 409
"Tu puesto todavía no puede cobrar."

## 5. Start checklist

Self-registered stalls only. "Para empezar":
1. "Tu cuenta para recibir" — active.
2. "Tu primer cobro" — one payment. Hint: "Imprime tu cartel o ábrelo en
   otro celular y págate $1 desde tu banco."
3. "Tu cartel" — opened from the owner page
   (`POST /api/mi-puesto/{id}/cartel`).
4. "Tu pilón" — Pilón settings saved once.
5. "Celulares de tus trabajadores (opcional)" — one Caja link besides Caja 1.

Rows 2 to 5 are disabled until row 1 is done. Rows 1 to 4 done: "Todo listo."

## 6. Help button

`SUPPORT_WHATSAPP_E164` (digits only), exposed by `GET /api/public/config`.
When set, "Ayuda" on /entrar, the signup screens and the owner page opens
`https://wa.me/<number>?text=…` with "Hola, necesito ayuda con Marchante.
Estoy en: <step>. Mi puesto: <stall name or 'todavía sin puesto'>." Never a
phone, CLABE or token. Hidden when the variable is not set.

## 7. Admin

Each stall shows its bank status and, for error, pey's `errorMessage`. No new
actions.

## Data — migration 0006

Additive, with a working downgrade. New nullable columns on `stalls`:
`bank_status` (default and backfill `legacy`, checked against the six
values), `clabe_last4` (4 digits, checked), `bank_name`,
`bank_error_message`, `bank_submitted_at`, `bank_activated_at`,
`bank_checked_at`, `bank_consent_at`, `bank_consent_version`,
`cartel_opened_at`, `pilon_saved_at`; a partial index on stalls in review.
Reused: `pey_bank_account_id` and `account_holder_name` (already there,
nullable). `pey_qr_id` and `qr_string` become nullable. No full CLABE column.
Downgrade deletes stalls without a QR, then restores the old schema.

## Security

- Every new endpoint that reads or changes a stall goes through the stage 9
  session + ownership check (404 for anyone else's stall) and the Origin
  check.
- The API never returns a full CLABE; logs mask it to the last 4. The
  `bank.account.updated` payload is stored as its type and account id only.
- Privacy page, "Si tienes un puesto": "Guardamos el nombre del titular y los
  últimos 4 números de tu CLABE. La CLABE completa se la mandamos a pey para
  registrar tu cuenta y no la guardamos."

## Out of scope

Support panel, picture guides, SMS or push notifications, changing the CLABE
of an active stall, BUSINESS entities and RFC, charging with a fixed amount,
any change to legacy stalls, the demo stall or the voice.
