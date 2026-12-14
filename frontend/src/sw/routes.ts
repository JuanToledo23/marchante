/**
 * What the service worker does with each request (SPEC 06 section 5). Pure, so
 * the rules are unit-tested; `sw.ts` only carries them out.
 *
 * It caches the app shell and static files only: never an API answer (payments,
 * owner data, the login endpoints, the live stream, the web manifests), never a
 * webhook, never /admin, /entrar or a public page.
 */

export type Route =
  /** Navigation to /caja/{token}, /dueno/{token} or /mi-puesto/{id}: network first, last good shell offline. */
  | "shell"
  /** Hashed build files: cache first. */
  | "asset"
  /** A voice clip (hashed name): cache first, at most VOICE_CACHE_MAX kept. */
  | "voice"
  /** /voz/manifest.json: network first. */
  | "voice-manifest"
  /** Not touched: the browser goes to the network as if there were no worker. */
  | null;

export const VOICE_CACHE_MAX = 400;

const PRIVATE_PAGE = /^\/(caja|dueno|mi-puesto)\/[^/]+\/?$/;
const VOICE_CLIP = /^\/voz\/[^/]+\.mp3$/;

export function routeFor(request: { url: string; method: string; mode: string }, origin: string): Route {
  if (request.method !== "GET") return null;
  const url = new URL(request.url);
  if (url.origin !== origin) return null;
  const path = url.pathname;
  if (request.mode === "navigate") return PRIVATE_PAGE.test(path) ? "shell" : null;
  if (path.startsWith("/assets/")) return "asset";
  if (path === "/voz/manifest.json") return "voice-manifest";
  if (VOICE_CLIP.test(path)) return "voice";
  return null;
}

/** The shell is stored per page, without query or fragment. */
export function shellKey(url: string): string {
  const u = new URL(url);
  return u.origin + u.pathname;
}

export function isPrivatePageUrl(url: string, origin: string): boolean {
  const u = new URL(url);
  return u.origin === origin && PRIVATE_PAGE.test(u.pathname);
}

const PREFIX = "marchante-";

/** Every cache name carries the build, so a deploy starts clean. */
export function cacheNames(build: string) {
  return {
    shell: `${PREFIX}shell-${build}`,
    assets: `${PREFIX}assets-${build}`,
    voice: `${PREFIX}voz-${build}`,
  };
}

/** Caches of other builds, deleted when the new worker activates. */
export function staleCaches(existing: string[], build: string): string[] {
  const keep = new Set(Object.values(cacheNames(build)));
  return existing.filter((name) => name.startsWith(PREFIX) && !keep.has(name));
}
