# SPEC_08 — Marchante: "Lo que te quedas" (terminal commission estimate)

## Feature

Show the owner an estimate of what they would have paid in card-terminal
commission for the money collected in the selected period.

### Calculation (backend only)

- One constant in backend config code (not an env var):
  TERMINAL_FEE_RATE = Decimal("0.04")
- total = the same period total the Ventas section already shows. Reuse
  the existing aggregation; do not compute the total a second way.
- estimate = total * TERMINAL_FEE_RATE, Decimal arithmetic, rounded
  ROUND_HALF_UP to 2 decimals. Never use float.
- Add two fields to the existing sales summary response:
  `terminal_fee_estimate` (same type/format as the other money fields)
  and `terminal_fee_rate`.
- The frontend never hardcodes the rate; it renders what the API sends.

### Display rule

- Show the block only when estimate >= 0.01. Otherwise render nothing
  (no empty card, no zero).
- Money format for the estimate: if >= 10, whole pesos (round half up)
  with thousands separator; if < 10, two decimals. The total uses the
  panel's existing money format.

### Owner panel (Ventas section)

A single card placed below the main totals and above the busiest-hours
content. It follows the selected period like the rest of the section.

Title: "Lo que te quedas"
Body:  "Cobraste $X con CoDi. Con una terminal habrías pagado cerca de
        $Y en comisiones. Aquí pagaste $0."
Small print: "Cálculo aproximado: usa una comisión promedio de 4%,
        parecida a la de las terminales más usadas."

- The "4%" in the small print comes from `terminal_fee_rate`.
- $Y is the visually dominant number of the card.
- The strings above use "tú". If the existing panel copy addresses the
  owner as "usted", convert them consistently (cobró, habría pagado,
  pagó, "Lo que se queda").
- Follow the existing visual system: plain typeface for numbers, orange
  is never text, legible at 360 px wide, no horizontal scroll.
- Never name a terminal brand. Never mention taxes or anything fiscal.

### WhatsApp report

When the block is shown, append one plain-text line to the existing
report (no links, same tone as the rest):
"Con terminal habrías pagado cerca de $Y en comisiones (aproximado).
Con CoDi: $0."

### "Escuchar resumen"

When the block is shown, append one sentence to the existing spoken
summary, with the number spoken the same way that summary already
speaks amounts: "Con una terminal habrías pagado cerca de Y pesos en
comisiones." This summary keeps using the phone's voice. Do not add,
change or request any Chalán audio.

## Out of scope

- Editing the rate from the UI.
- Any yearly projection.
- The Caja screen, the public page, the cartel, the voice bank.
- Accounts, login, registration.
