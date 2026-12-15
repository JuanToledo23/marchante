import type { BankTable } from "./clabe";
import type { PilonSettings } from "./pilon";
import type { Checklist } from "./setup";
import type { Period, Summary } from "./summary";
import type { PaymentEvent } from "./types";

export class ApiError extends Error {
  /** `detail` as the server sent it (a string, or an object such as the 410 of a moved owner link). */
  constructor(public status: number, message: string, public detail?: unknown) {
    super(message);
  }
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  let response: Response;
  try {
    response = await fetch(path, init);
  } catch {
    throw new ApiError(0, "Sin conexión. Revisa tu internet e intenta de nuevo.");
  }
  if (!response.ok) {
    let message = "Algo salió mal. Intenta de nuevo.";
    let detail: unknown;
    try {
      const body = await response.json();
      detail = body?.detail;
      if (typeof detail === "string") message = detail;
      else if (typeof (detail as { message?: unknown })?.message === "string") message = (detail as { message: string }).message;
    } catch {
      /* keep default */
    }
    throw new ApiError(response.status, message, detail);
  }
  return (await response.json()) as T;
}

export interface PublicStall {
  name: string;
  qr_string: string;
  account_holder_name: string | null;
  pilon_enabled: boolean;
  pilon_every: number;
  /** Minimum purchase that counts for the pilón, or null when every purchase counts. */
  pilon_min_centavos: number | null;
}

export type PublicDemo = { enabled: false } | { enabled: true; caja_path: string; qr_path: string };

export interface AdminStall {
  public_id: string;
  name: string;
  account_holder_name: string | null;
  /** Origin-free paths: the admin screen links them on its own origin. */
  qr_path: string;
  caja_path: string;
  owner_path: string;
  qr_url: string;
  caja_url: string;
  owner_url: string;
  created_at: string;
  /** The 10 digits of the owner's cell phone (SPEC 09), or null: the owner link works. */
  owner_phone: string | null;
  /** The demo stall: never linked to a phone. */
  is_demo: boolean;
  /** SPEC 10: the merchant's bank account; pey's error message for the admin only. */
  bank_status: BankStatus;
  bank_error_message: string | null;
  bank_name: string | null;
  clabe_last4: string | null;
  has_qr: boolean;
}

/** A stall's bank account (SPEC 10). "legacy": charges through the platform's account. */
export type BankStatus = "none" | "pending" | "processing" | "active" | "error" | "legacy";

/** Never a full CLABE: its last 4 digits only. */
export interface BankAccount {
  status: BankStatus;
  holder_name?: string | null;
  clabe_last4?: string | null;
  bank_name?: string | null;
}

/** A stall the logged-in owner can open (SPEC 09). */
export interface OwnedStall {
  public_id: string;
  name: string;
}

export interface CajaPayments {
  name: string;
  payments: PaymentEvent[];
  last_payment_id: number;
  server_now: string;
}

/** SPEC 12: a code for an exact amount, shown on the Caja's screen. */
export interface AmountCharge {
  id: number;
  amount_centavos: number;
  qr_string: string;
  expires_at: string;
  server_now: string;
}

export interface CajaStall {
  name: string;
  /** "Caja N": which of the stall's phones this link is (SPEC 06). */
  device_number: number;
}

/** One of the stall's Caja links, as the owner sees it (SPEC 06 section 2.3). */
export interface Device {
  number: number;
  active: boolean;
  /** Its live stream is open right now. */
  connected: boolean;
  last_seen_at: string | null;
  /** Origin-free: the page builds the full link on its own host. */
  caja_path: string;
}

export interface DeviceList {
  devices: Device[];
  max: number;
  server_now: string;
}

export interface OwnerStall {
  name: string;
  pilon: PilonSettings;
  public_id: string;
  /** Active or legacy, with a QR: the cartel, QR page and Caja work. */
  can_charge: boolean;
  bank: BankAccount;
  /** "Para empezar", for self-registered stalls only (null for legacy ones). */
  checklist: Checklist | null;
}

/**
 * Where the owner API of one stall lives: behind the owner link, or behind the
 * owner's session (SPEC 09). The sections only ever see this base.
 */
export const ownerApiBase = {
  token: (ownerToken: string) => `/api/owner/${encodeURIComponent(ownerToken)}`,
  session: (publicId: string) => `/api/mi-puesto/${encodeURIComponent(publicId)}`,
};

const JSON_HEADERS = { "Content-Type": "application/json" };

