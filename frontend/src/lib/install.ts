/**
 * The invitation to install the Caja or the owner page as an app (SPEC 06
 * section 4.2). Installing is an invitation, never a requirement.
 *
 * - Android / Chrome: the browser fires `beforeinstallprompt` when it can
 *   install the page; we keep the event and show "Instalar en este celular",
 *   which opens the browser's own install prompt. No event, no button.
 * - iPhone / iPad (no such event): a small card with a two-step guide.
 * - Neither when the page already runs as an installed app.
 */

/** Chrome's event (not in the DOM typings). */
export interface BeforeInstallPromptEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: "accepted" | "dismissed" }>;
}

export type InstallPage = "caja" | "dueno";
export type InviteKind = "android" | "ios" | null;

/** Pages that invite: only the private pages (SPEC 06 section 4.2). */
export function isPrivatePage(pathname: string): boolean {
  return /^\/(caja|dueno|mi-puesto)\/[^/]+/.test(pathname);
}

export function isIos(nav: { userAgent: string; platform?: string; maxTouchPoints?: number }): boolean {
  if (/iPhone|iPad|iPod/.test(nav.userAgent)) return true;
  // iPadOS asks for desktop sites and says "Macintosh"; only a touch screen tells it apart.
  return nav.platform === "MacIntel" && (nav.maxTouchPoints ?? 0) > 1;
}

/** Running as an installed app (Android's standalone mode or the iPhone home screen). */
export function isStandalone(win: Pick<Window, "matchMedia" | "navigator"> = window): boolean {
  try {
    if (win.matchMedia?.("(display-mode: standalone)").matches) return true;
    if (win.matchMedia?.("(display-mode: fullscreen)").matches) return true;
  } catch {
    /* no matchMedia */
  }
  return (win.navigator as Navigator & { standalone?: boolean }).standalone === true;
}

export function inviteKind(env: {
  standalone: boolean;
  installed: boolean;
  canPrompt: boolean;
  ios: boolean;
  dismissed: boolean;
}): InviteKind {
  if (env.standalone || env.installed) return null;
  if (env.canPrompt) return "android";
  if (env.ios && !env.dismissed) return "ios";
  return null;
}

// --- "No, gracias" is remembered per page, if the browser lets us --------------

export const dismissKey = (page: InstallPage) => `marchante.installInvite.${page}.dismissed`;

type StorageGetter = () => Pick<Storage, "getItem" | "setItem">;
const local: StorageGetter = () => window.localStorage;

export function readDismissed(page: InstallPage, storage: StorageGetter = local): boolean {
  try {
    return storage().getItem(dismissKey(page)) === "1";
  } catch {
    return false; // storage blocked: the card simply shows again
  }
}

export function writeDismissed(page: InstallPage, storage: StorageGetter = local): void {
  try {
    storage().setItem(dismissKey(page), "1");
  } catch {
    /* storage blocked: the card shows again next time */
  }
}

// --- Chrome's install prompt --------------------------------------------------------

export class InstallPrompt {
  private deferred: BeforeInstallPromptEvent | null = null;
  private installedNow = false;
  private readonly listeners = new Set<() => void>();

  /**
   * Listen from the very start: Chrome may fire the event before the page's
   * React tree is mounted. On private pages Chrome's own mini-bar is held back
   * so our button is the one invitation; elsewhere the event is left alone.
   */
  constructor(target: Pick<Window, "addEventListener"> & { location: { pathname: string } }) {
    target.addEventListener("beforeinstallprompt", (event) => {
      if (!isPrivatePage(target.location.pathname)) return;
      event.preventDefault();
      this.deferred = event as BeforeInstallPromptEvent;
      this.notify();
    });
    target.addEventListener("appinstalled", () => {
      this.deferred = null;
      this.installedNow = true;
      this.notify();
    });
  }

  get available(): boolean {
    return this.deferred !== null;
  }

  get installed(): boolean {
    return this.installedNow;
  }

  /** Opens the browser's install prompt (inside a tap). The event can be used once. */
  async prompt(): Promise<"accepted" | "dismissed" | "unavailable"> {
    const event = this.deferred;
    if (!event) return "unavailable";
    this.deferred = null;
    this.notify();
    try {
      await event.prompt();
      const { outcome } = await event.userChoice;
      if (outcome === "accepted") {
        this.installedNow = true;
        this.notify();
      }
      return outcome;
    } catch {
      return "unavailable";
    }
  }

  subscribe(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => this.listeners.delete(listener);
  }

  private notify(): void {
    this.listeners.forEach((listener) => listener());
  }
}

let shared: InstallPrompt | null = null;

/** The app-wide instance; created by main.tsx before React renders. */
export function installPrompt(): InstallPrompt {
  shared ??= new InstallPrompt(window);
  return shared;
}
