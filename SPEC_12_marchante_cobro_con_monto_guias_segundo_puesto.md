# SPEC 12 — Marchante: amount charge in the Caja, picture guides, second stall

## Goal

Three additions for merchants of any age and schooling, following the layout
rules of SPEC 11 (one thing per screen, few words, big targets):

- **A.** Charge an exact total from the Caja with a QR shown on its screen,
  next to the stall's fixed QR, which does not change.
- **B.** Drawn guides for finding the CLABE and for paying.
- **C.** A second (or third) stall from the owner's own screens.

UI copy is Mexican Spanish, "tú".

## Part A — Charge a fixed amount from the Caja

### Screens

All inside the Caja (`/caja/{token}`), which keeps listening for payments
and announcing them while these screens are shown. The header (stall name,
"Conectado") stays on top.

1. Main screen: an outline button **Cobrar con monto** under "Repetir
   último" (the one primary). Disabled without connection, when the existing
   "Sin conexión" banner shows.
2. **¿Cuánto vas a cobrar?**: the amount big as it is typed ("$1,234.5"), a
   3 × 4 keypad (1–9, ".", 0, ⌫ "Borrar"), the primary **Mostrar código** and
   a "Volver" link. Rules: at most 5 whole digits and 2 decimals, one point
   ("." first gives "0."), a leading zero is replaced. Allowed $1.00 to
   $99,999.99; otherwise "Escribe un monto entre $1 y $99,999.99."
3. The code: "Cobro de $85.00", the QR as large as the screen allows, "Que
   tu cliente escanee este código.", the countdown "Vence en 9:41" and the
   outline button **Cancelar**.
4. Paid: the usual sound and the Chalán, as for any payment; "Cobrado:
   $85.00" and **Nuevo cobro**; after 8 seconds, back to the main screen.
5. Expired: "El código venció.", **Nuevo cobro** and "Volver".
6. A second payment to the same code, on any Caja of the stall and on any
   screen: "Este código se pagó dos veces. Revísalo con tu cliente." with
   "Entendido".

Errors from the server are shown under the amount: the amount rule, "Muchos
códigos seguidos. Espera un momento.", "No pudimos crear el código. Intenta
otra vez." or "Sin conexión. Revisa tu internet e intenta de nuevo.".

### API

`POST /api/caja/{token}/cobros {amount_centavos}` → 201 `{id,
amount_centavos, qr_string, expires_at, server_now}`.
`POST /api/caja/{token}/cobros/{id}/cancelar` → `{cancelled: true}`.

Authorized by the device token like every Caja endpoint (`device_by_token`):
unknown 404, switched off or deleted 403, a stall that cannot charge 409. A
charge of another stall is 404. Other answers: 422 amount, 429 limit (60 per
stall per hour, counted in the database under a per-stall advisory lock), 502
pey failure (the row is deleted), 409 for a self-registered stall without a
bank account id.

pey `POST /codi/qr`: `amount` in pesos, `expiration` 600, the fixed QR's
`concept` and `metadata` (`stall_id`) plus `kind: "amount_charge"` and
`amount_charge_id`.

**Money routing.** `admin.qr_bank_account_id`, the one function for every QR
of a stall: legacy → no `bankAccountId`; any other status → the stall's own
`pey_bank_account_id`, or `NoBankAccount` (pey is not called, no fallback).
`admin.create_stall_qr` calls it for the fixed QR and for amount charges.

### Payments

Matched by `intake.match_stall`: the fixed QR id, then an amount charge's QR
id, then the metadata's stall id (with its charge id only if it is that
stall's). Recorded, announced and counted for the pilón like any payment.
Never dropped: a repeat, a payment after "Cancelar" or after the countdown
are all recorded; the charge keeps `payments_count` and `first_paid_at`, and
from the second payment the live event has `amount_charge_repeat: true`.
Events carry `amount_charge_id`. Ventas and the summary are unchanged: these
are ordinary payments.

The recovery loop also reads each amount QR created in the last 24 hours,
until a complete read that began 10 minutes after it expired.

"Cancelar" is local only: pey has no cancel (ADR-51).

### Data — migration 0007

Additive, with a working downgrade. Table `amount_charges`: `id`,
`stall_id`, `device_id`, `pey_qr_id` (unique, null until pey answers),
`amount_centavos` (100 to 9,999,999), `created_at`, `expires_at`,
`first_paid_at`, `payments_count`, `cancelled_at`; index on (`stall_id`,
`created_at`). New nullable `payments.amount_charge_id`. Downgrade drops both;
payments stay as ordinary payments.

## Part B — Picture guides

Inline SVG line drawings in the product's stroke style, a generic phone and
generic shapes: no bank names, logos or screens (ADR-52). Each has a text
alternative.

1. "Tu cuenta para recibir", "¿Dónde encuentro mi CLABE?" opens three
   illustrated steps: "Abre la app de tu banco.", "Entra a tu cuenta.",
   "Busca «CLABE» o «Datos de la cuenta». Son 18 números.", and below
   "También viene en tu estado de cuenta."
2. Public QR page: under the QR, the existing sentence "Escanea desde la app
   de tu banco, escribe el monto y aprueba", one drawing per step ("Escanea
   desde la app de tu banco", "Escribe el monto", "Aprueba") and "La primera
   vez, tu banco puede pedirte activar CoDi. Solo se hace una vez."
3. The printed cartel is unchanged.

## Part C — A second stall

- "Tus puestos": an outline button **Agregar otro puesto** under the list.
- Inicio, bottom card: a link "Agregar otro puesto" above "Cerrar sesión en
  este celular" (owner sessions only).
- Both open `/entrar#nuevo` → the existing "Crea tu puesto", then the
  existing "Tu cuenta para recibir"; then the new stall's screen, which shows
  "Cambiar de puesto" (also on the bank form) to go back.
- Server limits unchanged (3 stalls per owner, 1 new per 24 hours, same
  message). At 3 stalls both entry points are hidden.

## Out of scope

Refunds, cancelling a QR at pey, storing the amount QR for a reload, an
amount-charge report for the owner, printing an amount QR, changes to the
cartel, the voice or the owner's Ventas.
