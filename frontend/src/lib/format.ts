const money = new Intl.NumberFormat("es-MX", { style: "currency", currency: "MXN" });
const clock = new Intl.DateTimeFormat("es-MX", {
  hour: "2-digit",
  minute: "2-digit",
  hour12: false,
  timeZone: "America/Mexico_City",
});

export function formatMoney(centavos: number): string {
  return money.format(centavos / 100);
}

/** HH:mm in Mexico City time. */
export function formatTime(iso: string | null): string {
  if (!iso) return "";
  const date = new Date(iso);
  return Number.isNaN(date.getTime()) ? "" : clock.format(date);
}
