import { describe, expect, it } from "vitest";
import { VOICE_CACHE_MAX, cacheNames, routeFor, shellKey, staleCaches } from "../src/sw/routes";

const ORIGIN = "https://marchante.fly.dev";
const get = (path: string, mode = "cors") => ({ url: ORIGIN + path, method: "GET", mode });

describe("service worker routes (SPEC 06 section 5)", () => {
  it("serves the private pages' shell, network first", () => {
    expect(routeFor(get("/caja/abc", "navigate"), ORIGIN)).toBe("shell");
    expect(routeFor(get("/dueno/xyz?x=1", "navigate"), ORIGIN)).toBe("shell");
    expect(routeFor(get("/mi-puesto/pubA0001", "navigate"), ORIGIN)).toBe("shell");
  });

  it("never touches the owner login or the session's owner data (SPEC 09)", () => {
    for (const path of [
      "/api/entrar/codigo",
      "/api/entrar/verificar",
      "/api/entrar/sesion",
      "/api/entrar/salir",
      "/api/mi-puesto/pubA0001",
      "/api/mi-puesto/pubA0001/summary?period=today",
      "/api/mi-puesto/pubA0001/devices",
      "/api/mi-puesto/pubA0001/manifest.webmanifest",
    ]) {
      expect(routeFor(get(path), ORIGIN), path).toBeNull();
      expect(routeFor({ ...get(path), method: "POST" }, ORIGIN), path).toBeNull();
    }
    expect(routeFor(get("/entrar", "navigate"), ORIGIN)).toBeNull();
  });

  it("caches hashed build files and voice clips, cache first", () => {
    expect(routeFor(get("/assets/index-abc123.js"), ORIGIN)).toBe("asset");
    expect(routeFor(get("/voz/rec-p-001.0123abcd.mp3"), ORIGIN)).toBe("voice");
    expect(routeFor(get("/voz/manifest.json"), ORIGIN)).toBe("voice-manifest");
    expect(VOICE_CACHE_MAX).toBe(400);
  });

  it("covers the self-hosted font and the wordmark with the hashed build files rule (SPEC 07)", () => {
    expect(routeFor(get("/assets/source-sans-3-latin-700-normal-Dpiyiu63.woff2", "cors"), ORIGIN)).toBe("asset");
    expect(routeFor(get("/assets/wordmark-Dxkx9eKP.webp", "no-cors"), ORIGIN)).toBe("asset");
    // The icons and the share image are plain public files: never cached by the worker.
    for (const path of ["/icons/icon-192.png", "/icons/favicon-32.png", "/icons/apple-touch-icon.png", "/share.png"]) {
      expect(routeFor(get(path, "no-cors"), ORIGIN), path).toBeNull();
    }
  });

  it("never touches the API, the live stream, webhooks, manifests, admin or public pages", () => {
    for (const path of [
      "/api/caja/abc",
      "/api/caja/abc/payments",
      "/api/caja/abc/events?after=3",
      "/api/caja/abc/manifest.webmanifest",
      "/api/owner/abc/manifest.webmanifest",
      "/api/owner/abc/summary?period=today",
      "/api/owner/abc/devices",
      "/webhooks/pey",
      "/manifest.webmanifest",
      "/sw.js",
    ]) {
      expect(routeFor(get(path), ORIGIN), path).toBeNull();
    }
    for (const path of ["/", "/admin", "/qr/abc", "/cartel/abc", "/privacidad", "/caja/abc/extra"]) {
      expect(routeFor(get(path, "navigate"), ORIGIN), path).toBeNull();
    }
    expect(routeFor({ ...get("/assets/a.js"), method: "POST" }, ORIGIN)).toBeNull();
    expect(routeFor({ url: "https://example.com/assets/a.js", method: "GET", mode: "cors" }, ORIGIN)).toBeNull();
  });

  it("keeps one shell per page, without query or fragment", () => {
    expect(shellKey(`${ORIGIN}/dueno/abc?x=1#celulares/today`)).toBe(`${ORIGIN}/dueno/abc`);
  });

  it("names caches by build and drops other builds' caches on activation", () => {
    const now = cacheNames("b2");
    expect(Object.values(now).every((name) => name.endsWith("-b2"))).toBe(true);
    const existing = [...Object.values(cacheNames("b1")), ...Object.values(now), "someone-elses"];
    expect(staleCaches(existing, "b2")).toEqual(Object.values(cacheNames("b1")));
  });
});
