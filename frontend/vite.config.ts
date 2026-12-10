/// <reference types="vitest" />
import react from "@vitejs/plugin-react";
import { defineConfig } from "vite";

// Dev: the browser only ever talks to the Vite server, which proxies the API and
// the webhook route to FastAPI. Everything is same-origin, so no CORS is needed
// and the page works on whatever port Vite ends up on (5174 by default; Vite
// moves to the next free port when it is taken). MARCHANTE_API_URL overrides the
// backend address (the e2e tests use it).
const apiTarget = process.env.MARCHANTE_API_URL ?? "http://localhost:8080";

export default defineConfig({
  plugins: [react()],
  server: {
    port: 5174,
    proxy: {
      "/api": { target: apiTarget, changeOrigin: false },
      "/webhooks": { target: apiTarget, changeOrigin: false },
    },
  },
  test: {
    include: ["tests/**/*.test.ts"],
    environment: "node",
  },
});
