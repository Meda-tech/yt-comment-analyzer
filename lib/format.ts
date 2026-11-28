/** Small, shared number and date formatters for the UI. */

const int = new Intl.NumberFormat("en-US");
const compact = new Intl.NumberFormat("en-US", { notation: "compact", maximumFractionDigits: 1 });
const date = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric" });

export const fmtInt = (n: number) => int.format(n);
export const fmtCompact = (n: number) => compact.format(n);
export const fmtDate = (iso: string) => date.format(new Date(iso));
export const fmtPercent = (part: number, whole: number) =>
  whole > 0 ? `${Math.round((part / whole) * 100)}%` : "0%";
