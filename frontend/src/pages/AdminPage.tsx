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
      <StallList stalls={stalls ?? []} highlight={notice?.kind === "ok" ? stalls?.[0]?.public_id : undefined} />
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

function StallList({ stalls, highlight }: { stalls: AdminStall[]; highlight?: string }) {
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
          </li>
        ))}
      </ul>
    </section>
  );
}
