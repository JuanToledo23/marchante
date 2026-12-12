# SPEC 07 — Visual identity ("rótulo de mercado")

Paste this whole document into a new Claude Code session opened at the repo root
(`/Users/juantoledo/Personal/hackathon/marchante`, branch `main`).

## 0. Context you need

Marchante is a live product (FastAPI backend; React 18 + TypeScript + Vite frontend; one Docker
image on Fly.io). A market stall has a fixed CoDi QR; a phone at the stall (the **Caja**) plays a
sound and says each payment aloud with the product's own voice, a helper called **"el Chalán"**;
the owner has a private page with Ventas, Pilón and Celulares; there is an admin page, a public
page with a live demo, a privacy notice, a QR page and a printable letter-size poster (cartel).
The Caja and the owner page can be installed as an app (per-page web manifests, a minimal service
worker).

The product rule for every screen: **easy for anyone, regardless of age or schooling.** Few
words, big numbers, one thing per screen. The identity must never make the product harder to
use. When identity and ease of use conflict, ease of use wins.

This stage applies the chosen visual identity, **sign-painter lettering from a Mexican market
("rótulo de mercado")**, to every surface. **It changes no behavior.**

The source is one image supplied by Juan at
`brand/source/identidad-original.jpeg` (2688×1512, a concept board). **If that file is missing,
stop and say so; that is the only reason to stop.** Otherwise do not stop to ask questions:
decide, and report the decision.

Before writing code, read `README.md`, `DECISIONS.md` and the `SPEC_0*.md` files, then the
frontend's styles, every page listed in section 5, the web manifests, the service worker rules,
the security headers (CSP) and the end-to-end checks for size, contrast and tap targets. Follow
the repo's structure and naming; where it differs from this spec, follow the repo and report it.

## 1. Hard rules for this session

- Work directly on `main`. No branches.
- Do not commit until Juan has reviewed and approved. Never push.
- Never `git add -A` or `git add .`; always explicit paths.
- No AI attribution anywhere: no "Co-Authored-By", no "Generated with", no session links.
- Never commit `.env`, `audio_raw/`, `audio_preview/`, `INVESTIGATION_*`, `HANDOFF_*` or test
  artifacts.
- Do not run any `fly` command. Do not call the ElevenLabs API or run the voice generator.
- Do not delete or weaken any existing test. No new runbook files.
- **No behavior change**: no change to payments, pilón, access, voice, sounds, the live stream,
  the database or any API. No migration.
- **No third-party requests at runtime.** Fonts and images are served from this site. Do not
  loosen the CSP; if a directive must be added for self-hosted fonts, add only `'self'`.
- Do not generate new artwork with any AI tool, and do not copy any element of the source image
  other than the two named in section 2.
- No CoDi or pey logos anywhere. "CoDi" appears as plain text only.

## 2. What to take from the source image

Open the image and look at it. Take exactly two things:

1. **The wordmark**: the word "Marchante" in sign-painter lettering (orange letters, yellow
   outline, green shadow).
2. **The app icon**: the green square with the letter M.

Ignore everything else on the board, in particular the phosphorescent star, the decorated
"$187" and the two other style directions (a clean one and a poster-board one).

## 3. Brand assets

Write a small repeatable script, `scripts/build_brand_assets.py`, that reads the source image
and writes every asset below. It makes no network calls; you run it. Use Pillow as a
development-only tool (do not add it to the production image). Running it twice must give
identical files.

- **Wordmark, color**: cropped tight, background removed with clean soft edges (no halo, no
  leftover background color), as PNG with transparency at the source's native resolution. Do not
  upscale it.
- **Wordmark, one color**: a solid black version for one-color printing. A plain threshold of
  outline plus shadow will likely turn the word into a blob; build it from the letter shapes so
  the word stays clearly readable. Look at the result and iterate until it reads well at 40 mm
  wide.
- **App icons** from the green M square: 192 and 512 PNG, a 512 maskable PNG (M inside the safe
  zone, green extended to the edges), apple-touch-icon 180, favicons 32 and 16. If the crop is
  smaller than the target, upscale with a high-quality filter and report the source size
  honestly.
- **Share image** for the public page: 1200×630, cream background, the color wordmark centered.

After each run, **look at the outputs yourself** on cream, white and dark backgrounds and fix
what looks wrong before moving on. Keep the crop boxes and thresholds as named values at the top
of the script.

## 4. Design tokens and type

### 4.1 Palette

Five colors, sampled from the source image and then adjusted for contrast: **naranja mamey**,
**amarillo cálido**, **verde profundo**, **crema**, **negro**. Define them once as CSS variables
with these names in Spanish, plus the derived shades you need.

Rules:

- Default screen: black text on cream.
- All text meets WCAG AA (4.5:1; 3:1 only for large text). Orange on cream will probably fail for
  small text: use orange for large titles and accents only, or as a background with black text
  where that passes.
- Primary buttons: deep green with cream text, if that passes AA; otherwise adjust the green.
- **The pilón moment**: a yellow band with black text.
- Never rely on color alone: every state keeps its text label or icon.
- Do not add a dark theme. If one exists, keep it working with the same tokens.
- Update the web manifests' `theme_color` and `background_color` and the page's theme-color meta
  to the palette.

