/**
 * Painted-sign ornaments for the public page (SPEC 07: decoration drawn by
 * hand as inline SVG or CSS, never artwork from the brand board). Decorative
 * only: hidden from screen readers, coloured with fill/stroke classes in CSS.
 */

/** The painted swash under the hero's wordmark: two tapered brush strokes rolled into scrolls, a diamond between. */
export function HeroSwash() {
  const half = (
    <>
      {/* a tapered brush stroke, thick near the centre */}
      <path className="orn-orange-fill" d="M146 15.2C112 9.5 74 9 38 13.4c35-2 73-.6 108 5.6Z" />
      {/* the scroll at its end */}
      <path className="orn-green-stroke" d="M38 13.4c-11 1.4-15 9-9 11.6 5 2.2 8.6-2.4 5-4.8" />
      <path className="orn-yellow-stroke" d="M58 21.5c22 2.2 46 2.6 70 .6" />
      <circle className="orn-orange-fill" cx="16" cy="16" r="2.6" />
    </>
  );
  return (
    <svg className="hero-swash" viewBox="0 0 320 32" aria-hidden="true" focusable="false">
      <g className="hero-swash-left">{half}</g>
      <g className="hero-swash-right" transform="matrix(-1 0 0 1 320 0)">
        {half}
      </g>
      <path className="orn-diamond" d="M160 5l10.5 11L160 27l-10.5-11Z" />
      <circle className="orn-green-fill" cx="160" cy="16" r="3" />
    </svg>
  );
}

/** A painted divider between sections: a double rule each side, a small diamond with two dots in the middle. */
export function PaintedRule() {
  return (
    <div className="painted-rule reveal" aria-hidden="true">
      <span className="painted-rule-line" />
      <svg className="painted-rule-mark" viewBox="0 0 72 20" focusable="false">
        <circle className="orn-orange-fill" cx="8" cy="10" r="2.6" />
        <path className="orn-diamond" d="M36 2l8 8-8 8-8-8Z" />
        <circle className="orn-orange-fill" cx="64" cy="10" r="2.6" />
      </svg>
      <span className="painted-rule-line" />
    </div>
  );
}

/** A small speaker with sound waves, for "Escuchar el ejemplo". */
export function SpeakerIcon() {
  return (
    <svg className="icon" viewBox="0 0 24 24" width="1.2em" height="1.2em" aria-hidden="true" focusable="false">
      <path fill="currentColor" d="M4 9h3.5L12 5v14l-4.5-4H4a1 1 0 0 1-1-1v-4a1 1 0 0 1 1-1Z" />
      <path
        d="M15.5 9.2a4 4 0 0 1 0 5.6M18.3 6.6a7.8 7.8 0 0 1 0 10.8"
        fill="none"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
