import { useEffect, useState, type FormEvent, type ReactNode } from "react";
import { AccountTapDrawing, AppGridDrawing, ClabeDigitsDrawing, StatementDrawing } from "../components/Drawings";
import { ListenButton } from "../components/ExampleStory";
import HelpButton from "../components/HelpButton";
import Wordmark from "../components/Wordmark";
import type { BankStatus } from "../lib/api";
import {
  CLABE_ERRORS,
  CODI_BANKS_LINK,
  CONSENT_ERROR,
  CONSENT_TEXT,
  HOLDER_ERROR,
  WHERE_IS_MY_CLABE_STATEMENT,
  WHERE_IS_MY_CLABE_STEPS,
  clabeBankEntry,
  clabeDigits,
  clabeError,
  codiBankNames,
  noCodiWarning,
  type BankTable,
} from "../lib/clabe";
import { ADD_STALL_PATH, ADD_STALL_TEXT } from "../lib/entrar";
import { checklistComplete, checklistRows, type Checklist, type ChecklistKey } from "../lib/setup";

/**
 * Self-service signup screens (SPEC 10): one thing per screen, few words, big
 * targets. The pages own the data; these only show it.
 */

/** The step names the "Ayuda" message carries (never a phone, CLABE or token). */
export const HELP_STEPS = {
  entrar: "Entrar",
  create: "Crea tu puesto",
  bank: "Tu cuenta para recibir",
  review: "Cuenta en revisión",
  error: "Cuenta con error",
  owner: "Mi puesto",
} as const;

export const SETUP_TEXT = {
  createTitle: "Crea tu puesto",
  createLabel: "¿Cómo se llama tu puesto?",
  createButton: "Continuar",
  bankTitle: "Tu cuenta para recibir",
  holderLabel: "Nombre del titular",
  holderHelp: "Como aparece en tu banco",
  holderPublic: "Este nombre aparece en tu cartel y en tu página de cobro.",
  clabeLabel: "CLABE",
  clabeHelp: "18 números",
  whereLink: "¿Dónde encuentro mi CLABE?",
  bankButton: "Registrar mi cuenta",
  reviewTitle: "Tu cuenta está en revisión.",
  reviewText: "Puede tardar hasta 5 días hábiles. Aquí te avisamos cuando esté lista.",
  meanwhile: "Mientras tanto",
  listen: "Escuchar un ejemplo",
  errorTitle: "No pudimos registrar tu cuenta.",
  errorText: "Revisa que la CLABE sea tuya y que tu banco tenga CoDi.",
  errorButton: "Intentar con otra CLABE",
  /** The owner page's status card when the stall can charge (SPEC 11). */
  canCharge: "Tu puesto puede cobrar.",
  checklistTitle: "Para empezar",
  allDone: "Todo listo.",
  notReady: "Tu puesto todavía no puede cobrar.",
} as const;

function ErrorLine({ error }: { error: string | null }) {
  // Always mounted, so screen readers announce a new error.
  return <div role="alert">{error && <p className="notice error">{error}</p>}</div>;
}

function SetupHeader({ title, eyebrow }: { title: string; eyebrow?: string }) {
  return (
    <header className="entrar-header">
      <Wordmark className="wordmark-small" />
      {eyebrow && <p className="eyebrow">{eyebrow}</p>}
      <h1>{title}</h1>
    </header>
  );
}

// --- "Crea tu puesto" -----------------------------------------------------------------

export function CreateStallStep(props: {
  name: string;
  error: string | null;
  busy: boolean;
  onName: (value: string) => void;
  onSubmit: (event: FormEvent) => void;
}) {
  return (
    <main className="screen entrar">
      <SetupHeader title={SETUP_TEXT.createTitle} />
      <form className="card entrar-form" onSubmit={props.onSubmit} noValidate>
        <label className="field">
          <span>{SETUP_TEXT.createLabel}</span>
          <input
            type="text"
            name="stall-name"
            autoComplete="organization"
            maxLength={80}
            value={props.name}
            onChange={(e) => props.onName(e.target.value)}
          />
        </label>
        <ErrorLine error={props.error} />
        <button className="primary" type="submit" disabled={props.busy}>
          {SETUP_TEXT.createButton}
        </button>
        <HelpButton step={HELP_STEPS.create} />
      </form>
    </main>
  );
}

