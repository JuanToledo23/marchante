import { sql } from "./support";

/** Start every run from empty tables (the e2e database is migrated by the backend command). */
export default function globalSetup(): void {
  sql("TRUNCATE payer_stall_stats, payments, webhook_events, webhook_rejections, devices, stalls RESTART IDENTITY CASCADE");
}