export const api = {
  ownerStall: (base: string) => request<OwnerStall>(base),
  savePilon: (base: string, settings: PilonSettings) =>
    request<PilonSettings>(`${base}/pilon`, { method: "PUT", headers: JSON_HEADERS, body: JSON.stringify(settings) }),
  ownerSummary: (base: string, period: Period) => request<Summary>(`${base}/summary?period=${period}`),
  ownerDevices: (base: string) => request<DeviceList>(`${base}/devices`),
  addDevice: (base: string) => request<Device>(`${base}/devices`, { method: "POST" }),
  switchDevice: (base: string, number: number, active: boolean) =>
    request<Device>(`${base}/devices/${number}`, { method: "PATCH", headers: JSON_HEADERS, body: JSON.stringify({ active }) }),
  deleteDevice: (base: string, number: number) =>
    request<{ deleted: number }>(`${base}/devices/${number}`, { method: "DELETE" }),
  requestCode: (phone: string) =>
    request<{ ok: true; resend_after_seconds: number }>("/api/entrar/codigo", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ phone }),
    }),
  verifyCode: (phone: string, code: string) =>
    request<{ stalls: OwnedStall[] }>("/api/entrar/verificar", {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ phone, code }),
    }),
  ownerSession: () => request<{ stalls: OwnedStall[] }>("/api/entrar/sesion"),
  createOwnStall: (name: string) =>
    request<OwnedStall>("/api/mi-puesto", { method: "POST", headers: JSON_HEADERS, body: JSON.stringify({ name }) }),
  submitBankAccount: (publicId: string, holderName: string, clabe: string, consent: boolean) =>
    request<{ bank: BankAccount; can_charge: boolean }>(`/api/mi-puesto/${encodeURIComponent(publicId)}/cuenta`, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ holder_name: holderName, clabe, consent }),
    }),
  cartelOpened: (publicId: string) =>
    request<{ ok: true }>(`/api/mi-puesto/${encodeURIComponent(publicId)}/cartel`, { method: "POST" }),
  publicConfig: () => request<{ support_whatsapp: string | null }>("/api/public/config"),
  publicBanks: () => request<BankTable>("/api/public/bancos"),
  logout: () => request<{ ok: true }>("/api/entrar/salir", { method: "POST" }),
  publicDemo: () => request<PublicDemo>("/api/public/demo"),
  publicSite: () => request<{ host: string }>("/api/public/site"),
  publicStall: (publicId: string) => request<PublicStall>(`/api/stalls/${encodeURIComponent(publicId)}`),
  cajaStall: (token: string) => request<CajaStall>(`/api/caja/${encodeURIComponent(token)}`),
  cajaPayments: (token: string) => request<CajaPayments>(`/api/caja/${encodeURIComponent(token)}/payments`),
  cajaEventsUrl: (token: string, after: number) =>
    `/api/caja/${encodeURIComponent(token)}/events?after=${after}`,
  createAmountCharge: (token: string, amountCentavos: number) =>
    request<AmountCharge>(`/api/caja/${encodeURIComponent(token)}/cobros`, {
      method: "POST",
      headers: JSON_HEADERS,
      body: JSON.stringify({ amount_centavos: amountCentavos }),
    }),
  cancelAmountCharge: (token: string, id: number) =>
    request<{ cancelled: true }>(`/api/caja/${encodeURIComponent(token)}/cobros/${id}/cancelar`, { method: "POST" }),
  listStalls: (adminToken: string) =>
    request<AdminStall[]>("/api/admin/stalls", { headers: { "X-Admin-Token": adminToken } }),
  renewOwnerLink: (adminToken: string, publicId: string) =>
    request<AdminStall>(`/api/admin/stalls/${encodeURIComponent(publicId)}/owner-link`, {
      method: "POST",
      headers: { "X-Admin-Token": adminToken },
    }),
  linkOwnerPhone: (adminToken: string, publicId: string, phone: string) =>
    request<AdminStall>(`/api/admin/stalls/${encodeURIComponent(publicId)}/owner-phone`, {
      method: "PUT",
      headers: { "X-Admin-Token": adminToken, ...JSON_HEADERS },
      body: JSON.stringify({ phone }),
    }),
  unlinkOwnerPhone: (adminToken: string, publicId: string) =>
    request<AdminStall>(`/api/admin/stalls/${encodeURIComponent(publicId)}/owner-phone`, {
      method: "DELETE",
      headers: { "X-Admin-Token": adminToken },
    }),
  revokeOwnerSessions: (adminToken: string, publicId: string) =>
    request<{ revoked: number }>(`/api/admin/stalls/${encodeURIComponent(publicId)}/owner-sessions/revoke`, {
      method: "POST",
      headers: { "X-Admin-Token": adminToken },
    }),
  unblockLoginCodes: (adminToken: string, publicId: string) =>
    request<{ deleted: number }>(`/api/admin/stalls/${encodeURIComponent(publicId)}/login-codes/unblock`, {
      method: "POST",
      headers: { "X-Admin-Token": adminToken },
    }),
  createStall: (adminToken: string, name: string, accountHolderName: string) =>
    request<AdminStall>("/api/admin/stalls", {
      method: "POST",
      headers: { "X-Admin-Token": adminToken, "Content-Type": "application/json" },
      body: JSON.stringify({ name, account_holder_name: accountHolderName || null }),
    }),
};