// --- "Tu cuenta para recibir" ---------------------------------------------------------

export interface BankFormValues {
  holder: string;
  clabe: string;
  consent: boolean;
}

/** The first problem with the form, checked in the order the owner fills it in. */
export function bankFormError(values: BankFormValues): string | null {
  if (!values.holder.trim()) return HOLDER_ERROR;
  const clabe = clabeError(values.clabe);
  if (clabe) return clabe;
  if (!values.consent) return CONSENT_ERROR;
  return null;
}

/** "Ver bancos que sí aceptan CoDi": a plain alphabetical list, folded until asked for. */
export function CodiBanks({ banks, open, onToggle }: { banks: BankTable; open: boolean; onToggle: () => void }) {
  const names = codiBankNames(banks);
  if (names.length === 0) return null;
  return (
    <>
      <button type="button" className="link-button" aria-expanded={open} aria-controls="codi-banks" onClick={onToggle}>
        {CODI_BANKS_LINK}
      </button>
      {open && (
        <ul id="codi-banks" className="codi-banks">
          {names.map((name) => (
            <li key={name}>{name}</li>
          ))}
        </ul>
      )}
    </>
  );
}

/** Labels of the CLABE guide's drawings, one per step (SPEC 12 Part B). */
export const WHERE_IS_MY_CLABE_DRAWINGS = [
  "Dibujo: la pantalla de inicio del celular con la app del banco marcada",
  "Dibujo: un dedo toca tu cuenta en la app del banco",
  "Dibujo: los 18 números de la CLABE marcados en la pantalla",
] as const;

export const STATEMENT_DRAWING = "Dibujo: un estado de cuenta en papel";

const WHERE_DRAWINGS = [AppGridDrawing, AccountTapDrawing, ClabeDigitsDrawing];

/** "¿Dónde encuentro mi CLABE?" opened: three picture steps and the statement line. */
export function WhereIsMyClabe() {
  return (
    <div id="where-clabe" className="where-clabe clabe-guide">
      <ol className="install-steps clabe-guide-steps">
        {WHERE_IS_MY_CLABE_STEPS.map((step, i) => {
          const Picture = WHERE_DRAWINGS[i];
          return (
            <li key={step}>
              <Picture label={WHERE_IS_MY_CLABE_DRAWINGS[i]} />
              <span>{step}</span>
            </li>
          );
        })}
      </ol>
      <p className="clabe-guide-statement">
        <StatementDrawing label={STATEMENT_DRAWING} />
        <span>{WHERE_IS_MY_CLABE_STATEMENT}</span>
      </p>
    </div>
  );
}

