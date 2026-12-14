import { useCallback, useEffect, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { BarsIcon, GiftIcon, PhoneIcon } from "../components/Icons";
import InstallInvite from "../components/InstallInvite";
import Wordmark from "../components/Wordmark";
import { ApiError, api, ownerApiBase } from "../lib/api";
import { ownerHash, parseOwnerHash, type OwnerView } from "../lib/ownerHash";
import { OwnerSettingsSaver, type OwnerSettingsState } from "../lib/ownerSettings";
import {
  EVERY_MAX,
  EVERY_MIN,
  MIN_PESOS_MAX,
  MIN_PESOS_MIN,
  MIN_PESOS_START,
  MIN_PESOS_STEP,
  ruleSentence,
  sampleAnnouncements,
  type PilonSettings,
} from "../lib/pilon";
import { browserSpeaker, primeSpeech, unlockAudio, warmUpVoices } from "../lib/speech";
import { registerServiceWorker } from "../lib/serviceWorker";
import CelularesSection from "./CelularesSection";
import NotFound from "./NotFound";
import SalesSection from "./SalesSection";

type Load =
  | { state: "loading" }
  | { state: "ready"; name: string; initial: PilonSettings }
  | { state: "error"; message: string }
  | { state: "notFound" }
  /** The owner link of a stall that now opens with the owner's phone (SPEC 09). */
  | { state: "moved" };

/**
 * The owner's door. Two ways in, one page (SPEC 09):
 * - `/dueno/{owner_token}`: the owner link, for a stall without an owner phone.
 *   Once the stall has one, the link shows "ahora con tu celular", or goes
 *   straight to the panel when this phone is already logged in.
 * - `/mi-puesto/{public_id}`: the owner's session (`session`). Without one, it
 *   goes to /entrar. At the bottom, "Cerrar sesión en este celular".
 *
 * Three sections, switched by large buttons fixed at the bottom: Ventas (the
 * default, SPEC 03), Pilón (the rule, SPEC 02 section 5.6) and Celulares (the
 * stall's Caja links, SPEC 06). The section and the period live in the URL
 * hash, so a reload stays in place.
 */
export default function OwnerPage({ session = false }: { session?: boolean }) {
  const { token = "", publicId = "" } = useParams();
  const navigate = useNavigate();
  const apiBase = session ? ownerApiBase.session(publicId) : ownerApiBase.token(token);
  const [load, setLoad] = useState<Load>({ state: "loading" });

  const fetchStall = useCallback(() => {
    setLoad({ state: "loading" });
    api
      .ownerStall(apiBase)
      .then((stall) => {
        setLoad({ state: "ready", name: stall.name, initial: stall.pilon });
        document.title = `${stall.name} · Marchante`;
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 401 && session) navigate("/entrar", { replace: true });
        else if (err instanceof ApiError && err.status === 410) {
          const movedTo = (err.detail as { moved_to?: unknown } | undefined)?.moved_to;
          if (typeof movedTo === "string" && movedTo.startsWith("/mi-puesto/")) navigate(movedTo, { replace: true });
          else setLoad({ state: "moved" });
        } else if (err instanceof ApiError && err.status === 404) setLoad({ state: "notFound" });
        else setLoad({ state: "error", message: err instanceof ApiError ? err.message : "No se pudo cargar tu puesto." });
      });
  }, [apiBase, session, navigate]);

  useEffect(() => {
    document.title = "Tu puesto · Marchante";
    warmUpVoices();
    fetchStall();
  }, [fetchStall]);

  // Opens without internet once installed (SPEC 06 section 5).
  useEffect(() => registerServiceWorker(session ? "/mi-puesto/" : "/dueno/"), [session]);

  if (load.state === "notFound") return <NotFound />;
  if (load.state === "moved") return <MovedScreen />;
  if (load.state === "loading") {
    return (
      <main className="screen center">
        <p className="hint" aria-busy="true">
          Cargando…
        </p>
      </main>
    );
  }
  if (load.state === "error") {
    return (
      <main className="screen center">
        <p className="notice error" role="alert">
          {load.message}
        </p>
        <button className="primary" onClick={fetchStall}>
          Reintentar
        </button>
      </main>
    );
  }
  return (
    <OwnerScreen
      apiBase={apiBase}
      name={load.name}
      initial={load.initial}
      onLogout={session ? () => void logout(navigate) : undefined}
    />
  );
}

async function logout(navigate: (path: string, options?: { replace?: boolean }) => void) {
  try {
    await api.logout();
  } catch {
    /* the cookie may already be gone; /entrar checks again */
  }
  navigate("/entrar", { replace: true });
}

