/**
 * Connection-loss state machine for the Caja page (pure; time is injected).
 *
 * The server sends a heartbeat event every 5 s. If nothing (payment or heartbeat)
 * arrives for STALE_AFTER_MS, or the EventSource reports an error, the page shows
 * "Sin conexión", says it once, and reconnects. When a connection opens again
 * after a loss it shows "Conectado" and says "Conexión recuperada" once.
 */

/** Must stay below 15 s (SPEC: "Sin conexión" within 15 seconds), above the 5 s heartbeat. */
export const STALE_AFTER_MS = 12_000;
/** How often the page calls `tick`. Worst-case detection = STALE_AFTER_MS + TICK_MS. */
export const TICK_MS = 1_000;

export type ConnectionStatus = "idle" | "connecting" | "connected" | "disconnected";

export interface ConnectionState {
  status: ConnectionStatus;
  /** Time of the last open/payment/heartbeat (or of the connect attempt). */
  lastActivity: number;
  /** A loss happened and "Conexión recuperada" has not been said yet. */
  lost: boolean;
}

export type ConnectionInput =
  | { type: "connect"; now: number }
  | { type: "open"; now: number }
  | { type: "activity"; now: number }
  | { type: "error"; now: number }
  | { type: "tick"; now: number };

export type ConnectionEffect = "announceLost" | "announceRecovered" | "reconnect";

export const initialConnection: ConnectionState = { status: "idle", lastActivity: 0, lost: false };

export function connectionReducer(
  state: ConnectionState,
  input: ConnectionInput,
): { state: ConnectionState; effects: ConnectionEffect[] } {
  switch (input.type) {
    case "connect":
      return {
        state: { ...state, status: state.status === "disconnected" ? "disconnected" : "connecting", lastActivity: input.now },
        effects: [],
      };
    case "open":
    case "activity": {
      if (state.status === "idle") return { state, effects: [] };
      const effects: ConnectionEffect[] = state.lost ? ["announceRecovered"] : [];
      return { state: { status: "connected", lastActivity: input.now, lost: false }, effects };
    }
    case "error":
      return lose(state, input.now);
    case "tick":
      // Stale while connected/connecting -> lost. Stale while disconnected means the
      // reconnect attempt itself hung -> try again.
      if (state.status !== "idle" && input.now - state.lastActivity >= STALE_AFTER_MS) {
        return lose(state, input.now);
      }
      return { state, effects: [] };
  }
}

function lose(state: ConnectionState, now: number): { state: ConnectionState; effects: ConnectionEffect[] } {
  if (state.status === "idle") return { state, effects: [] };
  if (state.status === "disconnected") {
    // Already announced; just keep trying.
    return { state: { ...state, lastActivity: now }, effects: ["reconnect"] };
  }
  return {
    state: { status: "disconnected", lastActivity: now, lost: true },
    effects: ["announceLost", "reconnect"],
  };
}
