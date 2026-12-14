/**
 * Marchante's service worker (SPEC 06 section 5): hand-written, no library.
 * Registered only from /caja/{token} (scope /caja/), /dueno/{token} (scope
 * /dueno/) and /mi-puesto/{id} (scope /mi-puesto/), so it never controls
 * /admin, /entrar or a public page. Built into
 * dist/sw.js by the plugin in vite.config.ts, which fills in the build id and
 * the list of hashed files.
 *
 * Its only job: an installed app opened without internet shows the page's own
 * "Sin conexión" instead of the browser's error page. Receiving payments still
 * needs internet.
 */

import { VOICE_CACHE_MAX, cacheNames, isPrivatePageUrl, routeFor, shellKey, staleCaches } from "./routes";

declare const __BUILD_ID__: string;
declare const __PRECACHE__: string[];

// The worker's globals (the app's typings are for windows, not workers).
interface ExtendableEvent extends Event {
  waitUntil(promise: Promise<unknown>): void;
}
interface FetchEvent extends ExtendableEvent {
  request: Request;
  respondWith(response: Promise<Response>): void;
}
interface WorkerScope {
  location: Location;
  registration: { scope: string };
  clients: {
    claim(): Promise<void>;
    matchAll(options: { type: "window"; includeUncontrolled: boolean }): Promise<Array<{ url: string }>>;
  };
  skipWaiting(): Promise<void>;
  addEventListener(type: "install" | "activate", listener: (event: ExtendableEvent) => void): void;
  addEventListener(type: "fetch", listener: (event: FetchEvent) => void): void;
}

const sw = self as unknown as WorkerScope;
const ORIGIN = sw.location.origin;
const CACHES = cacheNames(__BUILD_ID__);

sw.addEventListener("install", (event) => {
  // The new worker takes over at once: every deploy applies on the next load.
  event.waitUntil(
    (async () => {
      const cache = await caches.open(CACHES.assets);
      // One by one: a file that fails is fetched again when the page asks for it.
      await Promise.all(__PRECACHE__.map((path) => cache.add(path).catch(() => undefined)));
      await sw.skipWaiting();
    })(),
  );
});

sw.addEventListener("activate", (event) => {
  event.waitUntil(
    (async () => {
      await Promise.all(staleCaches(await caches.keys(), __BUILD_ID__).map((name) => caches.delete(name)));
      await sw.clients.claim();
      // The page that registered this worker loaded before it existed: keep its
      // shell now, so the very next launch without internet still opens.
      const windows = await sw.clients.matchAll({ type: "window", includeUncontrolled: true });
      await Promise.all(
        windows
          .filter((w) => isPrivatePageUrl(w.url, ORIGIN) && w.url.startsWith(sw.registration.scope))
          .map((w) => refreshShell(shellKey(w.url)).catch(() => undefined)),
      );
    })(),
  );
});

sw.addEventListener("fetch", (event) => {
  const route = routeFor(event.request, ORIGIN);
  if (route === null) return; // API, live stream, webhooks, manifests, other pages: untouched
  if (route === "shell") event.respondWith(shell(event.request));
  else if (route === "asset") event.respondWith(cacheFirst(CACHES.assets, event.request));
  else if (route === "voice") event.respondWith(cacheFirst(CACHES.voice, event.request, VOICE_CACHE_MAX));
  else event.respondWith(networkFirst(CACHES.voice, event.request));
});

async function refreshShell(key: string): Promise<void> {
  const response = await fetch(key, { credentials: "same-origin", cache: "no-store" });
  if (isHtml(response)) await (await caches.open(CACHES.shell)).put(key, response);
}

/** Network first. Never a cached shell while the network answers (any status). */
async function shell(request: Request): Promise<Response> {
  const key = shellKey(request.url);
  try {
    const response = await fetch(request);
    if (isHtml(response)) {
      const copy = response.clone();
      void caches.open(CACHES.shell).then((cache) => cache.put(key, copy));
    }
    return response;
  } catch (error) {
    const cached = await caches.match(key, { cacheName: CACHES.shell });
    if (cached) return cached;
    throw error;
  }
}

async function cacheFirst(cacheName: string, request: Request, max?: number): Promise<Response> {
  const cache = await caches.open(cacheName);
  const cached = await cache.match(request);
  if (cached) return cached;
  const response = await fetch(request);
  if (response.ok) {
    await cache.put(request, response.clone());
    if (max) await trim(cache, max);
  }
  return response;
}

async function networkFirst(cacheName: string, request: Request): Promise<Response> {
  const cache = await caches.open(cacheName);
  try {
    const response = await fetch(request);
    if (response.ok) await cache.put(request, response.clone());
    return response;
  } catch (error) {
    const cached = await cache.match(request);
    if (cached) return cached;
    throw error;
  }
}

/** Oldest first: keys come back in the order they were stored. */
async function trim(cache: Cache, max: number): Promise<void> {
  const keys = await cache.keys();
  const clips = keys.filter((k) => new URL(k.url).pathname !== "/voz/manifest.json");
  for (const key of clips.slice(0, Math.max(0, clips.length - max))) await cache.delete(key);
}

function isHtml(response: Response): boolean {
  return response.ok && (response.headers.get("content-type") ?? "").includes("text/html");
}
