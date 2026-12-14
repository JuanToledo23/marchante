import { useEffect, useState, type FormEvent } from "react";
import { useNavigate } from "react-router-dom";
import HelpButton from "../components/HelpButton";
import Wordmark from "../components/Wordmark";
import { ApiError, api, type OwnedStall } from "../lib/api";
import {
  ADD_STALL_TEXT,
  CODE_LENGTH,
  ENTRAR_ERRORS,
  FIRST_TIME_LINE,
  canAddStall,
  entrarNext,
  codeDigits,
  codeSentText,
  ownerPagePath,
  phoneDigits,
  resendCountdown,
  resendWait,
} from "../lib/entrar";
import { CreateStallStep, HELP_STEPS } from "./SetupScreens";

type Step =
  | { step: "checking" }
  | { step: "phone" }
  | { step: "code"; digits: string; sentAt: number }
  | { step: "pick"; stalls: OwnedStall[] }
  /** Logged in with no stall yet (SPEC 10): "Crea tu puesto". */
  | { step: "create" };

function errorText(err: unknown): string {
  return err instanceof ApiError ? err.message : ENTRAR_ERRORS.service;
}

/**
 * /entrar (SPEC 09): the owner's cell number, then the 6-digit code that came
 * by SMS, then their stall. One thing per screen. A phone that is already
 * logged in goes straight on.
 */
