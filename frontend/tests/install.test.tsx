import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { InstallInviteView } from "../src/components/InstallInvite";
import {
  InstallPrompt,
  dismissKey,
  inviteKind,
  isIos,
  isPrivatePage,
  isStandalone,
  readDismissed,
  writeDismissed,
} from "../src/lib/install";

const IPHONE = "Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X) AppleWebKit/605.1.15 Version/18.0 Mobile/15E148 Safari/604.1";
const ANDROID = "Mozilla/5.0 (Linux; Android 14; Pixel 8) AppleWebKit/537.36 Chrome/131.0 Mobile Safari/537.36";
const base = { standalone: false, installed: false, canPrompt: false, ios: false, dismissed: false };

describe("which invitation", () => {
  it("Android: the button only once the browser offered to install", () => {
    expect(inviteKind(base)).toBeNull();
    expect(inviteKind({ ...base, canPrompt: true })).toBe("android");
  });

  it("never when already installed or running as an app", () => {
    expect(inviteKind({ ...base, canPrompt: true, installed: true })).toBeNull();
    expect(inviteKind({ ...base, canPrompt: true, standalone: true })).toBeNull();
    expect(inviteKind({ ...base, ios: true, standalone: true })).toBeNull();
  });

  it("iPhone: the card outside the app, until dismissed", () => {
    expect(inviteKind({ ...base, ios: true })).toBe("ios");
    expect(inviteKind({ ...base, ios: true, dismissed: true })).toBeNull();
  });

  it("tells an iPhone or iPad apart from the rest", () => {
    expect(isIos({ userAgent: IPHONE })).toBe(true);
    expect(isIos({ userAgent: ANDROID })).toBe(false);
    // iPadOS reports a Mac; only touch tells it apart.
    expect(isIos({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 5 })).toBe(true);
    expect(isIos({ userAgent: "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7)", platform: "MacIntel", maxTouchPoints: 0 })).toBe(false);
  });

  it("knows when it runs as an installed app", () => {
    const media = (standalone: boolean) => (q: string) => ({ matches: standalone && q === "(display-mode: standalone)" }) as MediaQueryList;
    expect(isStandalone({ matchMedia: media(true), navigator: {} as Navigator })).toBe(true);
    expect(isStandalone({ matchMedia: media(false), navigator: {} as Navigator })).toBe(false);
    expect(isStandalone({ matchMedia: media(false), navigator: { standalone: true } as unknown as Navigator })).toBe(true);
  });

  it("only private pages invite", () => {
    expect(isPrivatePage("/caja/abc")).toBe(true);
    expect(isPrivatePage("/dueno/abc")).toBe(true);
    expect(isPrivatePage("/")).toBe(false);
    expect(isPrivatePage("/admin")).toBe(false);
    expect(isPrivatePage("/qr/abc")).toBe(false);
  });
});

describe("dismissal is remembered per page", () => {
  it("stays dismissed", () => {
    const store = new Map<string, string>();
    const storage = () => ({ getItem: (k: string) => store.get(k) ?? null, setItem: (k: string, v: string) => void store.set(k, v) });
    expect(readDismissed("caja", storage)).toBe(false);
    writeDismissed("caja", storage);
    expect(readDismissed("caja", storage)).toBe(true);
    expect(readDismissed("dueno", storage)).toBe(false);
    expect([...store.keys()]).toEqual([dismissKey("caja")]);
  });

  it("when storage fails, the card simply shows again", () => {
    const broken = () => {
      throw new Error("SecurityError");
    };
    expect(() => writeDismissed("caja", broken)).not.toThrow();
    expect(readDismissed("caja", broken)).toBe(false);
  });
});

class FakeWindow extends EventTarget {
  constructor(public location: { pathname: string }) {
    super();
  }
}

function installEvent(outcome: "accepted" | "dismissed" = "accepted") {
  const event = new Event("beforeinstallprompt", { cancelable: true }) as Event & {
    prompt: () => Promise<void>;
    userChoice: Promise<{ outcome: string }>;
    prompted: number;
  };
  event.prompted = 0;
  event.prompt = async () => {
    event.prompted++;
  };
  event.userChoice = Promise.resolve({ outcome });
  return event;
}

describe("Chrome's install prompt", () => {
  it("is offered only after beforeinstallprompt, opens once, and hides after install", async () => {
    const win = new FakeWindow({ pathname: "/caja/abc" });
    const prompt = new InstallPrompt(win);
    let changes = 0;
    prompt.subscribe(() => changes++);
    expect(prompt.available).toBe(false);

    const event = installEvent("accepted");
    win.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(true); // our button instead of Chrome's bar
    expect(prompt.available).toBe(true);

    expect(await prompt.prompt()).toBe("accepted");
    expect(event.prompted).toBe(1);
    expect(prompt.available).toBe(false);
    expect(prompt.installed).toBe(true);
    expect(await prompt.prompt()).toBe("unavailable");
    expect(changes).toBeGreaterThanOrEqual(2);
  });

  it("hides when the app gets installed from the browser menu", () => {
    const win = new FakeWindow({ pathname: "/dueno/abc" });
    const prompt = new InstallPrompt(win);
    win.dispatchEvent(installEvent());
    win.dispatchEvent(new Event("appinstalled"));
    expect(prompt.available).toBe(false);
    expect(prompt.installed).toBe(true);
  });

  it("leaves public pages alone", () => {
    const win = new FakeWindow({ pathname: "/" });
    const prompt = new InstallPrompt(win);
    const event = installEvent();
    win.dispatchEvent(event);
    expect(event.defaultPrevented).toBe(false);
    expect(prompt.available).toBe(false);
  });
});

describe("the invitation on screen", () => {
  const noop = () => undefined;
  it("Android: one button, not a primary action", () => {
    const html = renderToStaticMarkup(<InstallInviteView kind="android" onInstall={noop} onDismiss={noop} />);
    expect(html).toContain(">Instalar en este celular<");
    expect(html).not.toContain('class="primary');
  });

  it("iPhone: a small card with 'Ver cómo' and a way to close it", () => {
    const html = renderToStaticMarkup(<InstallInviteView kind="ios" onInstall={noop} onDismiss={noop} />);
    expect(html).toContain("Pon Marchante en tu pantalla de inicio");
    expect(html).toContain(">Ver cómo<");
    expect(html).toContain('aria-label="Cerrar"');
  });

  it("iPhone guide: two steps with drawings and 'Entendido'", () => {
    const html = renderToStaticMarkup(<InstallInviteView kind="ios" onInstall={noop} onDismiss={noop} guideOpen />);
    expect(html).toContain("Toca Compartir");
    expect(html).toContain("Toca «Agregar a inicio»");
    expect(html.match(/<svg/g)).toHaveLength(2);
    expect(html).not.toContain("<img");
    expect(html).toContain(">Entendido<");
  });

  it("nothing otherwise", () => {
    expect(renderToStaticMarkup(<InstallInviteView kind={null} onInstall={noop} onDismiss={noop} />)).toBe("");
  });
});
