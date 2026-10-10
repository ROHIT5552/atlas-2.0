export const label = (s) =>
  String(s || "")
    .replaceAll("_", " ")
    .replaceAll("-", " ");
export const fmt = (n) =>
  typeof n === "number"
    ? new Intl.NumberFormat("en-IN", { maximumFractionDigits: 4 }).format(n)
    : (n ?? "—");