export default function EntrarPage() {
  const navigate = useNavigate();
  const [state, setState] = useState<Step>({ step: "checking" });
  const [phone, setPhone] = useState("");
  const [code, setCode] = useState("");
  const [stallName, setStallName] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [now, setNow] = useState(() => Date.now());

  function go(stalls: OwnedStall[]) {
    // "Agregar otro puesto" (SPEC 12) arrives as /entrar#nuevo.
    const next = entrarNext(stalls, window.location.hash);
    if (next.kind === "open") navigate(next.path, { replace: true });
    else if (next.kind === "pick") setState({ step: "pick", stalls: next.stalls });
    else {
      setError(null);
      setState({ step: "create" });
    }
  }

  async function submitStall(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const name = stallName.trim();
    if (!name) {
      setError("Escribe el nombre del puesto.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      const created = await api.createOwnStall(name);
      navigate(ownerPagePath(created.public_id), { replace: true });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  useEffect(() => {
    document.title = "Entra a tu puesto · Marchante";
    api
      .ownerSession()
      .then((s) => go(s.stalls))
      .catch(() => setState({ step: "phone" }));
    // Once, on open: `go` only reads setters.
  }, []);

  // The resend countdown ticks only while it is shown.
  const waiting = state.step === "code" && resendWait(state.sentAt, now) > 0;
  useEffect(() => {
    if (!waiting) return;
    const id = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(id);
  }, [waiting]);

  async function sendCode(digits: string) {
    setBusy(true);
    setError(null);
    try {
      await api.requestCode(digits);
      const sentAt = Date.now();
      setNow(sentAt);
      setCode("");
      setState({ step: "code", digits, sentAt });
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  function submitPhone(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const digits = phoneDigits(phone);
    if (!digits) {
      setError(ENTRAR_ERRORS.number);
      return;
    }
    void sendCode(digits);
  }

  async function submitCode(event: FormEvent) {
    event.preventDefault();
    if (busy || state.step !== "code" || code.length !== CODE_LENGTH) return;
    setBusy(true);
    setError(null);
    try {
      const result = await api.verifyCode(state.digits, code);
      go(result.stalls);
    } catch (err) {
      setError(errorText(err));
    } finally {
      setBusy(false);
    }
  }

  if (state.step === "checking") {
    return (
      <main className="screen center">
        <p className="hint" aria-busy="true">
          Cargando…
        </p>
      </main>
    );
  }
  if (state.step === "pick") {
    return (
      <StallPicker
        stalls={state.stalls}
        onAdd={() => {
          setError(null);
          setState({ step: "create" });
        }}
      />
    );
  }
  if (state.step === "create") {
    return (
      <CreateStallStep name={stallName} error={error} busy={busy} onName={setStallName} onSubmit={submitStall} />
    );
  }
  if (state.step === "code") {
    return (
      <CodeStep
        digits={state.digits}
        code={code}
        error={error}
        busy={busy}
        wait={resendWait(state.sentAt, now)}
        onCode={(value) => setCode(codeDigits(value))}
        onSubmit={submitCode}
        onResend={() => void sendCode(state.digits)}
        onChangeNumber={() => {
          setError(null);
          setCode("");
          setState({ step: "phone" });
        }}
      />
    );
  }
  return <PhoneStep phone={phone} error={error} busy={busy} onPhone={setPhone} onSubmit={submitPhone} />;
}

function EntrarHeader() {
  return (
    <header className="entrar-header">
      <Wordmark className="wordmark-small" />
      <h1>Entra a tu puesto</h1>
    </header>
  );
}

function ErrorLine({ error }: { error: string | null }) {
  // Always mounted, so screen readers announce a new error.
  return <div role="alert">{error && <p className="notice error">{error}</p>}</div>;
}

export function PhoneStep(props: {
  phone: string;
  error: string | null;
  busy: boolean;
  onPhone: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
}) {
  return (
    <main className="screen entrar">
      <EntrarHeader />
      <form className="card entrar-form" onSubmit={props.onSubmit} noValidate>
        <label className="field">
          <span>Tu número de celular</span>
          <input
            type="tel"
            inputMode="numeric"
            autoComplete="tel-national"
            name="phone"
            maxLength={16}
            value={props.phone}
            aria-describedby="phone-help"
            onChange={(e) => props.onPhone(e.target.value)}
          />
        </label>
        <p id="phone-help" className="hint">
          10 dígitos
        </p>
        <ErrorLine error={props.error} />
        <button className="primary" type="submit" disabled={props.busy}>
          Mandarme el código
        </button>
        <p className="hint first-time">{FIRST_TIME_LINE}</p>
        <HelpButton step={HELP_STEPS.entrar} />
      </form>
    </main>
  );
}

export function CodeStep(props: {
  digits: string;
  code: string;
  error: string | null;
  busy: boolean;
  /** Seconds before another code can be asked for. */
  wait: number;
  onCode: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
  onResend: () => void;
  onChangeNumber: () => void;
}) {
  return (
    <main className="screen entrar">
      <EntrarHeader />
      <form className="card entrar-form" onSubmit={props.onSubmit} noValidate>
        <label className="field">
          <span>{codeSentText(props.digits)}</span>
          <input
            className="code-input"
            type="text"
            inputMode="numeric"
            autoComplete="one-time-code"
            pattern="[0-9]*"
            name="code"
            maxLength={CODE_LENGTH}
            value={props.code}
            onChange={(e) => props.onCode(e.target.value)}
          />
        </label>
        <ErrorLine error={props.error} />
        <button className="primary" type="submit" disabled={props.busy || props.code.length !== CODE_LENGTH}>
          Entrar
        </button>
        {/* Everything about the code in the same card (SPEC 11). */}
        <div className="entrar-links">
          <button type="button" className="link-button" disabled={props.busy || props.wait > 0} onClick={props.onResend}>
            No me llegó. Mandar otro
          </button>
          {props.wait > 0 && <p className="hint">{resendCountdown(props.wait)}</p>}
          <button type="button" className="link-button" onClick={props.onChangeNumber}>
            Cambiar número
          </button>
        </div>
        <HelpButton step={HELP_STEPS.entrar} />
      </form>
    </main>
  );
}

export function StallPicker({ stalls, onAdd }: { stalls: OwnedStall[]; onAdd?: () => void }) {
  return (
    <main className="screen entrar">
      <header className="entrar-header">
        <Wordmark className="wordmark-small" />
        <h1>Tus puestos</h1>
      </header>
      <ul className="entrar-stalls">
        {stalls.map((s) => (
          <li key={s.public_id}>
            <a className="entrar-stall" href={ownerPagePath(s.public_id)}>
              {s.name}
            </a>
          </li>
        ))}
      </ul>
      {/* SPEC 12: hidden once the owner has the most stalls allowed. */}
      {onAdd && canAddStall(stalls.length) && (
        <button type="button" className="secondary" onClick={onAdd}>
          {ADD_STALL_TEXT}
        </button>
      )}
    </main>
  );
}
