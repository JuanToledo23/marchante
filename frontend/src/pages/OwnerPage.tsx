import { useCallback, useEffect, useRef, useState } from "react";
import { useParams } from "react-router-dom";
import { BarsIcon, GiftIcon, PhoneIcon } from "../components/Icons";
import InstallInvite from "../components/InstallInvite";
import Wordmark from "../components/Wordmark";
import { ApiError, api } from "../lib/api";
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
  | { state: "notFound" };

/**
 * The owner's door: /dueno/{owner_token}. Three sections, switched by large
 * buttons fixed at the bottom: Ventas (the default, SPEC 03), Pilón (the rule,
 * SPEC 02 section 5.6) and Celulares (the stall's Caja links, SPEC 06). The
 * section and the period live in the URL hash, so a reload stays in place. No
 * text input anywhere.
 */
export default function OwnerPage() {
  const { token = "" } = useParams();
  const [load, setLoad] = useState<Load>({ state: "loading" });

  const fetchStall = useCallback(() => {
    setLoad({ state: "loading" });
    api
      .ownerStall(token)
      .then((stall) => {
        setLoad({ state: "ready", name: stall.name, initial: stall.pilon });
        document.title = `${stall.name} · Marchante`;
      })
      .catch((err) => {
        if (err instanceof ApiError && err.status === 404) setLoad({ state: "notFound" });
        else setLoad({ state: "error", message: err instanceof ApiError ? err.message : "No se pudo cargar tu puesto." });
      });
  }, [token]);

  useEffect(() => {
    document.title = "Tu puesto · Marchante";
    warmUpVoices();
    fetchStall();
  }, [fetchStall]);

  // Opens without internet once installed (SPEC 06 section 5).
  useEffect(() => registerServiceWorker("/dueno/"), []);

  if (load.state === "notFound") return <NotFound />;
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
  return <OwnerScreen token={token} name={load.name} initial={load.initial} />;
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

function OwnerScreen({ token, name, initial }: { token: string; name: string; initial: PilonSettings }) {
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
          token={token}
          stallName={name}
          period={view.period}
          onPeriod={(period) => setView({ ...view, period })}
          active={view.section === "ventas"}
        />
      </div>
      <div className="owner-section-wrap" hidden={view.section !== "pilon"}>
        <PilonSection token={token} initial={initial} />
      </div>
      <div className="owner-section-wrap" hidden={view.section !== "celulares"}>
        <CelularesSection token={token} stallName={name} active={view.section === "celulares"} />
      </div>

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

function PilonSection({ token, initial }: { token: string; initial: PilonSettings }) {
  const [state, setState] = useState<OwnerSettingsState>({
    saved: initial,
    shown: initial,
    status: "idle",
    failed: null,
    error: null,
  });
  const saverRef = useRef<OwnerSettingsSaver | null>(null);
  saverRef.current ??= new OwnerSettingsSaver(initial, (s) => api.savePilon(token, s), setState);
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
  if (error instanceof ApiError && error.status === 404) {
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