export function BankForm(props: {
  stallName: string;
  values: BankFormValues;
  banks: BankTable;
  error: string | null;
  busy: boolean;
  onChange: (values: BankFormValues) => void;
  onSubmit: (event: FormEvent) => void;
  /** "Cambiar de puesto", for an owner with more than one stall (SPEC 12 Part C). */
  switchStall?: ReactNode;
}) {
  const { values, onChange } = props;
  const [showWhere, setShowWhere] = useState(false);
  const [showCodiBanks, setShowCodiBanks] = useState(false);
  const bank = clabeBankEntry(values.clabe, props.banks);
  // Once 18 digits are typed, say right away whether they are right.
  const typed = clabeDigits(values.clabe);
  const clabeHint = typed.length >= 18 ? clabeError(typed) : null;
  return (
    <main className="screen entrar">
      <SetupHeader title={SETUP_TEXT.bankTitle} eyebrow={props.stallName} />
      {props.switchStall}
      <form className="card entrar-form" onSubmit={props.onSubmit} noValidate>
        <label className="field">
          <span>{SETUP_TEXT.holderLabel}</span>
          <input
            type="text"
            name="holder"
            autoComplete="name"
            maxLength={120}
            value={values.holder}
            aria-describedby="holder-help holder-public"
            onChange={(e) => onChange({ ...values, holder: e.target.value })}
          />
        </label>
        <p id="holder-help" className="hint">
          {SETUP_TEXT.holderHelp}
        </p>
        <p id="holder-public" className="hint">
          {SETUP_TEXT.holderPublic}
        </p>
        <label className="field">
          <span>{SETUP_TEXT.clabeLabel}</span>
          <input
            className="clabe-input"
            type="text"
            inputMode="numeric"
            pattern="[0-9 ]*"
            autoComplete="off"
            name="clabe"
            maxLength={24}
            value={values.clabe}
            aria-describedby="clabe-help"
            onChange={(e) => onChange({ ...values, clabe: e.target.value.replace(/[^\d ]/g, "") })}
          />
        </label>
        <p id="clabe-help" className="hint">
          {SETUP_TEXT.clabeHelp}
        </p>
        {bank && <p className="clabe-bank">{bank.name}</p>}
        {bank && !bank.codi && <p className="notice warning">{noCodiWarning(bank.name)}</p>}
        {clabeHint && <p className="notice error">{clabeHint}</p>}
        <CodiBanks banks={props.banks} open={showCodiBanks} onToggle={() => setShowCodiBanks(!showCodiBanks)} />
        <button
          type="button"
          className="link-button"
          aria-expanded={showWhere}
          aria-controls="where-clabe"
          onClick={() => setShowWhere(!showWhere)}
        >
          {SETUP_TEXT.whereLink}
        </button>
        {showWhere && <WhereIsMyClabe />}
        <label className="consent">
          <input
            type="checkbox"
            name="consent"
            checked={values.consent}
            onChange={(e) => onChange({ ...values, consent: e.target.checked })}
          />
          <span>{CONSENT_TEXT}</span>
        </label>
        <ErrorLine error={props.error} />
        <button className="primary" type="submit" disabled={props.busy}>
          {SETUP_TEXT.bankButton}
        </button>
        <HelpButton step={HELP_STEPS.bank} stallName={props.stallName} />
      </form>
    </main>
  );
}

export { CLABE_ERRORS };

// --- Status screens ---------------------------------------------------------------------

/**
 * A stall that cannot charge yet (SPEC 11): no section bar, one screen. The
 * status card, then "Mientras tanto" with one example, then the pilón settings
 * (`pilon`), then "Ayuda" and "Cerrar sesión en este celular" (`footer`).
 */
function NotReadyOwnerLayout(props: {
  stallName: string;
  status: ReactNode;
  pilon?: ReactNode;
  footer?: ReactNode;
  switchStall?: ReactNode;
}) {
  return (
    <main className="screen entrar setup-status">
      <SetupHeader title={props.stallName} />
      {props.switchStall}
      {props.status}
      <ListenButton
        label={SETUP_TEXT.listen}
        render={(button) => (
          <section className="card setup-meanwhile" aria-labelledby="meanwhile-title">
            <h2 id="meanwhile-title">{SETUP_TEXT.meanwhile}</h2>
            <p className="example-label">Ejemplo de la pantalla de la Caja</p>
            {button}
          </section>
        )}
      />
      {props.pilon}
      {props.footer}
    </main>
  );
}

/** pending / processing: the account is with Banxico. */
export function ReviewScreen(props: { stallName: string; pilon?: ReactNode; footer?: ReactNode; switchStall?: ReactNode }) {
  return (
    <NotReadyOwnerLayout
      {...props}
      status={
        <section className="card setup-message" role="status">
          <h2>{SETUP_TEXT.reviewTitle}</h2>
          <p>{SETUP_TEXT.reviewText}</p>
        </section>
      }
    />
  );
}

