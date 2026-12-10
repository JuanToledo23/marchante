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
  /** Present on live/replayed SSE events; the server clock at send time. */
  server_now?: string;
}
