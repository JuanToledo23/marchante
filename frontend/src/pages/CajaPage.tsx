import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { classifyPayment } from "../lib/ageRule";
import {
  KEYPAD_START,
  PAID_RETURN_MS,
  CHARGE_TEXT,
  afterPayment,
  afterTick,
  amountError,
  localExpiry,
  pressKey,
  typedCentavos,
  type ChargeScreen,
  type KeypadKey,
} from "../lib/amountCharge";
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
import { isCounted, pilonFromEvent } from "../lib/pilon";
import { NotificationSounds } from "../lib/notificationSounds";
import { registerServiceWorker } from "../lib/serviceWorker";
import {
  browserSpeaker,
  primeSpeech,
  speakNow,
  stopSpeech,
  suspendAudio,
  unlockAudio,
  warmUpVoices,
} from "../lib/speech";
import type { PaymentEvent } from "../lib/types";
import { MESSAGE_CLIPS, VoiceBank, chalanSpeaker, webAudioOutput } from "../lib/voiceBank";
import { GiftIcon } from "../components/Icons";
import InstallInvite from "../components/InstallInvite";
import Wordmark from "../components/Wordmark";
import { ChargeCode, ChargeExpired, ChargeKeypad, ChargePaid, RepeatNotice } from "./CajaCharge";
import NotFound from "./NotFound";
import { NotReadyScreen } from "./SetupScreens";

const LIST_MAX = 50;
const RECONNECT_DELAY_MS = 3000;

interface ListedPayment extends PaymentEvent {
  /** Arrived more than 120 s late: listed with "Llegó sin conexión", never spoken. */
  offline: boolean;
  /** Arrived while this page was open and was spoken (not from the initial list). */
  live: boolean;
}

type StallLoad =
  | { state: "loading" }
  | { state: "ready"; name: string; device: number }
  | { state: "error"; message: string }
  | { state: "notFound" }
  /** This phone's link was switched off or deleted by the owner (SPEC 06 section 2.2). */
  | { state: "noAccess" }
  /** SPEC 10: the stall's bank account is not active yet (409). */
  | { state: "notReady" };

const isNoAccess = (err: unknown) => err instanceof ApiError && err.status === 403;

