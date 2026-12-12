import wordmarkBlackUrl from "../assets/brand/wordmark-black.webp";
import wordmarkUrl from "../assets/brand/wordmark.webp";

/** Intrinsic size of both files (scripts/build_brand_assets.py), so the page never jumps. */
const WIDTH = 1120;
const HEIGHT = 428;

/**
 * The "Marchante" wordmark (SPEC 07): the sign-painter lettering exists only as
 * this image, never as a font. `black` is the one-colour version for printing.
 * Its text alternative is the word itself, so headings and links that hold it
 * keep the name "Marchante".
 */
export default function Wordmark({
  className,
  variant = "color",
  alt = "Marchante",
}: {
  className?: string;
  variant?: "color" | "black";
  alt?: string;
}) {
  return (
    <img
      className={className ? `wordmark ${className}` : "wordmark"}
      src={variant === "black" ? wordmarkBlackUrl : wordmarkUrl}
      alt={alt}
      width={WIDTH}
      height={HEIGHT}
      decoding="async"
    />
  );
}

/**
 * A painted-sign corner flourish, drawn by hand as a small inline SVG (no
 * artwork from the brand board). Decoration only: hidden from screen readers.
 * Coloured through `fill`/`stroke` in CSS, never `color`, so a printed page's
 * text colour stays black. Rotate it with the `corner` class.
 */
export function SignCorner({ corner }: { corner: "tl" | "tr" | "bl" | "br" }) {
  return (
    <svg className={`sign-corner sign-corner-${corner}`} viewBox="0 0 48 48" aria-hidden="true" focusable="false">
      {/* A quarter arc across the corner, each end rolled into a small scroll. */}
      <path
        className="sign-corner-curl"
        d="M8 42 C8 22 22 8 42 8 C47 8 47 15 42 15 C38 15 38 11 41 11 M8 42 C8 47 15 47 15 42 C15 38 11 38 11 41"
      />
      <circle className="sign-corner-dot" cx="19" cy="19" r="3" />
    </svg>
  );
}
