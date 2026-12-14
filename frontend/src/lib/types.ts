export interface PaymentEvent {
  id: number;
  amount_centavos: number;
  bank_name: string | null;
  paid_at: string | null;
  received_at: string | null;
  /**
   * What the 120-second age rule measures from, chosen by the server: our own
   * receipt time for a webhook payment, the payment time for a recovered one.
   */
  age_reference_at: string | null;
  /** Pilón snapshot taken when the payment was stored (null: not counted). */
  pilon_position: number | null;
  pilon_every: number | null;
  pilon_reward: boolean;
  /** The stall's current "Decir cuántas lleva" setting when the event was sent. */
  say_progress: boolean;
  /** SPEC 12: the Caja's amount charge whose code was paid (null: the stall's fixed QR). */
  amount_charge_id?: number | null;
  /** SPEC 12: the same amount code was paid more than once (live events only). */
  amount_charge_repeat?: boolean;
  /** Present on live/replayed SSE events; the server clock at send time. */
  server_now?: string;
}