### 4.2 Type

- **Sign-painter lettering exists only as the wordmark image.** Never imitate it with a display
  font, and never set stall names, amounts or UI text in a lettering style.
- One plain, sturdy sans-serif for everything else, with an open license, **self-hosted**
  (bundled by the build). Prefer **Atkinson Hyperlegible Next**, then **Atkinson Hyperlegible**,
  installed from the Fontsource npm package; confirm the license in the package is the SIL Open
  Font License. Latin subset only, weights regular and bold (plus an extra-bold if the family has
  one, for amounts). `font-display: swap`, with the current system font stack as fallback.
- Amounts use the plain font, large and bold, with tabular numerals where the font supports
  them. Do not decorate amounts.

## 5. Applying the identity

General: generous spacing, large tap targets, the existing layout and information order stay.
Decoration never sits next to an amount, a QR or a primary button.

- **Caja**
  - The screen with "Activar sonido": the color wordmark at the top, modest in size, and under
    the button one line of plain text: **"Tu Chalán te avisa cada pago."**
  - While selling: no wordmark competing with the amount. The amount dominates. The pilón band is
    yellow with black text. The "Caja N" label, connection state and "Repetir último" keep their
    behavior and stay readable at arm's length.
  - The no-access screen and the install invitation follow the palette.
- **Owner page** (Ventas, Pilón, Celulares): small wordmark in the header; numbers in the plain
  font; breakdown bars in palette colors with their labels; switches keep their visible
  "Prendido" / "Apagado" labels.
- **Admin**: palette and font only, minimal.
- **Public page**: the full identity. Large color wordmark; simple decorative borders in the
  spirit of a painted market sign, drawn by you as CSS or inline SVG (double rules, corner
  flourishes; keep it modest); one short line presenting the helper:
  **"Marchante y su Chalán: la voz que te avisa cada pago."** The demo section keeps working
  exactly as today.
- **Privacy notice**: wordmark in the header, plain readable text.
- **QR page**: the QR stays pure black on white with its full quiet zone; nothing overlaps or
  touches it.
- **Cartel** (letter size, printable):
  - Header: the wordmark as the brand mark. **The stall's name stays in the plain bold font**,
    large.
  - "Paga aquí con CoDi" stays as plain text. The QR stays **110 mm**, pure black on white, with
    its quiet zone. The three steps and the pilón line stay.
  - A decorative border around the sheet, well away from the QR.
  - **It must still work printed in black and white.** Render the cartel to PDF, convert a copy
    to grayscale, look at both, and confirm every text is readable and the QR decodes from the
    grayscale render. If the color wordmark turns muddy in grayscale, use the one-color wordmark
    for printing.
- **Icons and metadata**: new favicons and app icons everywhere they are referenced, including
  the per-page web manifests from stage 6 and the iOS home-screen icon. Add the share image and
  the matching Open Graph tags to the public page only.

Service worker: make sure the new fonts and images are covered by its existing rule for hashed
build assets, and that nothing new is precached beyond that.

## 6. Verification

- Run the touched tests while working and the full backend, frontend and end-to-end suites once
  at the end. Everything that passed before must pass, including the existing size, contrast and
  tap-target checks.
- New tests, minimal:
  - the icons and the share image exist and the manifests and HTML reference them;
  - fonts are served from this origin and the CSP was not loosened beyond `'self'`;
  - the cartel's QR decodes from the rendered page (extend an existing check if there is one).
- **Review with screenshots at 360 px wide, looked at by you**, and fix what looks wrong:
  Caja (activation screen, a payment announced, the pilón band, no-access), owner page (Ventas,
  Pilón, Celulares), public page, privacy notice. Also the cartel as PDF, in color and in
  grayscale. List them in the report with their paths.

## 7. Documentation

- Save this spec in the repo following the naming pattern of the existing `SPEC_0*` files.
- `DECISIONS.md`: new ADRs, continuing the numbering, for: the identity and its usability rules
  (lettering only as the wordmark; plain font for amounts and text; clean QR; yellow and black
  for the pilón); the palette values and contrast adjustments; the font choice and self-hosting;
  the black-and-white cartel rule.
- `README.md`: a short identity section, and in the declaration of third-party and prior
  components: the font (name and license) and one line stating that the wordmark and the app
  icon come from an image generated with Google Gemini (AI-generated image) chosen by the
  author.
- No new runbooks.

## 8. Commits (only after Juan approves)

Clear history, by feature; tests with their code; imperative subject of 72 characters or fewer;
body of 2 to 5 lines; explicit paths. Suggested:

1. Brand source image, the assets script and the generated assets.
2. Design tokens and the self-hosted font.
3. Identity on the Caja, the owner page and admin.
4. Identity on the public page, privacy notice, QR page and cartel.
5. Icons, manifests and share image.
6. Docs.

## 9. Final report (in the chat, short)

- What you built and where (paths).
- The final palette values and the contrast ratio of each text pairing you used.
- The font you chose and its license.
- The source size of the wordmark and icon crops, and any asset that had to be upscaled.
- How the one-color wordmark was built and whether the cartel uses the color or the one-color
  version for print.
- The screenshots and PDFs you reviewed, with paths.
- Test results.
- Anything you could not verify, especially printing on paper and real phones.
