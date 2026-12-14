import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { BarsIcon, GiftIcon, PhoneIcon } from "../components/Icons";
import HelpButton from "../components/HelpButton";
import InstallInvite from "../components/InstallInvite";
import { StallShortcuts, cajaOnePath } from "../components/StallShortcuts";
import Wordmark from "../components/Wordmark";
import { ApiError, api, ownerApiBase, type OwnerStall } from "../lib/api";
import type { BankTable } from "../lib/clabe";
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
import type { Checklist, ChecklistKey } from "../lib/setup";
import CelularesSection from "./CelularesSection";
import NotFound from "./NotFound";
import SalesSection from "./SalesSection";
import {
  AccountErrorScreen,
  BankForm,
  HELP_STEPS,
  ReviewScreen,
  StartChecklist,
  bankFormError,
  setupView,
  type BankFormValues,
} from "./SetupScreens";

type Load =
  | { state: "loading" }
  | { state: "ready"; stall: OwnerStall }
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
  // "Intentar con otra CLABE": the form again, over the error screen.
  const [retrying, setRetrying] = useState(false);

  const fetchStall = useCallback(() => {
    setLoad({ state: "loading" });
    api
      .ownerStall(apiBase)
      .then((stall) => {
        setRetrying(false);
        setLoad({ state: "ready", stall });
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
  const { stall } = load;
  const onLogout = session ? () => void logout(navigate) : undefined;
  // SPEC 10: a self-registered stall goes through its bank account first.
  const view = setupView(stall.bank.status, retrying);
  if (view === "bank-form") {
    return <BankFormScreen publicId={stall.public_id} stallName={stall.name} onDone={fetchStall} />;
  }
  if (view === "error") return <AccountErrorScreen stallName={stall.name} onRetry={() => setRetrying(true)} />;
  if (view === "review") {
    return (
      <ReviewScreen stallName={stall.name}>
        <PilonSection apiBase={apiBase} initial={stall.pilon} />
        {onLogout && <LogoutLink onLogout={onLogout} />}
      </ReviewScreen>
    );
  }
  return (
    <OwnerScreen
      apiBase={apiBase}
      publicId={stall.public_id}
      name={stall.name}
      initial={stall.pilon}
      checklist={stall.checklist}
      canCharge={stall.can_charge}
      onLogout={onLogout}
    />
  );
}

function LogoutLink({ onLogout }: { onLogout: () => void }) {
  return (
    <div className="owner-logout">
      <button type="button" className="link-button" onClick={onLogout}>
        Cerrar sesión en este celular
      </button>
    </div>
  );
}

const EMPTY_FORM: BankFormValues = { holder: "", clabe: "", consent: false };

const BANK_SUBMIT_FAILED = "No pudimos registrar tu cuenta. Intenta otra vez en un momento.";

/** Sends the bank form; on failure, the message to show (the server's own when it sent one). */
export async function sendBankForm(
  send: () => Promise<unknown>,
): Promise<{ ok: true } | { ok: false; error: string }> {
  try {
    await send();
    return { ok: true };
  } catch (err) {
    return { ok: false, error: err instanceof ApiError ? err.message : BANK_SUBMIT_FAILED };
  }
}

/** "Tu cuenta para recibir": checked here, then again by the server. */
function BankFormScreen({ publicId, stallName, onDone }: { publicId: string; stallName: string; onDone: () => void }) {
  const [values, setValues] = useState<BankFormValues>(EMPTY_FORM);
  const [banks, setBanks] = useState<BankTable>({});
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    document.title = `${stallName} · Marchante`;
    let alive = true;
    // Only to show the bank's name (and whether it has CoDi) under the CLABE; never blocks.
    api
      .publicBanks()
      .then((b) => alive && setBanks(b))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [stallName]);

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (busy) return;
    const problem = bankFormError(values);
    if (problem) {
      setError(problem);
      return;
    }
    setBusy(true);
    setError(null);
    const result = await sendBankForm(() =>
      api.submitBankAccount(publicId, values.holder.trim(), values.clabe, values.consent),
    );
    if (result.ok) {
      onDone();
      return;
    }
    // Whatever failed (a refusal, pey, the network, a 500): the button works
    // again and what was typed stays, so the owner can fix it or try another CLABE.
    setError(result.error);
    setBusy(false);
  }

  return (
    <BankForm
      stallName={stallName}
      values={values}
      banks={banks}
      error={error}
      busy={busy}
      onChange={(v) => {
        setValues(v);
        if (error) setError(null);
      }}
      onSubmit={submit}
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

function OwnerScreen(props: {
  apiBase: string;
  publicId: string;
  name: string;
  initial: PilonSettings;
  checklist: Checklist | null;
  canCharge: boolean;
  onLogout?: () => void;
}) {
  const { apiBase, publicId, name, initial, canCharge, onLogout } = props;
  const [view, setView] = useOwnerView();
  // "Para empezar" (SPEC 10), ticked here as the owner goes; the server keeps it.
  const [checklist, setChecklist] = useState<Checklist | null>(props.checklist);
  const tick = (key: ChecklistKey) => setChecklist((c) => (c && !c[key] ? { ...c, [key]: true } : c));
  const show = (section: OwnerView["section"]) => {
    setView({ ...view, section });
    window.scrollTo(0, 0);
  };
  const cartelPath = `/cartel/${encodeURIComponent(publicId)}`;
  // Opened from here: the checklist row is done (self-registered stalls only).
  const markCartel = () => {
    if (props.checklist) api.cartelOpened(publicId).then(() => tick("cartel"), () => undefined);
  };
  const onRow = (key: ChecklistKey) => {
    if (key === "cartel") {
      window.open(cartelPath, "_blank", "noopener");
      markCartel();
    } else if (key === "pilon") show("pilon");
    else if (key === "workers") show("celulares");
  };
  // Caja 1's link for "Abrir mi Caja", from the owner's own devices list. Read
  // again when the section changes, so switching it off in Celulares hides it.
  const [cajaPath, setCajaPath] = useState<string | null>(null);
  useEffect(() => {
    if (!canCharge) return;
    let alive = true;
    api
      .ownerDevices(apiBase)
      .then((list) => alive && setCajaPath(cajaOnePath(list.devices)))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [apiBase, canCharge, view.section]);
  return (
    <main className="screen owner owner-page">
      <header className="owner-header">
        <p className="owner-brand">
          <Wordmark className="wordmark-small" />
          <span className="eyebrow">Tu puesto</span>
        </p>
        <h1 className="stall-name">{name}</h1>
      </header>

      <StallShortcuts canCharge={canCharge} cartelPath={cartelPath} cajaPath={cajaPath} onCartel={markCartel} />

      <InstallInvite page="dueno" />

      {checklist && <StartChecklist checklist={checklist} onRow={onRow} />}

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
        <PilonSection apiBase={apiBase} initial={initial} onSaved={() => tick("pilon")} />
      </div>
      <div className="owner-section-wrap" hidden={view.section !== "celulares"}>
        <CelularesSection apiBase={apiBase} stallName={name} active={view.section === "celulares"} />
      </div>

      {checklist && (
        <div className="owner-help">
          <HelpButton step={HELP_STEPS.owner} stallName={name} />
        </div>
      )}

      {onLogout && <LogoutLink onLogout={onLogout} />}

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

function PilonSection({ apiBase, initial, onSaved }: { apiBase: string; initial: PilonSettings; onSaved?: () => void }) {
  const [state, setState] = useState<OwnerSettingsState>({
    saved: initial,
    shown: initial,
    status: "idle",
    failed: null,
    error: null,
  });
  const saverRef = useRef<OwnerSettingsSaver | null>(null);
  saverRef.current ??= new OwnerSettingsSaver(
    initial,
    (s) =>
      api.savePilon(apiBase, s).then((saved) => {
        onSaved?.();
        return saved;
      }),
    setState,
  );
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
