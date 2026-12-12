import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

/** SPEC 07: the brand assets exist, have their sizes, and every reference points at them. */

const FRONTEND = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PUBLIC = path.join(FRONTEND, "public");
const read = (file: string) => readFileSync(file, "utf8");

/** Width and height from a PNG's IHDR chunk. */
function pngSize(file: string): [number, number] {
  const bytes = readFileSync(file);
  expect(bytes.subarray(1, 4).toString("latin1"), `${file} is a PNG`).toBe("PNG");
  return [bytes.readUInt32BE(16), bytes.readUInt32BE(20)];
}

const ICONS: Record<string, [number, number]> = {
  "/icons/icon-192.png": [192, 192],
  "/icons/icon-512.png": [512, 512],
  "/icons/icon-maskable-512.png": [512, 512],
  "/icons/apple-touch-icon.png": [180, 180],
  "/icons/favicon-32.png": [32, 32],
  "/icons/favicon-16.png": [16, 16],
  "/share.png": [1200, 630],
};

describe("brand assets", () => {
  it("every icon and the share image exist with their sizes", () => {
    for (const [url, size] of Object.entries(ICONS)) {
      const file = path.join(PUBLIC, url);
      expect(existsSync(file), url).toBe(true);
      expect(pngSize(file), url).toEqual(size);
    }
  });

  it("the site manifest uses the new icons and the palette", () => {
    const manifest = JSON.parse(read(path.join(PUBLIC, "manifest.webmanifest")));
    expect(manifest.icons.map((i: { src: string }) => i.src)).toEqual([
      "/icons/icon-192.png",
      "/icons/icon-512.png",
      "/icons/icon-maskable-512.png",
    ]);
    expect(manifest.icons[2].purpose).toBe("maskable");
    expect(manifest.theme_color).toBe("#326a51"); // verde profundo
    expect(manifest.background_color).toBe("#f8f1df"); // crema
    for (const icon of manifest.icons) expect(existsSync(path.join(PUBLIC, icon.src)), icon.src).toBe(true);
  });

  it("the private pages' manifests (served by the backend) use the same icons and colors", () => {
    const source = read(path.join(FRONTEND, "..", "backend", "app", "webmanifest.py"));
    for (const src of ["/icons/icon-192.png", "/icons/icon-512.png", "/icons/icon-maskable-512.png"]) {
      expect(source).toContain(`"src": "${src}"`);
    }
    expect(source).toContain('BACKGROUND_COLOR = "#f8f1df"');
    expect(source).toContain('THEME_COLOR = "#326a51"');
  });

  it("the HTML references the favicons, the iPhone icon and the palette's theme color", () => {
    const html = read(path.join(FRONTEND, "index.html"));
    expect(html).toContain('<link rel="icon" href="/icons/favicon-32.png" sizes="32x32" type="image/png" />');
    expect(html).toContain('<link rel="icon" href="/icons/favicon-16.png" sizes="16x16" type="image/png" />');
    expect(html).toContain('<link rel="apple-touch-icon" href="/icons/apple-touch-icon.png" />');
    expect(html).toContain('<meta name="theme-color" content="#326a51" />');
    expect(html).not.toContain("favicon.svg");
    // The share image is added by the server to the public page only (backend/app/sharecard.py).
    expect(html).not.toContain("og:image");
    expect(read(path.join(FRONTEND, "..", "backend", "app", "sharecard.py"))).toContain('SHARE_IMAGE_PATH = "/share.png"');
  });

  it("the wordmark files for the pages exist and the font is the self-hosted one", () => {
    for (const name of ["wordmark.webp", "wordmark-black.webp"]) {
      expect(existsSync(path.join(FRONTEND, "src", "assets", "brand", name)), name).toBe(true);
    }
    const fonts = read(path.join(FRONTEND, "src", "fonts.css"));
    const sources = [...fonts.matchAll(/url\("([^"]+)"\)/g)].map((m) => m[1]);
    expect(sources).toHaveLength(3);
    for (const src of sources) {
      expect(src).toMatch(/^@fontsource\/atkinson-hyperlegible-next\/files\/atkinson-hyperlegible-next-latin-(400|700|800)-normal\.woff2$/);
    }
    expect(fonts).not.toMatch(/https?:/);
    expect(fonts.match(/font-display: swap;/g)).toHaveLength(3);
  });
});
