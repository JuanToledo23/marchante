import { Fragment, useCallback, useEffect, useRef, useState, type ReactNode } from "react";
import { formatMoney } from "../lib/format";
import {
  BEATS,
  EXAMPLE_AMOUNT_CENTAVOS,
  EXAMPLE_ANNOUNCEMENT,
  EXAMPLE_BANK,
  EXAMPLE_EVERY,
  EXAMPLE_REWARD_ANNOUNCEMENT,
  EXAMPLE_TIME,
  FINAL_STEP,
  exampleVoice,
  isPilonLoop,
  listenStep,
  nextStep,
  phrases,
  type ExampleVoice,
  type StoryStep,
} from "../lib/homeExample";
import { useMotionAllowed, useOnScreen } from "../lib/motion";
import { unlockAudio } from "../lib/speech";
import { GiftIcon } from "./Icons";
import { SpeakerIcon } from "./Ornaments";

const AMOUNT = formatMoney(EXAMPLE_AMOUNT_CENTAVOS);

/**
 * The home page's example of use: a short loop in three beats that match
 * "Cómo funciona" (scan, pay, the Caja says it), with the pilón moment every
 * third loop. Always labelled as an example; it never touches the API. The
 * pictures are hidden from screen readers, which get the label and the
 * sentence. With reduced motion, no script, or off screen, it rests on the
 * final Caja card.
 */
export default function ExampleStory() {
  const figure = useRef<HTMLElement>(null);
  const motion = useMotionAllowed();
  const active = useOnScreen(figure, motion);
  const [step, setStep] = useState<StoryStep>(FINAL_STEP);
  // Bumped to restart the CSS animations from the start of a beat.
  const [run, setRun] = useState(0);

  // Coming on screen (again): start from the first beat.
  useEffect(() => {
    if (!active) return;
    setStep((s) => ({ beat: 0, loop: s.loop }));
    setRun((r) => r + 1);
  }, [active]);

  // Leaving motion (reduced motion turned on): rest on the final card.
  useEffect(() => {
    if (!motion) setStep(FINAL_STEP);
  }, [motion]);

  useEffect(() => {
    if (!active) return;
    const timer = window.setTimeout(() => setStep(nextStep), BEATS[step.beat].ms);
    return () => window.clearTimeout(timer);
  }, [active, step]);

  const onListen = useCallback(() => {
    if (!motion) return;
    setStep(listenStep);
    setRun((r) => r + 1);
  }, [motion]);

  const beat = BEATS[step.beat].beat;
  const pilon = motion && isPilonLoop(step.loop);
  return (
    <figure
      ref={figure}
      className="home-caja-example story"
      data-beat={beat}
      data-variant={pilon ? "pilon" : "pago"}
      data-motion={motion ? "on" : "off"}
      data-paused={motion && !active ? "true" : undefined}
    >
      <figcaption className="story-label">
        <span className="example-label">Ejemplo de la pantalla de la Caja</span>
        <span className="visually-hidden">
          <q>{EXAMPLE_ANNOUNCEMENT}</q>
        </span>
      </figcaption>

      <div className="story-stage" aria-hidden="true" key={`stage-${run}`}>
        <ScanScene />
        <PayScene />
        <CajaScene />
      </div>

      <div className="story-caption" aria-hidden="true" key={`caption-${run}`}>
        <p className="story-cap story-cap-scan">
          <span className="story-step">1</span> El cliente escanea el código.
        </p>
        <p className="story-cap story-cap-pay">
          <span className="story-step">2</span> Escribe el monto y aprueba.
        </p>
        <Quote className="story-cap-pago" sentence={EXAMPLE_ANNOUNCEMENT} />
        <Quote className="story-cap-pilon" sentence={EXAMPLE_REWARD_ANNOUNCEMENT} />
      </div>

      <ListenButton onPlay={onListen} />
    </figure>
  );
}

function Quote({ className, sentence }: { className: string; sentence: string }) {
  return (
    <p className={`story-cap story-quote ${className}`}>
      {phrases(sentence).map((phrase, i) => (
        <Fragment key={phrase}>
          {i > 0 && " "}
          <span className="story-phrase" style={{ ["--i" as string]: i }}>
            {phrase}
          </span>
        </Fragment>
      ))}
    </p>
  );
}

/** A small printed code, as drawn on the stall's poster (a drawing, not a real QR). */
function CodeDrawing({ className }: { className?: string }) {
  const modules = [
    [12, 2], [14, 4], [12, 6], [16, 8], [2, 12], [6, 12], [10, 12], [14, 12], [18, 12],
    [4, 14], [12, 14], [16, 16], [12, 16], [14, 18], [18, 18], [10, 18],
  ];
  return (
    <svg className={className} viewBox="0 0 22 22" focusable="false">
      {[
        [1, 1],
        [15, 1],
        [1, 15],
      ].map(([x, y]) => (
        <g key={`${x}-${y}`}>
          <rect x={x} y={y} width="6" height="6" fill="none" stroke="currentColor" strokeWidth="1.4" />
          <rect x={x + 2} y={y + 2} width="2" height="2" fill="currentColor" />
        </g>
      ))}
      {modules.map(([x, y]) => (
        <rect key={`${x}-${y}`} x={x} y={y} width="2" height="2" fill="currentColor" />
      ))}
    </svg>
  );
}

