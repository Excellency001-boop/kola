const DAY = 86_400;
const fmtDate = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", year: "numeric", timeZone: "UTC" });
const fmtShort = new Intl.DateTimeFormat("en-GB", { day: "numeric", month: "short", timeZone: "UTC" });
const fmtTime = new Intl.DateTimeFormat("en-GB", { hour: "2-digit", minute: "2-digit", timeZone: "UTC", hour12: false });

export const nowSeconds = () => Math.floor(Date.now() / 1000);

export const date = (s: number) => fmtDate.format(s * 1000);
export const shortDate = (s: number) => fmtShort.format(s * 1000);
export const dateTime = (s: number) => `${fmtDate.format(s * 1000)}, ${fmtTime.format(s * 1000)} UTC`;
export const clock = (s: number) => `${fmtTime.format(s * 1000)}Z`;

/** "in 58 days", "3 hours ago", "in 2 min" — the unit that reads naturally. */
export function relative(s: number, now = nowSeconds()): string {
  const diff = s - now;
  const abs = Math.abs(diff);
  const [value, unit] =
    abs < 60 ? [abs, "sec"] :
    abs < 3600 ? [Math.round(abs / 60), "min"] :
    abs < DAY ? [Math.round(abs / 3600), abs < 5400 ? "hour" : "hours"] :
    [Math.round(abs / DAY), Math.round(abs / DAY) === 1 ? "day" : "days"];
  if (abs < 10) return "just now";
  return diff > 0 ? `in ${value} ${unit}` : `${value} ${unit} ago`;
}

export const daysBetween = (from: number, to: number) => Math.round((to - from) / DAY);
export { DAY };
