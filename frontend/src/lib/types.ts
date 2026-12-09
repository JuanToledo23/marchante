export interface PaymentEvent {
  id: number;
  amount_centavos: number;
  bank_name: string | null;
  paid_at: string | null;
  received_at: string | null;
  /** Present on live/replayed SSE events; the server clock at send time. */
  server_now?: string;
}
