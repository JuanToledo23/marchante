import { useCallback, useEffect, useState, type FormEvent } from "react";
import { ApiError, api, type AdminStall } from "../lib/api";

const TOKEN_KEY = "marchante.adminToken";

function readToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

export default function AdminPage() {
  const [token, setToken] = useState(readToken);
  const [stalls, setStalls] = useState<AdminStall[] | null>(null);
  const [name, setName] = useState("");
  const [holder, setHolder] = useState("");
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<{ kind: "error" | "ok"; text: string } | null>(null);

  useEffect(() => {
    document.title = "Admin · Marchante";
  }, []);

  const load = useCallback(async (adminToken: string) => {
    if (!adminToken) return setStalls(null);
    try {
      setStalls(await api.listStalls(adminToken));
    } catch (err) {
      setStalls(null);
      setMessage({ kind: "error", text: err instanceof ApiError ? err.message : "Algo salió mal." });
    }
  }, []);

  useEffect(() => {
    void load(token);
  }, [load, token]);

  function saveToken(value: string) {
    setToken(value);
    setMessage(null);
    try {
      sessionStorage.setItem(TOKEN_KEY, value);
    } catch {
      /* private mode: keep it in memory only */
    }
  }

  async function create(event: FormEvent) {
    event.preventDefault();
    if (!name.trim() || busy) return;
    setBusy(true);
    setMessage(null);
    try {
      const stall = await api.createStall(token, name.trim(), holder.trim());
      setName("");
      setHolder("");
      setMessage({ kind: "ok", text: `Listo: se creó «${stall.name}».` });
      await load(token);
    } catch (err) {
      setMessage({ kind: "error", text: err instanceof ApiError ? err.message : "Algo salió mal." });
    } finally {
      setBusy(false);
    }
  }

  return (
    <main className="screen admin">
      <h1>Puestos</h1>

      <label className="field">
        <span>Token de administrador</span>
        <input
          type="password"
          autoComplete="off"
          value={token}
          onChange={(e) => saveToken(e.target.value)}
        />
      </label>

      <form onSubmit={create} className="card">
        <h2>Nuevo puesto</h2>
        <label className="field">
          <span>Nombre del puesto</span>
          <input required maxLength={80} value={name} onChange={(e) => setName(e.target.value)} />
        </label>
        <label className="field">
          <span>Nombre del titular de la cuenta (opcional)</span>
          <input maxLength={120} value={holder} onChange={(e) => setHolder(e.target.value)} />
        </label>
        <button className="primary" type="submit" disabled={!token || !name.trim() || busy}>
          {busy ? "Creando…" : "Crear puesto"}
        </button>
      </form>

      {message && (
        <p className={message.kind === "error" ? "error" : "ok"} role="status">
          {message.text}
        </p>
      )}

      {stalls && stalls.length > 0 && (
        <ul className="stall-list">
          {stalls.map((s) => (
            <li key={s.public_id} className="card">
              <strong>{s.name}</strong>
              <a href={s.qr_url} target="_blank" rel="noreferrer">
                Página del QR
              </a>
              <a href={s.caja_url} target="_blank" rel="noreferrer">
                Caja (privado)
              </a>
            </li>
          ))}
        </ul>
      )}
      {stalls && stalls.length === 0 && <p className="hint">Todavía no hay puestos.</p>}
    </main>
  );
}