/** error: what to check, and "Intentar con otra CLABE" inside the same card. */
export function AccountErrorScreen(props: {
  stallName: string;
  onRetry: () => void;
  pilon?: ReactNode;
  footer?: ReactNode;
  switchStall?: ReactNode;
}) {
  return (
    <NotReadyOwnerLayout
      {...props}
      status={
        <section className="card setup-message" role="alert">
          <h2>{SETUP_TEXT.errorTitle}</h2>
          <p>{SETUP_TEXT.errorText}</p>
          <button type="button" className="primary" onClick={props.onRetry}>
            {SETUP_TEXT.errorButton}
          </button>
        </section>
      }
    />
  );
}

/**
 * "Ayuda" (every owner, whenever the support number is set) and "Cerrar sesión
 * en este celular" (owner session only), in one card at the bottom; the card
 * hides itself when neither shows.
 */
export function OwnerFooter(props: { step: string; stallName: string; onLogout?: () => void; addStall?: boolean }) {
  return (
    <section className="card owner-footer" aria-label="Ayuda y sesión">
      <HelpButton step={props.step} stallName={props.stallName} />
      {/* SPEC 12: above the logout, only on Inicio and only below the stall limit. */}
      {props.addStall && (
        <a className="link-button" href={ADD_STALL_PATH}>
          {ADD_STALL_TEXT}
        </a>
      )}
      {props.onLogout && (
        <button type="button" className="link-button" onClick={props.onLogout}>
          Cerrar sesión en este celular
        </button>
      )}
    </section>
  );
}

/** "Cambiar de puesto": back to "Tus puestos" (/entrar), for an owner with more than one stall. */
export function SwitchStallLink() {
  return (
    <a className="link-button switch-stall" href="/entrar">
      Cambiar de puesto
    </a>
  );
}

/** Which screen the owner page shows for a bank status. */
export type SetupView = "bank-form" | "review" | "error" | "panel";

export function setupView(status: BankStatus, retrying: boolean): SetupView {
  if (status === "none") return "bank-form";
  if (status === "error") return retrying ? "bank-form" : "error";
  if (status === "pending" || status === "processing") return "review";
  return "panel";
}

// --- "Para empezar" ------------------------------------------------------------------

export function StartChecklist(props: {
  checklist: Checklist;
  /** What a row does when tapped (rows 3 to 5); row 1 and 2 only show. */
  onRow: (key: ChecklistKey) => void;
}) {
  const { checklist } = props;
  if (checklistComplete(checklist)) {
    return (
      <section className="card start-checklist done" aria-label={SETUP_TEXT.checklistTitle}>
        <p className="start-done">✓ {SETUP_TEXT.allDone}</p>
      </section>
    );
  }
  return (
    <section className="card start-checklist" aria-labelledby="start-title">
      <h2 id="start-title">{SETUP_TEXT.checklistTitle}</h2>
      <ol className="start-rows">
        {checklistRows(checklist).map((row) => {
          const tappable = row.key === "cartel" || row.key === "pilon" || row.key === "workers";
          const mark = (
            <span className={row.done ? "start-mark done" : "start-mark"} aria-hidden="true">
              {row.done ? "✓" : ""}
            </span>
          );
          const label = (
            <>
              {mark}
              <span className="start-label">
                {row.label}
                <span className="visually-hidden">{row.done ? " (listo)" : " (pendiente)"}</span>
              </span>
            </>
          );
          return (
            <li key={row.key} className={row.disabled ? "start-row disabled" : "start-row"}>
              {tappable ? (
                <button type="button" className="start-button" disabled={row.disabled} onClick={() => props.onRow(row.key)}>
                  {label}
                </button>
              ) : (
                <div className="start-static" aria-disabled={row.disabled || undefined}>
                  {label}
                </div>
              )}
              {row.hint && !row.disabled && <p className="hint start-hint">{row.hint}</p>}
            </li>
          );
        })}
      </ol>
    </section>
  );
}

/** Cartel, QR page and Caja of a stall that cannot charge yet (409). */
export function NotReadyScreen() {
  useEffect(() => {
    document.title = "Marchante";
  }, []);
  return (
    <main className="screen center">
      <Wordmark className="wordmark-small" />
      <p className="moved-text">{SETUP_TEXT.notReady}</p>
    </main>
  );
}
