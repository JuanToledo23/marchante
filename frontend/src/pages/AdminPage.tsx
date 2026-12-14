import { useEffect, useRef, useState, type FormEvent } from "react";
import { ApiError, api, type AdminStall } from "../lib/api";

const TOKEN_KEY = "marchante.adminToken";
const GENERIC_ERROR = "Algo salió mal. Intenta de nuevo.";

function readStoredToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

function storeToken(value: string): void {
  try {
    if (value) sessionStorage.setItem(TOKEN_KEY, value);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* private mode: the token then lives in memory only */
  }
}

function errorText(err: unknown): string {
  return err instanceof ApiError ? err.message : GENERIC_ERROR;
}

type Notice = { kind: "error" | "ok"; text: string } | null;

/**
 * Two steps, one primary action each: first the admin token ("Entrar"), checked
 * once against the API; then the "Nuevo puesto" form and the list of stalls.
 */
export default function AdminPage() {
  const [token, setToken] = useState("");
  const [tokenInput, setTokenInput] = useState(readStoredToken);
  const [stalls, setStalls] = useState<AdminStall[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);

  const checkedStoredToken = useRef(false);

  useEffect(() => {
    document.title = "Administración · Marchante";
    // A token kept from earlier in this browser session is verified once on open.
    if (checkedStoredToken.current) return;
    checkedStoredToken.current = true;
    const stored = readStoredToken();
    if (stored) void signIn(stored);
  });

  async function signIn(candidate: string) {
    setChecking(true);
    setNotice(null);
    try {
      const list = await api.listStalls(candidate);
      setToken(candidate);
      setStalls(list);
      storeToken(candidate);
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) storeToken("");
      setNotice({ kind: "error", text: errorText(err) });
    } finally {
      setChecking(false);
    }
  }

  function signOut(text?: string) {
    storeToken("");
    setToken("");
    setStalls(null);
    setTokenInput("");
    setNotice(text ? { kind: "error", text } : null);
  }

  if (!token) {
    return (
      <main className="screen admin">
        <p className="eyebrow">Marchante</p>
        <h1>Administración</h1>
        <form
          className="card"
          onSubmit={(e) => {
            e.preventDefault();
            if (tokenInput.trim() && !checking) void signIn(tokenInput.trim());
          }}
        >
          <label className="field">
            <span>Token de administrador</span>
            <input
              type="password"
              name="admin-token"
              autoComplete="current-password"
              value={tokenInput}
              onChange={(e) => setTokenInput(e.target.value)}
            />
          </label>
          <button className="primary" type="submit" disabled={!tokenInput.trim() || checking}>
            {checking ? "Verificando…" : "Entrar"}
          </button>
        </form>
        <NoticeLine notice={notice} />
      </main>
    );
  }

  return (
    <main className="screen admin">
      <p className="eyebrow">Marchante</p>
      <h1>Puestos</h1>
      <NewStallForm
        token={token}
        onCreated={(stall) => {
          setStalls((current) => [stall, ...(current ?? []).filter((s) => s.public_id !== stall.public_id)]);
          setNotice({ kind: "ok", text: `Listo: se creó «${stall.name}». Abre su Caja en el celular del puesto.` });
        }}
        onError={(err) => {
          if (err instanceof ApiError && err.status === 401) signOut(err.message);
          else setNotice({ kind: "error", text: errorText(err) });
        }}
        onStart={() => setNotice(null)}
      />
      <NoticeLine notice={notice} />
      <StallList
        token={token}
        stalls={stalls ?? []}
        highlight={notice?.kind === "ok" ? stalls?.[0]?.public_id : undefined}
        onRenewed={(stall) =>
          setStalls((current) => (current ?? []).map((s) => (s.public_id === stall.public_id ? stall : s)))
        }
        onError={(err) => {
          if (err instanceof ApiError && err.status === 401) signOut(err.message);
        }}
      />
      <button type="button" className="link-button" onClick={() => signOut()}>
        Cambiar token
      </button>
    </main>
  );
}

function NoticeLine({ notice }: { notice: Notice }) {
  // Always mounted, so screen readers announce changes to it.
  return (
    <div role={notice?.kind === "error" ? "alert" : "status"} aria-live="polite">
      {notice && <p className={`notice ${notice.kind}`}>{notice.text}</p>}
    </div>
  );
}

