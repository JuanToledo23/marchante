import type { PilonSettings } from "./pilon";
import type { Period, Summary } from "./summary";
import type { PaymentEvent } from "./types";

export class ApiError extends Error {
  constructor(public status: number, message: string) {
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
    try {
      const body = await response.json();
      if (typeof body?.detail === "string") message = body.detail;
    } catch {
      /* keep default */
    }
    throw new ApiError(response.status, message);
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
}

export interface CajaPayments {
  name: string;
  payments: PaymentEvent[];
  last_payment_id: number;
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
}

export const api = {
  ownerStall: (ownerToken: string) => request<OwnerStall>(`/api/owner/${encodeURIComponent(ownerToken)}`),
  savePilon: (ownerToken: string, settings: PilonSettings) =>
    request<PilonSettings>(`/api/owner/${encodeURIComponent(ownerToken)}/pilon`, {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(settings),
    }),
  ownerSummary: (ownerToken: string, period: Period) =>
    request<Summary>(`/api/owner/${encodeURIComponent(ownerToken)}/summary?period=${period}`),
  ownerDevices: (ownerToken: string) => request<DeviceList>(`/api/owner/${encodeURIComponent(ownerToken)}/devices`),
  addDevice: (ownerToken: string) =>
    request<Device>(`/api/owner/${encodeURIComponent(ownerToken)}/devices`, { method: "POST" }),
  switchDevice: (ownerToken: string, number: number, active: boolean) =>
    request<Device>(`/api/owner/${encodeURIComponent(ownerToken)}/devices/${number}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ active }),
    }),
  deleteDevice: (ownerToken: string, number: number) =>
    request<{ deleted: number }>(`/api/owner/${encodeURIComponent(ownerToken)}/devices/${number}`, {
      method: "DELETE",
    }),
  publicDemo: () => request<PublicDemo>("/api/public/demo"),
  publicSite: () => request<{ host: string }>("/api/public/site"),
  publicStall: (publicId: string) => request<PublicStall>(`/api/stalls/${encodeURIComponent(publicId)}`),
  cajaStall: (token: string) => request<CajaStall>(`/api/caja/${encodeURIComponent(token)}`),
  cajaPayments: (token: string) => request<CajaPayments>(`/api/caja/${encodeURIComponent(token)}/payments`),
  cajaEventsUrl: (token: string, after: number) =>
    `/api/caja/${encodeURIComponent(token)}/events?after=${after}`,
  listStalls: (adminToken: string) =>
    request<AdminStall[]>("/api/admin/stalls", { headers: { "X-Admin-Token": adminToken } }),
  renewOwnerLink: (adminToken: string, publicId: string) =>
    request<AdminStall>(`/api/admin/stalls/${encodeURIComponent(publicId)}/owner-link`, {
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
