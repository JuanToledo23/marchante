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

/** `at`: the screen (URL hash) it belongs to; it is not shown on any other. */
type Notice = { kind: "error" | "ok"; text: string; at?: string } | null;

const currentHash = () => window.location.hash.replace(/^#/, "");

/** What the admin screen shows after sign-in (SPEC 11), kept in the URL hash. */
type AdminView = { screen: "list" } | { screen: "new" } | { screen: "stall"; publicId: string };

export function parseAdminHash(hash: string): AdminView {
  const h = hash.replace(/^#/, "");
  if (h === "nuevo") return { screen: "new" };
  if (h.startsWith("puesto/") && h.length > "puesto/".length) {
    return { screen: "stall", publicId: decodeURIComponent(h.slice("puesto/".length)) };
  }
  return { screen: "list" };
}

const stallHash = (publicId: string) => `#puesto/${encodeURIComponent(publicId)}`;

function useAdminView(): AdminView {
  const [view, setView] = useState<AdminView>(() => parseAdminHash(window.location.hash));
  useEffect(() => {
    const onHash = () => {
      setView(parseAdminHash(window.location.hash));
      window.scrollTo(0, 0);
    };
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  return view;
}

/**
 * Sign-in first ("Entrar"), checked once against the API. Then (SPEC 11) three
 * screens: "Puestos" (search and one row per stall), a stall's detail ("Abrir",
 * "Dueño", "Cuenta") and "Nuevo puesto". The search text survives going to a
 * stall and back.
 */
export default function AdminPage() {
  const [token, setToken] = useState("");
  const [tokenInput, setTokenInput] = useState(readStoredToken);
  const [stalls, setStalls] = useState<AdminStall[] | null>(null);
  const [checking, setChecking] = useState(false);
  const [notice, setNotice] = useState<Notice>(null);
  const [query, setQuery] = useState("");
  const view = useAdminView();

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

  const onError = (err: unknown) => {
    if (err instanceof ApiError && err.status === 401) signOut(err.message);
  };
  // A notice belongs to the screen it was shown on.
  const here = notice && (notice.at ?? currentHash()) === currentHash() ? notice : null;
  const replaceStall = (stall: AdminStall) =>
    setStalls((current) => (current ?? []).map((s) => (s.public_id === stall.public_id ? stall : s)));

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

  if (view.screen === "new") {
    return (
      <main className="screen admin">
        <BackLink />
        <NewStallForm
          token={token}
          onCreated={(stall) => {
            setStalls((current) => [stall, ...(current ?? []).filter((s) => s.public_id !== stall.public_id)]);
            setNotice({
              kind: "ok",
              text: `Listo: se creó «${stall.name}». Abre su Caja en el celular del puesto.`,
              at: stallHash(stall.public_id).slice(1),
            });
            window.location.hash = stallHash(stall.public_id);
          }}
          onError={(err) => {
            if (err instanceof ApiError && err.status === 401) signOut(err.message);
            else setNotice({ kind: "error", text: errorText(err), at: currentHash() });
          }}
          onStart={() => setNotice(null)}
        />
        <NoticeLine notice={here} />
      </main>
    );
  }

  if (view.screen === "stall") {
    const stall = (stalls ?? []).find((s) => s.public_id === view.publicId);
    return (
      <main className="screen admin">
        <BackLink />
        <NoticeLine notice={here} />
        {stall ? (
          <StallDetail token={token} stall={stall} onChanged={replaceStall} onError={onError} />
        ) : (
          <p className="card">No encontramos ese puesto.</p>
        )}
      </main>
    );
  }

  return (
    <main className="screen admin">
      <header className="admin-header">
        <div>
          <p className="eyebrow">Marchante</p>
          <h1>Puestos</h1>
        </div>
        <button type="button" className="link-button" onClick={() => signOut()}>
          Cambiar token
        </button>
      </header>
      <NoticeLine notice={here} />
      <StallList stalls={stalls ?? []} query={query} onQuery={setQuery} />
    </main>
  );
}

/** Back to the list; the list keeps its search text (it lives in the page). */
function BackLink() {
  return (
    <a className="link-button admin-back" href="#">
      ← Volver
    </a>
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
      <h1>Nuevo puesto</h1>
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

// --- The list -------------------------------------------------------------------

/** Active or legacy with a QR: the cartel, QR page and Caja work (as the server's `can_charge`). */
export function adminCanCharge(stall: AdminStall): boolean {
  return (stall.bank_status === "active" || stall.bank_status === "legacy") && stall.has_qr;
}

export type ChipTone = "ok" | "review" | "error" | "none" | "demo";

/** The status chip of a row (SPEC 11). */
export function stallChip(stall: AdminStall): { label: string; tone: ChipTone } {
  if (stall.is_demo) return { label: "Demostración", tone: "demo" };
  if (adminCanCharge(stall)) return { label: "Puede cobrar", tone: "ok" };
  if (stall.bank_status === "pending" || stall.bank_status === "processing") return { label: "En revisión", tone: "review" };
  if (stall.bank_status === "error") return { label: "Con error", tone: "error" };
  return { label: "Sin cuenta", tone: "none" };
}

function StatusChip({ stall }: { stall: AdminStall }) {
  const chip = stallChip(stall);
  return <span className={`chip chip-${chip.tone}`}>{chip.label}</span>;
}

const fold = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase();

/** Stalls whose name (ignoring case and accents) or owner phone contains what was typed. */
export function filterStalls(stalls: AdminStall[], query: string): AdminStall[] {
  const q = fold(query.trim());
  if (!q) return stalls;
  // Only digits typed: also the owner phone.
  const digits = /^[\d\s]+$/.test(q) ? q.replace(/\s/g, "") : "";
  return stalls.filter((s) => fold(s.name).includes(q) || (digits !== "" && (s.owner_phone ?? "").includes(digits)));
}

/** "•••• 5678": never the whole number on the list. */
export function maskPhone(phone: string | null): string | null {
  return phone ? `•••• ${phone.slice(-4)}` : null;
}

function StallList(props: { stalls: AdminStall[]; query: string; onQuery: (q: string) => void }) {
  const shown = filterStalls(props.stalls, props.query);
  return (
    <>
      <section className="card admin-list" aria-label="Lista de puestos">
        <a className="primary button-link" href="#nuevo">
          Nuevo puesto
        </a>
        <label className="field">
          <span>Buscar por nombre o celular</span>
          <input type="search" value={props.query} onChange={(e) => props.onQuery(e.target.value)} />
        </label>
        {props.stalls.length === 0 && <p className="hint">Todavía no hay puestos.</p>}
        {props.stalls.length > 0 && shown.length === 0 && <p className="hint">Ningún puesto coincide.</p>}
        <ul className="admin-rows">
          {shown.map((s) => (
            <li key={s.public_id}>
              <a className="admin-row" href={stallHash(s.public_id)}>
                <span className="admin-row-name">{s.name}</span>
                <span className="admin-row-meta">
                  <StatusChip stall={s} />
                  {s.owner_phone && (
                    <span className="admin-row-phone">
                      <span className="visually-hidden">Celular que termina en </span>
                      <span aria-hidden="true">{maskPhone(s.owner_phone)}</span>
                      <span className="visually-hidden">{s.owner_phone.slice(-4)}</span>
                    </span>
                  )}
                </span>
              </a>
            </li>
          ))}
        </ul>
      </section>
    </>
  );
}

// --- One stall --------------------------------------------------------------------

/** "Abrir", "Dueño" and "Cuenta" (SPEC 11): only the actions that apply to this stall. */
export function StallDetail(props: {
  token: string;
  stall: AdminStall;
  onChanged: (stall: AdminStall) => void;
  onError: (err: unknown) => void;
}) {
  const { stall } = props;
  const canCharge = adminCanCharge(stall);
  // Relative links: they follow the host and port this page is open on.
  const links = canCharge
    ? [
        { label: "Página del QR", href: stall.qr_path },
        { label: "Cartel", href: `/cartel/${stall.public_id}` },
        { label: "Caja", href: stall.caja_path },
        // With an owner phone the owner link only says "ahora con tu celular".
        ...(stall.owner_phone ? [] : [{ label: "Panel del dueño", href: stall.owner_path }]),
      ]
    : [];
  return (
    <>
      <header className="admin-detail-header">
        <h1>{stall.name}</h1>
        <StatusChip stall={stall} />
      </header>
      {links.length > 0 && (
        <section className="card" aria-labelledby="abrir-title">
          <h2 id="abrir-title">Abrir</h2>
          <div className="admin-open">
            {links.map((l) => (
              <a key={l.label} className="secondary button-link" href={l.href} target="_blank" rel="noopener noreferrer">
                {l.label}
              </a>
            ))}
          </div>
        </section>
      )}
      <section className="card" aria-labelledby="dueno-title">
        <h2 id="dueno-title">Dueño</h2>
        {!stall.is_demo && (
          <OwnerPhone token={props.token} stall={stall} onChanged={props.onChanged} onError={props.onError} />
        )}
        {!stall.owner_phone && (
          <RenewOwnerLink token={props.token} stall={stall} onRenewed={props.onChanged} onError={props.onError} />
        )}
      </section>
      <section className="card" aria-labelledby="cuenta-title">
        <h2 id="cuenta-title">Cuenta</h2>
        <BankStatusLine stall={stall} />
      </section>
    </>
  );
}

/**
 * "Renovar enlace del dueño" (SPEC 06 section 3): after a confirmation, a new
 * owner link; the old one stops working at once. The new link is shown here
 * once, and the "Panel del dueño" link points at it from now on.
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
 * "Desbloquear códigos" forgets the phone's code requests and checks (ADR-54),
 * for an owner who hit a limit. Never shown for the demo stall.
 */
export const SESSIONS_REVOKED = "Listo. Tendrá que entrar otra vez con su celular.";
export const CODES_UNBLOCKED = "Listo. Ya puede pedir un código.";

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

  async function act(action: () => Promise<unknown>, doneText: string) {
    setBusy(true);
    setError(null);
    setDone(null);
    try {
      await action();
      setDone(doneText);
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
        <button
          type="button"
          className="link-button"
          disabled={busy}
          onClick={() => void act(() => api.revokeOwnerSessions(props.token, stall.public_id), SESSIONS_REVOKED)}
        >
          Cerrar sesión en todos sus celulares
        </button>
      )}
      {stall.owner_phone && (
        <button
          type="button"
          className="link-button"
          disabled={busy}
          onClick={() => void act(() => api.unblockLoginCodes(props.token, stall.public_id), CODES_UNBLOCKED)}
        >
          Desbloquear códigos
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

/** SPEC 10: the stall's bank account as a chip (SPEC 11), then its bank and pey's message. */
const BANK_STATUS_CHIP: Record<AdminStall["bank_status"], { label: string; tone: ChipTone }> = {
  legacy: { label: "De la plataforma (legacy)", tone: "ok" },
  none: { label: "Sin registrar", tone: "none" },
  pending: { label: "Pendiente", tone: "review" },
  processing: { label: "En registro con Banxico", tone: "review" },
  active: { label: "Activa", tone: "ok" },
  error: { label: "Error", tone: "error" },
};

export function BankStatusLine({ stall }: { stall: AdminStall }) {
  const chip = BANK_STATUS_CHIP[stall.bank_status] ?? { label: stall.bank_status, tone: "none" as const };
  const detail = [stall.bank_name, stall.clabe_last4 ? `termina en ${stall.clabe_last4}` : null].filter(Boolean).join(" · ");
  return (
    <div className="admin-bank">
      <span className={`chip chip-${chip.tone}`}>{chip.label}</span>
      {detail && <p>{detail}</p>}
      {/* pey's reason: an error, or a refused submission that left the status as it was (ADR-48). */}
      {stall.bank_error_message && <p>pey: {stall.bank_error_message}</p>}
    </div>
  );
}