/** The owner link of a stall that now opens with the owner's phone (SPEC 09). */
export function MovedScreen() {
  return (
    <main className="screen center">
      <Wordmark className="wordmark-small" />
      <p className="moved-text">Este puesto ahora se abre con tu celular.</p>
      <a className="primary button-link" href="/entrar">
        Entrar con mi celular
      </a>
    </main>
  );
}

function useOwnerView(): [OwnerView, (view: OwnerView) => void] {
  const [view, setView] = useState<OwnerView>(() => parseOwnerHash(window.location.hash));
  useEffect(() => {
    const onHash = () => setView(parseOwnerHash(window.location.hash));
    window.addEventListener("hashchange", onHash);
    return () => window.removeEventListener("hashchange", onHash);
  }, []);
  useEffect(() => {
    const hash = ownerHash(view);
    // Replace, not push: the back button leaves the page instead of walking the taps.
    if (window.location.hash !== hash) window.history.replaceState(window.history.state, "", hash);
  }, [view]);
  return [view, setView];
}

function OwnerScreen(props: { apiBase: string; name: string; initial: PilonSettings; onLogout?: () => void }) {
  const { apiBase, name, initial, onLogout } = props;
  const [view, setView] = useOwnerView();
  const show = (section: OwnerView["section"]) => {
    setView({ ...view, section });
    window.scrollTo(0, 0);
  };
  return (
    <main className="screen owner owner-page">
      <header className="owner-header">
        <p className="owner-brand">
          <Wordmark className="wordmark-small" />
          <span className="eyebrow">Tu puesto</span>
        </p>
        <h1 className="stall-name">{name}</h1>
      </header>

      <InstallInvite page="dueno" />

      {/* Both stay mounted, so each keeps its state while the other is shown. */}
      <div className="owner-section-wrap" hidden={view.section !== "ventas"}>
        <SalesSection
          apiBase={apiBase}
          stallName={name}
          period={view.period}
          onPeriod={(period) => setView({ ...view, period })}
          active={view.section === "ventas"}
        />
      </div>
      <div className="owner-section-wrap" hidden={view.section !== "pilon"}>
        <PilonSection apiBase={apiBase} initial={initial} />
      </div>
      <div className="owner-section-wrap" hidden={view.section !== "celulares"}>
        <CelularesSection apiBase={apiBase} stallName={name} active={view.section === "celulares"} />
      </div>

      {onLogout && (
        <div className="owner-logout">
          <button type="button" className="link-button" onClick={onLogout}>
            Cerrar sesión en este celular
          </button>
        </div>
      )}

      <nav className="owner-nav" aria-label="Secciones">
        <div className="owner-nav-inner">
          <button
            type="button"
            className={view.section === "ventas" ? "nav-button selected" : "nav-button"}
            aria-pressed={view.section === "ventas"}
            onClick={() => show("ventas")}
          >
            <BarsIcon /> Ventas
          </button>
          <button
            type="button"
            className={view.section === "pilon" ? "nav-button selected" : "nav-button"}
            aria-pressed={view.section === "pilon"}
            onClick={() => show("pilon")}
          >
            <GiftIcon /> Pilón
          </button>
          <button
            type="button"
            className={view.section === "celulares" ? "nav-button selected" : "nav-button"}
            aria-pressed={view.section === "celulares"}
            onClick={() => show("celulares")}
          >
            <PhoneIcon /> Celulares
          </button>
        </div>
      </nav>
    </main>
  );
}

function PilonSection({ apiBase, initial }: { apiBase: string; initial: PilonSettings }) {
  const [state, setState] = useState<OwnerSettingsState>({
    saved: initial,
    shown: initial,
    status: "idle",
    failed: null,
    error: null,
  });
  const saverRef = useRef<OwnerSettingsSaver | null>(null);
  saverRef.current ??= new OwnerSettingsSaver(initial, (s) => api.savePilon(apiBase, s), setState);
  const saver = saverRef.current;
  const settings = state.shown;
  const change = (patch: Partial<PilonSettings>) => saver.change({ ...settings, ...patch });

  return (
    <>
      <section className="card owner-section" aria-labelledby="pilon-title">
        <h2 id="pilon-title">Pilón</h2>

        <Toggle label="Dar pilón" on={settings.enabled} onChange={(enabled) => change({ enabled })} />

        <Stepper
          label="Cada cuántas compras"
          value={settings.every}
          min={EVERY_MIN}
          max={EVERY_MAX}
          step={1}
          disabled={!settings.enabled}
          onChange={(every) => change({ every })}
        />

        <Toggle
          label="Decir cuántas lleva"
          on={settings.say_progress}
          onChange={(say_progress) => change({ say_progress })}
        />

        <Toggle
          label="Compra mínima para que cuente"
          on={settings.min_centavos !== null}
          onChange={(on) => change({ min_centavos: on ? MIN_PESOS_START * 100 : null })}
        />
        {settings.min_centavos !== null && (
          <Stepper
            label="Compra mínima"
            unit="pesos"
            value={settings.min_centavos / 100}
            min={MIN_PESOS_MIN}
            max={MIN_PESOS_MAX}
            step={MIN_PESOS_STEP}
            onChange={(pesos) => change({ min_centavos: pesos * 100 })}
          />
        )}

        <p className="rule-sentence">{ruleSentence(settings)}</p>

        <SampleButton settings={settings} />
      </section>

      <SaveLine state={state} onRetry={() => saver.retry()} />
    </>
  );
}

