import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { classifyPayment } from "../lib/ageRule";
import { AnnouncementQueue } from "../lib/announcementQueue";
import { ApiError, api } from "../lib/api";
import {
  TICK_MS,
  connectionReducer,
  initialConnection,
  type ConnectionInput,
  type ConnectionState,
} from "../lib/connection";
import { formatMoney, formatTime } from "../lib/format";
import { browserSpeaker, speakNow, unlockAudio, warmUpVoices } from "../lib/speech";
import type { PaymentEvent } from "../lib/types";
import NotFound from "./NotFound";

const LIST_MAX = 50;
const RECONNECT_DELAY_MS = 3000;

interface ListedPayment extends PaymentEvent {
  offline: boolean;
}

export default function CajaPage() {
  const { token = "" } = useParams();
  const [stallName, setStallName] = useState<string | null>(null);
  const [notFound, setNotFound] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [active, setActive] = useState(false);
  const [conn, setConn] = useState<ConnectionState>(initialConnection);
  const [payments, setPayments] = useState<ListedPayment[]>([]);

  const queueRef = useRef<AnnouncementQueue>(new AnnouncementQueue(browserSpeaker));
  const connRef = useRef<ConnectionState>(initialConnection);
  const sourceRef = useRef<EventSource | null>(null);
  const lastIdRef = useRef<number | null>(null); // null until today's list is loaded
  const reconnectTimerRef = useRef<number | undefined>(undefined);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const connectRef = useRef<() => void>(() => undefined);

  useEffect(() => {
    document.title = "Caja · Marchante";
    warmUpVoices();
    api
      .cajaStall(token)
      .then((s) => setStallName(s.name))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) setNotFound(true);
        else setLoadError(err.message);
      });
  }, [token]);

  const dispatch = useCallback((input: ConnectionInput) => {
    const { state, effects } = connectionReducer(connRef.current, input);
    connRef.current = state;
    setConn(state);
    for (const effect of effects) {
      if (effect === "announceLost") queueRef.current.enqueueMessage("Sin conexión");
      if (effect === "announceRecovered") queueRef.current.enqueueMessage("Conexión recuperada");
      if (effect === "reconnect") {
        sourceRef.current?.close();
        sourceRef.current = null;
        window.clearTimeout(reconnectTimerRef.current);
        reconnectTimerRef.current = window.setTimeout(() => connectRef.current(), RECONNECT_DELAY_MS);
      }
    }
  }, []);

  const handlePayment = useCallback((event: PaymentEvent) => {
    if (lastIdRef.current === null || event.id > lastIdRef.current) lastIdRef.current = event.id;
    const queue = queueRef.current;
    const offline = classifyPayment(event) === "silent";
    if (offline) queue.markSeen(event.id);
    else queue.enqueuePayment(event.id, event.amount_centavos, event.bank_name);
    setPayments((current) => {
      if (current.some((p) => p.id === event.id)) return current;
      return [{ ...event, offline }, ...current].sort((a, b) => b.id - a.id).slice(0, LIST_MAX);
    });
  }, []);

  const connect = useCallback(async () => {
    dispatch({ type: "connect", now: Date.now() });
    if (lastIdRef.current === null) {
      try {
        const today = await api.cajaPayments(token);
        today.payments.forEach((p) => queueRef.current.markSeen(p.id));
        setPayments(today.payments.map((p) => ({ ...p, offline: false })));
        lastIdRef.current = today.last_payment_id;
      } catch {
        dispatch({ type: "error", now: Date.now() });
        return;
      }
    }
    sourceRef.current?.close();
    const source = new EventSource(api.cajaEventsUrl(token, lastIdRef.current ?? 0));
    sourceRef.current = source;
    const isCurrent = () => sourceRef.current === source;
    source.onopen = () => isCurrent() && dispatch({ type: "open", now: Date.now() });
    source.addEventListener("heartbeat", () => isCurrent() && dispatch({ type: "activity", now: Date.now() }));
    source.addEventListener("payment", (message) => {
      if (!isCurrent()) return;
      dispatch({ type: "activity", now: Date.now() });
      try {
        handlePayment(JSON.parse((message as MessageEvent<string>).data) as PaymentEvent);
      } catch {
        /* malformed event: ignore */
      }
    });
    source.onerror = () => {
      if (!isCurrent()) return;
      // Reconnect ourselves (with ?after=<last id>) instead of relying on the
      // browser's retry, so a silently dead connection and an error behave the same.
      source.close();
      dispatch({ type: "error", now: Date.now() });
    };
  }, [dispatch, handlePayment, token]);

  connectRef.current = () => void connect();

  const requestWakeLock = useCallback(async () => {
    try {
      if ("wakeLock" in navigator && !wakeLockRef.current) {
        const lock = await navigator.wakeLock.request("screen");
        wakeLockRef.current = lock;
        lock.addEventListener("release", () => {
          if (wakeLockRef.current === lock) wakeLockRef.current = null;
        });
      }
    } catch {
      /* not supported or denied (e.g. low battery): the on-screen note covers it */
    }
  }, []);

  // Runs inside the tap: speech and audio are only unlocked by a user gesture.
  function activate() {
    speakNow("Sonido activado");
    void unlockAudio();
    void requestWakeLock();
    setActive(true);
    void connect();
  }

  useEffect(() => {
    if (!active) return;
    const ticker = window.setInterval(() => dispatch({ type: "tick", now: Date.now() }), TICK_MS);
    const onVisible = () => {
      if (document.visibilityState === "visible") {
        void requestWakeLock();
        void unlockAudio();
      }
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(ticker);
      document.removeEventListener("visibilitychange", onVisible);
    };
  }, [active, dispatch, requestWakeLock]);

  useEffect(
    () => () => {
      sourceRef.current?.close();
      window.clearTimeout(reconnectTimerRef.current);
      void wakeLockRef.current?.release();
    },
    [],
  );

  if (notFound) return <NotFound />;

  if (!active) {
    return (
      <main className="screen center">
        <p className="eyebrow">Caja</p>
        <h1 className="stall-name">{stallName ?? (loadError ? "" : "Cargando…")}</h1>
        {loadError && <p className="error">{loadError}</p>}
        <button className="primary huge" onClick={activate} disabled={!stallName}>
          Activar sonido
        </button>
        <p className="hint">Toca una vez para que el celular diga cada pago en voz alta.</p>
      </main>
    );
  }

  const last = payments[0];
  const connected = conn.status === "connected";
  return (
    <main className="screen caja">
      <header className="caja-header">
        <span className="stall-name-small">{stallName}</span>
        <span className={`status ${connected ? "ok" : "down"}`} role="status" aria-live="polite">
          {connected ? "Conectado" : conn.status === "connecting" ? "Conectando…" : "Sin conexión"}
        </span>
      </header>

      <section className="last" aria-live="polite">
        {last ? (
          <>
            <p className="eyebrow">Último pago</p>
            <p className="last-amount">{formatMoney(last.amount_centavos)}</p>
            <p className="last-meta">
              {[last.bank_name, formatTime(last.received_at)].filter(Boolean).join(" · ")}
            </p>
            {last.offline && <p className="offline-tag">Llegó sin conexión</p>}
          </>
        ) : (
          <p className="waiting">Esperando pagos…</p>
        )}
      </section>

      <button
        className="primary"
        disabled={!last}
        onClick={() => last && queueRef.current.repeat(last.id, last.amount_centavos, last.bank_name)}
      >
        Repetir último
      </button>

      {payments.length > 0 && (
        <section>
          <h2 className="list-title">Pagos de hoy</h2>
          <ul className="payments">
            {payments.map((p) => (
              <li key={p.id}>
                <span className="amount">{formatMoney(p.amount_centavos)}</span>
                <span className="meta">
                  {p.bank_name ?? ""}
                  {p.offline && <em className="offline-tag"> Llegó sin conexión</em>}
                </span>
                <span className="time">{formatTime(p.received_at)}</span>
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="fixed-note">Mantén esta pantalla encendida y el celular conectado a la corriente.</p>
    </main>
  );
}
