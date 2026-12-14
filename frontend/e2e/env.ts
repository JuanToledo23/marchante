/**
 * Fixed settings for the end-to-end stack. Every value here is a throwaway test
 * value: the e2e backend never talks to the real pey API and uses its own
 * database (marchante_e2e).
 */

export const BACKEND_PORT = Number(process.env.E2E_BACKEND_PORT ?? 8765);
export const PEY_STUB_PORT = Number(process.env.E2E_PEY_STUB_PORT ?? 8766);
/** Deliberately not 5173/5174: proves the dev proxy works on any port. */
export const VITE_PORT = Number(process.env.E2E_VITE_PORT ?? 5199);
/** The browser reaches the backend through e2e/net-switch.mjs on this port. */
export const SWITCH_PORT = Number(process.env.E2E_SWITCH_PORT ?? 8767);
export const SWITCH_CONTROL_PORT = Number(process.env.E2E_SWITCH_CONTROL_PORT ?? 8768);

export const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;
export const PEY_STUB_URL = `http://127.0.0.1:${PEY_STUB_PORT}`;
export const VITE_URL = `http://127.0.0.1:${VITE_PORT}`;
/** What the browser opens for the "app" project. */
export const APP_URL = `http://127.0.0.1:${SWITCH_PORT}`;
export const SWITCH_CONTROL_URL = `http://127.0.0.1:${SWITCH_CONTROL_PORT}`;

export const E2E_DATABASE = "marchante_e2e";
export const ADMIN_TOKEN = "e2e-admin-token";
/** The fake login verifier's code (no SMS is ever sent in tests). */
export const LOGIN_FAKE_CODE = "246810";
export const PEY_API_KEY = "e2e-pey-api-key";
/** The demo stall the home page links to (SPEC 04 section 4.2). Created by home.spec. */
export const DEMO_STALL_PUBLIC_ID = "e2eDEMO1";
export const DEMO_CAJA_TOKEN = "e2e-demo-caja-token-0000";
export const WEBHOOK_SECRET = "whsec_" + Buffer.from("e2e-only-webhook-secret-32bytes!").toString("base64");

/** Environment for the backend under test. Overrides anything in the developer's .env. */
export const backendEnv: Record<string, string> = {
  DATABASE_URL: `postgresql+asyncpg://marchante:marchante@localhost:5544/${E2E_DATABASE}`,
  PEY_API_KEY,
  PEY_API_BASE: PEY_STUB_URL,
  PEY_WEBHOOK_SECRET: WEBHOOK_SECRET,
  ADMIN_TOKEN,
  PAYER_FINGERPRINT_PEPPER: "e2e-pepper",
  APP_BASE_URL: BACKEND_URL,
  FRONTEND_DIST: "../frontend/dist",
  SSE_HEARTBEAT_SECONDS: "5",
  // Payment recovery runs against the pey stub every 2 s, so a test can watch it.
  RECONCILE_INTERVAL_SECONDS: "2",
  DEMO_STALL_PUBLIC_ID,
  DEMO_CAJA_TOKEN,
  // Tests never reach Twilio, whatever .env says: these beat .env (pydantic
  // reads the environment first), and the fake verifier accepts only this code.
  TWILIO_ACCOUNT_SID: "",
  TWILIO_AUTH_TOKEN: "",
  TWILIO_VERIFY_SERVICE_SID: "",
  LOGIN_FAKE_CODE,
};