function Toggle({ label, on, onChange }: { label: string; on: boolean; onChange: (on: boolean) => void }) {
  return (
    <button type="button" role="switch" aria-checked={on} className="toggle" onClick={() => onChange(!on)}>
      <span className="toggle-label">{label}</span>
      <span className={on ? "toggle-state on" : "toggle-state"} aria-hidden="true">
        <span className="toggle-knob" />
        {on ? "Sí" : "No"}
      </span>
    </button>
  );
}

function Stepper(props: {
  label: string;
  unit?: string;
  value: number;
  min: number;
  max: number;
  step: number;
  disabled?: boolean;
  onChange: (value: number) => void;
}) {
  const { label, unit, value, min, max, step, disabled, onChange } = props;
  const id = `stepper-${label.replace(/\W+/g, "-")}`;
  return (
    <div className={disabled ? "stepper disabled" : "stepper"} role="group" aria-labelledby={id}>
      <span id={id} className="stepper-label">
        {label}
      </span>
      <div className="stepper-row">
        <button
          type="button"
          className="stepper-button"
          aria-label={`Menos: ${label.toLowerCase()}`}
          disabled={disabled || value <= min}
          onClick={() => onChange(Math.max(min, value - step))}
        >
          −
        </button>
        <output className="stepper-value" aria-live="polite">
          {value.toLocaleString("es-MX")}
          {unit && <span className="stepper-unit"> {unit}</span>}
        </output>
        <button
          type="button"
          className="stepper-button"
          aria-label={`Más: ${label.toLowerCase()}`}
          disabled={disabled || value >= max}
          onClick={() => onChange(Math.min(max, value + step))}
        >
          +
        </button>
      </div>
    </div>
  );
}

function SampleButton({ settings }: { settings: PilonSettings }) {
  const [playing, setPlaying] = useState(false);

  // Runs inside the tap: browsers only allow sound that a tap started.
  function play() {
    if (playing) return;
    const samples = sampleAnnouncements(settings);
    primeSpeech();
    void unlockAudio();
    setPlaying(true);
    void (async () => {
      try {
        for (const sample of samples) {
          await browserSpeaker.chime(sample.chime);
          await browserSpeaker.speak(sample.text);
        }
      } finally {
        setPlaying(false);
      }
    })();
  }

  return (
    <div className="sample">
      <button type="button" className="secondary" onClick={play} disabled={playing}>
        {playing ? "Escuchando…" : "Escuchar ejemplo"}
      </button>
      <p className="hint">Es solo un ejemplo con una compra de 187 pesos. No registra ninguna venta.</p>
    </div>
  );
}

/** A plain-words reason for a failed save. */
function saveErrorText(error: unknown): string {
  if (error instanceof ApiError && error.status === 401) {
    return "Tu sesión terminó. Vuelve a entrar con tu celular.";
  }
  if (error instanceof ApiError && (error.status === 404 || error.status === 410)) {
    return "Este enlace ya no sirve. Pide el enlace nuevo de tu puesto.";
  }
  if (error instanceof ApiError && error.status === 0) {
    return "No se pudo guardar el cambio. Revisa el internet del celular.";
  }
  return "No se pudo guardar el cambio. Intenta otra vez.";
}

function SaveLine({ state, onRetry }: { state: OwnerSettingsState; onRetry: () => void }) {
  // role="alert" is already assertive; a status region is polite.
  return (
    <div className="save-line" role={state.status === "error" ? "alert" : "status"}>
      {state.status === "saving" && <p className="hint">Guardando…</p>}
      {state.status === "saved" && <p className="saved">✓ Guardado</p>}
      {state.status === "error" && (
        <>
          <p className="notice error">{saveErrorText(state.error)}</p>
          <button type="button" className="primary" onClick={onRetry}>
            Reintentar
          </button>
        </>
      )}
    </div>
  );
}