function NewStallForm(props: {
  token: string;
  onCreated: (stall: AdminStall) => void;
  onError: (err: unknown) => void;
  onStart: () => void;
}) {
  const [name, setName] = useState("");
  const [holder, setHolder] = useState("");
  const [busy, setBusy] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    props.onStart();
    try {
      const stall = await api.createStall(props.token, name.trim(), holder.trim());
      setName("");
      setHolder("");
      props.onCreated(stall);
    } catch (err) {
      props.onError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form onSubmit={submit} className="card" aria-busy={busy}>
      <h2>Nuevo puesto</h2>
      <label className="field">
        <span>Nombre del puesto</span>
        <input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
      </label>
      <label className="field">
        <span>Nombre del titular de la cuenta (opcional)</span>
        <input maxLength={120} value={holder} onChange={(e) => setHolder(e.target.value)} />
      </label>
      <button className="primary" type="submit" disabled={!name.trim() || busy}>
        {busy ? "Creando QR…" : "Crear puesto"}
      </button>
    </form>
  );
}

function StallList(props: {
  token: string;
  stalls: AdminStall[];
  highlight?: string;
  onRenewed: (stall: AdminStall) => void;
  onError: (err: unknown) => void;
}) {
  const { stalls, highlight } = props;
  if (stalls.length === 0) return <p className="hint">Todavía no hay puestos.</p>;
  return (
    <section aria-labelledby="stalls-title">
      <h2 id="stalls-title" className="eyebrow">
        Puestos creados
      </h2>
      <ul className="stall-list">
        {stalls.map((s) => (
          <li key={s.public_id} className={`card${s.public_id === highlight ? " new" : ""}`}>
            <strong>{s.name}</strong>
            <BankStatusLine stall={s} />
            {/* Relative links: they follow the host and port this page is open on. */}
            <a href={s.qr_path} target="_blank" rel="noopener noreferrer">
              Página del QR
            </a>
            <a href={s.caja_path} target="_blank" rel="noopener noreferrer">
              Caja (privado)
            </a>
            <a href={s.owner_path} target="_blank" rel="noopener noreferrer">
              Dueño (privado)
            </a>
            <a href={`/cartel/${s.public_id}`} target="_blank" rel="noopener noreferrer">
              Cartel
            </a>
            <RenewOwnerLink token={props.token} stall={s} onRenewed={props.onRenewed} onError={props.onError} />
            {!s.is_demo && (
              <OwnerPhone token={props.token} stall={s} onChanged={props.onRenewed} onError={props.onError} />
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

/**
 * "Renovar enlace del dueño" (SPEC 06 section 3): after a confirmation, a new
 * owner link; the old one stops working at once. The new link is shown here
 * once, and the card's "Dueño (privado)" link points at it from now on.
 */
function RenewOwnerLink(props: {
  token: string;
  stall: AdminStall;
  onRenewed: (stall: AdminStall) => void;
  onError: (err: unknown) => void;
}) {
  const [step, setStep] = useState<"idle" | "confirm" | "busy">("idle");
  const [renewedPath, setRenewedPath] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  async function renew() {
    setStep("busy");
    setError(null);
    try {
      const stall = await api.renewOwnerLink(props.token, props.stall.public_id);
      setRenewedPath(stall.owner_path);
      props.onRenewed(stall);
    } catch (err) {
      setError(errorText(err));
      props.onError(err);
    } finally {
      setStep("idle");
    }
  }

  return (
    <div className="renew">
      {step === "confirm" ? (
        <div className="renew-confirm" role="alertdialog" aria-labelledby={`renew-${props.stall.public_id}`}>
          <p id={`renew-${props.stall.public_id}`}>El enlace anterior dejará de servir. ¿Renovar?</p>
          <button type="button" className="secondary danger" onClick={() => void renew()}>
            Renovar
          </button>
          <button type="button" className="link-button" onClick={() => setStep("idle")}>
            Cancelar
          </button>
        </div>
      ) : (
        <button type="button" className="link-button" disabled={step === "busy"} onClick={() => setStep("confirm")}>
          Renovar enlace del dueño
        </button>
      )}
      {/* Only while there is something to say: the page's own status line stays the one status. */}
      {renewedPath && (
        <div className="notice ok renewed" aria-live="polite">
          <p>
            Enlace nuevo del dueño:{" "}
            <a href={renewedPath} target="_blank" rel="noopener noreferrer">
              {window.location.origin + renewedPath}
            </a>
          </p>
          {/* The Caja links did not change; whoever had the old owner link may have copied them. */}
          <p className="renewed-note">Revisa también Celulares y borra los que no reconozcas.</p>
        </div>
      )}
      {error && <p className="notice error">{error}</p>}
    </div>
  );
}

/**
 * "Celular del dueño" (SPEC 09): with a phone, the owner logs in at /entrar and
 * the owner link stops opening the panel; "Quitar celular" makes it work again,
 * under a new link, and closes the owner's sessions. "Cerrar sesión en todos sus
 * celulares" is for a lost phone: the owner logs in again, the phone stays.
 * Never shown for the demo stall.
 */
export const SESSIONS_REVOKED = "Listo. Tendrá que entrar otra vez con su celular.";

export function OwnerPhone(props: {
  token: string;
  stall: AdminStall;
  onChanged: (stall: AdminStall) => void;
  onError: (err: unknown) => void;
}) {
  const { stall } = props;
  const [phone, setPhone] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [done, setDone] = useState<string | null>(null);
  const inputId = `owner-phone-${stall.public_id}`;

  async function run(action: () => Promise<AdminStall>) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      props.onChanged(await action());
      setPhone("");
    } catch (err) {
      setError(errorText(err));
      props.onError(err);
    } finally {
      setBusy(false);
    }
  }

  async function revokeSessions() {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await api.revokeOwnerSessions(props.token, stall.public_id);
      setDone(SESSIONS_REVOKED);
    } catch (err) {
      setError(errorText(err));
      props.onError(err);
    } finally {
      setBusy(false);
    }
  }

  return (
    <form
      className="owner-phone"
      onSubmit={(e) => {
        e.preventDefault();
        if (phone.trim() && !busy) void run(() => api.linkOwnerPhone(props.token, stall.public_id, phone.trim()));
      }}
    >
      <label className="field" htmlFor={inputId}>
        <span>Celular del dueño</span>
      </label>
      {stall.owner_phone && <p>Ahora: {stall.owner_phone}</p>}
      <div className="owner-phone-row field">
        <input
          id={inputId}
          type="tel"
          inputMode="numeric"
          autoComplete="off"
          maxLength={16}
          placeholder="10 dígitos"
          value={phone}
          onChange={(e) => setPhone(e.target.value)}
        />
        <button type="submit" className="secondary" disabled={busy || !phone.trim()}>
          Guardar
        </button>
      </div>
      {stall.owner_phone && (
        <button
          type="button"
          className="link-button"
          disabled={busy}
          onClick={() => void run(() => api.unlinkOwnerPhone(props.token, stall.public_id))}
        >
          Quitar celular
        </button>
      )}
      {stall.owner_phone && (
        <button type="button" className="link-button" disabled={busy} onClick={() => void revokeSessions()}>
          Cerrar sesión en todos sus celulares
        </button>
      )}
      {done && (
        <p className="notice ok" role="status">
          {done}
        </p>
      )}
      {error && <p className="notice error">{error}</p>}
    </form>
  );
}

/** SPEC 10: the stall's bank account, and pey's error message when it failed. */
const BANK_STATUS_TEXT: Record<AdminStall["bank_status"], string> = {
  legacy: "Cuenta: la de la plataforma (legacy)",
  none: "Cuenta: sin registrar",
  pending: "Cuenta: pendiente",
  processing: "Cuenta: en registro con Banxico",
  active: "Cuenta: activa",
  error: "Cuenta: error",
};

export function BankStatusLine({ stall }: { stall: AdminStall }) {
  const detail = [stall.bank_name, stall.clabe_last4 ? `termina en ${stall.clabe_last4}` : null].filter(Boolean).join(" · ");
  return (
    <p className="hint admin-bank">
      {BANK_STATUS_TEXT[stall.bank_status] ?? stall.bank_status}
      {detail && ` (${detail})`}
      {stall.bank_status === "error" && stall.bank_error_message && <> — pey: {stall.bank_error_message}</>}
      {/* A refused submission leaves the status as it was, with pey's reason (ADR-48). */}
      {stall.bank_status !== "error" && stall.bank_error_message && <> — {stall.bank_error_message}</>}
    </p>
  );
}
