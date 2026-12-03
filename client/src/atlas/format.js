export const label = (s) =>
  String(s || "")
    .replaceAll("_", " ")
    .replaceAll("-", " ");
export const fmt = (n, maximumFractionDigits = 4) =>
  typeof n === "number"
    ? new Intl.NumberFormat("en-IN", { maximumFractionDigits }).format(n)
    : (n ?? "—");
export function researchDate(period, selectedDate, now = new Date()) {
  const selected =
    selectedDate ||
    new Intl.DateTimeFormat("en-CA", {
      timeZone: "Asia/Kolkata",
      year: "numeric",
      month: "2-digit",
      day: "2-digit",
    }).format(now);
  if (period.effective_from && selected < period.effective_from)
    return period.effective_from;
  if (period.effective_until && selected > period.effective_until)
    return period.effective_until;
  return selected;
}
export const signed = (n) =>
  typeof n === "number"
    ? `${n > 0 ? "+" : n < 0 ? "−" : ""}${fmt(Math.abs(n))}`
    : "Not recorded";
export function todAdjustment(s, normalRate) {
  if (s.adjustment_type === "absolute")
    return `${fmt(s.energy_rate)} ${s.unit} total${typeof normalRate === "number" ? ` (${signed(s.energy_rate - normalRate)})` : ""}`;
  return `${signed(s.rate_delta)} ${s.unit || "unit not recorded"}${s.adjustment_type === "percent" || s.unit === "%" ? " of energy charge" : ""}`;
}