export default function CajaPage() {
  const { token = "" } = useParams();
  const [stall, setStall] = useState<StallLoad>({ state: "loading" });
  const [active, setActive] = useState(false);
  const [conn, setConn] = useState<ConnectionState>(initialConnection);
  const [payments, setPayments] = useState<ListedPayment[]>([]);
  // "Cobrar con monto" (SPEC 12): null is the Caja's main screen.
  const [charge, setCharge] = useState<ChargeScreen | null>(null);
  const [repeatNotice, setRepeatNotice] = useState(false);
  const [clockNow, setClockNow] = useState(() => Date.now());

  // The Chalán's recorded voice; without its manifest, the phone's voice as before.
  const voiceRef = useRef<VoiceBank | null>(null);
  voiceRef.current ??= new VoiceBank(webAudioOutput());
  const voice = voiceRef.current;
  // The payment and pilón sounds; the synthesized bell when one cannot play.
  const soundsRef = useRef<NotificationSounds | null>(null);
  soundsRef.current ??= new NotificationSounds(webAudioOutput());
  const sounds = soundsRef.current;
  const queueRef = useRef<AnnouncementQueue | null>(null);
  queueRef.current ??= new AnnouncementQueue(chalanSpeaker(voice, { ...browserSpeaker, chime: (kind) => sounds.chime(kind) }));
  const queue = queueRef.current;
  const connRef = useRef<ConnectionState>(initialConnection);
  const sourceRef = useRef<EventSource | null>(null);
  const lastIdRef = useRef<number | null>(null); // null until today's list is loaded
  const reconnectTimerRef = useRef<number | undefined>(undefined);
  const wakeLockRef = useRef<WakeLockSentinel | null>(null);
  const connectRef = useRef<() => void>(() => undefined);
  // No access: nothing reconnects, nothing is said, until the owner switches it on.
  const deniedRef = useRef(false);
  const activeRef = useRef(false);
  activeRef.current = active;

  const loadStall = useCallback(() => {
    setStall({ state: "loading" });
    api
      .cajaStall(token)
      .then((s) => setStall({ state: "ready", name: s.name, device: s.device_number }))
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) setStall({ state: "notFound" });
        else if (err instanceof ApiError && err.status === 409) setStall({ state: "notReady" });
        else if (isNoAccess(err)) {
          deniedRef.current = true;
          setStall({ state: "noAccess" });
        } else setStall({ state: "error", message: err instanceof ApiError ? err.message : "No se pudo cargar la Caja." });
      });
  }, [token]);

  // Opens without internet once installed (SPEC 06 section 5).
  useEffect(() => registerServiceWorker("/caja/"), []);

  useEffect(() => {
    document.title = "Caja · Marchante";
    warmUpVoices();
    loadStall();
  }, [loadStall]);

  useEffect(() => {
    void voice.load();
  }, [voice]);

  const dispatch = useCallback(
    (input: ConnectionInput) => {
      const { state, effects } = connectionReducer(connRef.current, input);
      connRef.current = state;
      setConn(state);
      for (const effect of effects) {
        if (effect === "announceLost") queue.enqueueMessage("Sin conexión", MESSAGE_CLIPS.lost);
        if (effect === "announceRecovered") queue.enqueueMessage("Conexión recuperada", MESSAGE_CLIPS.recovered);
        if (effect === "reconnect") {
          sourceRef.current?.close();
          sourceRef.current = null;
          window.clearTimeout(reconnectTimerRef.current);
          reconnectTimerRef.current = window.setTimeout(() => connectRef.current(), RECONNECT_DELAY_MS);
        }
      }
    },
    [queue],
  );

  /** Stop everything: the stream, reconnecting, the voice and the sounds. */
  const loseAccess = useCallback(() => {
    if (deniedRef.current) return;
    deniedRef.current = true;
    sourceRef.current?.close();
    sourceRef.current = null;
    window.clearTimeout(reconnectTimerRef.current);
    queue.clear();
    stopSpeech();
    suspendAudio();
    connRef.current = initialConnection;
    setConn(initialConnection);
    setStall({ state: "noAccess" });
  }, [queue]);

  const handlePayment = useCallback(
    (event: PaymentEvent) => {
      if (lastIdRef.current === null || event.id > lastIdRef.current) lastIdRef.current = event.id;
      const offline = classifyPayment(event) === "silent";
      if (offline) queue.markSeen(event.id);
      else queue.enqueuePayment(event.id, event.amount_centavos, event.bank_name, pilonFromEvent(event));
      // SPEC 12: the code on screen was paid; a code paid twice is said on every Caja.
      setCharge((current) => afterPayment(current, event));
      if (event.amount_charge_repeat) setRepeatNotice(true);
      setPayments((current) => {
        if (current.some((p) => p.id === event.id)) return current;
        return [{ ...event, offline, live: !offline }, ...current].sort((a, b) => b.id - a.id).slice(0, LIST_MAX);
      });
    },
    [queue],
  );

  const connect = useCallback(async () => {
    if (deniedRef.current) return;
    dispatch({ type: "connect", now: Date.now() });
    if (lastIdRef.current === null) {
      try {
        const today = await api.cajaPayments(token);
        today.payments.forEach((p) => queue.markSeen(p.id));
        setPayments(today.payments.map((p) => ({ ...p, offline: false, live: false })));
        lastIdRef.current = today.last_payment_id;
      } catch (err) {
        if (isNoAccess(err)) loseAccess();
        else dispatch({ type: "error", now: Date.now() });
        return;
      }
    }
    if (deniedRef.current) return;
    sourceRef.current?.close();
    const source = new EventSource(api.cajaEventsUrl(token, lastIdRef.current ?? 0));
    sourceRef.current = source;
    const isCurrent = () => sourceRef.current === source;
    source.onopen = () => isCurrent() && dispatch({ type: "open", now: Date.now() });
    source.addEventListener("heartbeat", () => isCurrent() && dispatch({ type: "activity", now: Date.now() }));
    // The owner switched this phone off or deleted it: the server ends the stream.
    source.addEventListener("revoked", () => isCurrent() && loseAccess());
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
      // A refused stream looks like any other error to EventSource: ask why.
      api.cajaStall(token).catch((err) => isNoAccess(err) && loseAccess());
    };
  }, [dispatch, handlePayment, loseAccess, queue, token]);

  /** "Intentar de nuevo", and the page coming back into view: switched on again? */
  const retryAccess = useCallback(async () => {
    try {
      const s = await api.cajaStall(token);
      deniedRef.current = false;
      setStall({ state: "ready", name: s.name, device: s.device_number });
      if (activeRef.current) {
        void unlockAudio(); // inside the tap when it came from the button
        void connect();
      }
    } catch {
      /* still no access, or no internet: stay on this screen */
    }
  }, [connect, token]);

  useEffect(() => {
    if (stall.state !== "noAccess") return;
    const onVisible = () => document.visibilityState === "visible" && void retryAccess();
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [stall.state, retryAccess]);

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
    if (voice.ready) {
      void unlockAudio(); // creates the AudioContext now, inside the tap
      sounds.load();
      // The Chalán's greeting replaces "Sonido activado" (the phone's voice
      // says that only if the greeting cannot play). A silent utterance still
      // unlocks the phone's voice for any announcement that falls back to it.
      primeSpeech();
      voice.preloadFixed();
      queue.enqueueMessage("Sonido activado", MESSAGE_CLIPS.greeting);
    } else {
      speakNow("Sonido activado");
      void unlockAudio();
      sounds.load();
      voice.preloadFixed(); // in case the manifest is still on its way
    }
    void requestWakeLock();
    setActive(true);
    void connect();
  }

  useEffect(() => {
    if (!active) return;
    const ticker = window.setInterval(() => !deniedRef.current && dispatch({ type: "tick", now: Date.now() }), TICK_MS);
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

  // The code's countdown, once a second while it is on screen.
  const showingCode = charge?.screen === "code";
  useEffect(() => {
    if (!showingCode) return;
    const id = window.setInterval(() => {
      const now = Date.now();
      setClockNow(now);
      setCharge((current) => afterTick(current, now));
    }, 1000);
    return () => window.clearInterval(id);
  }, [showingCode]);

  // "Cobrado" goes back to the Caja's main screen by itself.
  const showingPaid = charge?.screen === "paid";
  useEffect(() => {
    if (!showingPaid) return;
    const id = window.setTimeout(() => setCharge(null), PAID_RETURN_MS);
    return () => window.clearTimeout(id);
  }, [showingPaid]);

  function pressChargeKey(key: KeypadKey) {
    setCharge((current) =>
      current?.screen === "keypad" && !current.busy ? { ...current, typed: pressKey(current.typed, key), error: null } : current,
    );
  }

  async function createCharge() {
    if (charge?.screen !== "keypad" || charge.busy) return;
    const problem = amountError(charge.typed);
    const centavos = typedCentavos(charge.typed);
    if (problem || centavos === null) {
      setCharge({ ...charge, error: problem ?? CHARGE_TEXT.amountError });
      return;
    }
    if (connRef.current.status === "disconnected") return;
    const typed = charge.typed;
    setCharge({ screen: "keypad", typed, error: null, busy: true });
    try {
      const created = await api.createAmountCharge(token, centavos);
      const now = Date.now();
      setClockNow(now);
      setCharge((current) =>
        current?.screen === "keypad"
          ? {
              screen: "code",
              id: created.id,
              amountCentavos: created.amount_centavos,
              qrString: created.qr_string,
              expiresAt: localExpiry(created.expires_at, created.server_now, now),
            }
          : current,
      );
    } catch (err) {
      if (isNoAccess(err)) {
        loseAccess();
        return;
      }
      const message = err instanceof ApiError ? err.message : CHARGE_TEXT.failed;
      setCharge((current) => (current?.screen === "keypad" ? { screen: "keypad", typed, error: message, busy: false } : current));
    }
  }

  function cancelCharge() {
    if (charge?.screen === "code") {
      // Local only (pey has no cancel); a payment to it is still recorded and announced.
      api.cancelAmountCharge(token, charge.id).catch(() => undefined);
    }
    setCharge(null);
  }

  useEffect(
    () => () => {
      sourceRef.current?.close();
      window.clearTimeout(reconnectTimerRef.current);
      void wakeLockRef.current?.release();
    },
    [],
  );

  if (stall.state === "notFound") return <NotFound />;
  if (stall.state === "notReady") return <NotReadyScreen />;
  if (stall.state === "noAccess") return <NoAccessScreen onRetry={() => void retryAccess()} />;

  if (!active || stall.state !== "ready") {
    return (
      <main className="screen center caja-start">
        {/* The brand only here, modest; never while selling (SPEC 07 section 5). */}
        <Wordmark className="wordmark-caja" />
        <p className="eyebrow">Caja</p>
        {stall.state === "ready" && <h1 className="stall-name">{stall.name}</h1>}
        {stall.state === "loading" && (
          <h1 className="stall-name" aria-busy="true">
            Cargando…
          </h1>
        )}
        {stall.state === "error" ? (
          <>
            <p className="notice error" role="alert">
              {stall.message}
            </p>
            <button className="primary huge" onClick={loadStall}>
              Reintentar
            </button>
          </>
        ) : (
          <>
            <button className="primary huge" onClick={activate} disabled={stall.state !== "ready"}>
              Activar sonido
            </button>
            <p className="chalan-line">Tu Chalán te avisa cada pago.</p>
            <p className="hint">Toca una vez para que el celular diga cada pago en voz alta.</p>
            {/* Only here, never while selling (SPEC 06 section 4.2). */}
            {stall.state === "ready" && <InstallInvite page="caja" />}
            {stall.state === "ready" && <DeviceLabel number={stall.device} />}
          </>
        )}
      </main>
    );
  }

  // The card follows payments as they happen: a late one (paid long ago, e.g.
  // recovered) goes to the list only, unless nothing else is there.
  const last = payments.find((p) => !p.offline) ?? payments[0];
  const offline = conn.status === "disconnected";
  const header = (
    <header className="caja-header">
      <span className="stall-name-small">{stall.name}</span>
      {!offline && (
        <span className={`status${conn.status === "connected" ? "" : " waiting-net"}`} role="status" aria-live="polite">
          {conn.status === "connected" ? "Conectado" : "Conectando…"}
        </span>
      )}
    </header>
  );
  const offlineBanner = offline && (
    <div className="offline-banner" role="alert">
      <strong>Sin conexión</strong>
      <p>Revisa el internet del celular. Los pagos aparecerán al volver la conexión.</p>
    </div>
  );
  const repeat = repeatNotice && <RepeatNotice onDismiss={() => setRepeatNotice(false)} />;

  if (charge) {
    // One charge screen at a time; payments keep arriving and being said underneath.
    return (
      <main className="screen caja caja-charge">
        {header}
        {offlineBanner}
        {repeat}
        {charge.screen === "keypad" && (
          <ChargeKeypad
            typed={charge.typed}
            error={charge.error}
            busy={charge.busy}
            offline={offline}
            onKey={pressChargeKey}
            onSubmit={() => void createCharge()}
            onBack={() => setCharge(null)}
          />
        )}
        {charge.screen === "code" && (
          <ChargeCode
            amountCentavos={charge.amountCentavos}
            qrString={charge.qrString}
            remainingMs={charge.expiresAt - clockNow}
            onCancel={cancelCharge}
          />
        )}
        {charge.screen === "paid" && <ChargePaid amountCentavos={charge.amountCentavos} onAgain={() => setCharge(KEYPAD_START)} />}
        {charge.screen === "expired" && <ChargeExpired onAgain={() => setCharge(KEYPAD_START)} onBack={() => setCharge(null)} />}
      </main>
    );
  }

  return (
    <main className="screen caja">
      {header}

      {offlineBanner}
      {repeat}

      <section className="last" aria-live="polite" aria-label="Último pago">
        {last ? (
          <>
            <p className="eyebrow">Último pago</p>
            <p className="last-amount">{formatMoney(last.amount_centavos)}</p>
            <p className="last-meta">{[last.bank_name, formatTime(paidTime(last))].filter(Boolean).join(" · ")}</p>
            <PilonProgress payment={last} />
            {last.offline && <p className="offline-tag">Llegó sin conexión</p>}
            {/* The banner only for a reward that just happened, never after a reload. */}
            {last.pilon_reward && last.live && (
              <p className="reward-banner">
                <GiftIcon /> ¡Le toca su pilón!
              </p>
            )}
            {last.pilon_reward && last.offline && (
              <p className="late-reward">
                <GiftIcon /> Le tocaba pilón
              </p>
            )}
          </>
        ) : (
          <p className="waiting">Esperando pagos…</p>
        )}
      </section>

      <button
        className="primary"
        disabled={!last}
        onClick={() => last && queue.repeat(last.id, last.amount_centavos, last.bank_name, pilonFromEvent(last))}
      >
        Repetir último
      </button>

      {/* SPEC 12: secondary to the fixed QR, which stays as it is. */}
      <button className="secondary" disabled={offline} onClick={() => setCharge(KEYPAD_START)}>
        {CHARGE_TEXT.open}
      </button>

      {payments.length > 0 && (
        <section aria-labelledby="today-title">
          <h2 id="today-title">Pagos de hoy</h2>
          <ul className="payments">
            {payments.map((p) => (
              <li key={p.id} data-payment-id={p.id}>
                <span className="amount">{formatMoney(p.amount_centavos)}</span>
                <span className="time">{formatTime(paidTime(p))}</span>
                {(p.bank_name || p.offline) && (
                  <span className="meta">
                    {p.bank_name}
                    {p.bank_name && p.offline && " · "}
                    {p.offline && <em className="offline-tag">Llegó sin conexión</em>}
                  </span>
                )}
                <PilonListMark payment={p} />
              </li>
            ))}
          </ul>
        </section>
      )}

      <p className="fixed-note">Mantén esta pantalla encendida y el celular conectado a la corriente.</p>
      <DeviceLabel number={stall.device} />
    </main>
  );
}

/** "Caja N", small: lets the owner tell the stall's phones apart. */
function DeviceLabel({ number }: { number: number }) {
  return <p className="device-label">Caja {number}</p>;
}

/** The owner switched this phone off or deleted it (SPEC 06 section 2.2). */
export function NoAccessScreen({ onRetry }: { onRetry: () => void }) {
  return (
    <main className="screen center no-access">
      <h1 className="no-access-title">Este celular ya no tiene acceso</h1>
      <p className="no-access-text">Pídele al dueño que lo active.</p>
      <button className="primary huge" onClick={onRetry}>
        Intentar de nuevo
      </button>
    </main>
  );
}

/**
 * The time shown: the same reference the age rule uses, chosen by the server
 * (our receipt time for a webhook payment, pey's payment time for a recovered one).
 */
function paidTime(payment: PaymentEvent): string | null {
  return payment.age_reference_at ?? payment.received_at;
}

/** Markers above 10 would not fit a phone: the text alone is shown then. */
const MAX_MARKERS = 10;

function PilonProgress({ payment }: { payment: PaymentEvent }) {
  const pilon = pilonFromEvent(payment);
  if (!isCounted(pilon)) return null;
  const { every } = pilon;
  // After the owner lowers N, a reward can sit at a position above N.
  const position = Math.min(pilon.position, every);
  return (
    <div className="pilon-progress">
      {every <= MAX_MARKERS && (
        <span className="pilon-markers" aria-hidden="true">
          {Array.from({ length: every }, (_, i) => (
            <span key={i} className={i < position ? "marker filled" : "marker"} />
          ))}
        </span>
      )}
      <span className="pilon-count">
        {position} de {every}
      </span>
    </div>
  );
}

function PilonListMark({ payment }: { payment: ListedPayment }) {
  const pilon = pilonFromEvent(payment);
  if (!isCounted(pilon)) return null;
  if (pilon.reward) {
    return (
      <span className="pilon-mark reward">
        <GiftIcon /> {payment.offline ? "Le tocaba pilón" : "Pilón"}
      </span>
    );
  }
  return (
    <span className="pilon-mark">
      <span aria-hidden="true">
        {pilon.position}/{pilon.every}
      </span>
      <span className="visually-hidden">
        {pilon.position} de {pilon.every}
      </span>
    </span>
  );
}
