/**
 * Simple line drawings for the home page and the poster (SPEC 04): inline SVG,
 * no assets, no logos. Black strokes on white so they survive a black-and-white
 * printer; on screen they take the text color. Always next to words that say
 * the same thing, so they are decorative for screen readers.
 */

import type { ReactNode } from "react";

const STROKE = {
  fill: "none",
  stroke: "currentColor",
  strokeWidth: 4,
  strokeLinecap: "round" as const,
  strokeLinejoin: "round" as const,
};

function Phone({ children }: { children?: ReactNode }) {
  return (
    <>
      <rect x="32" y="8" width="56" height="104" rx="9" {...STROKE} />
      <path d="M52 16h16" {...STROKE} />
      <path d="M54 104h12" {...STROKE} />
      {children}
    </>
  );
}

/**
 * Without `label` the drawing is decorative (aria-hidden): the words next to it
 * say the same. With `label` it is an image with that accessible name (SPEC 12
 * Part B picture guides).
 */
function Drawing({ children, className, label }: { children: ReactNode; className?: string; label?: string }) {
  const a11y = label ? { role: "img", "aria-label": label } : { "aria-hidden": true as const };
  return (
    <svg className={`drawing${className ? ` ${className}` : ""}`} viewBox="0 0 120 120" focusable="false" {...a11y}>
      {children}
    </svg>
  );
}

interface DrawingProps {
  className?: string;
  /** When present, the drawing gets role="img" and this aria-label instead of aria-hidden. */
  label?: string;
}

/** A phone pointing its camera frame at a QR code. */
export function ScanDrawing({ className, label }: DrawingProps) {
  return (
    <Drawing className={className} label={label}>
      <Phone>
        {/* camera frame corners */}
        <path d="M42 36v-8h8M70 28h8v8M78 76v8h-8M50 84h-8v-8" {...STROKE} />
        {/* a QR code: three finder squares and a few modules */}
        <rect x="47" y="41" width="10" height="10" {...STROKE} strokeWidth={3} />
        <rect x="63" y="41" width="10" height="10" {...STROKE} strokeWidth={3} />
        <rect x="47" y="61" width="10" height="10" {...STROKE} strokeWidth={3} />
        <path d="M64 62h3M70 62h3M64 68h9M67 72h6" {...STROKE} strokeWidth={3} />
        {/* scan line */}
        <path className="drawing-scanline" d="M38 56h44" {...STROKE} strokeDasharray="2 6" />
      </Phone>
    </Drawing>
  );
}

/** A phone with an amount being typed. */
export function AmountDrawing({ className, label }: DrawingProps) {
  return (
    <Drawing className={className} label={label}>
      <Phone>
        {/* a dollar sign drawn with strokes, then the amount's underline */}
        <path d="M49 31c-2-2-9-2-9 3s9 4 9 9-7 5-9 3M44.5 28v22" {...STROKE} strokeWidth={3} />
        <path d="M56 46h24" {...STROKE} />
        {/* keypad */}
        {[60, 72, 84].map((y) =>
          [46, 60, 74].map((x) => <circle key={`${x}-${y}`} cx={x} cy={y} r="3" fill="currentColor" />),
        )}
        <path className="drawing-cursor" d="M76 30l2 8" {...STROKE} strokeWidth={3} />
      </Phone>
    </Drawing>
  );
}

/** A phone with a check mark: the payment is approved. */
export function ApproveDrawing({ className, label }: DrawingProps) {
  return (
    <Drawing className={className} label={label}>
      <Phone>
        <g className="drawing-check">
          <circle cx="60" cy="56" r="17" {...STROKE} />
          <path d="M51 56l6 6 12-13" {...STROKE} />
        </g>
        <rect x="42" y="82" width="36" height="12" rx="6" {...STROKE} strokeWidth={3} />
      </Phone>
    </Drawing>
  );
}

/** The stall's phone saying the payment out loud. */
export function SpeakDrawing({ className }: { className?: string }) {
  return (
    <Drawing className={className}>
      <rect x="14" y="18" width="50" height="90" rx="9" {...STROKE} />
      <path d="M32 26h14" {...STROKE} />
      {/* the big amount on the Caja: a dollar sign and a bar */}
      <path d="M33 50c-2-2-9-2-9 3s9 4 9 9-7 5-9 3M28.5 47v22" {...STROKE} strokeWidth={3} />
      <path d="M38 58h18" {...STROKE} strokeWidth={6} />
      <path d="M24 82h30" {...STROKE} strokeWidth={3} />
      {/* sound waves */}
      <path className="drawing-wave drawing-wave-1" d="M76 50a14 14 0 0 1 0 22" {...STROKE} />
      <path className="drawing-wave drawing-wave-2" d="M86 42a26 26 0 0 1 0 38" {...STROKE} />
      <path className="drawing-wave drawing-wave-3" d="M96 34a38 38 0 0 1 0 54" {...STROKE} />
    </Drawing>
  );
}

/**
 * iPhone guide, step 1 (SPEC 06 section 4.2): Safari's bottom bar with the
 * share button (a box with an arrow going up) circled.
 */
