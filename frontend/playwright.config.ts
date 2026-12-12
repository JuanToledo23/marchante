import { defineConfig, devices } from "@playwright/test";
import {
  APP_URL,
  BACKEND_PORT,
  BACKEND_URL,
  PEY_STUB_PORT,
  PEY_STUB_URL,
  SWITCH_CONTROL_PORT,
  SWITCH_CONTROL_URL,
  SWITCH_PORT,
  VITE_PORT,
  VITE_URL,
  backendEnv,
} from "./e2e/env";

/**
 * End-to-end tests against the local stack (run with `make e2e`):
 *   - docker compose Postgres, database marchante_e2e;
 *   - the real FastAPI backend serving the built frontend (production shape);
 *   - a local pey stub (e2e/pey-stub.mjs): no test ever calls the real pey API;
 *   - a TCP "network switch" (e2e/net-switch.mjs) between the browser and the
 *     backend, so tests can cut the phone's connection;
 *   - the Vite dev server on a non-default port, for the dev-proxy project.
 */
export default defineConfig({
  testDir: "./e2e",
  outputDir: "./e2e-artifacts/test-results",
  // One stack, shared state in the pey stub (armed failures): run serially.
  workers: 1,
  fullyParallel: false,
  timeout: 60_000,
  expect: { timeout: 5_000 },
  reporter: [["list"]],
  globalSetup: "./e2e/global-setup.ts",
  use: {
    ...devices["Desktop Chrome"],
    viewport: { width: 360, height: 740 },
    locale: "es-MX",
    timezoneId: "America/Mexico_City",
    trace: "retain-on-failure",
    // Tests intercept requests with page.route, which a service worker would
    // bypass: blocked here, allowed only in offline.spec.ts (SPEC 06 section 5).
    serviceWorkers: "block",
  },
  projects: [
    { name: "app", testIgnore: /dev-proxy\.spec\.ts/, use: { baseURL: APP_URL } },
    { name: "dev-proxy", testMatch: /dev-proxy\.spec\.ts/, use: { baseURL: VITE_URL } },
  ],
  webServer: [
    {
      command: `node e2e/pey-stub.mjs ${PEY_STUB_PORT}`,
      url: `${PEY_STUB_URL}/__stub/health`,
      env: { PEY_API_KEY: backendEnv.PEY_API_KEY },
      reuseExistingServer: false,
    },
    {
      command: `node e2e/net-switch.mjs ${SWITCH_PORT} ${BACKEND_PORT} ${SWITCH_CONTROL_PORT}`,
      url: `${SWITCH_CONTROL_URL}/health`,
      reuseExistingServer: false,
    },
    {
      command: `uv run alembic upgrade head && uv run uvicorn app.main:app --host 127.0.0.1 --port ${BACKEND_PORT}`,
      cwd: "../backend",
      url: `${BACKEND_URL}/api/health`,
      env: { ...process.env, ...backendEnv } as Record<string, string>,
      reuseExistingServer: false,
      timeout: 60_000,
    },
    {
      command: `npx vite --host 127.0.0.1 --port ${VITE_PORT} --strictPort`,
      url: VITE_URL,
      env: { ...process.env, MARCHANTE_API_URL: BACKEND_URL } as Record<string, string>,
      reuseExistingServer: false,
    },
  ],
});
