/**
 * Registers the service worker from the private pages only (SPEC 06 section 5),
 * each with its own scope, so the worker never controls /admin or a public
 * page. Production builds only: the dev server has no /sw.js.
 */
export function registerServiceWorker(scope: "/caja/" | "/dueno/" | "/mi-puesto/"): void {
  if (!import.meta.env.PROD || typeof navigator === "undefined" || !("serviceWorker" in navigator)) return;
  const register = () => {
    navigator.serviceWorker.register("/sw.js", { scope }).catch(() => undefined);
  };
  if (document.readyState === "complete") register();
  else window.addEventListener("load", register, { once: true });
}