function Check() {
  return (
    <span className="story-check">
      <svg viewBox="0 0 24 24" focusable="false">
        <path d="M6 12.5l4 4 8-9" fill="none" stroke="currentColor" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
      </svg>
    </span>
  );
}

/** a. The customer's phone scans the stall's printed code. */
function ScanScene() {
  return (
    <div className="story-scene scene-scan">
      <div className="story-sign">
        <span className="story-sign-band" />
        <CodeDrawing className="story-sign-code" />
      </div>
      <div className="story-phone story-phone-scan">
        <span className="story-phone-notch" />
        <div className="story-viewfinder">
          <CodeDrawing className="story-viewfinder-code" />
          <span className="story-scanline" />
        </div>
        <Check />
      </div>
    </div>
  );
}

/** b. The customer types the amount and approves. */
function PayScene() {
  return (
    <div className="story-scene scene-pay">
      <div className="story-phone story-phone-pay">
        <span className="story-phone-notch" />
        <p className="story-typed">
          {[...AMOUNT].map((ch, i) => (
            <span key={i} style={{ ["--i" as string]: i }}>
              {ch}
            </span>
          ))}
        </p>
        <span className="story-typed-rule" />
        <span className="story-approve">Aprobar</span>
        <Check />
      </div>
    </div>
  );
}

/** c. The Caja receives it and says it; every third loop, the pilón moment. */
function CajaScene() {
  return (
    <div className="story-scene scene-caja">
      <div className="example-screen">
        <div className="story-caja-top">
          <span className="story-sound">
            <span className="story-ring" />
            <span className="story-ring story-ring-2" />
            <SpeakerIcon />
          </span>
          <p className="example-status">Conectado</p>
        </div>
        <div className="story-cards">
          <CajaCard reward={false} />
          <CajaCard reward />
        </div>
      </div>
    </div>
  );
}

function CajaCard({ reward }: { reward: boolean }) {
  const filled = reward ? EXAMPLE_EVERY : 3;
  return (
    <div className={`story-card ${reward ? "story-card-pilon" : "story-card-pago"}`}>
      <p className="example-amount">{AMOUNT}</p>
      <p className="example-meta">
        {EXAMPLE_BANK} · {EXAMPLE_TIME}
      </p>
      <p className="example-markers">
        {Array.from({ length: EXAMPLE_EVERY }, (_, i) => (
          <span key={i} className={i < filled ? "filled" : undefined} style={{ ["--i" as string]: i }} />
        ))}
      </p>
      <p className="example-progress">
        {filled} de {EXAMPLE_EVERY}
      </p>
      {reward && (
        <p className="story-reward">
          <GiftIcon /> ¡Le toca su pilón!
        </p>
      )}
    </div>
  );
}

/**
 * "Escuchar el ejemplo": the sentence in the Chalán's real clips, through the
 * Caja's own player. Shown only once the voice manifest lists every clip;
 * hidden for good if they cannot load or play. Never plays on its own.
 * Also on the owner page while the bank account is in review (SPEC 10), with
 * its own label and no story to move.
 */
export function ListenButton({
  onPlay,
  label = "Escuchar el ejemplo",
  render,
}: {
  onPlay?: () => void;
  label?: string;
  /** Wraps the button (a card around it, say); nothing at all is shown while there is no button. */
  render?: (button: ReactNode) => ReactNode;
}) {
  const voice = useRef<ExampleVoice | null>(null);
  const [state, setState] = useState<"unknown" | "ready" | "playing" | "unavailable">("unknown");

  useEffect(() => {
    let alive = true;
    // The manifest is large: ask for it once the page has settled, not while it loads.
    const start = () => {
      voice.current ??= exampleVoice();
      void voice.current.available().then((ok) => alive && setState(ok ? "ready" : "unavailable"));
    };
    const idle = "requestIdleCallback" in window;
    const handle = idle ? window.requestIdleCallback(start, { timeout: 2500 }) : window.setTimeout(start, 1200);
    return () => {
      alive = false;
      if (idle) window.cancelIdleCallback(handle);
      else window.clearTimeout(handle);
    };
  }, []);

  const listen = async () => {
    const v = voice.current;
    if (!v || state !== "ready") return;
    setState("playing");
    // Inside the tap: browsers allow sound only from a user gesture.
    const unlocked = unlockAudio().catch(() => undefined);
    onPlay?.();
    await unlocked;
    setState((await v.play()) ? "ready" : "unavailable");
  };

  const shown = state === "ready" || state === "playing";
  const button = shown && (
    <button type="button" className="secondary story-listen" onClick={listen} aria-busy={state === "playing"}>
      <SpeakerIcon /> {label}
    </button>
  );
  if (render) return shown ? <>{render(button)}</> : null;
  return <div className="story-listen-slot">{button}</div>;
}
