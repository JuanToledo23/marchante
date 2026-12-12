import react from "@vitejs/plugin-react";
import { createHash } from "node:crypto";
import path from "node:path";
import { build, type Plugin } from "vite";
import { defineConfig } from "vitest/config";

// Dev: the browser only ever talks to the Vite server, which proxies the API and
// the webhook route to FastAPI. Everything is same-origin, so no CORS is needed
// and the page works on whatever port Vite ends up on (5174 by default; Vite
// moves to the next free port when it is taken). MARCHANTE_API_URL overrides the
// backend address (the e2e tests use it).
const apiTarget = process.env.MARCHANTE_API_URL ?? "http://localhost:8080";

/**
 * Builds the service worker (src/sw/sw.ts) into dist/sw.js after the app, with
 * the list of hashed files to keep and a build id taken from their names, so
 * each deploy gets new cache names (SPEC 06 section 5). No dependency.
 */
function serviceWorker(): Plugin {
  let outDir = "";
  let root = "";
  let precache: string[] = [];
  return {
    name: "marchante-service-worker",
    apply: "build",
    configResolved(config) {
      root = config.root;
      outDir = path.resolve(config.root, config.build.outDir);
    },
    generateBundle(_options, bundle) {
      precache = Object.keys(bundle)
        .filter((file) => file.startsWith("assets/"))
        .sort()
        .map((file) => `/${file}`);
    },
    async closeBundle() {
      const buildId = createHash("sha256").update(precache.join("\n")).digest("hex").slice(0, 12);
      await build({
        configFile: false,
        root,
        logLevel: "warn",
        define: { __BUILD_ID__: JSON.stringify(buildId), __PRECACHE__: JSON.stringify(precache) },
        build: {
          outDir,
          emptyOutDir: false,
          copyPublicDir: false,
          lib: {
            entry: path.resolve(root, "src/sw/sw.ts"),
            formats: ["iife"],
            name: "marchanteServiceWorker",
            fileName: () => "sw.js",
          },
        },
      });
    },
  };
}

export default defineConfig({
  plugins: [react(), serviceWorker()],
  server: {
    port: 5174,
    proxy: {
      "/api": { target: apiTarget, changeOrigin: false },
      "/webhooks": { target: apiTarget, changeOrigin: false },
    },
  },
  test: {
    include: ["tests/**/*.test.{ts,tsx}"],
    environment: "node",
  },
});
