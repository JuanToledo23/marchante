import { useEffect, useRef, useState, type CSSProperties } from "react";
import { GiftIcon } from "../components/Icons";
import { ApiError, api } from "../lib/api";
import { primeSpeech, speak, stopSpeech, unlockAudio } from "../lib/speech";
import {
  BREAKDOWN_TITLE,
  PERIODS,
  barPercent,
  bestDayText,
  bestHourText,
  breakdownLabel,
  comparisonSentence,
  emptyMessage,
  formatPesos,
  isEmpty,
  paymentsText,
  periodLabel,
  pilonesText,
  shareReport,
  shareText,
  showPilones,
  showTerminalFee,
  spokenSummary,
  TERMINAL_FEE_TITLE,
  terminalFeeBody,
  terminalFeeNote,
  type Period,
  type Summary,
} from "../lib/summary";
import { REFRESH_INTERVAL_MS, SummaryRefresher, type SummaryState } from "../lib/summaryRefresher";

export const ONLY_MARCHANTE_NOTE =
  "Solo aparece lo cobrado con tu código de Marchante. El efectivo no se cuenta aquí.";

/**
 * Ventas: what came in through Marchante in the chosen period (SPEC 03 section
 * 4.3). Refreshes itself every 30 seconds while visible and whenever the phone
 * shows the page again; a failed refresh keeps the last numbers.
 */
export default function SalesSection(props: {
  /** The stall's owner API (`ownerApiBase`). */
  apiBase: string;
  stallName: string;
  period: Period;
  onPeriod: (period: Period) => void;
  /** False while the Pilón section is shown: no refreshes, no speech. */
  active: boolean;
}) {
  const { apiBase, stallName, period, onPeriod, active } = props;
  const [state, setState] = useState<SummaryState>({
    period,
    data: null,
    status: "loading",
    offline: false,
    error: null,
  });
  const refresherRef = useRef<SummaryRefresher | null>(null);
  refresherRef.current ??= new SummaryRefresher(period, (p) => api.ownerSummary(apiBase, p), setState);
  const refresher = refresherRef.current;

  useEffect(() => {
    void refresher.show(period);
  }, [refresher, period]);

  // Live update while visible. Becoming visible refreshes at once, except on
  // the very first render when Ventas is what opened: the fetch above just ran.
  const skipFirstActivation = useRef(active);
  useEffect(() => {
    if (!active) return;
    if (skipFirstActivation.current) skipFirstActivation.current = false;
    else void refresher.refresh();
    const refreshIfShown = () => {
      if (document.visibilityState === "visible") void refresher.refresh();
    };
    const timer = window.setInterval(refreshIfShown, REFRESH_INTERVAL_MS);
    document.addEventListener("visibilitychange", refreshIfShown);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", refreshIfShown);
    };
  }, [refresher, active]);

  const data = state.data;
  return (
    <div className="sales">
      <h2 className="section-title">Ventas</h2>
      <div className="period-buttons" role="group" aria-label="Periodo">
        {PERIODS.map((p) => (
          <button
            key={p.key}
            type="button"
            className={p.key === period ? "period-button selected" : "period-button"}
            aria-pressed={p.key === period}
            onClick={() => onPeriod(p.key)}
          >
            {p.button}
          </button>
        ))}
      </div>

      {state.status === "loading" && !data && (
        <p className="hint sales-loading" aria-busy="true">
          Cargando…
        </p>
      )}

      {state.status === "error" && !data && (
        <div className="sales-error">
          <p className="notice error" role="alert">
            {loadErrorText(state.error)}
          </p>
          <button type="button" className="primary" onClick={() => void refresher.refresh()}>
            Reintentar
          </button>
        </div>
      )}

      {data && (
        <SummaryView summary={data} stallName={stallName} offline={state.offline} active={active} />
      )}

      <p className="fixed-note sales-note">{ONLY_MARCHANTE_NOTE}</p>
    </div>
  );
}

function loadErrorText(error: unknown): string {
  if (error instanceof ApiError && error.status === 404) {
    return "Este enlace ya no sirve. Pide el enlace nuevo de tu puesto.";
  }
  if (error instanceof ApiError && error.status === 0) {
    return "No se pudieron cargar tus ventas. Revisa el internet del celular.";
  }
  return "No se pudieron cargar tus ventas. Intenta otra vez.";
}

/** "Lo que te quedas" (SPEC 08): nothing at all below a one-centavo estimate. */
export function TerminalFeeCard({ summary: s }: { summary: Summary }) {
  if (!showTerminalFee(s)) return null;
  const body = terminalFeeBody(s);
  // Sized against the amount received, so that one stays the largest figure.
  const style = { "--amount-chars": formatPesos(s.amount_centavos).length } as CSSProperties;
  return (
    <section className="card terminal-fee" aria-labelledby="terminal-fee-title" style={style}>
      <h3 id="terminal-fee-title">{TERMINAL_FEE_TITLE}</h3>
      <p>
        {body.before} <strong className="terminal-fee-amount">{body.amount}</strong> {body.after}
      </p>
      <p className="hint terminal-fee-note">{terminalFeeNote(s)}</p>
    </section>
  );
}