export function ShareStepDrawing() {
  return (
    <Drawing className="install-drawing">
      <rect x="6" y="70" width="108" height="40" rx="8" {...STROKE} />
      <path d="M24 90h10M86 90h10" {...STROKE} />
      <circle cx="60" cy="90" r="17" {...STROKE} strokeWidth={3} strokeDasharray="5 5" />
      <path d="M53 87v11h14V87" {...STROKE} strokeWidth={3} />
      <path d="M60 80v12M55 85l5-5 5 5" {...STROKE} strokeWidth={3} />
      <path d="M60 16v34M48 38l12 12 12-12" {...STROKE} />
    </Drawing>
  );
}

/** iPhone guide, step 2: the menu line "Agregar a inicio" with its plus-in-a-square icon. */
export function AddToHomeStepDrawing() {
  return (
    <Drawing className="install-drawing">
      <rect x="6" y="18" width="108" height="84" rx="10" {...STROKE} />
      <path d="M6 46h108M6 74h108" {...STROKE} strokeWidth={2} />
      <path d="M18 60h52" {...STROKE} />
      <rect x="84" y="50" width="20" height="20" rx="4" {...STROKE} strokeWidth={3} />
      <path d="M94 54v12M88 60h12" {...STROKE} strokeWidth={3} />
      <path d="M18 32h36M18 88h44" {...STROKE} strokeWidth={2} />
    </Drawing>
  );
}

/*
 * "¿Dónde encuentro mi CLABE?" guide (SPEC 12 Part B): a generic phone with
 * generic shapes. No bank names, no logos, no copy of any real bank app.
 * Each one always has a text alternative (`label`).
 */

/** Step 1: a phone's home screen, a grid of app squares, one of them circled. */
export function AppGridDrawing({ className, label }: DrawingProps & { label: string }) {
  const squares = [26, 42, 58, 74].flatMap((y) => [41, 55, 69].map((x) => ({ x, y })));
  return (
    <Drawing className={className} label={label}>
      <Phone>
        {squares.map(({ x, y }) =>
          x === 55 && y === 42 ? (
            <rect key={`${x}-${y}`} x={x} y={y} width="10" height="10" rx="2" fill="currentColor" />
          ) : (
            <rect key={`${x}-${y}`} x={x} y={y} width="10" height="10" rx="2" {...STROKE} strokeWidth={2} />
          ),
        )}
        <circle cx="60" cy="47" r="12" {...STROKE} strokeWidth={3} strokeDasharray="5 5" />
      </Phone>
    </Drawing>
  );
}

/** Step 2: an account card on the phone, with a finger tap on it. */
export function AccountTapDrawing({ className, label }: DrawingProps & { label: string }) {
  return (
    <Drawing className={className} label={label}>
      <Phone>
        <path d="M42 30h22" {...STROKE} strokeWidth={3} />
        <rect x="40" y="40" width="40" height="26" rx="5" {...STROKE} strokeWidth={3} />
        <path d="M46 50h16M46 58h24" {...STROKE} strokeWidth={3} />
        <path d="M42 78h36M42 90h26" {...STROKE} strokeWidth={2} />
        {/* the tap: a dot with a ring around it */}
        <circle cx="72" cy="56" r="4" fill="currentColor" />
        <circle cx="72" cy="56" r="10" {...STROKE} strokeWidth={2} strokeDasharray="4 4" />
      </Phone>
    </Drawing>
  );
}

/** Step 3: a label line and 18 small digit marks (three rows of 3 + 3), inside a highlight box. */
export function ClabeDigitsDrawing({ className, label }: DrawingProps & { label: string }) {
  const dots = [50, 60, 70].flatMap((y) => [45, 50, 55, 65, 70, 75].map((x) => ({ x, y })));
  return (
    <Drawing className={className} label={label}>
      <Phone>
        <path d="M42 30h20" {...STROKE} strokeWidth={3} />
        <rect x="38" y="40" width="44" height="40" rx="6" {...STROKE} strokeWidth={3} strokeDasharray="5 5" />
        {dots.map(({ x, y }) => (
          <circle key={`${x}-${y}`} cx={x} cy={y} r="2" fill="currentColor" />
        ))}
        <path d="M42 92h28" {...STROKE} strokeWidth={2} />
      </Phone>
    </Drawing>
  );
}

/** A plain paper statement: folded corner, text lines and a row of digit marks. */
export function StatementDrawing({ className, label }: DrawingProps & { label: string }) {
  return (
    <Drawing className={className} label={label}>
      <path d="M28 10h48l16 16v84H28z" {...STROKE} />
      <path d="M76 10v16h16" {...STROKE} />
      <path d="M38 34h26M38 48h44M38 60h36" {...STROKE} strokeWidth={3} />
      <rect x="34" y="72" width="52" height="16" rx="4" {...STROKE} strokeWidth={3} strokeDasharray="5 5" />
      {[42, 48, 54, 66, 72, 78].map((x) => (
        <circle key={x} cx={x} cy="80" r="2" fill="currentColor" />
      ))}
      <path d="M38 98h30" {...STROKE} strokeWidth={2} />
    </Drawing>
  );
}
