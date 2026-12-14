import { QRCodeSVG } from "qrcode.react";
import type { FormEvent } from "react";
import { CHARGE_TEXT, KEYPAD_KEYS, countdownText, typedDisplay, type KeypadKey } from "../lib/amountCharge";
import { formatMoney } from "../lib/format";

/**
 * "Cobrar con monto" (SPEC 12 Part A): one screen at a time, inside the Caja,
 * which keeps listening for payments and announcing them underneath. These
 * only show; CajaPage owns the state.
 */

function KeyLabel({ k }: { k: KeypadKey }) {
  if (k === "del") {
    return (
      <>
        <span aria-hidden="true">⌫</span>
        <span className="visually-hidden">{CHARGE_TEXT.deleteKey}</span>
      </>
    );
  }
  return <>{k}</>;
}

/** "¿Cuánto vas a cobrar?": the amount big as it is typed, a large keypad, "Mostrar código". */
export function ChargeKeypad(props: {
  typed: string;
  error: string | null;
  busy: boolean;
  offline: boolean;
  onKey: (key: KeypadKey) => void;
  onSubmit: () => void;
  onBack: () => void;
}) {
  const submit = (event: FormEvent) => {
    event.preventDefault();
    props.onSubmit();
  };
  return (
    <form className="card charge-card" onSubmit={submit} noValidate>
      <h1 className="charge-title">{CHARGE_TEXT.keypadTitle}</h1>
      <p className="charge-typed" aria-live="polite" data-testid="charge-typed">
        {typedDisplay(props.typed)}
      </p>
      {/* Always mounted, so screen readers announce a new error. */}
      <div role="alert">{props.error && <p className="notice error">{props.error}</p>}</div>
      <div className="keypad" role="group" aria-label="Teclado">
        {KEYPAD_KEYS.map((k) => (
          <button
            key={k}
            type="button"
            className={k === "del" ? "key key-del" : "key"}
            disabled={props.busy}
            onClick={() => props.onKey(k)}
          >
            <KeyLabel k={k} />
          </button>
        ))}
      </div>
      <button className="primary" type="submit" disabled={props.busy || props.offline}>
        {props.busy ? CHARGE_TEXT.creating : CHARGE_TEXT.show}
      </button>
      <button type="button" className="link-button charge-back" onClick={props.onBack}>
        {CHARGE_TEXT.back}
      </button>
    </form>
  );
}

/** The code for exactly this amount, as large as the screen allows, and its countdown. */
export function ChargeCode(props: {
  amountCentavos: number;
  qrString: string;
  remainingMs: number;
  onCancel: () => void;
}) {
  const amount = formatMoney(props.amountCentavos);
  return (
    <section className="card charge-card charge-code" aria-labelledby="charge-code-title">
      <h1 id="charge-code-title" className="charge-title">
        {CHARGE_TEXT.codeTitle} {amount}
      </h1>
      <div className="qr-box charge-qr">
        {/* qr_string is rendered exactly as pey returned it. */}
        <QRCodeSVG value={props.qrString} level="M" size={512} marginSize={2} title={`Código QR para cobrar ${amount}`} />
      </div>
      <p className="charge-scan">{CHARGE_TEXT.scan}</p>
      <p className="charge-countdown" role="timer" aria-live="off">
        {CHARGE_TEXT.expiresIn} {countdownText(props.remainingMs)}
      </p>
      <button type="button" className="secondary" onClick={props.onCancel}>
        {CHARGE_TEXT.cancel}
      </button>
    </section>
  );
}

/** "Cobrado: $85.00", then back to the Caja by itself. */
export function ChargePaid(props: { amountCentavos: number; onAgain: () => void }) {
  return (
    <section className="card charge-card charge-paid" role="status">
      <p className="charge-paid-text">
        {CHARGE_TEXT.paid} <strong>{formatMoney(props.amountCentavos)}</strong>
      </p>
      <button type="button" className="primary" onClick={props.onAgain}>
        {CHARGE_TEXT.again}
      </button>
    </section>
  );
}

/** The countdown ended. */
export function ChargeExpired(props: { onAgain: () => void; onBack: () => void }) {
  return (
    <section className="card charge-card" role="status">
      <p className="charge-expired-text">{CHARGE_TEXT.expired}</p>
      <button type="button" className="primary" onClick={props.onAgain}>
        {CHARGE_TEXT.again}
      </button>
      <button type="button" className="link-button charge-back" onClick={props.onBack}>
        {CHARGE_TEXT.back}
      </button>
    </section>
  );
}

/** A second payment to the same amount code: recorded and announced, and said here. */
export function RepeatNotice({ onDismiss }: { onDismiss: () => void }) {
  return (
    <section className="card charge-repeat" role="alert">
      <p>{CHARGE_TEXT.repeat}</p>
      <button type="button" className="link-button" onClick={onDismiss}>
        {CHARGE_TEXT.repeatDismiss}
      </button>
    </section>
  );
}