function SummaryView({
  summary: s,
  stallName,
  offline,
  active,
}: {
  summary: Summary;
  stallName: string;
  offline: boolean;
  active: boolean;
}) {
  const amount = formatPesos(s.amount_centavos);
  const comparison = comparisonSentence(s);
  const bestHour = bestHourText(s);
  const bestDay = bestDayText(s);

  return (
    <>
      <div className="period-heading">
        <h2>{periodLabel(s)}</h2>
        {offline && (
          <p className="stale-note" role="status">
            Sin conexión
          </p>
        )}
      </div>

      {isEmpty(s) ? (
        <p className="card sales-empty">{emptyMessage(s.period)}</p>
      ) : (
        <>
          <section className="card sales-hero" aria-label="Lo que recibiste">
            <p className="sales-label">Recibiste</p>
            <p className="sales-amount" style={{ "--chars": amount.length } as CSSProperties}>
              {amount}
            </p>
            <p className="sales-payments">{paymentsText(s.payments)}</p>
            {comparison && <p className="sales-comparison">{comparison}</p>}
          </section>

          <section className="card" aria-labelledby="customers-title">
            <h3 id="customers-title" className="visually-hidden">
              Clientes
            </h3>
            <dl className="figures">
              <div>
                <dt>Clientes</dt>
                <dd>{s.customers.toLocaleString("es-MX")}</dd>
              </div>
              <div>
                <dt>Regresaron</dt>
                <dd>{s.returning_customers.toLocaleString("es-MX")}</dd>
              </div>
              <div>
                <dt>Nuevos</dt>
                <dd>{s.new_customers.toLocaleString("es-MX")}</dd>
              </div>
            </dl>
            <p className="hint">Contamos una cuenta de banco como un cliente.</p>
            {showPilones(s) && (
              <p className="pilones">
                <GiftIcon /> {pilonesText(s.rewards)}
              </p>
            )}
          </section>

          <TerminalFeeCard summary={s} />

          <section className="card" aria-labelledby="breakdown-title">
            <h3 id="breakdown-title">{BREAKDOWN_TITLE[s.period]}</h3>
            <ul className="breakdown">
              {s.breakdown.map((row) => (
                <li key={row.key} className={row.future ? "future" : undefined}>
                  <span className="breakdown-label">{breakdownLabel(s.period, row)}</span>
                  <span className="breakdown-amount">{row.future ? "" : formatPesos(row.amount_centavos)}</span>
                  <span className="breakdown-bar" aria-hidden="true">
                    <span style={{ width: `${barPercent(row.amount_centavos, s.breakdown)}%` }} />
                  </span>
                </li>
              ))}
            </ul>
            {(bestHour || bestDay) && (
              <div className="best">
                {bestHour && <p>{bestHour}</p>}
                {bestDay && <p>{bestDay}</p>}
              </div>
            )}
          </section>
        </>
      )}

      <div className="sales-actions">
        <ListenButton key={s.period} parts={spokenSummary(s)} active={active} />
        {!isEmpty(s) && (
          <button type="button" className="secondary" onClick={() => void share(stallName, s)}>
            Compartir
          </button>
        )}
      </div>
    </>
  );
}

function share(stallName: string, s: Summary) {
  return shareReport(shareText(stallName, s), {
    share: typeof navigator.share === "function" ? (data) => navigator.share(data) : undefined,
    open: openWhatsApp,
  });
}

/**
 * A new tab for WhatsApp; when the browser blocks it (the tap's permission can be
 * used up after a refused share sheet), go there in this tab instead of failing
 * silently. `noopener` is not passed because it makes window.open return null
 * even on success; the opener is cut by hand.
 */
export function openWhatsApp(url: string) {
  const tab = window.open(url, "_blank");
  if (tab) tab.opener = null;
  else window.location.href = url;
}

/**
 * "Escuchar resumen": speaks the parts one after another with the Caja's
 * speech code. Tapping again while it speaks stops it.
 */
function ListenButton({ parts, active }: { parts: string[]; active: boolean }) {
  const [speaking, setSpeaking] = useState(false);
  const session = useRef(0);
  const speakingRef = useRef(false);
  speakingRef.current = speaking;

  const stop = () => {
    session.current++;
    stopSpeech();
    setSpeaking(false);
  };

  // Leaving Ventas stops the voice.
  useEffect(() => {
    if (!active && speaking) stop();
  }, [active, speaking]);
  // So does switching period (the button is keyed by period, so it unmounts) or
  // leaving the page: never keep reading numbers that are no longer on screen.
  useEffect(
    () => () => {
      session.current++;
      if (speakingRef.current) stopSpeech();
    },
    [],
  );

  // Runs inside the tap: browsers only allow sound that a tap started.
  function toggle() {
    if (speaking) {
      stop();
      return;
    }
    const id = ++session.current;
    primeSpeech();
    void unlockAudio();
    setSpeaking(true);
    void (async () => {
      for (const part of parts) {
        if (session.current !== id) return;
        await speak(part);
      }
      if (session.current === id) setSpeaking(false);
    })();
  }

  return (
    <button type="button" className="primary" onClick={toggle} aria-pressed={speaking}>
      {speaking ? "Detener" : "Escuchar resumen"}
    </button>
  );
}
